import React, { useState } from 'react';
import { ProjectInfo, Worker, PhotoEvidence, SafetyItem } from '../types';
import { Wand2, X } from 'lucide-react';
import { laborTotal } from '../utils/monthlyAccounting';
interface Props { projectInfo: ProjectInfo; workers: Worker[]; safetyItems: SafetyItem[]; photos: PhotoEvidence[]; }
export const GeminiAssistant: React.FC<Props> = ({projectInfo, workers, safetyItems, photos}) => {
  const [open, setOpen] = useState(false);
  const labor = laborTotal(workers);
  const materials = safetyItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const key = `${projectInfo.year}-${String(projectInfo.month).padStart(2,'0')}`;
  const photoCount = photos.filter(p => p.date?.startsWith(key+'-')).length;
  const won = (n:number) => n.toLocaleString('ko-KR')+'원';
  const report = `[산업안전보건관리비 집행 보고서 초안]\n귀속월: ${key}\n인건비(유도원·감시자 및 안전시설): ${won(labor)}\n재료비: ${won(materials)}\n집행액: ${won(labor+materials)}\n당월 증빙사진: ${photoCount}장\n\n등록 자료의 합계를 기반으로 작성했습니다. 법령상 인정 여부와 증빙의 적정성은 담당자가 별도로 확인해야 합니다.`;
  const prompt = `다음 비식별 집계 자료만 사용하여 산업안전보건관리비 보고서 초안을 작성하세요. 금액을 변경하거나 사실을 추가하지 마세요. 법적 적합성은 담당자 확인 사항으로 표시하세요.\n\n${report}`;
  return <><button onClick={()=>setOpen(true)} className="flex items-center gap-2 bg-indigo-600 text-white px-3 py-2 rounded-lg font-bold text-sm no-print"><Wand2 className="w-4 h-4"/>보고서 초안</button>{open && <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 no-print"><div className="bg-white rounded-2xl w-full max-w-2xl p-5 shadow-xl"><div className="flex justify-between items-center"><h2 className="font-bold text-lg">오프라인 보고서 초안</h2><button onClick={()=>setOpen(false)} aria-label="닫기"><X/></button></div><p className="text-sm text-slate-500 my-2">API 호출 없이 생성합니다. 외부 AI가 필요한 경우 아래 비식별 지시문을 직접 복사하세요.</p><textarea readOnly value={report} className="w-full h-48 p-3 border rounded-lg text-sm" onFocus={e=>e.target.select()}/><label className="block text-sm font-bold mt-3">ChatGPT / Gemini용 지시문 (선택)</label><textarea readOnly value={prompt} className="w-full h-40 p-3 border rounded-lg text-sm" onFocus={e=>e.target.select()}/></div></div>}</>;
};
