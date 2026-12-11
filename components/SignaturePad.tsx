import React, { useRef } from 'react';

export function SignaturePad({onSave, onCancel}: {onSave: (url: string) => void; onCancel: () => void}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<number | null>(null);
  const [marked, setMarked] = React.useState(false);
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const node = e.currentTarget, rect = node.getBoundingClientRect();
    return [(e.clientX-rect.left)*node.width/rect.width,(e.clientY-rect.top)*node.height/rect.height] as const;
  };
  return <div className="sig-draw">
    <canvas width={1440} height={480} ref={canvas} aria-label="서명 그리기 영역"
      onPointerDown={e=>{
        if (pointer.current !== null || e.button !== 0) return;
        pointer.current=e.pointerId; e.currentTarget.setPointerCapture(e.pointerId);
        const ctx=e.currentTarget.getContext('2d')!, [x,y]=point(e);
        ctx.fillStyle='#111'; ctx.strokeStyle='#111'; ctx.lineWidth=7; ctx.lineJoin='round'; ctx.lineCap='round';
        ctx.beginPath();ctx.arc(x,y,3.5,0,Math.PI*2);ctx.fill();
        ctx.beginPath();ctx.moveTo(x,y);setMarked(true);
      }}
      onPointerMove={e=>{
        if (pointer.current !== e.pointerId) return;
        const ctx=e.currentTarget.getContext('2d')!;
        ctx.lineTo(...point(e));ctx.stroke();ctx.beginPath();ctx.moveTo(...point(e));
      }}
      onLostPointerCapture={()=>{pointer.current=null;}}
    />
    <div className="sig-actions"><button type="button" onClick={()=>{canvas.current!.getContext('2d')!.clearRect(0,0,1440,480);setMarked(false);}}>다시 그리기</button>
    <button type="button" onClick={onCancel}>그리기 취소</button><button type="button" disabled={!marked} onClick={()=>onSave(canvas.current!.toDataURL('image/png'))}>이 서명 사용</button></div>
  </div>;
}

