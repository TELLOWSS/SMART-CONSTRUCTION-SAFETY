import React, { useEffect, useRef, useState } from 'react';
import type { ProjectInfo, SignatureStyle } from '../types';
import { encodeInk, readInk } from '../utils/signatureInk';
import { ReportSignature } from './ReportSignature';
import { SignaturePad } from './SignaturePad';

export type SignatureRole = 'manager' | 'safetyManager';
const initialStyle = {scale:1.2, rotation:0, offsetX:0, offsetY:0, strength:100};
const controls = [
  ['scale','크기',0.6,1.8,0.05,'배'],
  ['strength','진하기',100,400,10,'%'],
  ['rotation','회전',-20,20,1,'°'],
  ['offsetX','좌우 위치',-40,40,1,'px'],
  ['offsetY','상하 위치',-24,24,1,'px']
] as const;

export function SignatureEditor({role,info,onChange,onClose}: {
  role: SignatureRole; info: ProjectInfo; onChange: (info: ProjectInfo)=>void; onClose: ()=>void;
}) {
  const imageKey = `${role}Signature` as const, styleKey = `${role}SignatureStyle` as const;
  const prior = info[styleKey], name = info[`${role}Name`];
  const [original,setOriginal] = useState(prior?.source || info[imageKey] || '');
  const [style,setStyle] = useState<SignatureStyle>({...initialStyle, scale: info[imageKey] ? 1 : initialStyle.scale, ...prior});
  const [drawing,setDrawing] = useState(false);
  const [ink,setInk] = useState<ImageData>();
  const [preview,setPreview] = useState('');
  const [busy,setBusy] = useState(!!original);
  const [reading,setReading] = useState(false);
  const [error,setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(()=>{const el=dialog.current!;el.showModal();return ()=>el.close();},[]);
  useEffect(()=>{
    let active=true;
    setInk(undefined);setPreview('');setError('');
    if(original) {
      setBusy(true);
      readInk(original).then(pixels=>{if(active)setInk(pixels);}).catch(e=>{
        if(active){setError(e instanceof Error?e.message:'이미지를 읽을 수 없습니다.');setBusy(false);}
      });
    } else setBusy(false);
    return ()=>{active=false;};
  },[original]);
  useEffect(()=>{
    if(!ink)return;
    setBusy(true);
    const frame=requestAnimationFrame(()=>{
      try {setPreview(encodeInk(ink,style.strength ?? 100));}
      catch {setError('서명 이미지를 생성하지 못했습니다.');}
      setBusy(false);
    });
    return ()=>cancelAnimationFrame(frame);
  },[ink,style.strength]);
  const replace = (url: string) => {setDrawing(false);setOriginal(url);};
  return <dialog ref={dialog} className="sig-editor no-print" aria-label="갑지 서명 편집" onCancel={e=>{e.preventDefault();onClose();}}>
    <div className="sig-heading"><h2>{role==='manager'?'현장대리인':'안전팀장'} 서명 편집</h2><button type="button" onClick={onClose} aria-label="편집 닫기">닫기</button></div>
    <div className="sig-body">
      <p>갑지 서명란 미리보기</p>
      <div className="sig-example"><ReportSignature name={name} image={preview || undefined} style={style}/></div>
      <div className="sig-actions"><button type="button" disabled={reading} onClick={()=>setDrawing(true)}>직접 그리기</button>
        <button type="button" disabled={reading} onClick={()=>file.current?.click()}>서명 이미지 선택</button>
        <input type="file" ref={file} hidden aria-label="서명 이미지 파일" accept="image/*" onChange={e=>{
          const f=e.target.files?.[0];e.target.value='';if(!f)return;
          setReading(true);
          const reader=new FileReader();
          reader.onloadend=()=>setReading(false);
          reader.onload=()=>replace(String(reader.result));reader.onerror=()=>setError('파일을 읽을 수 없습니다.');
          reader.readAsDataURL(f);
        }}/>
      </div>
      {drawing && <SignaturePad onCancel={()=>setDrawing(false)} onSave={replace}/>}
      {error && <p role="alert">{error}</p>}
      <div className="sig-controls">{controls.map(([key,label,min,max,step,unit])=><label key={key}>
        <span>{label}<output>{style[key] ?? initialStyle[key]}{unit}</output></span>
        <input type="range" aria-label={label} min={min} max={max} step={step} disabled={!ink || drawing}
          value={style[key] ?? initialStyle[key]} onChange={e=>setStyle({...style,[key]:Number(e.target.value)})}/>
      </label>)}</div>
    </div>
    <div className="sig-footer"><button type="button" onClick={()=>setStyle({...initialStyle})}>조정값 초기화</button>
      <button type="button" onClick={onClose}>취소</button><button className="sig-primary" type="button"
        disabled={drawing || reading || busy || !ink || !preview || !!error} onClick={()=>{
          if (!ink) return;
          const baseline = (style.strength ?? 100) === 100 ? undefined : encodeInk(ink,100);
          onChange({...info,[imageKey]:preview,[styleKey]:{...style,source: baseline}});onClose();
        }}>갑지에 적용</button></div>
  </dialog>;
}

