import React, { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, HardHat, FileText, DatabaseBackup, PenLine, CalendarDays, ArrowDownUp } from 'lucide-react';
import { isDesktop } from '../utils/workspaceStorage';
import './userGuide.css';

type Tab = 'setup' | 'daily' | 'preview';
type Step = { action: string; instruction: string; example?: string };
type Topic = { id: string; name: string; icon: typeof Camera; tab: Tab; steps: Step[] };

function guideTopics(desktop: boolean): Topic[] {
  return [
    {id:'facility', name:'안전시설 사진 넣기',icon:Camera,tab:'daily',steps:[
      {action:'시설사진 날짜별 등록을 누르세요',instruction:'일일 관리에서 ‘금일 안전시설 사진’을 찾으세요. ‘시설사진 날짜별 등록’을 누르고 사진을 고르세요.',example:'안전난간을 설치하거나 개구부를 덮은 사진은 여기에 넣습니다.'},
      {action:'사진마다 작업일을 확인하세요',instruction:'촬영일을 먼저 읽고, 촬영일이 없으면 파일명에서 날짜를 찾습니다. 날짜를 고치려면 해당 사진의 ‘작업일’을 누르세요.',example:'날짜가 없거나 다른 달이면 칸이 비어 있습니다. 작업일을 입력하거나 ‘제외’를 누르세요. 같은 날이면 ‘빈 항목에 적용’을 쓸 수 있습니다.'},
      {action:'작업내용을 적고 등록하세요',instruction:'각 사진에 무엇을 했는지 적고 ‘등록’을 누르세요. 일일 관리에서 작업일을 고르면 그날 사진이 보입니다.',example:'4월 8일에는 ‘개구부 덮개 설치’, 4월 9일에는 ‘안전난간 보수’처럼 적으세요.'}
    ]},
    {id:'labor', name:'신호수·유도원 사진 넣기',icon:HardHat,tab:'daily',steps:[
      {action:'근무한 날을 먼저 입력하세요',instruction:'기본 설정에 근로자와 직종을 등록하세요. 일일 관리에서 근무한 날짜를 골라 실제 직종과 공수를 입력하세요.',example:'같은 근로자도 날짜별로 갱폼 유도, 지게차 유도 등 직종을 바꿀 수 있습니다.'},
      {action:'직종을 고르고 사진을 올리세요',instruction:'일일 관리에서 ‘신호수·유도원·감시자 사진 일괄 등록’을 찾으세요. 직종을 고르고 ‘사진 일괄 업로드’를 누르면 그 직종의 출역일에 사진을 배분합니다.'},
      {action:'빠진 날짜를 확인하세요',instruction:'기본 설정의 출역 현황에서 빠진 날짜 옆 ‘+사진’을 누르면 한 장을 보충할 수 있습니다. 출역을 수정했다면 일일 관리에서 ‘인건비 사진 출역일 매칭’을 누르세요.'}
    ]},
    {id:'sort', name:'사진 날짜·순서 바꾸기',icon:ArrowDownUp,tab:'setup',steps:[
      {action:'날짜를 바꿀 사진을 찾으세요',instruction:'기본 설정에서 해당 증빙 사진 목록을 펼치세요. 사진의 ‘촬영 일자’를 눌러 올바른 날짜를 입력하세요.'},
      {action:'원하는 순서를 고르세요',instruction:'안전시설 사진 목록이나 보고서에서 ‘사진 날짜 순서’를 누르세요. ‘오래된 날짜부터’ 또는 ‘최신 날짜부터’를 고르면 됩니다.',example:'같은 날 사진은 등록한 순서를 유지합니다. 선택한 순서는 PDF와 엑셀 증빙사진대장에도 반영됩니다.'}
    ]},
    {id:'report', name:'보고서 인쇄·엑셀 저장',icon:FileText,tab:'preview',steps:[
      {action:'출력할 항목을 체크하세요',instruction:'보고서에서 필요한 항목을 고르세요. 미리보기의 ‘다음 쪽’이나 페이지 목록으로 명세와 사진대지를 확인하세요.'},
      {action:'인쇄하거나 파일로 저장하세요',instruction:'종이가 필요하면 ‘인쇄’를, PDF 파일이 필요하면 ‘선택 항목 PDF 저장’을 누르세요.',example:'엑셀 파일은 상단에 ‘저장 완료’가 표시된 뒤 ‘Excel’을 누르세요. 갑지, 인건비, 재료비, 출역일보, 월별추이, 증빙사진대장이 함께 들어갑니다.'}
    ]},
    {id:'backup', name:'자료 백업하기',icon:DatabaseBackup,tab:'setup',steps:[
      {action:'저장 완료 표시를 확인하세요',instruction:'화면 위쪽에서 ‘저장 완료’를 확인하세요. ‘저장 실패’가 보이면 창을 열어 둔 채 ‘다시 저장’을 누르세요.'},
      {action:'백업 파일을 저장하세요',instruction:'상단의 ‘데이터 파일 저장 (백업)’을 누르세요. '+(desktop?'저장할 폴더를 고르면 사진이 포함된 .sdoc 파일이 만들어집니다.':'사진이 포함된 .sdoc 파일을 내려받습니다.')}
    ]},
    {id:'restore', name:'백업 파일 복구하기',icon:DatabaseBackup,tab:'setup',steps:[
      {action:'복구할 파일을 선택하세요',instruction:'상단의 ‘데이터 파일 불러오기 (복구)’를 누르세요. '+(desktop?'설치형 .sdoc 또는 기존 JSON 파일을 고르세요.':'설치형 .sdoc 또는 기존 JSON 파일을 고르세요.')},
      {action:'현장과 사용 연월을 확인하세요',instruction:'같은 현장·월이면 필요한 항목을 골라 덮어쓰거나 병합하세요. 다른 현장·월은 ‘현장·월 전체 교체’로 엽니다.',example:'전체 교체는 빈 항목까지 바꿉니다. 현재 작업 자료가 있으면 먼저 별도 백업을 저장한 뒤 복구하세요.'}
    ]},
    {id:'setup', name:'현장 정보·서명 넣기',icon:PenLine,tab:'setup',steps:[
      {action:'공사명과 사용 연월을 입력하세요',instruction:'기본 설정의 ‘공사 개요 및 결재 정보’에서 현장 정보와 결재자 이름을 입력하세요.'},
      {action:'서명을 넣고 미리 보세요',instruction:'현장대리인 또는 안전팀장 이름 옆 서명 버튼을 누르세요. 갑지 미리보기를 보며 크기, 진하기, 좌우·상하 위치를 조절하세요.'}
    ]},
    {id:'close', name:'월 마감·다음 달 시작',icon:CalendarDays,tab:'setup',steps:[
      {action:'집행액과 사진을 확인하세요',instruction:'잘못 분류한 근로자는 기본 설정의 근로자 카드에서 이동하세요. 사진의 전체 이동 버튼은 해당 구분의 사진 전부를 옮깁니다.'},
      {action:'이번 달을 마감하세요',instruction:'금액과 증빙을 확인한 뒤 ‘월 마감 확정’을 누르세요. 나중에 내용을 고칠 때는 ‘월 마감 해제’를 사용하세요.'},
      {action:'백업한 뒤 새 달을 여세요',instruction:'상단의 ‘새로운 달 작성’을 누르고 현재 월 자료를 백업하세요. 현장 정보와 근로자 명단을 유지하고 출역·재료비·사진을 비워 새 달을 시작합니다.'}
    ]},
    {id:'attendance', name:'근무일과 공수 입력',icon:CalendarDays,tab:'daily',steps:[
      {action:'일일 관리에서 근무일을 고르세요',instruction:'기본 설정에 근로자를 먼저 등록한 뒤, 일일 관리에서 작업한 날짜를 선택하세요.'},
      {action:'근로자별 직종과 공수를 확인하세요',instruction:'그날의 직종과 공수를 입력하세요. 입력을 마치면 화면 위의 ‘저장 완료’를 확인하세요.'}
    ]}
  ];
}
const tabNames = {setup:'기본 설정',daily:'일일 관리',preview:'보고서'};
export function UserGuide({onOpen}:{onOpen:(tab:Tab)=>void}) {
  const topics=guideTopics(isDesktop());
  const [selected,setSelected]=useState<number|null>(null);
  const [step,setStep]=useState(0);
  const [large,setLarge]=useState(()=>{try{return localStorage.getItem('safetydoc-guide-large')==='1'}catch{return false}});
  const heading=useRef<HTMLHeadingElement>(null);
  const buttons=useRef<(HTMLButtonElement|null)[]>([]);
  const previous=useRef<number|null>(null);
  useLayoutEffect(()=>{
    if(selected!==null) heading.current?.focus();
    else if(previous.current!==null) buttons.current[previous.current]?.focus();
    previous.current=selected;
  },[selected,step]);
  const topic=selected===null?null:topics[selected];
  const current=topic?.steps[step];
  function home(){setSelected(null);setStep(0)}
  function toggleLarge(){setLarge(!large);try{localStorage.setItem('safetydoc-guide-large',large?'0':'1')}catch{/* Session setting still applies. */}}
  function openTopic(id:string) {
    const index=topics.findIndex(item=>item.id===id);
    setSelected(index);
    setStep(0);
    requestAnimationFrame(()=>heading.current?.scrollIntoView({block:'center'}));
  }
  return <article className={'sd-guide'+(large?' sd-guide-large':'')} aria-label="세이프닥 사용자 가이드">
    <header className="sd-guide-head"><h2>사용자 가이드</h2><button type="button" aria-pressed={large} onClick={toggleLarge}>큰 글씨 {large?'켜짐':'꺼짐'}</button></header>
    <section className="sd-overview" aria-labelledby="sd-overview-title">
      <h3 id="sd-overview-title">한눈에 보는 현장 업무 순서</h3>
      <p>작업을 누르면 아래에서 한 단계씩 따라갈 수 있습니다.</p>
      <ol>
        {[
          ['현장 설정','공사명과 사용 연월을 확인합니다.','setup'],
          ['출역 입력','근무한 날의 직종과 공수를 적습니다.','attendance'],
          ['사진 등록','어떤 사진을 넣으시나요?',''],
          ['보고서 출력','항목을 고르고 PDF·인쇄·엑셀로 출력합니다.','report'],
          ['자료 백업','저장 완료를 확인하고 백업 파일을 받습니다.','backup']
        ].map(([label,description,id],i)=><li key={label}>
          {id ? <button className="sd-overview-row" onClick={()=>openTopic(id)}>
            <span className="sd-step-number">{i+1}</span><strong>{label}</strong>
            <span className="sd-step-text">{description}</span><ArrowRight aria-hidden="true"/>
          </button>:<div className="sd-overview-row sd-overview-photos">
            <span className="sd-step-number">{i+1}</span><strong>{label}</strong>
            <div className="sd-photo-choices">
              <button onClick={()=>openTopic('facility')}>시설 작업사진 <span>촬영일 기준</span></button>
              <button onClick={()=>openTopic('labor')}>신호수·유도원 사진 <span>출역일 기준</span></button>
            </div>
          </div>}
        </li>)}
      </ol>
    </section>
    <h3 className="sd-detail-title">단계별 사용자 가이드</h3>
    {topic && current ? <section className="sd-guide-reader">
      <button type="button" className="sd-guide-back" onClick={home}><ArrowLeft aria-hidden="true"/> 작업 목록</button>
      <p className="sd-guide-progress">{topic.name} · {topic.steps.length}단계 중 {step+1}단계</p>
      <h3 ref={heading} tabIndex={-1}>{current.action}</h3><p>{current.instruction}</p>
      {current.example && <aside>{current.example}</aside>}
      <div className="sd-guide-controls">{step>0&&<button onClick={()=>setStep(step-1)}>이전 단계</button>}
      {step+1<topic.steps.length?<button className="sd-guide-primary" onClick={()=>setStep(step+1)}>다음 단계 <ArrowRight aria-hidden="true"/></button>:<button className="sd-guide-primary" onClick={home}>안내 마치기</button>}</div>
      <button className="sd-guide-link" onClick={()=>onOpen(topic.tab)}>{tabNames[topic.tab]} 화면 열기 <ArrowRight aria-hidden="true"/></button>
    </section>:<section aria-label="작업 목록"><div className="sd-guide-menu">{topics.map(({name,icon:Icon},i)=><button key={name} ref={el=>{buttons.current[i]=el}} onClick={()=>{setStep(0);setSelected(i)}}><Icon aria-hidden="true"/><span>{name}</span><ArrowRight aria-hidden="true"/></button>)}</div></section>}
  </article>;
}

