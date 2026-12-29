// Client-side video optimization for uploads: <=720p H.264/AAC MP4 with faststart (moov first),
// plus poster frame capture. Uses WebCodecs + mp4-muxer (no server transcode, no Cloudinary transforms).
// Only an already-compliant MP4 may pass through unencoded; unsafe raw uploads are rejected.

const MAX_LONG_EDGE = 1280;
const MAX_SHORT_EDGE = 720;
export const POSTER_MAX_EDGE = 720;
const AUDIO_BITRATE = 96_000;
const VIDEO_BITRATE_BY_EDGE: Record<number, number> = { 1280: 2_200_000, 720: 2_000_000, 480: 1_200_000, 360: 800_000 };

export type VideoOptimizeOptions = {
  skipPoster?: boolean;
  onProgress?: (percent: number) => void;
  trimStart?: number;
  trimEnd?: number;
  muteAudio?: boolean;
  cropArea?: { x: number; y: number; width: number; height: number } | null;
};

export type VideoOptimizeResult = {
  file: File;
  optimized: boolean;
  posterDataUrl?: string;
  duration: number;
  width: number;
  height: number;
};

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2);
}

export function fitTo720(width: number, height: number): { width: number; height: number } {
  if (!width || !height) return { width: 0, height: 0 };
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const scale = Math.min(1, MAX_LONG_EDGE / long, MAX_SHORT_EDGE / short);
  return { width: even(width * scale), height: even(height * scale) };
}

function loadVideoElement(file: Blob): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    const url = URL.createObjectURL(file);
    video.dataset.blobUrl = url;
    video.onloadedmetadata = () => {
      video.onloadedmetadata = null;
      video.onerror = null;
      resolve(video);
    };
    video.onerror = () => {
      video.onloadedmetadata = null;
      video.onerror = null;
      URL.revokeObjectURL(url);
      reject(new Error("Không đọc được metadata video."));
    };
    video.src = url;
  });
}

function unloadVideo(video: HTMLVideoElement) {
  const url = video.dataset.blobUrl;
  video.removeAttribute("src");
  if (url) URL.revokeObjectURL(url);
}

function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - time) < 0.01) { resolve(); return; }
    const done = () => {
      video.removeEventListener("seeked", done);
      resolve();
    };
    video.addEventListener("seeked", done);
    video.currentTime = Math.max(0, Math.min(time, Math.max(0, (video.duration || 0) - 0.05)));
  });
}

// Capture a JPEG poster frame at `time` seconds, optionally cropped to `cropArea` (source pixels).
export async function captureVideoPoster(
  file: Blob,
  time = 0.5,
  maxEdge = POSTER_MAX_EDGE,
  cropArea?: { x: number; y: number; width: number; height: number } | null,
): Promise<string | undefined> {
  if (typeof document === "undefined") return undefined;
  let video: HTMLVideoElement | null = null;
  try {
    video = await loadVideoElement(file);
    await seekVideo(video, time);
    await new Promise<void>((resolve) => {
      const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
      if (typeof v.requestVideoFrameCallback === "function") {
        v.requestVideoFrameCallback(() => resolve());
        setTimeout(resolve, 300);
      } else {
        setTimeout(resolve, 40);
      }
    });
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return undefined;
    const hasCrop = Boolean(cropArea && cropArea.width > 0 && cropArea.height > 0);
    const sx = hasCrop ? Math.max(0, Math.round(cropArea!.x)) : 0;
    const sy = hasCrop ? Math.max(0, Math.round(cropArea!.y)) : 0;
    const sw = hasCrop ? Math.min(vw - sx, Math.round(cropArea!.width)) : vw;
    const sh = hasCrop ? Math.min(vh - sy, Math.round(cropArea!.height)) : vh;
    if (sw <= 0 || sh <= 0) return undefined;
    const scale = Math.min(1, maxEdge / Math.max(sw, sh));
    const cw = Math.max(1, Math.round(sw * scale));
    const ch = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
    if (!blob) return undefined;
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Không tạo được ảnh bìa."));
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  } finally {
    if (video) unloadVideo(video);
  }
}

async function canEncodeH264(width: number, height: number): Promise<boolean> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return false;
  try {
    for (const codec of ["avc1.42001f", "avc1.4d001f"]) {
      const { supported } = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate: VIDEO_BITRATE_BY_EDGE[Math.max(width, height)] || 1_600_000,
        framerate: 30,
        avc: { format: "avc" },
      });
      if (supported) return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function decodeAudioTrack(
  file: File,
  trimStart: number,
  trimEnd: number,
): Promise<{ sampleRate: number; channels: Float32Array[]; length: number } | null> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  const ctx = new AudioCtx();
  try {
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    if (!buffer || buffer.numberOfChannels < 1) return null;
    const startSample = Math.max(0, Math.floor(trimStart * buffer.sampleRate));
    const endSample = Math.min(buffer.length, Math.ceil(Math.max(trimEnd, trimStart + 0.1) * buffer.sampleRate));
    if (endSample <= startSample) return null;
    const channels = Math.min(2, buffer.numberOfChannels);
    const out: Float32Array[] = [];
    for (let c = 0; c < channels; c += 1) out.push(buffer.getChannelData(c).slice(startSample, endSample));
    return { sampleRate: buffer.sampleRate, channels: out, length: endSample - startSample };
  } catch {
    return null;
  } finally {
    ctx.close().catch(() => {});
  }
}

async function encodeAac(
  file: File,
  trimStart: number,
  trimEnd: number,
) {
  if (typeof AudioEncoder === "undefined") return null;
  const audio = await decodeAudioTrack(file, trimStart, trimEnd);
  if (!audio) return null;
  const chunks: { chunk: EncodedAudioChunk; meta?: EncodedAudioChunkMetadata }[] = [];
  const encoder = new AudioEncoder({
    output: (chunk, meta) => chunks.push({ chunk, meta }),
    error: () => {},
  });
  try {
    encoder.configure({ codec: "mp4a.40.2", bitrate: AUDIO_BITRATE, sampleRate: audio.sampleRate, numberOfChannels: audio.channels.length });
    if (encoder.state !== "configured") return null;
    const frameSize = 1024;
    for (let offset = 0; offset < audio.length; offset += frameSize) {
      const count = Math.min(frameSize, audio.length - offset);
      const planar = new Float32Array(count * audio.channels.length);
      audio.channels.forEach((data, c) => planar.set(data.subarray(offset, offset + count), c * count));
      const audioData = new AudioData({
        format: "f32-planar",
        sampleRate: audio.sampleRate,
        numberOfFrames: count,
        numberOfChannels: audio.channels.length,
        timestamp: Math.round((offset / audio.sampleRate) * 1_000_000),
        data: planar,
      });
      encoder.encode(audioData);
      audioData.close();
    }
    await encoder.flush();
  } catch {
    return null;
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  return chunks.length ? { chunks, channels: audio.channels.length, sampleRate: audio.sampleRate } : null;
}

class AudioExportError extends Error {}

async function originalAudio(file: File, start: number, end: number) {
  // A browser can play AAC without providing an AAC encoder. Copy compressed
  // packets from the selected interval instead of decoding the whole movie.
  try {
    const { Input, BlobSource, ALL_FORMATS, EncodedPacketSink } = await import('mediabunny');
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) return null;
      if (await track.getCodec() === 'aac') {
        const config = await track.getDecoderConfig();
        if (!config?.description) throw new Error();
        const sink = new EncodedPacketSink(track);
        const first = await sink.getPacket(start);
        const packets = [];
        for await (const packet of sink.packets(first ?? undefined)) {
          if (packet.timestamp >= end) break;
          if (packet.timestamp < start - 0.000001) continue;
          const timestamp = Math.max(0, Math.round((packet.timestamp - start) * 1e6));
          const duration = Math.min(Math.round(packet.duration * 1e6), Math.round((end - start) * 1e6) - timestamp);
          if (duration > 0) packets.push({ data: packet.data, timestamp, duration });
        }
        if (!packets.length) throw new Error();
        return { packets, config, channels: config.numberOfChannels, sampleRate: config.sampleRate };
      }
    } finally {
      input.dispose();
    }
    const encoded = await encodeAac(file, start, end);
    if (encoded) return encoded;
  } catch {
    // Only an explicitly muted or genuinely trackless source may export silently.
  }
  throw new AudioExportError('Không thể giữ âm thanh gốc. Hãy thử video MP4 có âm thanh AAC hoặc tắt âm thanh trước khi đăng.');
}

async function muxWithMp4Muxer(
  video: HTMLVideoElement,
  file: File,
  opts: VideoOptimizeOptions & { trimStart: number; trimEnd: number; muteAudio: boolean },
  width: number,
  height: number,
): Promise<Blob | null> {
  const crop = opts.cropArea && opts.cropArea.width > 0 && opts.cropArea.height > 0 ? opts.cropArea : null;
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
  const aac = opts.muteAudio ? null : await originalAudio(file, opts.trimStart, opts.trimEnd);

  const videoChunks: { chunk: EncodedVideoChunk; meta?: EncodedVideoChunkMetadata }[] = [];
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => videoChunks.push({ chunk, meta }),
    error: () => {},
  });
  videoEncoder.configure({
    codec: "avc1.42001f",
    width,
    height,
    bitrate: VIDEO_BITRATE_BY_EDGE[Math.max(width, height)] || 1_600_000,
    framerate: 30,
    avc: { format: "avc" },
  });
  if (videoEncoder.state !== "configured") return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) { videoEncoder.close(); return null; }

  const originalTime = video.currentTime;
  video.muted = true;
  await seekVideo(video, opts.trimStart);
  try {
    await video.play();
  } catch {
    videoEncoder.close();
    return null;
  }

  let frameIndex = 0;
  let lastTimestampUs = -1;

  await new Promise<void>((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      video.removeEventListener('ended', finish);
      video.pause();
      resolve();
    };
    const timeout = setTimeout(finish, Math.max(4000, (opts.trimEnd - opts.trimStart) * 1000 + 5000));
    // No more frame callbacks are guaranteed once playback ends.
    video.addEventListener('ended', finish);
    const onFrame = () => {
      if (finished) return;
      const mediaTime = Math.min(video.currentTime, opts.trimEnd);
      if (video.currentTime >= opts.trimEnd - 0.005 || video.ended) {
        finish();
        return;
      }
      const timestampUs = Math.max(0, Math.round((mediaTime - opts.trimStart) * 1_000_000));
      if (timestampUs > lastTimestampUs) {
        lastTimestampUs = timestampUs;
        if (crop) ctx.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
        else ctx.drawImage(video, 0, 0, width, height);
        const remainingUs = Math.round((opts.trimEnd - mediaTime) * 1_000_000);
        const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: Math.min(remainingUs, Math.round(1_000_000 / 30)) });
        videoEncoder.encode(frame, { keyFrame: frameIndex % 60 === 0 });
        frame.close();
        frameIndex += 1;
        opts.onProgress?.(Math.floor(100 * (mediaTime - opts.trimStart) / (opts.trimEnd - opts.trimStart)));
      }
      const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
      if (typeof v.requestVideoFrameCallback === "function") v.requestVideoFrameCallback(onFrame);
      else setTimeout(onFrame, 1000 / 30);
    };
    const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    if (typeof v.requestVideoFrameCallback === "function") v.requestVideoFrameCallback(onFrame);
    else setTimeout(onFrame, 30);
  });

  video.currentTime = originalTime;
  if (frameIndex === 0) {
    videoEncoder.close();
    return null;
  }
  try {
    await videoEncoder.flush();
  } finally {
    videoEncoder.close();
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width, height },
    ...(aac ? { audio: { codec: "aac", numberOfChannels: aac.channels, sampleRate: aac.sampleRate } } : {}),
    // The first playback callback arrives after time zero, especially after a seek.
    firstTimestampBehavior: "offset",
    fastStart: "in-memory",
  });
  if (aac && 'packets' in aac) {
    for (const [index, packet] of aac.packets.entries()) {
      muxer.addAudioChunkRaw(packet.data, 'key', packet.timestamp, packet.duration,
        index === 0 ? { decoderConfig: aac.config } : undefined);
    }
  } else if (aac) {
    for (const { chunk, meta } of aac.chunks) muxer.addAudioChunk(chunk, meta);
  }
  for (const { chunk, meta } of videoChunks) muxer.addVideoChunk(chunk, meta);
  muxer.finalize();
  if (!target.buffer || target.buffer.byteLength === 0) return null;
  return new Blob([target.buffer], { type: "video/mp4" });
}

export async function optimizeVideoForUpload(
  file: File,
  options: VideoOptimizeOptions = {},
): Promise<VideoOptimizeResult> {
  const trimStart = Math.max(0, Number(options.trimStart) || 0);
  const rawEnd = Number(options.trimEnd) || 0;
  const muteAudio = Boolean(options.muteAudio);
  const cropArea = options.cropArea || null;
  let video: HTMLVideoElement | null = null;
  try {
    video = await loadVideoElement(file);
    const srcW = video.videoWidth;
    const srcH = video.videoHeight;
    const srcDuration = Number.isFinite(video.duration) ? video.duration : 0;
    const trimEnd = rawEnd > trimStart ? Math.min(rawEnd, srcDuration || rawEnd) : srcDuration;
    const cropW = cropArea && cropArea.width > 0 ? Math.min(srcW, Math.round(cropArea.width)) : srcW;
    const cropH = cropArea && cropArea.height > 0 ? Math.min(srcH, Math.round(cropArea.height)) : srcH;
    const { width, height } = fitTo720(cropW, cropH);
    const fallback: VideoOptimizeResult = {
      file,
      optimized: false,
      duration: Math.max(0, (trimEnd || srcDuration) - trimStart),
      width: srcW,
      height: srcH,
    };
    if (!width || !height) {
      throw new Error("Không đọc được kích thước video nên chưa thể tải lên an toàn.");
    }

    // Poster capture works even when the encoder is unavailable.
    const posterTime = trimStart + Math.min(0.5, Math.max(0, (trimEnd - trimStart) * 0.1));
    if (!options.skipPoster) fallback.posterDataUrl = await captureVideoPoster(file, posterTime, POSTER_MAX_EDGE, cropArea);

    const alreadySmall = Math.max(srcW, srcH) <= MAX_LONG_EDGE && Math.min(srcW, srcH) <= MAX_SHORT_EDGE;
    const needsEdit = trimStart > 0 || trimEnd < srcDuration || muteAudio || Boolean(cropArea);
    const rawIsCompliant =
      alreadySmall && !needsEdit && /video\/mp4/i.test(file.type) && file.size < 25 * 1024 * 1024;
    // Already compliant source with no edits: skip re-encode (poster still captured above).
    if (rawIsCompliant) return fallback;
    const unsafeRawError = () =>
      new Error(
        "Trình duyệt không nén được video này xuống H.264 720p nên hệ thống không tải file gốc lên. Hãy thử Chrome/Edge mới hoặc xuất video MP4 H.264 tối đa 720p rồi tải lại."
      );
    if (!(await canEncodeH264(width, height))) throw unsafeRawError();
    const blob = await muxWithMp4Muxer(video, file, { trimStart, trimEnd, muteAudio, cropArea, onProgress: options.onProgress }, width, height);
    if (!blob || blob.size < 1024) throw unsafeRawError();
    if (!needsEdit && blob.size > file.size * 1.2 && rawIsCompliant) return fallback;

    const outFile = new File([blob], file.name.replace(/\.[^.]+$/, "") + ".mp4", {
      type: "video/mp4",
      lastModified: file.lastModified,
    });
    return {
      file: outFile,
      optimized: true,
      posterDataUrl: fallback.posterDataUrl,
      duration: Math.max(0, trimEnd - trimStart),
      width,
      height,
    };
  } catch (error) {
    if (error instanceof AudioExportError) throw error;
    if (error instanceof Error && error.message.includes("không nén được video")) throw error;
    if (error instanceof Error && error.message.includes("Không đọc được kích thước")) throw error;
    throw new Error("Không xử lý được video để tải lên an toàn. Hãy thử MP4 H.264 tối đa 720p.");
  } finally {
    if (video) {
      unloadVideo(video);
    }
  }
}
