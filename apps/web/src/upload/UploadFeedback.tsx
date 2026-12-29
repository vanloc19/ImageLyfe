'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import LoadingOverlay, { SUCCESS_HOLD_MS } from '@/components/common/LoadingOverlay';
import DiscardDialog from '@/components/post/upload/DiscardDialog';
import { backgroundUpload, discardFailedPost, enqueue, useFeedback, useUploads, type UploadJob } from './engine';
import { getSessionUserId } from '@/utils/authSession';

export default function UploadFeedback() {
  const item = useFeedback(s => s.items[0]);
  const jobs = useUploads(s => s.jobs);
  const [confirm, setConfirm] = useState<UploadJob>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [acknowledged, setAcknowledged] = useState<typeof item>();
  const current = jobs.filter(j => j.ownerId === item?.ownerId && j.purpose === item.purpose && item.ids.includes(j.id));
  const checking = item?.purpose === 'post' && item.status === 'success' && current.length > 0 && acknowledged !== item;
  const dismiss = () => useFeedback.setState(s => ({items:s.items.filter(x => x !== item)}));
  useEffect(() => {
    setConfirm(undefined);
    setProblem('');
    if (item?.status !== 'success') return;
    if (checking) {
      const timer = window.setTimeout(() => setAcknowledged(item), 2000);
      return () => clearTimeout(timer);
    }
    const timer = window.setTimeout(() => {
      useFeedback.setState(s => ({items:s.items.filter(x => x !== item)}));
    }, acknowledged === item ? 2400 : SUCCESS_HOLD_MS);
    return () => clearTimeout(timer);
  }, [item, checking, acknowledged]);
  const failed = current.filter(j => j.error);
  const post = item?.purpose === 'post' && item.status === 'error' ? failed[0] : undefined;
  useEffect(() => {
    if (!post) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy && !event.repeat) setConfirm(current => current ? undefined : post);
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [post, busy]);
  if (!item || getSessionUserId() !== item.ownerId) return null;
  const story = item.purpose === 'story';
  const retry = () => {
    if (story) dismiss();
    backgroundUpload(item.purpose,failed.map(j=>enqueue(j)),undefined,item.ids);
  };
  if (post && confirm === post) {
    const discard = async () => {
      setBusy(true);
      try {
        await discardFailedPost(post);
        dismiss();
      } catch {
        setProblem('Chưa thể bỏ bài viết. Hãy kiểm tra các tab khác rồi thử lại.');
      } finally {
        setBusy(false);
        setConfirm(undefined);
      }
    };
    return createPortal(<DiscardDialog failed busy={busy} onCancel={() => setConfirm(undefined)} onConfirm={discard} />, document.body);
  }
  return createPortal(<LoadingOverlay status={checking ? 'uploading' : item.status}
    uploadingText={story ? 'Đang đăng tin...' : 'Đang kiểm tra ảnh và video...'}
    successTitle={story ? 'Đã chia sẻ tin' : 'Đã nhận bài viết'}
    successText={story ? 'Tin của bạn đã được chia sẻ.' : acknowledged === item ? 'Bài viết của bạn đang tải lên.' : undefined}
    errorTitle={story ? 'Không thể đăng tin' : undefined} errorMessage={problem || item.error}
    onClose={item.status === 'error' ? (post ? () => setConfirm(post) : dismiss) : undefined}
    onRetry={failed.length ? retry : undefined} />, document.body);
}
