import {getSessionUserId, subscribeAuthSession, patchSessionUser} from '@/utils/authSession';
import {invalidateSWR} from '@/utils/fastCache';
import {compressImageIfNeeded} from '@/utils/compressMedia';
import {captureVideoPoster,optimizeVideoForUpload,type VideoOptimizeOptions} from '@/utils/videoOptimize';
import * as disk from './persistence';
import {byteProgress, previewSrcToFile, priority} from './policy';
import {transfer,json,retry,UploadError} from './transport';
import {create} from 'zustand';

export const legacy=process.env.NEXT_PUBLIC_LEGACY_UPLOADS==='1';
type Input={id:string;purpose:'post'|'story'|'avatar'|'highlight'|'music'|'message'|'group';files:File[];data:Record<string,unknown>;edits?:(VideoOptimizeOptions & {coverTime?:number;customCoverUrl?:string|null})[]};
export type Uploaded={assetId:string;posterAssetId?:string};
export type UploadJob=Input & {ownerId:string;created:number;prepared:File[];assets:Uploaded[];sessions:Record<number,{id?:string;parts:Record<number,string>;sent?:boolean}>;preview?:Blob;error?:string;status:string;percent?:number;encodingPercent?:number};
export const useUploads=create<{jobs:UploadJob[]}>(()=>({jobs:[]}));
const running=new Map<string,AbortController>();
const admitting = new Set<string>();
const waiting=new Map<string,{resolve:(value:unknown)=>void;reject:(reason:unknown)=>void}>();
let owner:string|null=null;
function show(job:UploadJob,status:string,percent?:number){
  job.status=status;
  if (job.purpose !== 'post' || percent != null) job.percent=percent;
  if(owner===job.ownerId) useUploads.setState(({jobs})=>({jobs:[...jobs.filter(j=>j.id!==job.id),{...job}].sort((a,b)=>b.created-a.created)}));
}
function hide(id:string){useUploads.setState(({jobs})=>({jobs:jobs.filter(j=>j.id!==id)}));}
const chat=(job:UploadJob)=>job.purpose==='message'||job.purpose==='group';
let encoding:Promise<void>=Promise.resolve();
async function prepare(job:UploadJob,i:number,signal:AbortSignal){
  const file=job.files[i],slot=i*2;
  if(job.prepared[slot])return;
  show(job,'preparing');
  if(!file.type.startsWith('video/')){
    job.prepared[slot]=await compressImageIfNeeded(file);
    if(!i && file.type.startsWith('image/')) job.preview=job.prepared[slot];
    return;
  }
  const options=job.edits?.[i]||{};
  const encode=encoding.then(async()=>{
    signal.throwIfAborted();
    const poster=options.customCoverUrl||(!chat(job)?await captureVideoPoster(file,options.coverTime??(options.trimStart||0)+0.5,720,options.cropArea):undefined);
    let cover = poster ? await previewSrcToFile(poster, 'poster') : undefined;
    if(!i && cover){job.preview=cover;show(job,'preparing');}
    const videos = job.files.filter(f => f.type.startsWith('video/'));
    const before = job.files.slice(0, i).filter(f => f.type.startsWith('video/')).length;
    const onProgress = (percent: number) => {
      if (job.purpose !== 'post' || signal.aborted) return;
      const overall = Math.floor((before * 100 + percent) / videos.length);
      if (overall <= (job.encodingPercent ?? -1)) return;
      job.encodingPercent = overall;
      show(job, 'encoding');
    };
    const optimized=await optimizeVideoForUpload(file, {
      ...options,
      skipPoster: !!cover || chat(job),
      onProgress,
    });
    if (optimized.optimized || job.encodingPercent != null) onProgress(100);
    if(!cover && optimized.posterDataUrl && !chat(job)) cover=await previewSrcToFile(optimized.posterDataUrl, 'poster');
    if(cover && !chat(job)){
      job.prepared[slot+1]=await compressImageIfNeeded(cover);
      if(!i) job.preview=job.prepared[slot+1];
    }
    job.prepared[slot]=optimized.file;
    if(job.purpose==='story') job.data.videoDuration=optimized.duration;
  });
  encoding=encode.catch(()=>{});await encode;
}
async function publish(job:UploadJob,signal:AbortSignal){
  const {purpose,data,id,assets}=job;
  if(chat(job)) return (await import('./chat')).publishChat(job,assets,signal);
  const paths={post:'posts/create',story:'story/createStory',highlight:'highlights',avatar:'user/uploadAvatar',music:'admin/upload'};
  const patch=purpose==='highlight'&&data.highlightId;
  const path=paths[purpose as keyof typeof paths]+(patch?'/'+encodeURIComponent(String(patch)):'');
  const result=await json<{post?:unknown;profilePicture?:string;story?:unknown}>(job,path,{...data,assets,clientRequestId:id},signal,patch?'PATCH':'POST');
  if(getSessionUserId()!==job.ownerId) throw new UploadError('Đã đổi tài khoản.',401);
  for(const key of ['profile:','profilePosts:','profileHighlights:','home:','reels:','stories:']) invalidateSWR(key);
  if(result.post) window.dispatchEvent(new CustomEvent('ig-post-created',{detail:result.post}));
  if(result.story) window.dispatchEvent(new CustomEvent('ig-story-created',{detail:result.story}));
  if(result.profilePicture) patchSessionUser({profilePicture:result.profilePicture});
  return result;
}
async function run(job:UploadJob,signal:AbortSignal){
  const checkpoint=async()=>{signal.throwIfAborted();await disk.save(job);};
  const offline=()=>show(job,'offline');
  for(let i=0;i<job.files.length;i++){
    if(!job.prepared[i*2]){await prepare(job,i,signal);await checkpoint();}
  }
  for(let i=0;i<job.files.length;i++){
    for(const slot of [2*i,2*i+1]){
      const file=job.prepared[slot];
      if(!file || (slot%2?job.assets[i]?.posterAssetId:job.assets[i]))continue;
      // The disk checkpoint may match the first sample while the UI is still queued.
      let lastPercent: number | undefined;
      const progress = (bytes: number) => {
        const percent = byteProgress(job.prepared, slot, bytes);
        if (job.status === 'uploading' && lastPercent === percent) return;
        lastPercent = percent;
        show(job, 'uploading', percent);
      };
      const result=await retry(()=>transfer(job,file,slot,signal,progress,checkpoint),signal,offline);
      if(slot%2)job.assets[i].posterAssetId=result.assetId;else job.assets[i]=result;
      await checkpoint();
    }
  }
  return retry(() => {
    show(job,'publishing');
    return publish(job,signal);
  },signal,offline);
}
async function execute(input:UploadJob,controller:AbortController){
  const {id,ownerId}=input;
  const task=async()=>{
    const job=await disk.load(input);
    controller.signal.throwIfAborted();
    if(!job){
      hide(id);
      // A different tab may have finished or cleared the job. Never fabricate an ACK.
      waiting.get(id)?.reject(new Error('Phiên tải đã kết thúc ở tab khác. Hãy kiểm tra lại nội dung.'));
      return;
    }
    if(job.error) {show(job,'failed');throw new Error(job.error);}
    try{
      if(Date.now()-job.created>=86400000) throw new Error('Phiên tải lên đã hết hạn.');
      const result=await run(job,controller.signal);
      await disk.remove(job);hide(id);waiting.get(id)?.resolve(result);
    }catch(error){
      if(!controller.signal.aborted){
        job.error=error instanceof Error?error.message:'Tải lên thất bại.';
        show(job,'failed');await disk.save(job);
      }
      throw error;
    }
  };
  try{
    if(navigator.locks) await navigator.locks.request(`upload:${ownerId}:${id}`,{signal:controller.signal},task);
    else await task();
  }catch(error){waiting.get(id)?.reject(error);}
  finally{waiting.delete(id);running.delete(id);pump();}
}
function pump(){
  if(!owner)return;
  const jobs=useUploads.getState().jobs.filter(j=>j.status==='queued'&&!running.has(j.id)&&j.ownerId===owner).sort((a,b)=>priority(b)-priority(a));
  for(const job of jobs){
    if(running.size>=2)return;
    const controller=new AbortController();running.set(job.id,controller);void execute(job,controller);
  }
}
export function enqueue(input:Input, background:true):Promise<{completion:Promise<unknown>}>;
export function enqueue(input:Input):Promise<unknown>;
export async function enqueue(input:Input, background=false):Promise<unknown>{
  const ownerId=getSessionUserId();
  if(!ownerId||ownerId!==owner)throw new Error('Vui lòng đăng nhập lại.');
  const job:UploadJob={...input,ownerId,created:Date.now(),prepared:[],assets:[],sessions:{},status:'queued'};
  if(job.files[0]?.type.startsWith('image/'))job.preview=job.files[0];
  const {id} = job;
  if (admitting.has(id) || running.has(id) || waiting.has(id)) throw new Error('Tệp đang được gửi.');
  admitting.add(id);
  try {
    const admit = async () => {
      const previous = await disk.load(job);
      if (owner !== ownerId) throw new Error('Đã đổi tài khoản.');
      if (input.purpose === 'post' && 'error' in input && !previous?.error) {
        hide(id);
        throw new Error('Bài viết đã được xử lý ở tab khác.');
      }
      const next = previous || job;
      next.status='queued';delete next.error;
      try{await disk.save(next);}catch{throw new Error('Không đủ bộ nhớ để lưu tệp tải lên.');}
      return next;
    };
    const next = navigator.locks && input.purpose === 'post' && 'error' in input
      ? await navigator.locks.request(`upload:${ownerId}:${id}`, admit)
      : await admit();
    if(owner!==ownerId){await disk.remove(next);throw new Error('Đã đổi tài khoản.');}
    const completion = new Promise((resolve,reject)=>{waiting.set(id,{resolve,reject});show(next,'queued');pump();});
    if (!background) return completion;
    // A slide may finish before the remaining slides have been saved.
    void completion.catch(() => undefined);
    return {completion};
  } finally {
    admitting.delete(id);
  }
}
type Feedback = {ownerId:string; purpose:'post'|'story'; status:'uploading'|'success'|'error'; error?:string; ids:string[]};
export const useFeedback = create<{items:Feedback[]}>(()=>({items:[]}));
export function backgroundUpload(purpose:Feedback['purpose'], pending:Promise<unknown>[], after?:()=>void, ids:string[] = [], acknowledgePost = false) {
  const ownerId = owner;
  if (!ownerId || !pending.length) return;
  const item:Feedback = {ownerId, purpose, status:purpose === 'post' ? 'success' : 'uploading', ids};
  if (purpose === 'story' || acknowledgePost) {
    useFeedback.setState(({items}) => ({items: [...items, item]}));
  } else {
    // Retrying from either the tile or the dialog clears just that failed post.
    useFeedback.setState(({items}) => ({items: items.filter(x =>
      !(x.ownerId === ownerId && x.purpose === 'post' && x.ids.includes(ids[0]) && x.status === 'error')
    )}));
  }
  void Promise.allSettled(pending).then(results=>{
    if (owner !== ownerId || getSessionUserId()!==ownerId) return;
    const failure = results.find(r=>r.status==='rejected');
    const done:Feedback = {...item,status:failure?'error':'success',error:failure?.reason?.message};
    // The post check acknowledges queue admission, not publication.
    if (purpose === 'post' && failure) {
      useFeedback.setState(({items}) => ({items: items.includes(item)
        ? items.map(x => x === item ? done : x) : [...items, done]}));
    } else if (purpose === 'story') {
      useFeedback.setState(({items}) => ({items: items.map(x => x === item ? done : x)}));
    }
    if (results.some(r=>r.status==='fulfilled')) after?.();
  });
}
export async function discardFailedPost(job: UploadJob) {
  const {ownerId, id} = job;
  const discard = async () => {
    if (ownerId !== owner || getSessionUserId() !== ownerId || job.purpose !== 'post' || !job.error) return;
    const saved = await disk.load(job);
    if (saved && (saved.purpose !== 'post' || !saved.error || saved.created !== job.created)) {
      throw new Error('Bài viết đang được xử lý ở tab khác.');
    }
    if (saved) await disk.remove(saved);
    if (owner === ownerId) hide(id);
  };
  if (navigator.locks) await navigator.locks.request(`upload:${ownerId}:${id}`, discard);
  else await discard();
}

export async function clearUploads(){
  useFeedback.setState({items:[]});
  const old=owner;owner=null;
  for(const controller of running.values())controller.abort();
  for(const listener of waiting.values()) listener.reject(new Error('Đã đổi tài khoản.'));
  waiting.clear();useUploads.setState({jobs:[]});
  if(old) await disk.purge(old);
}
export function mountUploads(){
  const sync=async()=>{
    const id=getSessionUserId();if(owner===id)return;
    if(owner) await clearUploads();
    if(!id||getSessionUserId()!==id)return;
    owner=id;
    const jobs=await disk.restore(id).catch(()=>[]);
    if(owner!==id)return;
    for(const job of jobs) {
      if(admitting.has(job.id) || running.has(job.id) || waiting.has(job.id)) continue;
      show(job,job.error?'failed':'queued');
      if(job.purpose!=='story' && job.purpose!=='post') continue;
      const pending = job.error ? Promise.reject(new Error(job.error)) :
        new Promise<unknown>((resolve,reject)=>waiting.set(job.id,{resolve,reject}));
      backgroundUpload(job.purpose,[pending],undefined,[job.id]);
    }
    pump();
  };
  void sync();return subscribeAuthSession(()=>void sync());
}
export const uploadMusic=(file:File,data:{singer:string;nameMusic:string;image:string;duration?:number})=>enqueue({id:crypto.randomUUID(),purpose:'music',files:[file],data});
