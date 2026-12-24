import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import { SendHorizontal, Square, X, Plus } from "lucide-react";
import {
  EmojiIcon as Smile,
  PhotoIcon as ImageIcon,
  MicrophoneIcon as Mic,
  StickerIcon as Sticker,
  PlusCircleIcon,
} from './ComposerIcons';
import styles from "./MessengerWorkspace.module.scss";
import InputStory from "@/components/story/StoryInput";
import type { Message } from "@/types/User";

export type AttachmentDraft = { files: File[]; text?: string; busy?: boolean };
export type MessageInputProps = {
  inputLabel?: string;
  message: string;
  setMessage: (value: string) => void;
  handleSendMessage: () => void;
  handleKeyPress: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  inputStory?: boolean;
  replyTo?: string | null;
  clearReplyTo?: () => void;
  messages?: Message[];
  availableUsers?: { _id: string; username: string; fullName?: string }[];
  userId?: string;
  replyToMediaType?: string;
  attachmentDraft?: AttachmentDraft;
  onSubmit?: (text: string, file?: File, includeReply?: boolean) => Promise<void>;
  // Legacy story callers retain their existing contract.
  file?: File | null;
  setFile?: (f: File | null) => void;
  filePreview?: string | null;
  setFilePreview?: (url: string | null) => void;
  fileInputRef?: React.RefObject<HTMLInputElement | null>;
};

export default function MessageInput(props: MessageInputProps) {
  if (props.inputStory) return <InputStory message={props.message} setMessage={props.setMessage} handleSendMessage={props.handleSendMessage} handleKeyPress={props.handleKeyPress} />;
  return <ChatComposer {...props} />;
}

function Attachment({ file, remove }: { file: File; remove: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file); setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return <div className={styles.attachment}>
    {url && (file.type.startsWith('image/') ? <Image src={url} alt={file.name} width={72} height={72} unoptimized /> : file.type.startsWith('video/') ? <video src={url} muted playsInline /> : <audio src={url} controls aria-label={file.name} />)}
    <button type="button" onClick={remove} aria-label={`Xóa ${file.name}`}><X size={16}/></button>
  </div>;
}

function ChatComposer({ message, setMessage, handleSendMessage, onSubmit, attachmentDraft, inputLabel, replyTo, clearReplyTo, messages = [], availableUsers = [], userId = '' }: MessageInputProps) {
  const [files, setFiles] = useState<File[]>(attachmentDraft?.files || []);
  const [busy, setBusy] = useState(Boolean(attachmentDraft?.busy));
  const [error, setError] = useState('');
  const [picker, setPicker] = useState<'emoji' | 'sticker' | null>(null);
  const [recording, setRecording] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const media = useRef<MediaStream | null>(null);
  const alive = useRef(true);
  const sending = useRef(false);
  const capture = useRef({ count: 0 });
  const cancelled = useRef(false);
  const updateFiles = (next: File[]) => {
    if (attachmentDraft) {
      attachmentDraft.files = next;
      window.dispatchEvent(new CustomEvent('composer:draft-updated', { detail: attachmentDraft }));
    }
    if (alive.current) setFiles(next);
  };
  useEffect(() => {
    const sync = (event: Event) => {
      if ((event as CustomEvent).detail !== attachmentDraft || !attachmentDraft) return;
      setFiles(attachmentDraft.files);
      setBusy(Boolean(attachmentDraft.busy));
    };
    window.addEventListener('composer:draft-updated', sync);
    return () => window.removeEventListener('composer:draft-updated', sync);
  }, [attachmentDraft]);
  useEffect(() => {
    alive.current = true;
    const captureState = capture.current;
    return () => {
      alive.current = false; captureState.count++; cancelled.current = true;
      if (recorder.current?.state === 'recording') recorder.current.stop();
      media.current?.getTracks().forEach(track => track.stop());
    };
  }, []);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    const resize = () => { el.style.height = '0px'; el.style.height = `${el.scrollHeight}px`; };
    resize();
    const observer = new ResizeObserver(() => { if (el.clientWidth !== width) { width = el.clientWidth; resize(); } });
    let width = el.clientWidth; observer.observe(el);
    return () => observer.disconnect();
  }, [message]);
  const addFiles = (added: File[]) => {
    if (sending.current || attachmentDraft?.busy || recording) return;
    if (files.length + added.length > 10) { setError('Chọn tối đa 10 tệp mỗi lần gửi.'); return; }
    if (added.some(f => !/^(image|video|audio)\//.test(f.type) || f.size > 10 * 1024 * 1024 || !f.size)) {
      setError('Chỉ hỗ trợ ảnh, video hoặc âm thanh không rỗng, tối đa 10MB mỗi tệp.'); return;
    }
    setError(''); updateFiles([...files, ...added]);
  };
  const send = async () => {
    if (sending.current || attachmentDraft?.busy || recording || (!message.trim() && !files.length)) return;
    if (!onSubmit) { handleSendMessage(); return; }
    sending.current = true; setError(''); setPicker(null);
    const text = message, submitted = [...files];
    const tasks = submitted.length > 0
      ? submitted.map((fileItem, idx) => onSubmit(idx === 0 ? text : '', fileItem, idx === 0))
      : [onSubmit(text, undefined, true)];
    // Clear composer immediately so local media preview + skeleton show at 0ms while uploading concurrently
    updateFiles([]);
    if (alive.current) { setMessage(''); clearReplyTo?.(); }
    sending.current = false;
    try {
      await Promise.all(tasks);
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : 'Gửi thất bại. Nội dung chưa gửi được giữ lại.');
    }
  };
  const startRecording = async () => {
    if (busy || recording || files.length >= 10) return;
    setError(''); setPicker(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setError('Trình duyệt chưa hỗ trợ ghi âm.'); return; }
    const generation = ++capture.current.count;
    setRecording(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current || generation !== capture.current.count) { stream.getTracks().forEach(t => t.stop()); return; }
      media.current = stream; cancelled.current = false;
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      recorder.current = rec;
      const chunks: Blob[] = []; let size = 0;
      rec.ondataavailable = e => { if (generation !== capture.current.count) return; chunks.push(e.data); size += e.data.size; if (size > 10 * 1024 * 1024) { cancelled.current = true; if (rec.state === 'recording') rec.stop(); if (alive.current) setError('Bản ghi vượt 10MB. Vui lòng ghi ngắn hơn.'); } };
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        if (!alive.current || generation !== capture.current.count) return;
        media.current = null;
        setRecording(false);
        if (!cancelled.current && size) {
          const mime = rec.mimeType || 'audio/webm';
          addFiles([new File(chunks, `ghi-am-${Date.now()}.${mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'}`, { type: mime })]);
        }
      };
      rec.onerror = () => { stream.getTracks().forEach(t => t.stop()); if (!alive.current || generation !== capture.current.count) return; cancelled.current = true; setRecording(false); setError('Không thể ghi âm. Hãy thử lại.'); };
      rec.start(1000); setRecording(true);
    } catch { if (!alive.current || generation !== capture.current.count) return; media.current?.getTracks().forEach(t => t.stop()); setRecording(false); setError('Không truy cập được micro. Hãy kiểm tra quyền của trình duyệt.'); }
  };
  const choose = (emoji: string) => {
    if (picker === 'emoji') { setMessage(message + emoji); input.current?.focus(); }
    else {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 160;
      const ctx = canvas.getContext('2d');
      if (!ctx) { setError('Không tạo được sticker.'); return; }
      ctx.font = '120px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(emoji, 80, 88);
      canvas.toBlob(blob => { if (blob && alive.current) addFiles([new File([blob], 'sticker.png', { type: 'image/png' })]); }, 'image/png');
    }
    setPicker(null);
  };
  const original = messages.find(item => item._id === replyTo);
  const senderId = original?.senderId;
  const sender = availableUsers.find(user => user._id === senderId);
  const hasContent = Boolean(message.trim() || files.length);
  return <div className={styles.messageInput}>
    {error && <p role="alert" className={styles.composerError}>{error}</p>}
    {replyTo && <div className={styles.composerReply}>
      <div><p>Đang trả lời {senderId === userId ? 'chính mình' : sender?.fullName?.trim() || sender?.username || 'tin nhắn'}</p>
        <p>{original?.message || original?.content || (original?.mediaType === 'image' ? 'Hình ảnh' : original?.mediaType === 'video' ? 'Video' : original?.mediaType === 'audio' ? 'Tin nhắn thoại' : 'Tin nhắn gốc')}</p></div>
      <button type="button" onClick={clearReplyTo} disabled={busy} title="Hủy trả lời" aria-label="Hủy trả lời"><X size={20}/></button>
    </div>}
    <div className={`${styles.composer} ${styles.expandingComposer}`} aria-busy={busy}>
      {!!files.length && <div className={styles.attachmentTray} aria-label="Tệp đính kèm">
        <button type="button" className={styles.addAttachment} onClick={() => upload.current?.click()} disabled={busy || recording} aria-label="Thêm ảnh hoặc video"><ImageIcon/><Plus size={14}/></button>
        {files.map((file, index) => <Attachment key={`${index}:${file.name}:${file.lastModified}`} file={file} remove={() => { if (!busy) updateFiles(files.filter((_, i) => i !== index)); }}/>) }
      </div>}
      {picker && <div role="dialog" aria-label={picker === 'emoji' ? 'Chọn emoji' : 'Chọn sticker'} className={styles.composerPicker} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setPicker(null); input.current?.focus(); } }}>
        {['😀','😂','🥰','😎','🥳','😭','👍','❤️'].map(emoji => <button key={emoji} type="button" onClick={() => choose(emoji)} aria-label={`${picker} ${emoji}`}>{emoji}</button>)}
        <button type="button" onClick={() => setPicker(null)} aria-label="Đóng bộ chọn"><X/></button>
      </div>}
      <div className={styles.composerLine}>
        <button type="button" aria-label="Emoji" aria-expanded={picker === 'emoji'} disabled={busy || recording} onClick={() => setPicker(picker === 'emoji' ? null : 'emoji')}><Smile/></button>
        <textarea ref={input} rows={1} aria-label={inputLabel || 'Tin nhắn'} placeholder="Nhắn tin..." value={message} disabled={busy || recording} maxLength={10000}
          onChange={e => setMessage(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); void send(); } }} />
        {recording ? <>
          <span role="status" className={styles.recording}>Đang ghi âm…</span>
          <button type="button" aria-label="Hủy ghi âm" onClick={() => { cancelled.current = true; capture.current.count++; recorder.current?.stop(); media.current?.getTracks().forEach(t => t.stop()); setRecording(false); }}><X/></button>
          <button type="button" aria-label="Dừng ghi âm" onClick={() => recorder.current?.stop()}><Square/></button>
        </> : hasContent ? <button type="button" className={styles.sendButton} aria-label="Gửi tin nhắn" disabled={busy} onClick={() => void send()}><SendHorizontal/></button> : <>
          <button type="button" aria-label="Ghi âm" disabled={busy} onClick={() => void startRecording()}><Mic/></button>
          <button type="button" aria-label="Đính kèm ảnh hoặc video" disabled={busy} onClick={() => upload.current?.click()}><ImageIcon/></button>
          <button type="button" aria-label="Sticker" aria-expanded={picker === 'sticker'} disabled={busy} onClick={() => setPicker(picker === 'sticker' ? null : 'sticker')}><Sticker/></button>
          <button type="button" className={styles.mobilePlusBtn} aria-label="Thêm tùy chọn đính kèm" disabled={busy} onClick={() => upload.current?.click()}><PlusCircleIcon/></button>
        </>}
      </div>
      <input ref={upload} hidden type="file" multiple accept="image/*,video/*" onChange={e => { addFiles(Array.from(e.target.files || [])); e.target.value = ''; }}/>
    </div>
  </div>;
}
