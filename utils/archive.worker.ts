import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';

const prefix = 'http://evidence.localhost/';
const groups = ['laborPhotos', 'safetyPhotos', 'photos'];
const allowed = new Set(['image/jpeg','image/png','image/webp','image/gif','image/bmp','image/avif']);
async function checksum(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
self.onmessage = async ({data: request}) => {
  try {
    const SQL = await initSqlJs({locateFile:()=>wasmUrl});
    const importing = request.file instanceof Blob;
    const db = new SQL.Database(importing ? new Uint8Array(await request.file.arrayBuffer()) : undefined);
    try {
      let data = request.workspace;
      if (importing) {
        db.run('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
        if (db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('manifest','images')")[0]?.values.length !== 2) throw Error('백업 구성 오류');
        const row = db.exec('SELECT version,data FROM manifest LIMIT 1')[0]?.values[0];
        if (row?.[0] !== 1 || typeof row[1] !== 'string') throw Error('지원되지 않는 백업 형식');
        data = JSON.parse(row[1]);
      } else {
        db.run('CREATE TABLE manifest(version INTEGER,data TEXT); CREATE TABLE images(id TEXT PRIMARY KEY,mime TEXT NOT NULL,bytes BLOB NOT NULL); BEGIN');
      }
      if (!data?.projectInfo || !Array.isArray(data.workers)) throw Error('현장 정보 누락');
      const count = groups.reduce((n,k)=>n+(data[k]?.length || 0),0);
      let done = 0;
      for (const group of groups) {
        for (const photo of data[group] || []) {
          if (importing) {
            if (!/^http:\/\/evidence\.localhost\/[0-9a-f]{64}$/.test(photo.fileUrl)) throw Error('사진 참조 오류');
            const id = photo.fileUrl.slice(prefix.length);
            const row = db.exec('SELECT mime,bytes FROM images WHERE id=?',[id])[0]?.values[0];
            if (!row || !allowed.has(String(row[0])) || !(row[1] instanceof Uint8Array)) throw Error('백업 사진 누락');
            const bytes = new Uint8Array(row[1]);
            if (await checksum(bytes) !== id) throw Error('백업 사진 손상');
            photo.fileUrl = await new Promise<string>((resolve,reject)=>{
              const reader = new FileReader();
              reader.onload=()=>resolve(String(reader.result));
              reader.onerror=()=>reject(reader.error);
              reader.readAsDataURL(new Blob([bytes],{type:String(row[0])}));
            });
          } else {
            if (!/^(blob:|data:image\/)/.test(photo.fileUrl)) throw Error('사진 주소 오류');
            const res = await fetch(photo.fileUrl);
            if (!res.ok) throw Error('사진 읽기 실패');
            const blob = await res.blob();
            if (!blob.size || !allowed.has(blob.type)) throw Error('사진 형식 오류');
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const id = await checksum(bytes);
            db.run('INSERT OR IGNORE INTO images VALUES(?,?,?)',[id,blob.type,bytes]);
            photo.fileUrl = prefix+id;
          }
          self.postMessage({progress:Math.round(++done/count*95)});
        }
      }
      if (importing) self.postMessage({result:{version:'1.3',data}});
      else {
        db.run('INSERT INTO manifest VALUES(1,?)',[JSON.stringify(data)]);
        db.run('COMMIT');
        self.postMessage({result:new Blob([new Uint8Array(db.export())],{type:'application/octet-stream'})});
      }
    } finally { db.close(); }
  } catch(error) { self.postMessage({error:String(error)}); }
};
