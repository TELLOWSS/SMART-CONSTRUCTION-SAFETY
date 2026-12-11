import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { photoDate } from '../utils/photoDate';
import { optimizeImage, getPresetDimensions } from '../utils/photoOptimization';
import { isDesktop, stashPhoto } from '../utils/workspaceStorage';
import type { PhotoEvidence } from '../types';

type Row = { file: File; date: string; source: string; detected: string; description: string; error?: string };
type Props = { year: number; month: number; category: string; preset?: 'low'|'balanced'|'high'; setPhotos: React.Dispatch<React.SetStateAction<PhotoEvidence[]>> };
export function FacilityPhotoImport({year,month,category,preset,setPhotos}: Props) {
  const [rows,setRows] = useState<Row[]>([]);
  const [progress,setProgress] = useState('');
  const [notice,setNotice] = useState('');
  const [bulkDate,setBulkDate] = useState('');
  const lock = useRef(false);
  const start = year+'-'+String(month).padStart(2,'0')+'-01';
  const end = start.slice(0,8)+new Date(year,month,0).getDate();
  const valid = (date:string) => date >= start && date <= end;
  const edit = (i:number, change:Partial<Row>) => setRows(prev=>prev.map((row,k)=>k===i?{...row,...change}:row));
  async function select(e:React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || lock.current) return;
    lock.current=true;
    setNotice(''); setBulkDate('');
    try {
      const next:Row[]=[];
      for (const file of files) {
        setProgress('날짜 확인 중 '+(next.length+1)+' / '+files.length);
        const {date,source}=await photoDate(file);
        next.push({file, date:valid(date)?date:'', detected:date, source, description:''});
      }
      setRows(next);
    } finally { lock.current=false;setProgress(''); }
  }
  async function save() {
    if (lock.current || !rows.length || rows.some(row=>!valid(row.date))) return;
    lock.current=true;
    const failed:Row[]=[], added:PhotoEvidence[]=[];
    try {
      const quality=getPresetDimensions(preset);
      for (const [i,row] of rows.entries()) {
        setProgress('사진 등록 중 '+(i+1)+' / '+rows.length);
        try {
          const {blob,base64,metadata}=await optimizeImage(row.file,quality.maxWidth,quality.maxHeight,quality.quality);
          const {width,height}=metadata.dimensions!;
          added.push({id:crypto.randomUUID(),date:row.date,category,description:row.description,location:'',
            orientation:width===height?'square':width>height?'landscape':'portrait',status:'completed',
            fileUrl:isDesktop()?await stashPhoto(base64):URL.createObjectURL(blob)});
        } catch(error) { failed.push({...row,error:'등록 실패 · '+String(error)}); }
      }
      if (added.length) setPhotos(prev=>[...prev,...added]);
      setRows(failed);
      setNotice(added.length+'장 등록 · 일일 관리에서 해당 작업일을 선택하면 확인할 수 있습니다.');
    } finally {lock.current=false;setProgress('');}
  }
  return <div>
    <label className="inline-block cursor-pointer bg-slate-900 text-white px-4 py-2.5 rounded-xl text-sm font-bold">
      {progress || '시설사진 날짜별 등록'}
      <input className="sr-only" aria-label="시설사진 날짜별 등록" type="file" multiple accept="image/*" onChange={select} disabled={!!progress || !!rows.length}/>
    </label>
    {notice && <p role="status" className="text-xs mt-1">{notice}</p>}
    {!!rows.length && createPortal(<div className="fixed inset-0 z-[150] bg-slate-900/50 flex items-center justify-center p-5">
      <section role="dialog" aria-modal="true" aria-label="시설사진 등록 확인" className="w-full max-w-4xl bg-white rounded-2xl p-6 flex flex-col gap-4 max-h-[88vh] shadow-xl">
        <header><h2 className="text-xl font-bold">시설사진 등록 확인</h2>
          <p className="text-sm mt-1">{year}년 {month}월 · 촬영정보를 먼저 확인하고, 없으면 파일명의 날짜를 사용합니다. 작업일과 작업내용을 수정할 수 있습니다.</p></header>
        {rows.some(row=>!row.date) && <label className="flex items-center gap-2 text-sm">빈 작업일 일괄 입력
          <input aria-label="빈 작업일에 적용할 날짜" type="date" min={start} max={end} value={bulkDate} onChange={e=>setBulkDate(e.target.value)}/>
          <button disabled={!valid(bulkDate)||!!progress} className="border px-3 py-1 rounded disabled:opacity-40" onClick={()=>setRows(prev=>prev.map(r=>r.date?r:{...r,date:bulkDate}))}>빈 항목에 적용</button></label>}
        <div className="overflow-auto"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-slate-100"><tr>{['사진 파일','감지 결과','작업일','작업내용',''].map(s=><th key={s} className="p-2">{s}</th>)}</tr></thead>
          <tbody>{rows.map((row,i)=><tr key={i} className="border-b"><td className="p-2 break-all">{row.file.name}{row.error&&<p role="alert" className="text-red-700">{row.error}</p>}</td>
          <td className="p-2">{row.source}<br/>{row.detected}{row.detected&&!valid(row.detected)&&<p className="text-amber-800">귀속월 외</p>}</td>
          <td className="p-2"><input aria-label={row.file.name+' 작업일'} type="date" min={start} max={end} value={row.date} disabled={!!progress} onChange={e=>edit(i,{date:e.target.value})}/></td>
          <td><input aria-label={row.file.name+' 작업내용'} placeholder="작업내용" className="border rounded p-2 w-full" value={row.description} disabled={!!progress} onChange={e=>edit(i,{description:e.target.value})}/></td>
          <td><button disabled={!!progress} className="ml-2 whitespace-nowrap" onClick={()=>setRows(prev=>prev.filter((_,k)=>k!==i))}>제외</button></td></tr>)}</tbody></table></div>
        <footer className="flex items-center justify-end gap-4"><span role="status">{progress || (rows.filter(r=>!valid(r.date)).length ? '작업일 확인 필요 '+rows.filter(r=>!valid(r.date)).length+'장' : '')}</span>
          <button disabled={!!progress} onClick={()=>setRows([])}>취소</button><button className="bg-indigo-700 text-white rounded-lg px-4 py-2 disabled:opacity-40" disabled={!!progress||rows.some(r=>!valid(r.date))} onClick={save}>{rows.length}장 등록</button></footer>
      </section></div>,document.body)}
  </div>;
}

