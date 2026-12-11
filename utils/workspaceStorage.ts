import type { PhotoEvidence } from '../types';
import { loadPhotoState } from './photoPersistence';

type Native = { core: { invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T> } };
const native = () => (window as Window & { __TAURI__?: Native }).__TAURI__;
export const isDesktop = () => Boolean(native()?.core?.invoke);
const DB = 'safetydoc-workspace-v2';
const STORE = 'workspace';
const KEY = 'active';
async function browserDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('저장소가 다른 창에서 사용 중입니다.'));
  });
}
async function readBrowser(): Promise<any> {
  const db = await browserDb();
  try {
    return await new Promise((resolve, reject) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      r.onsuccess = () => resolve(r.result ?? null);
      r.onerror = () => reject(r.error);
    });
  } finally { db.close(); }
}
async function writeBrowser(payload: object): Promise<void> {
  const db = await browserDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(payload, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('저장 중단'));
    });
  } finally { db.close(); }
}
export async function loadWorkspace(): Promise<any | null> {
  const payload = isDesktop() ? await native()!.core.invoke<string | null>('load_workspace') : await readBrowser();
  if (payload !== null) {
    const data = typeof payload === 'string' ? JSON.parse(payload) : payload;
    for (const group of ['laborPhotos','safetyPhotos']) {
      for (const photo of data[group] || []) {
        if (photo.fileUrl instanceof Blob) photo.fileUrl = URL.createObjectURL(photo.fileUrl);
      }
    }
    if (!data?.projectInfo || !Array.isArray(data.workers) || !Array.isArray(data.safetyWorkers)) throw new Error('저장 자료 형식 오류');
    return data;
  }
  if (isDesktop()) return null;
  const old = localStorage.getItem('safetydoc_draft_v1');
  const photos = await loadPhotoState();
  if (!old && !photos) return null;
  const data = old ? JSON.parse(old) : {};
  if (old && !data?.projectInfo) throw new Error('기존 저장 자료 형식 오류');
  return { ...data, laborPhotos: photos?.laborPhotos || [], safetyPhotos: photos?.safetyPhotos || [] };
}
export async function durablePhoto(photo: PhotoEvidence): Promise<PhotoEvidence> {
  if (photo.fileUrl?.startsWith('data:image/')) return photo;
  if (!photo.fileUrl?.startsWith('blob:')) throw new Error(`사진 ${photo.id} 저장 불가`);
  const res = await fetch(photo.fileUrl);
  if (!res.ok) throw new Error(`사진 ${photo.id} 읽기 실패`);
  const blob = await res.blob();
  const fileUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('사진 변환 실패'));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  if (!fileUrl.startsWith('data:image/')) throw new Error('사진 형식 오류');
  return { ...photo, fileUrl };
}
export const nativePhotoUrl = (url: unknown) => typeof url === 'string' && /^http:\/\/evidence\.localhost\/[0-9a-f]{64}$/.test(url);
export const stashPhoto = (data: string) => native()!.core.invoke<string>('stash_photo', { data });
const cached = new WeakMap<PhotoEvidence,{ source: string, reference: string }>();
async function preparePhotos(photos: PhotoEvidence[]) {
  const result: PhotoEvidence[] = [];
  for (const photo of photos) {
    if (!isDesktop()) { result.push(await durablePhoto(photo)); continue; }
    if (nativePhotoUrl(photo.fileUrl)) { result.push(photo); continue; }
    const hit = cached.get(photo);
    const reference = hit && hit.source === photo.fileUrl ? hit.reference : await stashPhoto((await durablePhoto(photo)).fileUrl);
    cached.set(photo,{source:photo.fileUrl,reference});
    result.push({...photo,fileUrl:reference});
  }
  return result;
}
export async function pickNativeBackup() {
  const raw = await native()!.core.invoke<string|null>('open_backup');
  return raw ? JSON.parse(raw) : null;
}
const storedBlobs = new WeakMap<PhotoEvidence,{url:string,blob:Blob}>();
async function browserPhotos(photos:PhotoEvidence[]) {
  const result = [];
  for (const photo of photos) {
    const url = photo.fileUrl;
    let hit = storedBlobs.get(photo);
    if (!hit || hit.url !== url) {
      if (!/^(blob:|data:image\/)/.test(url)) throw new Error('사진을 읽을 수 없습니다.');
      const response = await fetch(url);
      if (!response.ok) throw new Error('사진 읽기 실패');
      const blob = await response.blob();
      if (!blob.size || !blob.type.startsWith('image/')) throw new Error('사진 데이터 오류');
      hit={url,blob};
      storedBlobs.set(photo,hit);
    }
    result.push({...photo,fileUrl:hit.blob});
  }
  return result;
}
let queue: Promise<unknown> = Promise.resolve();
export function saveWorkspace(data: any): Promise<void> {
  const task = queue.catch(() => {}).then(async () => {
    if (!isDesktop()) {
      const laborPhotos = await browserPhotos(data.laborPhotos || []);
      const safetyPhotos = await browserPhotos(data.safetyPhotos || []);
      await writeBrowser({...data,laborPhotos,safetyPhotos});
      return;
    }
    const laborPhotos = await preparePhotos(data.laborPhotos || []);
    const safetyPhotos = await preparePhotos(data.safetyPhotos || []);
    const payload = JSON.stringify({ ...data, laborPhotos, safetyPhotos });
    await native()!.core.invoke('save_workspace', { payload });
  });
  queue = task;
  return task;
}
export async function saveNativeBackup(fileName: string): Promise<boolean> {
  return native()!.core.invoke<boolean>('export_backup', { fileName, date: new Date().toISOString() });
}

export async function saveNativeExcel(fileName: string, payload: string): Promise<boolean> { return native()!.core.invoke<boolean>('export_excel', {fileName,payload}); }

export function saveNativePdf(fileName: string): Promise<boolean> {
  return native()!.core.invoke<boolean>('export_report_pdf', { fileName });
}
