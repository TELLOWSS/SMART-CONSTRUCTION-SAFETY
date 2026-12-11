// All measurements are taken at the final paper width. Only read-only report elements are cloned.
function element(tag: string, className: string, text?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function copy(node: Element) { return node.cloneNode(true) as HTMLElement; }

interface Sheet { paper: HTMLElement; body: HTMLElement; title: string; number: HTMLElement; }
interface Unit { content: HTMLElement; table?: HTMLElement; heading?: HTMLElement; }

function units(section: HTMLElement): Unit[] {
  const result: Unit[] = [];
  let heading: HTMLElement | undefined;
  section.querySelectorAll<HTMLElement>('[data-flow]').forEach(node => {
    if (node.dataset.flow === 'heading') { heading = node; return; }
    if (node.dataset.flow === 'table') {
      Array.from(node.children).slice(Number(node.dataset.headCount)).forEach(row => {
        result.push({ content: row as HTMLElement, table: node, heading });
        heading = undefined;
      });
    } else {
      result.push({ content: node, heading });
      heading = undefined;
    }
  });
  return result;
}

function fragment(unit: Unit, previous?: Unit) {
  const div = element('div', 'flow-unit');
  if (unit.heading) div.append(copy(unit.heading));
  if (!unit.table) {
    div.append(copy(unit.content));
    return div;
  }
  const slice = unit.table.cloneNode(false) as HTMLElement;
  slice.classList.add('flow-table');
  if (previous?.table !== unit.table) {
    const headers = Array.from(unit.table.children).slice(0,Number(unit.table.dataset.headCount));
    slice.append(...headers.map(copy));
  } else {
    slice.classList.add('continued-row');
  }
  slice.append(copy(unit.content));
  div.append(slice);
  return div;
}

// Find an even load for the minimum page count, including the cost of repeated column headings.
function packHeights(first: number[], next: number[], capacity: number) {
  function pack(limit: number) {
    const pages: number[][] = [];
    let used = 0;
    for (let i = 0; i < first.length; i++) {
      if (!pages.length || used + next[i] > limit) {
        pages.push([i]); used = first[i];
      } else {
        pages[pages.length - 1].push(i); used += next[i];
      }
    }
    return pages;
  }
  let high = capacity, low = 0;
  const count = pack(high).length;
  for (let i = 0; i < 10; i++) {
    const mid = (low + high) / 2;
    if (pack(mid).length <= count && first.every(h => h <= mid)) high = mid;
    else low = mid;
  }
  return pack(high);
}

export function layoutReport(source: HTMLElement, stack: HTMLElement, site: string, month: string) {
  delete stack.dataset.error;
  stack.replaceChildren();
  stack.classList.add('building');
  const pages: Sheet[] = [];
  const createSheet = (title: string, kind: string) => {
    const paper = element('article','a4-paper ' + kind);
    paper.setAttribute('aria-label',title);
    const header = element('header','folio-head');
    header.append(element('strong','',title), element('span','',month));
    const body = element('div','folio-body');
    const footer = element('footer','folio-foot');
    const number = element('b','');
    footer.append(element('span','',site || '현장 미지정'),number);
    paper.append(header,body,footer);
    stack.append(paper);
    const sheet = { paper, body, title, number };
    pages.push(sheet);return sheet;
  };
  const fits = (sheet: Sheet) => sheet.body.scrollHeight <= sheet.body.clientHeight + 1;
  const discard = (sheet: Sheet) => {sheet.paper.remove();pages.pop();};
  function appendTextPages(title: string, text: string) {
    const characters = Array.from(text);
    let start = 0;
    while (start < characters.length) {
      const sheet = createSheet(title, 'caption-page');
      const paragraph = element('p', 'caption-continuation');
      sheet.body.append(paragraph);
      let low = 1, high = characters.length - start;
      while (low < high) {
        const length = Math.ceil((low + high) / 2);
        paragraph.textContent = characters.slice(start, start + length).join('');
        if (fits(sheet)) low = length;
        else high = length - 1;
      }
      paragraph.textContent = characters.slice(start, start + low).join('');
      start += low;
    }
  }
  let cover: Sheet | undefined;
  try {
    for (const section of Array.from(source.children) as HTMLElement[]) {
      const title = section.dataset.title || '';
      if (section.dataset.section === 'cover') {
        cover = createSheet(title,'cover');
        const content = section.querySelector('.print-safe-inner .print-safe-inner')!;
        for (const block of Array.from(content.children).map(copy)) {
          cover.body.append(block);
          if (!fits(cover) && cover.body.children.length > 1) {
            block.remove();
            cover = createSheet(title + ' · 계속', 'cover');
            cover.body.append(block);
          }
        }
        continue;
      }
      if (section.dataset.section === 'photos') {
        cover = undefined;
        const cards = Array.from(section.children);
        const total = Math.ceil(cards.length / 4);
        let start = 0;
        const place = (group: Element[]) => {
          const sheet = createSheet(title,'evidence');
          const grid = element('div','photo-grid photos-' + group.length);
          grid.append(...group.map(copy));sheet.body.append(grid);
          // Captions get their natural height. Move photos to a new page when text takes up the image area.
          const frames = Array.from(grid.querySelectorAll<HTMLElement>('.photo-frame'));
          if (group.length > 1 && (!fits(sheet) || frames.some(frame => frame.clientHeight < 140))) {
            discard(sheet);
            const middle = Math.ceil(group.length/2);
            place(group.slice(0,middle));place(group.slice(middle));
          } else if (group.length === 1 && (!fits(sheet) || frames[0].clientHeight < 140)) {
            // A single very long caption can span pages; retain its complete text at reading size.
            const caption = grid.querySelector('figcaption')!;
            const text = caption.innerText;
            const label = caption.querySelector('strong')!.textContent || '';
            caption.replaceChildren(element('strong', '', label.split('　')[0] + '　사진 설명은 다음 쪽 참조'));
            appendTextPages(title + ' · 사진 설명', text);
          }
        };
        for(let n=0;n<total;n++) {
          const size=Math.ceil((cards.length-start)/(total-n));
          place(cards.slice(start,start+size));start+=size;
        }
        continue;
      }
      const rows = units(section);
      if (!rows.length) continue;
      // Very short attachments use free space above the signature on their own cover.
      if (cover && rows.length <= 5) {
        const extra = element('div','inline-detail');
        rows.forEach((r,i)=>extra.append(fragment(r,rows[i-1])));
        cover.body.insertBefore(extra,cover.body.lastElementChild);
        if (fits(cover)) {cover=undefined;continue;}
        extra.remove();
      }
      cover=undefined;
      const probe = createSheet(title,'detail');
      const measure = (row: Unit, previous?: Unit) => {
        const node = fragment(row,previous);probe.body.append(node);
        const height=node.getBoundingClientRect().height;
        node.remove();return height;
      };
      const cap = probe.body.clientHeight - 3;
      const notes: {title: string; text: string}[] = [];
      // Keep exceptionally long free-text cells readable without losing the rest of their row.
      const first = rows.map(row => {
        let height = measure(row);
        if (height <= cap) return height;
        row.content = copy(row.content);
        const leaves = Array.from(row.content.querySelectorAll<HTMLElement>('*'))
          .filter(cell => !cell.children.length && (cell.textContent?.length || 0) > 40)
          .sort((a,b) => b.textContent!.length - a.textContent!.length);
        for (const cell of leaves) {
          const noteTitle = title + ' · 보충 ' + (notes.length + 1);
          notes.push({title: noteTitle, text: cell.textContent!});
          cell.textContent = '보충 ' + notes.length + ' 참조';
          height = measure(row);
          if (height <= cap) break;
        }
        return height;
      });
      const next = rows.map((row,i) => row.table && row.table === rows[i-1]?.table ? measure(row,rows[i-1]) : first[i]);
      discard(probe);
      for (const indexes of packHeights(first,next,cap)) {
        const sheet=createSheet(title,'detail');
        indexes.forEach((i,j)=>sheet.body.append(fragment(rows[i],j ? rows[i-1] : undefined)));
        const spare=sheet.body.clientHeight - Array.from(sheet.body.children).reduce((sum,n)=>sum+n.getBoundingClientRect().height,0);
        // Add breathing room between sections, keeping consecutive rows contiguous.
        const groups=Array.from(sheet.body.children).filter(n=>!n.querySelector('.continued-row'));
        if (groups.length>1) {
          const gap=Math.min(18,Math.max(0,Math.floor((spare-3)/(groups.length-1))));
          groups.slice(1).forEach(n=>(n as HTMLElement).style.paddingTop=gap+'px');
        }
      }
      notes.forEach(note => appendTextPages(note.title, note.text));
    }
    pages.forEach((sheet,i)=>{
      sheet.number.textContent=(i+1)+' / '+pages.length;
      if (!fits(sheet) || sheet.body.scrollWidth>sheet.body.clientWidth+1)
        stack.dataset.error ||= (i+1)+'쪽 '+sheet.title+'의 내용이 용지 범위를 넘습니다. 해당 쪽을 확인하세요.';
    });

  } finally { stack.classList.remove('building'); }
}

