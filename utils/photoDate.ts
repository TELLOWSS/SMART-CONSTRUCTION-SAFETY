import { parse } from 'exifr';

function calendarDate(y: string, m: string, d: string): string {
  const year = Number(y), month = Number(m), day = Number(d);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > new Date(year, month, 0).getDate()) return '';
  return [y, m.padStart(2,'0'), d.padStart(2,'0')].join('-');
}
export function filenameDate(name: string): string {
  const pattern = /(?:^|[^\d])((?:19|20)\d{2})(?:[-._년 ]+(\d{1,2})[-._월 ]+(\d{1,2})|(\d{2})(\d{2})(?:[0-2]\d[0-5]\d[0-5]\d)?)(?!\d)/g;
  for (const match of name.matchAll(pattern)) {
    const date = calendarDate(match[1], match[2] || match[4], match[3] || match[5]);
    if (date) return date;
  }
  return '';
}
export async function photoDate(file: File) {
  try {
    const tags = await parse(file,{pick:['DateTimeOriginal'],reviveValues:false});
    const match = /^(\d{4}):(\d{2}):(\d{2})(?:\s|$)/.exec(tags?.DateTimeOriginal || '');
    if (match) {
      const date = calendarDate(match[1], match[2], match[3]);
      if (date) return { date, source: '촬영정보' };
    }
  } catch { /* Files without readable EXIF can still have a dated filename. */ }
  const date = filenameDate(file.name);
  return {date, source: date ? '파일명' : '날짜 미확인'};
}

