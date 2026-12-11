export function processArchive<T>(request: {workspace: object} | {file: File}, onProgress?: (progress:number)=>void): Promise<T> {
  return new Promise((resolve,reject)=>{
    const worker = new Worker(new URL('./archive.worker.ts',import.meta.url),{type:'module'});
    worker.onmessage = ({data})=>{
      if (typeof data.progress==='number') { onProgress?.(data.progress);return; }
      worker.terminate();
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = event=>{worker.terminate();reject(new Error(event.message || '백업 처리 실패'));};
    worker.postMessage(request);
  });
}

