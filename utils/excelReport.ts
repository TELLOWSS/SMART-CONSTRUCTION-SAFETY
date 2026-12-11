import { comparePhotoDates } from './photoOrder';
import ExcelJS from 'exceljs';
import type { DailyAttendance, DailyAttendanceRole, PhotoEvidence, ProjectInfo, SafetyItem, Worker } from '../types';
import { laborTotal, monthKey } from './monthlyAccounting';
import { signaturePlacement } from './signaturePlacement';

export interface MonthlySnapshot {
  laborCost: number; safetyWorkerCost: number; materialCost: number; totalCost: number;
  photoCount: number; updatedAt: number; isClosed?: boolean; closedAt?: number; note?: string;
}
interface ReportData {
  project: ProjectInfo; annualBudget: number; workers: Worker[]; safetyWorkers: Worker[];
  attendance: DailyAttendance; safetyAttendance: DailyAttendance;
  roles: DailyAttendanceRole; safetyRoles: DailyAttendanceRole; items: SafetyItem[];
  laborPhotos: PhotoEvidence[]; safetyPhotos: PhotoEvidence[]; snapshots: Record<string, MonthlySnapshot>;
  quality: string;
}
type Sheet = ExcelJS.Worksheet;
const ink='173743', accent='17595F', line='CBD8DA', light='E8F1F1', input='184E82';
const money='#,##0;[Red](#,##0);0', count='#,##0.##', percent='0.0%';
const font = (bold=false,color=ink,size=10):Partial<ExcelJS.Font> => ({name:'맑은 고딕',size,bold,color:{argb:'FF'+color}});
const fill=(color:string):ExcelJS.Fill=>({type:'pattern',pattern:'solid',fgColor:{argb:'FF'+color}});
const fx=(formula:string,result:number|string):ExcelJS.CellFormulaValue=>({formula,result});
const ref=(sheet:Sheet,cell:string)=>"'"+sheet.name+"'!"+cell;
function band(sheet:Sheet,row:number,title:string,end:number) {
  sheet.mergeCells(row,1,row,end);
  const c=sheet.getCell(row,1); c.value=title;c.fill=fill(accent);c.font=font(true,'FFFFFF',14);
  c.alignment={vertical:'middle',indent:1};sheet.getRow(row).height=32;
}
function table(sheet:Sheet,headers:string[]) {
  const row=sheet.getRow(4); row.values=headers;row.height=25;
  row.eachCell(cell=>{cell.font=font(true,'FFFFFF');cell.fill=fill('436369');cell.alignment={vertical:'middle',horizontal:'center'};});
}
function record(sheet:Sheet,values:ExcelJS.CellValue[],num:number[],fmt=money) {
  const row=sheet.addRow(values);let height=23;
  values.forEach((value,i)=>{
    const c=row.getCell(i+1);
    c.font=font(false,typeof value==='number'?input:ink);c.fill=fill(row.number%2?'FFFFFF':'F5F8F8');
    c.alignment={vertical:'middle',wrapText:typeof value==='string'};
    c.border={bottom:{style:'hair',color:{argb:'FF'+line}}};
    if(num.includes(i+1))c.numFmt=fmt;
    if(typeof value==='string'){
      const capacity=Math.max(3,(sheet.getColumn(i+1).width||12)-2);
      const lines=value.split('\n').reduce((n,str)=>n+Math.max(1,Math.ceil(str.replace(/[^\x00-\x7F]/g,'xx').length/capacity)),0);
      height=Math.max(height,lines*15+5);
    }
  });
  row.height=Math.min(409,height);
  return row;
}
function finish(sheet:Sheet,cols:number,lastData:number,empty:string,totalCols:number[]=[],results:number[]=[]){
  if(lastData<5){sheet.getCell(5,1).value=empty;sheet.getCell(5,1).font=font(false,'60747B');sheet.mergeCells(5,1,5,cols);sheet.getRow(5).height=25;}
  else sheet.autoFilter={from:{row:4,column:1},to:{row:lastData,column:cols}};
  let end=Math.max(5,lastData);
  if(totalCols.length){
    const row=sheet.getRow(++end);row.getCell(1).value='합계';row.height=26;
    for(let col=1;col<=cols;col++){row.getCell(col).fill=fill(light);row.getCell(col).font=font(true);}
    totalCols.forEach((col,i)=>{const c=row.getCell(col),letter=sheet.getColumn(col).letter;
      c.value=fx('SUM('+letter+'5:'+letter+(end-1)+')',results[i]);c.numFmt=money;});
  }
  sheet.pageSetup.printArea='A1:'+sheet.getColumn(cols).letter+end;
  return end;
}
// Excel drawing offsets are in EMUs (9,525 units per CSS pixel).
function anchor(col:number,row:number,x:number,y:number):ExcelJS.Anchor {
  return {nativeCol:col,nativeRow:row,nativeColOff:x*9525,nativeRowOff:y*9525} as ExcelJS.Anchor;
}
async function loadImage(url:string,label:string){
  const img=new Image();img.crossOrigin="anonymous";img.src=url;
  try {await img.decode();} catch {throw new Error(label+' 이미지를 읽지 못했습니다. 해당 이미지를 확인해 주세요.');}
  return img;
}
function canvas(w:number,h:number){
  const el=document.createElement('canvas');el.width=w;el.height=h;return el;
}

export async function buildExcelReport(data:ReportData) {
  const wb=new ExcelJS.Workbook();wb.creator='SafetyDoc';wb.calcProperties.fullCalcOnLoad=true;
  const p=data.project,key=monthKey(p.year,p.month), site=p.siteName||'현장 미지정';
  const sheet=(name:string,widths:number[],title:string,landscape=true)=>{
    const ws=wb.addWorksheet(name,{views:[{state:'frozen',ySplit:4,showGridLines:false}],pageSetup:{
      paperSize:9,orientation:landscape?'landscape':'portrait',fitToPage:true,fitToWidth:1,fitToHeight:0,
      horizontalCentered:true,printTitlesRow:'1:4',margins:{top:.48,bottom:.52,left:.35,right:.35,header:.2,footer:.22}
    }});
    ws.columns=widths.map(width=>({width}));band(ws,1,title,widths.length);
    ws.mergeCells(2,1,2,widths.length);const sub=ws.getCell('A2');sub.value=site+'   |   '+key;sub.font=font(false,'48636A');ws.getRow(2).height=22;ws.getRow(3).height=7;
    ws.headerFooter.oddFooter='&L'+name+'&R&P / &N';return ws;
  };
  const cover=sheet('집행갑지',[5,17,16,17,15,20],'산업안전보건관리비 사용내역서',false);
  cover.views=[{state:'normal',showGridLines:false}];cover.pageSetup.fitToHeight=1;delete cover.pageSetup.printTitlesRow;
  const left=sheet('유도원인건비',[7,13,20,21,37,13,16,19],'유도원·감시자 인건비 지급명세');
  const right=sheet('안전시설인건비',[7,13,20,21,37,13,16,19],'안전시설 인건비 지급명세');
  const material=sheet('안전시설재료비',[8,27,20,10,12,16,18,30],'안전시설 재료비 명세');
  const daily=sheet('출역일보',[15,20,17,26,13],'일자별 출역 공수',false);
  const trend=sheet('월별추이',[13,17,17,17,19,17,15,19,14,10,11,22],'월별 집행 및 마감 현황');
  const evidence=sheet('증빙사진대장',[8,15,18,20,22,38,44],'현장 증빙사진대장');

  const groups=[
    {name:'유도원·감시자',ws:left,workers:data.workers,attendance:data.attendance,roles:data.roles,photos:data.laborPhotos},
    {name:'안전시설',ws:right,workers:data.safetyWorkers,attendance:data.safetyAttendance,roles:data.safetyRoles,photos:data.safetyPhotos}
  ];
  table(daily,['일자','업무','성명','당일 직종','출역공수']);
  const lines:{day:string;group:string;worker:Worker;role:string;qty:number;id:number}[]=[];
  let offset=0;
  for(const g of groups){
    const indices=new Map(g.workers.map((w,i)=>[w.id,{worker:w,id:offset+i+1}]));
    for(const [day,entries] of Object.entries(g.attendance)){
      if(!day.startsWith(key+'-'))continue;
      for(const [id,raw] of Object.entries(entries||{})){
        const person=indices.get(id),qty=Number(raw);
        if(person&&Number.isFinite(qty)&&qty>0)lines.push({...person,day,group:g.name,role:g.roles[day]?.[id]||person.worker.role,qty});
      }
    }
    offset+=g.workers.length;
  }
  lines.sort((a,b)=>a.day.localeCompare(b.day)||a.id-b.id);
  lines.forEach(entry=>{
    const row=record(daily,[new Date(entry.day+'T00:00:00Z'),entry.group,entry.worker.name,entry.role,entry.qty,entry.id],[5],count);
    row.getCell(1).numFmt='yyyy-mm-dd';
  });
  daily.getCell('F4').value='근로자 키';daily.getColumn(6).hidden=true;
  const lastDay=4+lines.length;
  const dayEnd=finish(daily,5,lastDay,'등록된 출역 기록이 없습니다.',[5],[lines.reduce((s,x)=>s+x.qty,0)]);
  daily.getCell('E'+dayEnd).numFmt=count; if(lines.length) daily.autoFilter='A4:F'+lastDay;

  const laborEnds:number[]=[];offset=0;
  for(const g of groups){
    const ws=g.ws;table(ws,['번호','성명','기본 직종','주민번호(마스킹)','주소','출역공수','일단가 (원)','지급액 (원)']);
    g.workers.forEach((w,i)=>{
      const n=i+5,keyId=offset+i+1,last=Math.max(5,lastDay);
      const days=fx("SUMIF('출역일보'!$F$5:$F$"+last+",I"+n+",'출역일보'!$E$5:$E$"+last+")",w.daysWorked);
      const rrn=w.rrn ? (/^\d{6}/.exec(w.rrn)?.[0]||'******')+'-*******':'';
      const row=record(ws,[i+1,w.name,w.role,rrn,w.address,days,w.dailyRate,fx('F'+n+'*G'+n,w.daysWorked*w.dailyRate),keyId],[7,8]);row.getCell(6).numFmt=count;
    });
    ws.getCell('I4').value='근로자 키';ws.getColumn(9).hidden=true;offset+=g.workers.length;
    const end=finish(ws,8,4+g.workers.length,'등록된 근로자가 없습니다.',[6,8],[g.workers.reduce((s,w)=>s+w.daysWorked,0),laborTotal(g.workers)]);
    if(g.workers.length) ws.autoFilter='A4:I'+(end-1);
    ws.getCell('F'+end).numFmt=count;laborEnds.push(end);
  }
  table(material,['번호','품명','규격','단위','수량','단가 (원)','금액 (원)','비고']);
  data.items.forEach((item,i)=>{const n=i+5;const row=record(material,[i+1,item.name,item.spec,item.unit,item.quantity,item.unitPrice,
    fx('E'+n+'*F'+n,item.quantity*item.unitPrice),item.note],[6,7]);row.getCell(5).numFmt=count;});
  const costs=[laborTotal(data.workers),laborTotal(data.safetyWorkers),data.items.reduce((s,i)=>s+i.quantity*i.unitPrice,0)];
  const materialEnd=finish(material,8,4+data.items.length,'등록된 재료비가 없습니다.',[7],[costs[2]]);
  const total=costs.reduce((a,b)=>a+b,0);
  const coverCell=(range:string,value:ExcelJS.CellValue,head=false)=>{
    if(range.includes(':'))cover.mergeCells(range);
    const c=cover.getCell(range.split(':')[0]);c.value=value;c.font=font(head,ink,11);c.fill=fill(head?light:'FFFFFF');
    c.alignment={vertical:'middle',wrapText:true,indent:1};c.border={bottom:{style:'thin',color:{argb:'FF'+line}}};return c;
  };
  const meta=(n:number,label:string,value:string)=>{coverCell('A'+n+':B'+n,label,true);coverCell('C'+n+':F'+n,value);cover.getRow(n).height=Math.max(28,Math.ceil(value.length/34)*18);};
  meta(4,'공사명',site);meta(5,'수급인',p.companyName);meta(6,'사용 연월',key);meta(7,'작성일',p.reportDate);
  band(cover,9,'당월 집행 내역',6);
  const refs=[ref(left,'H'+laborEnds[0]),ref(right,'H'+laborEnds[1]),ref(material,'G'+materialEnd)];
  ['유도원·감시자 인건비','안전시설 인건비','안전시설 재료비','당월 집행 합계','연간 계상액','연간 누계 집행액','잔여 예산','연간 집행률'].forEach((label,i)=>{
    const n=10+i;coverCell('A'+n+':C'+n,label,true);
    const c=coverCell('D'+n+':F'+n,i<3?fx(refs[i],costs[i]):null);c.numFmt=i===7?percent:money;c.alignment={horizontal:'right',vertical:'middle',indent:1};cover.getRow(n).height=31;
  });
  cover.getCell('D13').value=fx('SUM(D10:D12)',total);cover.getCell('D14').value=data.annualBudget;
  band(cover,19,'작성 및 확인',6);
  for(const [i,role] of (['safetyManager','manager'] as const).entries()){
    const n=20+i;cover.getRow(n).height=48;coverCell('A'+n+':B'+n,i?'청구인 · 현장대리인':'작성자 · 안전팀장',true);coverCell('C'+n+':D'+n,p[role+'Name']);coverCell('E'+n+':F'+n,'');
    if(p[role+'Signature']){
      const img=await loadImage(p[role+'Signature']!,i?'청구인 서명':'작성자 서명');
      const pos=signaturePlacement(p[role+'SignatureStyle']);
      const c=canvas(464,208),ctx=c.getContext('2d')!;
      ctx.scale(4,4);ctx.translate(58+pos.x,26+pos.y);ctx.rotate(pos.degrees*Math.PI/180);ctx.scale(pos.scale,pos.scale);
      const ratio=Math.min(64/img.naturalWidth,28/img.naturalHeight),w=img.naturalWidth*ratio,h=img.naturalHeight*ratio;ctx.drawImage(img,-w/2,-h/2,w,h);
      cover.addImage(wb.addImage({base64:c.toDataURL('image/png'),extension:'png'}),{tl:anchor(4,n-1,6,5),br:anchor(5,n-1,14,57),editAs:'oneCell'});
    }
  }
  cover.mergeCells('A23:F23');cover.getCell('A23').value='사진 저장 품질 · '+(data.quality==='low'?'저용량':data.quality==='high'?'고품질':'표준');cover.getCell('A23').font=font(false,'5C7077');cover.pageSetup.printArea='A1:F23';

  const photos=groups.flatMap(g=>g.photos.filter(ph=>ph.date?.startsWith(key+'-')).map(ph=>({photo:ph,group:g.name}))).sort((a,b)=>comparePhotoDates(a.photo.date,b.photo.date,data.project.photoDateOrder));
  table(evidence,['번호','촬영일','업무','분류','위치','작업 내용','증빙사진']);
  for(const [i,{photo,group}] of photos.entries()){
    const n=i+5;
    const row=record(evidence,[i+1,new Date(photo.date+'T00:00:00Z'),group,photo.category,photo.location,photo.description,''],[]);
    row.getCell(2).numFmt='yyyy-mm-dd';row.height=Math.max(117,row.height||0);
    const img=await loadImage(photo.fileUrl,'증빙 '+(i+1)+'번');
    const c=canvas(960,440),ctx=c.getContext('2d')!;ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
    const scale=Math.min(c.width/img.naturalWidth,c.height/img.naturalHeight),w=img.naturalWidth*scale,h=img.naturalHeight*scale;
    ctx.drawImage(img,(c.width-w)/2,(c.height-h)/2,w,h);
    const image=wb.addImage({base64:c.toDataURL('image/jpeg',.87),extension:'jpeg'});
    evidence.addImage(image,{tl:anchor(6,n-1,6,8),br:anchor(6,n-1,294,140),editAs:'oneCell'});
  }
  finish(evidence,7,4+photos.length,'해당 월에 등록된 증빙사진이 없습니다.');

  table(trend,['귀속월','유도원 인건비','시설 인건비','재료비','집행액','전월 대비','증감률','연도 누계','집행률','사진 수','마감','갱신 시각']);
  const current=data.snapshots[key];
  const live:MonthlySnapshot={laborCost:costs[0],safetyWorkerCost:costs[1],materialCost:costs[2],totalCost:total,photoCount:photos.length,updatedAt:current?.updatedAt||Date.now()};
  const entries=Object.entries({...data.snapshots,[key]:current?.isClosed?current:live}).sort(([a],[b])=>a.localeCompare(b));
  const amounts=new Map<string,{row:number;amount:number}>();
  let year='',start=5,yearSum=0,annual=0;
  entries.forEach(([month,snap],i)=>{
    const n=i+5,open=month===key&&!snap.isClosed;
    if(month.slice(0,4)!==year){year=month.slice(0,4);start=n;yearSum=0;}
    const amount=open?total:snap.totalCost;yearSum+=amount;
    const prevDate=new Date(Date.UTC(Number(year),Number(month.slice(5))-2,1));
    const prev=amounts.get(prevDate.toISOString().slice(0,7));amounts.set(month,{row:n,amount});
    if(year===String(p.year))annual+=amount;
    const values:ExcelJS.CellValue[]=[month,...[snap.laborCost,snap.safetyWorkerCost,snap.materialCost].map((v,j)=>open?fx(ref(cover,'D'+(10+j)),v):v),
      open?fx('SUM(B'+n+':D'+n+')',amount):amount,prev?fx('E'+n+'-E'+prev.row,amount-prev.amount):null,
      prev?fx('IF(E'+prev.row+'=0,"",F'+n+'/E'+prev.row+')',prev.amount?(amount-prev.amount)/prev.amount:''):null,
      fx('SUM(E'+start+':E'+n+')',yearSum),year===String(p.year)?fx("IF('집행갑지'!$D$14=0,\"\",H"+n+"/'집행갑지'!$D$14)",data.annualBudget?yearSum/data.annualBudget:''):null,
      snap.photoCount,snap.isClosed?'확정':'진행중',snap.updatedAt?new Date(snap.updatedAt).toLocaleString('ko-KR'):''];
    const row=record(trend,values,[2,3,4,5,6,8]);row.getCell(7).numFmt=percent;row.getCell(9).numFmt=percent;
  });
  finish(trend,12,4+entries.length,'월별 기록이 없습니다.');
  // The current open month's costs reference only the three detail totals; annual budget is an independent input.
  const yy=entries.map(([k],i)=>k.startsWith(p.year+'-')?i+5:0).filter(Boolean);
  cover.getCell('D15').value=fx("SUM('월별추이'!E"+yy[0]+":E"+yy[yy.length-1]+')',annual);
  cover.getCell('D16').value=fx('D14-D15',data.annualBudget-annual);
  cover.getCell('D17').value=fx('IF(D14=0,"",D15/D14)',data.annualBudget?annual/data.annualBudget:'');
  wb.description='사진 품질 '+data.quality+' · 당월 상세 기준. 월별추이의 마감 월은 확정된 기록입니다.';
  return new Uint8Array(await wb.xlsx.writeBuffer());
}




