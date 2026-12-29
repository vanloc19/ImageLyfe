// ExpectedSource: shared-upload spec: verified chat assets, retries across reconnects
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Message,GroupMessage,User,GroupConversation,UploadAsset} from '@imagelyfe/db';
import {validateComposer,handleMessages,sendGroupMessage} from '@imagelyfe/chat';
import jwt from 'jsonwebtoken';
import {readFileSync} from 'node:fs';
test('recall drops direct media references before asking storage to release them',()=>{
  for(const [file,handler,write] of [['group','recallGroupMessage','await Message.updateOne('],['messenger','recallDirectMessage','await msg.save()']]){
    const body=readFileSync(`services/chat/controllers/${file}.controller.js`,'utf8').split(`export const ${handler} =`)[1].split('export const ')[0];
    assert.ok(body.includes(write) && body.indexOf('await deleteUploaded(')>body.indexOf(write),file);
    assert.ok(/mediaStorageKey\s*[:=]\s*null/.test(body),file);
  }
});

for (const type of ['image','video','audio']) test(`${type}: reconnect and lost group ACK reuse private media and the original message`,async t=>{
  const me={_id:'1'.repeat(24),username:'fixture'}, receiverId='2'.repeat(24), groupId='3'.repeat(24);
  const query=value=>({select(){return this;},populate(){return this;},lean:async()=>value,then(resolve,reject){return Promise.resolve(value).then(resolve,reject);}});
  t.mock.method(User,'findById',key=>query({...me,_id:key}));
  t.mock.method(GroupConversation,'findById',()=>query({_id:groupId,members:[me]}));
  t.mock.method(GroupConversation,'updateOne',async()=>({modifiedCount:1}));
  t.mock.method(UploadAsset,'findOne',q=>query(q.owner===me._id && q.request===`${q.purpose}_${type}` ? {type,private:true,storageKey:'fixture',url:'https://unused.invalid'}:null));
  t.mock.method(UploadAsset,'updateMany',async()=>({modifiedCount:1}));
  for(const model of [Message,GroupMessage]){
    let saved;
    t.mock.method(model,'create',async row=>(saved={...row,_id:'4'.repeat(24),createdAt:new Date()}));
    t.mock.method(model,'findOne',q=>query(saved && saved.clientMessageId===q.clientMessageId ? {...saved,sender:me}:null));
    if(model===GroupMessage)t.mock.method(model,'findById',()=>query({...saved,sender:me}));
  }
  const key=process.env.JWT_SECRET;
  process.env.JWT_SECRET='synthetic-only';
  t.after(()=>{if(key===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=key;});
  for(let i=0;i<2;i++){
    const handlers={},socket={data:{},handshake:{auth:{token:jwt.sign({id:me._id},process.env.JWT_SECRET)}},on:(k,v)=>{handlers[k]=v;},to:()=>({emit(){}}),emit(){}};
    handleMessages(socket,{},new Map());
    const tempId=`message_${type}`;
    let ack;
    await handlers['composer:send']({receiverId,tempId,clientMessageId:tempId,assetId:'dm'},a=>{ack=a;});
    assert.ok(ack.ok,ack.error);
    assert.equal(ack.message.mediaUrl,'/api/media/private/dm');
    assert.equal(ack.message.mediaType,type);
    const res={status(code){this.code=code;return this;},json(body){this.body=body;}};
    await sendGroupMessage({user:me,params:{groupId},body:{assetId:'group',clientMessageId:`group_${type}`}},res);
    assert.equal(res.body.message.mediaUrl,'/api/media/private/group');
    assert.equal(res.body.message.mediaType,type);
    assert.equal(res.body.message.clientKey,`group_${type}`);
  }
  assert.equal(Message.create.mock.callCount(),1);
  assert.equal(GroupMessage.create.mock.callCount(),1);
});
test('unique sender request key survives reconnects for both conversations',()=>{
 for(const model of [Message,GroupMessage]) assert.ok(model.schema.indexes().some(([k,o])=>k.clientMessageId&&o.unique&&o.partialFilterExpression));
});
test('accept asset-only attachment but never mixed transport',()=>{
 const payload={tempId:'composer_12345678',clientMessageId:'composer_12345678',receiverId:'1'.repeat(24),assetId:'abc'};
 assert.equal(validateComposer(payload).assetId,'abc');
 assert.throws(()=>validateComposer({...payload,media:'data:audio/ogg;base64,T2dnUw==',mediaType:'audio'}));
});
