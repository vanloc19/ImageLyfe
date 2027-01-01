import {apiFetch,getSessionUserId} from '@/utils/authSession';
import {remaining,retryDelay,uploadMime,type Part} from './policy';
import type {UploadJob,Uploaded} from './engine';

export class UploadError extends Error {
  status:number; after?:string|null;
  constructor(message:string,status:number,after?:string|null){super(message);this.status=status;this.after=after;}
}
export async function json<T>(job:UploadJob,path:string,body:unknown,signal:AbortSignal,method='POST'):Promise<T>{
  if(signal.aborted || job.ownerId!==getSessionUserId()) throw new UploadError('Tài khoản đã thay đổi.',401);
  const response=await apiFetch('/api/'+path,{method,signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data) throw new UploadError(data?.message||'Không thể hoàn tất tải lên.',response.ok?502:response.status,response.headers.get('Retry-After'));
  return data;
}
export async function retry<T>(fn:()=>Promise<T>,signal:AbortSignal,waiting:()=>void){
  for(let attempt=0;;){
    signal.throwIfAborted();
    if(!navigator.onLine){
      waiting();
      await new Promise<void>((resolve,reject)=>{
        const stop=()=>reject(signal.reason);
        signal.addEventListener('abort',stop,{once:true});
        window.addEventListener('online',()=>{signal.removeEventListener('abort',stop);resolve();},{once:true,signal});
      });
    }
    try{return await fn();}catch(e){
      signal.throwIfAborted();
      if(!navigator.onLine) continue;
      const delay=retryDelay(e instanceof UploadError?e.status:0,attempt++,e instanceof UploadError?e.after:null);
      if(delay===null) throw e;
      await new Promise<void>((resolve,reject)=>{
        const stop=()=>{clearTimeout(timer);reject(signal.reason);};
        const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},Math.min(delay,86400000));
        signal.addEventListener('abort',stop,{once:true});
      });
    }
  }
}
type Grant={assetId:string;url:string;headers?:Record<string,string>;fields?:Record<string,string>;parts?:Part[];ready?:boolean};
function send(url:string,file:Blob,signal:AbortSignal,progress:(bytes:number)=>void,headers?:Grant['headers'],fields?:Grant['fields']){
  signal.throwIfAborted();
  if(new URL(url).protocol!=='https:') throw new UploadError('Địa chỉ kho không hợp lệ.',400);
  return new Promise<string>((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open(fields?'POST':'PUT',url);
    xhr.timeout=300000;
    const abort=()=>xhr.abort();
    signal.addEventListener('abort',abort,{once:true});
    xhr.onloadend=()=>signal.removeEventListener('abort',abort);
    for(const [k,v] of Object.entries(headers||{})) xhr.setRequestHeader(k,v);
    xhr.upload.onprogress=e=>{
      if (e.lengthComputable && e.total) progress(Math.floor(file.size * e.loaded / e.total));
      else if (!fields) progress(Math.min(file.size,e.loaded));
    };
    xhr.onabort=()=>reject(signal.reason);
    xhr.onerror=xhr.ontimeout=()=>reject(new UploadError('Mất kết nối với kho.',0));
    xhr.onload=()=>{
      if(xhr.status>=200&&xhr.status<300) resolve(xhr.getResponseHeader('ETag')||'');
      else reject(new UploadError('Kho từ chối tệp tải lên.',[401,403,412].includes(xhr.status)?409:xhr.status,xhr.getResponseHeader('Retry-After')));
    };
    if(!fields) return xhr.send(file);
    const form=new FormData();
    for(const [k,v] of Object.entries(fields)) form.set(k,v);
    form.set('file',file,fields.fileName);
    xhr.send(form);
  });
}
export async function transfer(job:UploadJob,file:File,slot:number,signal:AbortSignal,report:(bytes:number)=>void,checkpoint:()=>Promise<void>):Promise<Uploaded>{
  const session=job.sessions[slot]??={parts:{}};
  const finish=async()=>{
    const result = await json<Uploaded & {ready?:boolean}>(job,'media/uploads/complete',{assetId:session.id},signal);
    if (!result.ready || !result.assetId || result.assetId !== session.id) throw new UploadError('Chưa xác minh được tệp tải lên.',502);
    return result;
  };
  report(session.sent ? file.size : 0);
  if(session.sent) {
    try { return await finish(); } catch (err) {
      if(!(err instanceof UploadError && err.status===409)) throw err;
      session.sent=false;
    }
  }
  const grant=await json<Grant>(job,'media/uploads/init',{request:job.id,slot,purpose:job.purpose,mime:uploadMime(file),size:file.size},signal);
  if (!grant.assetId) throw new UploadError('Không nhận được mã tệp tải lên.',502);
  session.id=grant.assetId;
  await checkpoint();
  if(grant.ready) return {assetId:grant.assetId};
  if(grant.parts){
    const pending=remaining(grant.parts,file.size);
    const transferred=new Map<number,number>();
    const base=file.size-pending.reduce((n,p)=>n+p.end-p.start,0);
    report(base);
    const lane=async()=>{
      for(let part=pending.shift();part;part=pending.shift()){
        const {n,start,end,url}=part;
        const progress=(value:number)=>{transferred.set(n,value);report(base+Array.from(transferred.values()).reduce((a,b)=>a+b,0));};
        session.parts[n]=await send(url!,file.slice(start,end),signal,progress);
        progress(end-start);await checkpoint();
      }
    };
    const results=await Promise.allSettled([lane(),lane()]);
    for(const result of results) if(result.status==='rejected') throw result.reason;
  }else{
    try{await send(grant.url,file,signal,report,grant.headers,grant.fields);}
    catch(e){
      // A lost provider response may leave a complete immutable object.
      if(e instanceof UploadError && (e.status===409||grant.fields)){
        try{return await finish();}catch{signal.throwIfAborted();}
      }
      throw e;
    }
  }
  session.sent=true;report(file.size);await checkpoint();
  try{return await finish();}catch(e){if(e instanceof UploadError&&e.status===409) session.sent=false;throw e;}
}
