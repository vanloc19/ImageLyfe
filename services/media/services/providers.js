import {createHmac} from 'node:crypto';
import {S3Client, PutObjectCommand, GetObjectCommand, UploadPartCommand, CreateMultipartUploadCommand, CompleteMultipartUploadCommand, ListPartsCommand, AbortMultipartUploadCommand, DeleteObjectCommand} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {getPools, r2PublicUrl} from './mediaUpload.js';

export const partSize = 8 * 1024 ** 2;
export function rejectUpload(message, status=400) { throw Object.assign(new Error(message), {uploadStatus:status}); }
export function provider(a) {
  const p=getPools()[a.provider].find(p=>p.n===a.pool);
  if (!p) rejectUpload('Kho lưu trữ không khả dụng.',503);
  return p;
}
function s3(p) {
  return new S3Client({endpoint:p.endpoint,region:'auto',forcePathStyle:true,maxAttempts:1,
    requestChecksumCalculation:'WHEN_REQUIRED',credentials:{accessKeyId:p.accountId,secretAccessKey:p.secret}});
}
const object=a=>({Bucket:a.bucket,Key:a.key});
const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
function imageGrant(a,p) {
  const iat=Math.floor(Date.now()/1000);
  const fields={fileName:a.key,folder:'/uploads',useUniqueFileName:'false',overwriteFile:'false',isPrivateFile:String(a.private),checks:`"file.size" = ${a.size} AND "file.mime" = "${a.mime}"`};
  const content=encode({alg:'HS256',typ:'JWT',kid:p.publicKey})+'.'+encode({...fields,iat,exp:iat+600});
  const token=content+'.'+createHmac('sha256',p.privateKey).update(content).digest('base64url');
  return {url:'https://upload.imagekit.io/api/v2/files/upload',fields:{...fields,token}};
}
async function imageInfo(a,p) {
  const params=new URLSearchParams({path:'/uploads/',name:a.key,limit:'2'});
  const res=await fetch(`https://api.imagekit.io/v1/files?${params}`,{headers:{Authorization:'Basic '+Buffer.from(p.privateKey+':').toString('base64')},signal:AbortSignal.timeout(10000)});
  if(!res.ok) rejectUpload('Không xác minh được ảnh.',res.status===429?429:502);
  return (await res.json()).find(f=>f.filePath==='/uploads/'+a.key);
}
export async function startMultipart(a) {
  return (await s3(provider(a)).send(new CreateMultipartUploadCommand({...object(a),ContentType:a.mime}))).UploadId;
}
function validHeader(bytes,mime){
  if(mime==='application/octet-stream') return true; // tài liệu bất kỳ, luôn tải về dạng attachment
  const b=Buffer.from(bytes), tag=b.toString('ascii',0,12);
  if(mime.endsWith('/webm')) return b.readUInt32BE(0)===0x1a45dfa3;
  if(mime.endsWith('/mp4')) return tag.slice(4,8)==='ftyp';
  if(mime==='audio/ogg') return tag.startsWith('OggS');
  if(mime==='audio/wav') return tag.startsWith('RIFF') && tag.endsWith('WAVE');
  return (mime==='audio/mpeg' && tag.startsWith('ID3')) || (b[0]===255 && (b[1]&224)===224);
}
async function list(a,client){
  const result=await client.send(new ListPartsCommand({...object(a),UploadId:a.uploadId}));
  return (result.Parts||[]).filter(({PartNumber:n,Size})=> n>=1 && n<=a.parts && Size===Math.min(partSize,a.size-(n-1)*partSize));
}
export async function grant(a,renew){
  const p=provider(a);
  if(a.provider==='imagekit') return imageGrant(a,p);
  const client=s3(p), opts={expiresIn:600};
  if(!a.parts){
    const headers={'Content-Type':a.mime,'If-None-Match':'*'};
    const url=await getSignedUrl(client,new PutObjectCommand({...object(a),ContentType:a.mime,ContentLength:a.size,IfNoneMatch:'*'}),{...opts,signableHeaders:new Set(['content-type','if-none-match','content-length'])});
    return {url,headers};
  }
  const have=renew ? await list(a,client) : [];
  const parts=await Promise.all(Array.from({length:a.parts},async (_,i)=>{
    const n=i+1, part=have.find(x=>x.PartNumber===n);
    if(part) return {n,etag:part.ETag};
    const url=await getSignedUrl(client,new UploadPartCommand({...object(a),UploadId:a.uploadId,PartNumber:n,ContentLength:Math.min(partSize,a.size-i*partSize)}),opts);
    return {n,url};
  }));
  return {parts};
}
export async function verifyObject(a){
  const p=provider(a);
  if(a.provider==='imagekit') {
    const file=await imageInfo(a,p);
    if(!file) rejectUpload('Chưa tìm thấy ảnh vừa tải.',503);
    if(!file.fileId || file.fileType!=='image' || file.size!==a.size || (a.private&&!file.isPrivateFile)) rejectUpload('Thông tin ảnh không hợp lệ.');
    return {url:file.url,storageKey:`ik:${p.n}:${file.fileId}`};
  }
  const client=s3(p);
  if(a.parts){
    try {
      const parts=await list(a,client);
      if(parts.length!==a.parts) rejectUpload('Thiếu phần video, cần tải tiếp.',409);
      await client.send(new CompleteMultipartUploadCommand({...object(a),UploadId:a.uploadId,IfNoneMatch:'*',MultipartUpload:{Parts:parts.map(({ETag,PartNumber})=>({ETag,PartNumber}))}}));
    }catch(e){if(e.name!=='NoSuchUpload' && e.$metadata?.httpStatusCode!==412) throw e;}
  }
  const response=await client.send(new GetObjectCommand({...object(a),Range:'bytes=0-31'}));
  if(!response.ContentRange?.endsWith('/'+a.size) || response.ContentType!==a.mime || response.ContentLength>32){
    response.Body.destroy(); rejectUpload('Dung lượng hoặc loại tệp không đúng.');
  }
  if(!validHeader(await response.Body.transformToByteArray(),a.mime)) rejectUpload('Nội dung tệp không khớp định dạng.');
  return {url:r2PublicUrl(p,a.key),storageKey:`r2:${p.n}:${a.key}`};
}
export async function removeObject(a){
  const p=provider(a);
  if(a.provider==='imagekit'){
    const id=a.storageKey?.split(':')[2] || (await imageInfo(a,p))?.fileId;
    if(!id) return;
    const res=await fetch('https://api.imagekit.io/v1/files/'+encodeURIComponent(id),{method:'DELETE',headers:{Authorization:'Basic '+Buffer.from(p.privateKey+':').toString('base64')},signal:AbortSignal.timeout(10000)});
    if(!res.ok && res.status!==404) throw new Error('Không thể xóa ảnh.');
  }else{
    const client=s3(p);
    if(a.uploadId) await client.send(new AbortMultipartUploadCommand({...object(a),UploadId:a.uploadId})).catch(e=>{if(e.name!=='NoSuchUpload') throw e;});
    await client.send(new DeleteObjectCommand(object(a)));
  }
}
export function privateLink(a,name){
  const p=provider(a);
  if(a.provider==='r2') return getSignedUrl(s3(p),new GetObjectCommand({...object(a),...(a.mime==='application/octet-stream'?{ResponseContentDisposition:`attachment; filename*=UTF-8''${encodeURIComponent((name||'tep-dinh-kem').toWellFormed())}`}:{})}),{expiresIn:900});
  const expiry=Math.floor(Date.now()/1000)+900, path='/uploads/'+a.key;
  const signature=createHmac('sha1',p.privateKey).update(path+expiry).digest('hex');
  return `${p.endpoint}${path}?ik-t=${expiry}&ik-s=${signature}`;
}
