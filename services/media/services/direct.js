import {randomUUID} from 'node:crypto';
import {UploadAsset,MediaUsage,Message,GroupMessage,GroupConversation,Post,User,Story,ArchivedStorie,Highlight,StoryMusic} from '@imagelyfe/db';
import {limits,getPools,poolKey,refreshImagekitUsage} from './mediaUpload.js';
import {rejectUpload,partSize,startMultipart,grant,verifyObject,privateLink,removeObject} from './providers.js';

const day=86400000;
const formats={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm','audio/webm':'webm','audio/mp4':'m4a','audio/ogg':'ogg','audio/wav':'wav','audio/mpeg':'mp3','audio/aac':'aac','application/octet-stream':'bin'};
const purposes={post:['image','video'],story:['image','video','audio'],highlight:['image','video'],avatar:['image'],music:['audio'],message:['image','video','audio','application'],group:['image','video','audio','application']};
export const legacyUploads=()=>process.env.LEGACY_UPLOADS==='1';
export const canUploadMusic=id=>Boolean(id)&&String(process.env.MEDIA_ADMIN_IDS||'').split(',').map(x=>x.trim()).includes(String(id));
export function uploadPlan({purpose,mime,size,pool}){
  const type=typeof mime==='string' && mime.split('/')[0];
  if(pool!==undefined || !Object.hasOwn(formats,mime) || !Object.hasOwn(purposes,purpose) || !purposes[purpose].includes(type)) rejectUpload('Định dạng không được phép.');
  const chat=['message','group'].includes(purpose);
  const max=purpose==='avatar'?5:chat||type==='image'?10:type==='audio'?20:100;
  if(!Number.isSafeInteger(size)||size<1||size>max*1024**2) rejectUpload(`Tệp phải có dữ liệu và không vượt quá ${max} MiB.`,413);
  return {purpose,mime,type,size,private:chat,provider:type==='image'?'imagekit':'r2',parts:size>=2*partSize?Math.ceil(size/partSize):0};
}
const month=()=>new Date().toISOString().slice(0,7);
const transaction=fn=>UploadAsset.db.transaction(fn);
async function usage(p,session){
  const key=poolKey(p);
  await MediaUsage.updateOne({poolKey:key},{$setOnInsert:{month:month(),pendingBytes:0}},{upsert:true,session});
  await MediaUsage.updateOne({poolKey:key,month:{$ne:month()}},{$set:{month:month(),classA:0,classB:0,bandwidthBytes:0,apiFetchedAt:null}},{session});
  return MediaUsage.findOne({poolKey:key}).session(session).lean();
}
async function allocate(owner,request,slot,plan){
  const identity={owner,request,slot};
  const pools=getPools()[plan.provider];
  // Provider IO must stay outside the retriable Mongo transaction.
  const snapshots = new Map();
  if(plan.provider==='imagekit') {
    await Promise.all(pools.filter(p=>p.publicKey).map(async p=>{
      snapshots.set(p.n,await refreshImagekitUsage(p));
    }));
  }
  return transaction(async session=>{
    const prior=await UploadAsset.findOne(identity).session(session).lean();
    if(prior) return prior;
    let configured=false;
    for(const p of pools){
      const bucket=plan.private ? process.env[`R2_PRIVATE_BUCKET_${p.n}`] : p.bucket;
      if(plan.provider==='r2' && (!bucket || (plan.private && bucket===p.bucket))) continue;
      if(plan.provider==='imagekit' && !p.publicKey) continue;
      configured=true;
      const s=await usage(p,session), cap=limits(plan.provider);
      const ops=plan.provider==='imagekit'?0:plan.parts?plan.parts+3:1;
      const snapshot=snapshots.get(p.n);
      const used=Math.max(s.storageBytes||0,snapshot?.apiStorage||0);
      const bandwidth=Math.max(s.bandwidthBytes||0,snapshot?.apiBandwidth||0);
      if(used+(s.pendingBytes||0)+plan.size>cap.storage || bandwidth>=cap.bandwidth || s.classA+ops>cap.classA || s.classB>=cap.classB) continue;
      await MediaUsage.updateOne({_id:s._id},{$inc:{pendingBytes:plan.size,classA:ops}},{session});
      const key=randomUUID()+'.'+formats[plan.mime];
      const a={...identity,...plan,_id:randomUUID(),pool:p.n,bucket,key,state:'reserved',expires:new Date(Date.now()+day)};
      await UploadAsset.create([a],{session});
      return a;
    }
    rejectUpload(configured?'Đã hết hạn mức lưu trữ miễn phí.':'Chưa cấu hình kho phù hợp cho tệp này.',507);
  });
}
async function count(a,extra){
  if(a.provider!=='r2') return;
  const cap=limits('r2');
  await transaction(async session=>{
    const u=await usage({provider:a.provider,n:a.pool},session);
    if(u.classA+(extra.classA||0)>cap.classA || u.classB+(extra.classB||0)>cap.classB) rejectUpload('Hết hạn mức thao tác kho.',507);
    await MediaUsage.updateOne({_id:u._id},{$inc:extra},{session});
  });
}
export async function initUpload(owner,body){
  const {request,slot}=body,plan=uploadPlan(body);
  if(typeof request!=='string'||! /^[\w:-]{8,128}$/.test(request)||!Number.isInteger(slot)||slot<0||slot>23) rejectUpload('Phiên tải lên không hợp lệ.');
  if(plan.purpose==='music'&&!canUploadMusic(owner)) rejectUpload('Không có quyền tải nhạc.',403);
  let a=await UploadAsset.findOne({owner,request,slot}).lean();
  const renew=!!a;
  if(!a) a=await allocate(owner,request,slot,plan);
  if(a.size!==plan.size||a.mime!==plan.mime||a.purpose!==plan.purpose||a.expires<=new Date()||a.state==='cleaning'||a.state==='removed') rejectUpload('Phiên tải lên đã hết hạn hoặc tệp thay đổi.',410);
  if(a.state!=='reserved') return {assetId:a._id,ready:true};
  if(a.parts && !a.uploadId){
    const uploadId=await startMultipart(a);
    await UploadAsset.updateOne({_id:a._id,uploadId:null},{$set:{uploadId}});
    a=await UploadAsset.findById(a._id).lean();
  }
  // Renewals cost one ListParts (or one single PUT) plus only missing parts.
  if(renew) await count(a,{classA:1});
  try {
    const signed = await grant(a,renew);
    const missing = renew && signed.parts?.filter(part=>part.url).length;
    if(missing) await count(a,{classA:missing});
    return {assetId:a._id,...signed};
  }
  catch(e){if(e.name!=='NoSuchUpload') throw e;return completeUpload(owner,a._id);}
}
export async function completeUpload(owner,id){
  if(typeof id!=='string') rejectUpload('Thiếu mã tệp.');
  const a=await UploadAsset.findOne({_id:id,owner,expires:{$gt:new Date()},state:{$in:['reserved','verified','attached']}}).lean();
  if(!a) rejectUpload('Phiên tải lên không hợp lệ.',410);
  if(a.state==='reserved'){
    await count(a,{classB:1});
    const data=await verifyObject(a);
    await transaction(async session=>{
      const result=await UploadAsset.updateOne({_id:id,state:'reserved'},{$set:{...data,state:'verified'}},{session});
      if(result.modifiedCount) await MediaUsage.updateOne({poolKey:`${a.provider}:${a.pool}`},{$inc:{pendingBytes:-a.size,storageBytes:a.size}},{session});
    });
  }
  return {assetId:id,ready:true};
}
export async function claimAsset(owner,purpose,request,id){
  if(typeof id!=='string'||typeof request!=='string') rejectUpload('Thiếu mã tệp.');
  const a=await UploadAsset.findOne({_id:id,owner:String(owner),purpose,request,state:{$in:['verified','attached']},expires:{$gt:new Date()}}).lean();
  if(!a) rejectUpload('Tệp không thuộc phiên này hoặc chưa hoàn tất.',403);
  return {type:a.type==='application'?'file':a.type,secure_url:a.private?`/api/media/private/${id}`:a.url,provider:a.provider,publicId:a.storageKey,storageKey:a.storageKey};
}
export async function resolveAssets(owner,purpose,{assets,clientRequestId}){
  const max={post:10,highlight:12,story:2,music:1,avatar:1}[purpose];
  if(!max||!Array.isArray(assets)||!assets.length||assets.length>max||typeof clientRequestId!=='string'||!/^[-\w:]{8,128}$/.test(clientRequestId)) rejectUpload('Danh sách tệp không hợp lệ.');
  const ids=assets.flatMap(x=>[x?.assetId,...(x?.posterAssetId?[x.posterAssetId]:[])]);
  if(ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length) rejectUpload('Mã tệp không hợp lệ.');
  return Promise.all(assets.map(async ({assetId,posterAssetId},i)=>{
    const main=await claimAsset(owner,purpose,clientRequestId,assetId);
    if(purpose==='story' && (i===1)!==(main.type==='audio')) rejectUpload('Loại tệp tin không hợp lệ.');
    if(posterAssetId){
      const poster=await claimAsset(owner,purpose,clientRequestId,posterAssetId);
      if(main.type!=='video'||poster.type!=='image') rejectUpload('Ảnh bìa không hợp lệ.');
      Object.assign(main,{posterUrl:poster.secure_url,posterPublicId:poster.publicId,posterStorageKey:poster.storageKey});
    }
    return main;
  }));
}
export function acceptLegacy(req,res,next){
  if(req.is('multipart/form-data')&&!legacyUploads())return res.status(415).json({message:'Vui lòng tải tệp trực tiếp lên kho.'});
  next();
}
export async function attachAssets(owner,request,ids){
  if(!request) return;
  await UploadAsset.updateMany({owner:String(owner),request,state:'verified',...(ids?{_id:{$in:ids}}:{})},{$set:{state:'attached'}});
}
export async function readPrivate(owner,id){
  const a=await UploadAsset.findOne({_id:id,private:true,state:{$in:['verified','attached']}}).lean();
  if(!a) rejectUpload('Không tìm thấy tệp.',404);
  const filter={mediaStorageKey:a.storageKey,isRecalled:{$ne:true},deletedFor:{$ne:owner}};
  let name;
  if(a.purpose==='group'){
    const m=await GroupMessage.findOne(filter).select('conversationId fileName').lean();
    if(!m||!await GroupConversation.exists({_id:m.conversationId,members:owner})) rejectUpload('Không có quyền xem.',403);
    name=m.fileName;
  }else{
    const m=await Message.findOne({...filter,$or:[{senderId:owner},{receiverId:owner}]}).select('fileName').lean();
    if(!m) rejectUpload('Không có quyền xem.',403);
    name=m.fileName;
  }
  await count(a,{classB:1});
  return {url:await privateLink(a,name)};
}
async function referenced(a){
  const k=a.storageKey;
  if(!k) return false;
  const story={$or:[{mediaStorageKey:k},{posterStorageKey:k},{audioStorageKey:k}]};
  return await Post.exists({$or:[{storageKey:k},{posterStorageKey:k},{'media.storageKey':k},{'media.posterStorageKey':k}]}) || await Story.exists(story)||await ArchivedStorie.exists(story)||await User.exists({profilePictureStorageKey:k})||await Highlight.exists({$or:[{'items.storageKey':k},{'items.posterStorageKey':k},{'items.media':a.url}]})||await StoryMusic.exists({mediaStorageKey:k})||await Message.exists({mediaStorageKey:k})||await GroupMessage.exists({mediaStorageKey:k});
}
async function discard(a){
  await removeObject(a);
  await transaction(async session=>{
    const r=await UploadAsset.updateOne({_id:a._id,state:'cleaning'},{$set:{state:'removed',purgeAt:new Date(Date.now()+day)}},{session});
    if(r.modifiedCount) await MediaUsage.updateOne({poolKey:`${a.provider}:${a.pool}`},{$inc:{[a.storageKey?'storageBytes':'pendingBytes']:-a.size}},{session});
  });
}
export async function deleteUploaded(storageKey){
  if(!storageKey) return false;
  const a=await UploadAsset.findOne({storageKey}).lean();
  if(!a) return false;
  if(!['attached','verified'].includes(a.state) || await referenced(a)) return true;
  const result=await UploadAsset.updateOne({_id:a._id,state:a.state},{$set:{state:'cleaning'}});
  if(result.modifiedCount) await discard(a);
  return true;
}
export async function sweepUploads(){
  const expired=await UploadAsset.find({state:{$in:['reserved','verified','cleaning']},expires:{$lte:new Date(Date.now()-660000)}}).limit(40).lean();
  for(const a of expired){
    try{
      if(a.state!=='cleaning' && await referenced(a)){await attachAssets(a.owner,a.request,[a._id]);continue;}
      if((await UploadAsset.updateOne({_id:a._id,state:a.state},{$set:{state:'cleaning'}})).matchedCount) await discard(a);
    }catch{console.warn('Chưa dọn được tệp, sẽ thử lại.');}
  }
}
