import {socketService} from '@/libs/SocketClient';
import {getSessionUserId} from '@/utils/authSession';
import {json,UploadError} from './transport';
import type {UploadJob,Uploaded} from './engine';
import type {GroupMessage} from '@/services/GroupService';
import {resolvePendingGroupMessage} from '@/store/groups';
import {store} from '@/store';
import {addMessage} from '@/store/messengerSlice';

export async function publishChat(job:UploadJob,assets:Uploaded[],signal:AbortSignal){
  const {data,id,ownerId}=job;
  signal.throwIfAborted();
  if(ownerId!==getSessionUserId())throw new UploadError('Đã đổi tài khoản.',401);
  const body={...data,assetId:assets[0].assetId,clientMessageId:id,fileName:job.files[0].name};
  if(job.purpose==='group'){
    const group=String(data.groupId);
    const result=await json<{message:GroupMessage}>(job,`messenger/groups/${encodeURIComponent(group)}/messages`,body,signal);
    if(ownerId===getSessionUserId())resolvePendingGroupMessage(group,id,result.message);
    return result;
  }
  const socket=socketService.getSocket();
  if(!socket.connected) throw new UploadError('Chưa kết nối tới tin nhắn.',503);
  const result=await socket.timeout(15000).emitWithAck('composer:send',{...body,tempId:id});
  if(!result.ok) throw new UploadError(result.error||'Không thể gửi tin nhắn.',result.status||502);
  if(ownerId===getSessionUserId())store.dispatch(addMessage({...result.message,id:result.message._id,tempId:id,clientKey:id,partnerId:String(data.receiverId),senderId:ownerId,receiverId:String(data.receiverId),isOwnMessage:true,pendingUpload:false}));
  return result;
}
