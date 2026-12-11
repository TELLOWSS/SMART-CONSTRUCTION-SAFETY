import React, { useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { layoutReport } from '../utils/reportLayout';

type PreviewScale = 'page' | 'width' | 'actual';

export function ReportBook({ site, month, children, onLayoutError }: React.PropsWithChildren<{ site: string; month: string; onLayoutError: (message: string) => void }>) {
  const source = useRef<HTMLDivElement>(null);
  const stack = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [titles, setTitles] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  const [scale, setScale] = useState<PreviewScale>('page');

  useLayoutEffect(() => {
    const input = source.current!;
    const output = stack.current!;
    let alive = true;
    function build() {
      if (!alive) return;
      try {
        layoutReport(input, output, site, month);
      } catch (cause) {
        output.dataset.error = cause instanceof Error ? cause.message : String(cause);
      }
      const message = output.dataset.error || '';
      setError(message);
      onLayoutError(message);
      const list = Array.from(output.children, sheet => sheet.getAttribute('aria-label') || '보고서');
      setTitles(list);
      setIndex(current => Math.max(0, Math.min(current, list.length - 1)));
    }
    build();
    const observer = new MutationObserver(build);
    observer.observe(input, {childList: true, subtree: true, characterData: true, attributes: true});
    document.fonts.ready.then(build);
    return () => { alive = false; observer.disconnect(); };
  }, [site, month, onLayoutError]);

  useLayoutEffect(() => {
    const container = stage.current!;
    const output = stack.current!;
    function fit() {
      const fullWidth = 210 * 96 / 25.4;
      const fullHeight = 296.8 * 96 / 25.4;
      const width = (container.clientWidth - 20) / fullWidth;
      const top = container.getBoundingClientRect().top + window.scrollY;
      const height = Math.max(120, window.innerHeight - top - 32) / fullHeight;
      const ratio = scale === 'actual' ? 1 : scale === 'width' ? Math.min(1, width) : Math.min(1, width, height);
      output.style.setProperty('--paper-scale', String(ratio));
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    window.addEventListener('resize', fit);
    return () => { observer.disconnect(); window.removeEventListener('resize', fit); };
  }, [scale, titles.length]);

  useLayoutEffect(() => {
    Array.from(stack.current!.children).forEach((paper, n) => paper.classList.toggle('active-sheet', n === index));
  }, [index, titles, error]);

  return <section className="book" aria-label="A4 보고서 미리보기">
    <div ref={source} className="layout-source" aria-hidden="true">{children}</div>
    <nav className="book-controls no-print" aria-label="미리보기 페이지 이동">
      <strong>인쇄 미리보기</strong>
      {!!titles.length && <>
        <button type="button" aria-label="이전 쪽" disabled={!index} onClick={() => setIndex(i => i - 1)}><ChevronLeft size={16}/>이전 쪽</button>
        <select aria-label="보고서 페이지" value={index} onChange={e => setIndex(Number(e.target.value))}>
          {titles.map((title, i) => <option key={i} value={i}>{i + 1} / {titles.length}　{title}</option>)}
        </select>
        <button type="button" aria-label="다음 쪽" disabled={index === titles.length - 1} onClick={() => setIndex(i => i + 1)}>다음 쪽<ChevronRight size={16}/></button>
        <select aria-label="미리보기 배율" value={scale} onChange={e => setScale(e.target.value as PreviewScale)}>
          <option value="page">한 쪽 맞춤</option><option value="width">너비 맞춤</option><option value="actual">실제 크기</option>
        </select>
      </>}
    </nav>
    {error && <p className="layout-error" role="alert">{error}</p>}
    {!titles.length && !error && <p className="book-empty">출력할 항목을 선택하세요.</p>}
    <div ref={stage} className="paper-stage"><div ref={stack} className="paper-stack"/></div>
  </section>;
}

