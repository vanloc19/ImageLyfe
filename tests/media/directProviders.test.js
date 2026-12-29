import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {UploadAsset, MediaUsage} from '@imagelyfe/db';
import {initUpload, completeUpload, sweepUploads} from '@imagelyfe/media';
import {mediaMaskMiddleware} from '@imagelyfe/common';

const MiB=1024**2;
const {S3Client}=createRequire(import.meta.resolve('@imagelyfe/media'))('@aws-sdk/client-s3');
function fixture(t) {
  const usage = [9500000000, 0, 0].map((storageBytes,i)=>({
    _id:i+1,poolKey:`r2:${i+1}`,storageBytes,pendingBytes:0,classA:0,classB:0,bandwidthBytes:0,
  }));
  for(const {_id:n} of usage) {
    const suffix=n===1?'':'_'+n;
    for(const [k,v] of Object.entries({ACCESS_KEY_ID:'fixture',SECRET_ACCESS_KEY:'fixture',ENDPOINT:`https://pool${n}.invalid`,BUCKET:`bucket${n}`,PUBLIC_URL:`https://media${n}.invalid`})) process.env['R2_'+k+suffix]=v;
  }
  let asset;
  const query=value=>({session(){return this;},limit(){return this;},lean:async()=>structuredClone(value)});
  t.mock.method(UploadAsset.db,'transaction',fn=>fn({}));
  t.mock.method(UploadAsset,'findOne',()=>query(asset));
  t.mock.method(UploadAsset,'findById',()=>query(asset));
  t.mock.method(UploadAsset,'find',()=>query([asset]));
  t.mock.method(UploadAsset,'create',async ([a])=>{asset={...a};});
  t.mock.method(UploadAsset,'updateOne',async (q,u)=>{
    if(q.state && asset.state!==q.state) return {modifiedCount:0,matchedCount:0};
    Object.assign(asset,u.$set);return {modifiedCount:1,matchedCount:1};
  });
  t.mock.method(MediaUsage,'findOne',q=>query(usage.find(s=>s.poolKey===q.poolKey)));
  t.mock.method(MediaUsage,'updateOne',async(q,u)=>{
    const s=usage.find(x=>x.poolKey===q.poolKey||x._id===q._id);
    for(const [k,n] of Object.entries(u.$inc||{})) s[k]+=n;
  });
  const calls=[], parts=[];
  t.mock.method(S3Client.prototype,'send',async cmd=>{
    const op=cmd.constructor.name;
    calls.push(op);
    if(op==='CreateMultipartUploadCommand')return {UploadId:'test-upload'};
    if(op==='ListPartsCommand') return {Parts:parts};
    if(op==='GetObjectCommand')return {ContentRange:`bytes 0-31/${asset.size}`,ContentType:asset.mime,ContentLength:32,Body:{transformToByteArray:async()=>Buffer.from('0000ftypisom')}};
    return {};
  });
  return {usage,calls,parts,asset:()=>asset};
}
const body={request:'fixture-request',slot:0,purpose:'post',mime:'video/mp4',size:17*MiB};
test('rollover pins multipart, charges only missing grants on resume and settles once',async t=>{
  const {usage,parts,calls,asset}=fixture(t);
  const first=await initUpload('owner',body);
  assert.equal(asset().pool,2);
  assert.equal(usage[1].pendingBytes,body.size);
  assert.equal(usage[1].classA,6);
  assert.ok(first.parts.every(p=>new URL(p.url).hostname==='pool2.invalid'));
  usage[0].storageBytes=0;
  parts.push({PartNumber:1,ETag:'one',Size:8*MiB},{PartNumber:3,ETag:'three',Size:MiB});
  const again=await initUpload('owner',body);
  assert.equal(again.assetId,first.assetId);
  assert.deepEqual(again.parts.filter(p=>p.url).map(p=>p.n),[2]);
  assert.equal(usage[1].classA,8); // one list plus one replacement grant
  parts.push({PartNumber:2,ETag:'two',Size:8*MiB});parts.sort((a,b)=>a.PartNumber-b.PartNumber);
  await completeUpload('owner',first.assetId);
  await completeUpload('owner',first.assetId);
  assert.equal(usage[1].pendingBytes,0);
  assert.equal(usage[1].storageBytes,body.size);
  assert.equal(calls.filter(op=>op==='CompleteMultipartUploadCommand').length,1);
});
test('abandoned multipart aborts before returning the reservation',async t=>{
  const {usage,calls,asset}=fixture(t);
  await initUpload('owner',body);
  asset().expires=new Date(0);
  await sweepUploads();
  assert.deepEqual(calls.slice(-2),['AbortMultipartUploadCommand','DeleteObjectCommand']);
  assert.equal(usage[1].pendingBytes,0);
  assert.equal(asset().state,'removed');
});
test('ImageKit direct checks provider usage before reserving and signs a private grant',async t=>{
  const {usage,asset}=fixture(t);
  for(const n of [1,2]){
    usage[n-1].poolKey=`imagekit:${n}`;usage[n-1].storageBytes=0;
    process.env[`IMAGEKIT_PUBLIC_KEY_${n}`]=`fixture${n}`;
    process.env[`IMAGEKIT_PRIVATE_KEY_${n}`]=`fixture${n}`;
    process.env[`IMAGEKIT_URL_ENDPOINT_${n}`]=`https://images${n}.invalid`;
  }
  let reads=0;
  t.mock.method(globalThis,'fetch',async url=>{
    assert.match(url,/accounts\/usage/);
    return Response.json({mediaLibraryStorageBytes:++reads===1?2700000000:0,bandwidthBytes:0});
  });
  const res=await initUpload('owner',{...body,purpose:'message',mime:'image/jpeg',size:500});
  assert.equal(asset().pool,2);
  assert.equal(res.fields.isPrivateFile,'true');
  assert.equal(res.fields.overwriteFile,'false');
  assert.equal(res.fields.fileName,asset().key);
  assert.equal(usage[1].pendingBytes,500);
});
test('public response omits nested provider handles while preserving asset IDs',()=>{
  const res={json:value=>value};mediaMaskMiddleware({},res,()=>{});
  assert.deepEqual(res.json({media:[{publicId:'handle',audioStorageKey:'key',assetId:'id'}]}),{media:[{assetId:'id'}]});
});
