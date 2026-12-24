"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { setInCall } from '@/store/messengerSlice';
import { useAppDispatch } from '@/store/hooks';
import { useUser } from '@/hooks/useUser';
import CallModal from '@/components/call/CallModal';
import GroupCall from '@/components/call/group/GroupCallModal';

export default function CallModalPage() {
  const { user } = useUser();
  const params = useSearchParams();
  const groupId = params.get('groupId');
  const callId = params.get('callId');
  const [ended, setEnded] = useState(false);
  const dispatch = useAppDispatch();
  const end = () => { dispatch(setInCall(false)); setEnded(true); window.close(); };
  useEffect(() => { document.title = groupId ? 'Cuộc gọi nhóm' : 'Cuộc gọi'; }, [groupId]);
  if (!user?._id) return <p>Đang tải thông tin người dùng…</p>;
  if (ended) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center gap-4 bg-zinc-950 text-white p-6 text-center">
        <p role="status" className="text-ig-heading text-zinc-200">
          Cuộc gọi đã kết thúc. Bạn có thể đóng tab này hoặc quay lại ứng dụng.
        </p>
        <Link
          href="/"
          className="rounded-full bg-[#0095f6] px-5 py-2.5 text-ig-body font-semibold text-white hover:bg-[#1877f2]"
        >
          Quay lại ImageLyfe
        </Link>
      </div>
    );
  }
  if (groupId || callId) return groupId && callId ? <GroupCall groupId={groupId} callId={callId} onEnd={end} /> : <p role="alert">Liên kết cuộc gọi không hợp lệ.</p>;
  if (!params.get('calleeId') || !params.get('directCallId')) return <p role="alert">Liên kết cuộc gọi không hợp lệ.</p>;
  // CallModal owns remote termination and teardown together; never unmount it first.
  return <div className="fixed inset-0 bg-zinc-900"><CallModal handleEndCall={end} /></div>;
}
