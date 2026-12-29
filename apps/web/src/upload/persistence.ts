import type {UploadJob} from './engine';
let connection:Promise<IDBDatabase>|undefined;
function db(){
  return connection??=new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('media-uploads',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('jobs',{keyPath:['ownerId','id']});
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  });
}
async function transact<T>(work:(store:IDBObjectStore)=>IDBRequest<T>){
  const database=await db();
  return new Promise<T>((resolve,reject)=>{
    const tx=database.transaction('jobs','readwrite');
    const request=work(tx.objectStore('jobs'));
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=()=>reject(tx.error);
  });
}
export const save=(job:UploadJob)=>transact(s=>s.put(job));
export const remove=(job:UploadJob)=>transact(s=>s.delete([job.ownerId,job.id]));
export const load=(job:UploadJob):Promise<UploadJob|undefined>=>transact(s=>s.get([job.ownerId,job.id]));
export const purge=(owner:string)=>transact(s=>s.delete(IDBKeyRange.bound([owner,''],[owner,'\uffff'])));
export async function restore(owner:string){
  const jobs:UploadJob[]=await transact(s=>s.getAll(IDBKeyRange.bound([owner,''],[owner,'\uffff'])));
  const active=[];
  for(const job of jobs){
    if(job.created+86400000<=Date.now()) await remove(job);
    else active.push(job);
  }
  return active;
}
