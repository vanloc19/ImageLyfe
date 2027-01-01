// Decode canvas output locally: connect-src does not allow data: requests.
export async function previewSrcToFile(src: string, baseName: string): Promise<File> {
  let blob: Blob;
  if (src.startsWith('data:')) {
    const [header, payload] = src.split(',', 2);
    const mime = /^data:(image\/(?:jpeg|webp|png|gif));base64$/i.exec(header)?.[1];
    if (!mime || !payload) throw new Error('Ảnh xem trước không hợp lệ.');
    blob = new Blob([Uint8Array.from(atob(payload), c => c.charCodeAt(0))], {type:mime});
  } else {
    if (!src.startsWith('blob:')) throw new Error('Ảnh xem trước không hợp lệ.');
    blob = await (await fetch(src)).blob();
  }
  const type = blob.type || 'image/jpeg';
  return new File([blob], `${baseName}_edited.${type === 'image/jpeg' ? 'jpg' : type.split('/')[1]}`, {type});
}

export function originalAspect(size: {width:number; height:number} | null) {
  return size && size.width > 0 && size.height > 0 ? size.width / size.height : 1;
}

export const REEL_LIMIT = 180;

// Move the opposite handle along once the selected window reaches the limit.
export function reelTrim(start: number, end: number, handle: 'start' | 'end') {
  return handle === 'end'
    ? { trimStart: Math.max(start, end - REEL_LIMIT), trimEnd: end }
    : { trimStart: start, trimEnd: Math.min(end, start + REEL_LIMIT) };
}

// Reuse metadata from the editor. Provider limits apply to the compressed output.
export function validatePostFiles(files: File[], metadata: {width:number; height:number; duration:number; trimStart?:number; trimEnd?:number}[]) {
  if (!files.length || files.length > 10) throw new Error('Vui lòng chọn từ 1 đến 10 tệp.');
  files.forEach((file, i) => {
    const meta = metadata[i];
    if (!file.size || !meta || !(meta.width > 0 && meta.height > 0)) {
      throw new Error(`Không đọc được ảnh hoặc video thứ ${i + 1}.`);
    }
    if (file.type.startsWith('video/')) {
      if (!Number.isFinite(meta.duration) || meta.duration <= 0) throw new Error(`Video thứ ${i + 1} không có thời lượng hợp lệ.`);
      const start = meta.trimStart ?? 0;
      const end = meta.trimEnd ?? meta.duration;
      if (!(start >= 0 && start < end && end <= meta.duration && end <= start + REEL_LIMIT)) {
        throw new Error(`Hãy chọn đoạn video thứ ${i + 1} hợp lệ, tối đa 3 phút.`);
      }
    } else if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
      throw new Error(`Định dạng tệp thứ ${i + 1} không được hỗ trợ.`);
    }
  });
}

// Định dạng media server nhận; mọi loại khác gửi như tài liệu.
const MEDIA_MIME = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm)|audio\/(webm|mp4|ogg|wav|mpeg|aac))$/;
export function uploadMime(file: {type:string}) {
  const mime = file.type.split(';')[0];
  return MEDIA_MIME.test(mime) ? mime : 'application/octet-stream';
}
export const chunk = 8 * 1024 ** 2;
export type Part = { n:number; url?:string; etag?:string };
export function remaining(parts:Part[],size:number) {
  return parts.filter(p=>!p.etag).map(p=>({...p,start:(p.n-1)*chunk,end:Math.min(p.n*chunk,size)}));
}
export function retryDelay(status:number,attempt:number,after?:string|null) {
  if(attempt>=3 || status===507 || (status>0 && status<500 && ![408,409,429].includes(status))) return null;
  const wait=after && (Number.isFinite(Number(after))?Number(after)*1000:Date.parse(after)-Date.now());
  return typeof wait === 'number' && Number.isFinite(wait) ? Math.max(0, wait) : 1000 * 3 ** attempt;
}
export function byteProgress(files: Blob[], slot: number, bytes: number) {
  const total = files.reduce((sum, file) => sum + file.size, 0);
  const done = files.slice(0, slot).reduce((sum, file) => sum + file.size, 0);
  return total ? Math.floor(100 * (done + Math.min(files[slot].size, bytes)) / total) : 0;
}
export function postProgress({status, percent = 0, encodingPercent}: {status:string; percent?:number; encodingPercent?:number}) {
  if (status === 'publishing') return '100%';
  // Equal weight for encoding and transfer only when we actually encode video.
  const progress = encodingPercent == null ? percent : (encodingPercent + percent) / 2;
  return `${Math.min(99, Math.max(0, Math.floor(progress)))}%`;
}
export function priority(job:{purpose:string;created:number;files:File[]}) {
  const first=job.files[0];
  const rank=['message','group'].includes(job.purpose)?(first?.type.startsWith('audio/')||first?.size<1024**2?4:3):job.purpose==='avatar'?3:job.purpose==='story'?2:first?.type.startsWith('video/')?0:1;
  return rank*30000-job.created;
}
