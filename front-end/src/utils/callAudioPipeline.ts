"use client";

const OPUS_VOICE_PARAMS: Record<string, string> = {
  minptime: "10",
  useinbandfec: "1",
  usedtx: "1",
  stereo: "0",
  "sprop-stereo": "0",
  maxaveragebitrate: "48000",
};

function mergeOpusFmtp(existingParams: string): string {
  const tokens = existingParams
    .split(";")
    .map((token) => token.trim())
    .filter(Boolean);
  const map = new Map<string, string | null>();
  for (const token of tokens) {
    const eqIdx = token.indexOf("=");
    if (eqIdx === -1) {
      map.set(token.toLowerCase(), null);
    } else {
      map.set(token.slice(0, eqIdx).trim().toLowerCase(), token.slice(eqIdx + 1).trim());
    }
  }
  for (const [key, value] of Object.entries(OPUS_VOICE_PARAMS)) {
    if (key === "minptime" && map.has(key)) continue;
    map.set(key, value);
  }
  return Array.from(map.entries())
    .map(([k, v]) => (v === null ? k : `${k}=${v}`))
    .join(";");
}

/**
 * Tune Opus SDP parameters for clear, full mono speech:
 * enables DTX (silence suppression), in-band FEC, mono channel, and 48 kbps voice target.
 */
export function optimizeVoiceSdp(sdp: string): string {
  if (!sdp) return sdp;
  const eol = sdp.includes("\r\n") ? "\r\n" : "\n";
  const lines = sdp.split(/\r?\n/);
  const opusPayloads = new Set<string>();

  for (const line of lines) {
    const match = /^a=rtpmap:(\d+)\s+opus\/\d+/i.exec(line);
    if (match) opusPayloads.add(match[1]);
  }
  if (opusPayloads.size === 0) return sdp;

  const seenFmtp = new Set<string>();
  const updated = lines.map((line) => {
    const fmtpMatch = /^a=fmtp:(\d+)\s*(.*)$/i.exec(line);
    if (!fmtpMatch || !opusPayloads.has(fmtpMatch[1])) return line;
    seenFmtp.add(fmtpMatch[1]);
    return `a=fmtp:${fmtpMatch[1]} ${mergeOpusFmtp(fmtpMatch[2] || "")}`;
  });

  if (seenFmtp.size < opusPayloads.size) {
    const withInserted: string[] = [];
    for (const line of updated) {
      withInserted.push(line);
      const rtpmapMatch = /^a=rtpmap:(\d+)\s+opus\/\d+/i.exec(line);
      if (rtpmapMatch && !seenFmtp.has(rtpmapMatch[1])) {
        withInserted.push(
          `a=fmtp:${rtpmapMatch[1]} ${mergeOpusFmtp("")}`
        );
      }
    }
    return withInserted.join(eol);
  }

  return updated.join(eol);
}

function createAudioContextCompat(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor({ latencyHint: "interactive", sampleRate: 48000 });
  } catch {
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }
}

export type OutboundVoiceProcessor = {
  setMuted: (muted: boolean) => void;
  getActiveTrack: () => MediaStreamTrack;
  dispose: () => void;
};

/**
 * Condition local microphone audio for clean, loud, noise-free speech:
 * - Preserves browser AEC3 by capturing with echoCancellation/noiseSuppression first.
 * - Cascades 24 dB/oct 95 Hz high-pass + 50 Hz mains hum notch + 300 Hz mud cut + 2.8 kHz presence + 7.2 kHz low-pass.
 * - Runs smart voice-band VAD noise gate + speech-only auto-leveler in AudioWorklet (silences hiss/fan/clicks, boosts quiet voice).
 * - Only replaces the transmitted track once AudioContext is running (never silences on autoplay suspend).
 */
export function createOutboundVoiceProcessor(
  rawTrack: MediaStreamTrack,
  onProcessedTrack: (track: MediaStreamTrack) => void,
  initialMuted = false
): OutboundVoiceProcessor {
  let disposed = false;
  let muted = initialMuted;
  let activated = false;
  let activating = false;
  let ctx: AudioContext | null = null;
  let processedTrack: MediaStreamTrack | null = null;
  const nodes: AudioNode[] = [];

  rawTrack.enabled = !muted;

  const removeGestureListeners = () => {
    if (typeof window === "undefined") return;
    window.removeEventListener("pointerdown", handleGesture, true);
    window.removeEventListener("keydown", handleGesture, true);
    window.removeEventListener("touchstart", handleGesture, true);
  };

  const cleanupGraph = () => {
    for (const node of nodes.splice(0)) {
      try {
        node.disconnect();
      } catch {
        // Ignore already disconnected nodes.
      }
    }
    if (processedTrack) {
      try {
        processedTrack.stop();
      } catch {
        // Ignore track stop failures.
      }
      processedTrack = null;
    }
    if (ctx) {
      void ctx.close().catch(() => {});
      ctx = null;
    }
  };

  async function tryActivate() {
    if (disposed || activated || activating || rawTrack.readyState === "ended") {
      return;
    }
    activating = true;
    try {
      if (!ctx) ctx = createAudioContextCompat();
      if (!ctx || disposed) return;

      if (ctx.state === "suspended") {
        try {
          await ctx.resume();
        } catch {
          // Will retry on next user gesture.
        }
      }
      if (disposed || (ctx.state as string) !== "running") return;

      // Prevent browser AGC from pumping room noise/echo while our speech-only leveler is active.
      try {
        await rawTrack.applyConstraints({
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
          channelCount: 1,
        });
      } catch {
        // Non-fatal: some drivers lock constraints after capture starts.
      }
      if (disposed || (ctx.state as string) !== "running") return;

      const sourceStream = new MediaStream([rawTrack]);
      const source = ctx.createMediaStreamSource(sourceStream);

      // 2-stage 95 Hz high-pass (24 dB/oct) strongly rejects fan hum, wind, and desk thumps.
      const highpass1 = ctx.createBiquadFilter();
      highpass1.type = "highpass";
      highpass1.frequency.value = 95;
      highpass1.Q.value = 0.707;

      const highpass2 = ctx.createBiquadFilter();
      highpass2.type = "highpass";
      highpass2.frequency.value = 95;
      highpass2.Q.value = 0.707;

      // Narrow 50 Hz notch suppresses AC powerline / laptop charger buzz.
      const humNotch = ctx.createBiquadFilter();
      humNotch.type = "notch";
      humNotch.frequency.value = 50;
      humNotch.Q.value = 8;

      // 300 Hz low-mid cut cleans up boxy/muffled room tone.
      const mudCut = ctx.createBiquadFilter();
      mudCut.type = "peaking";
      mudCut.frequency.value = 300;
      mudCut.Q.value = 1.0;
      mudCut.gain.value = -2.5;

      // 7.2 kHz low-pass removes harsh mic hiss and high-frequency static/feedback.
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 7200;
      lowpass.Q.value = 0.707;

      // 2.8 kHz vocal presence lift brings speech clear and forward.
      const presence = ctx.createBiquadFilter();
      presence.type = "peaking";
      presence.frequency.value = 2800;
      presence.Q.value = 0.9;
      presence.gain.value = 3.0;

      let gateNode: AudioWorkletNode | null = null;
      if (ctx.audioWorklet) {
        try {
          await ctx.audioWorklet.addModule("/audio/voice-gate-processor.js");
          if (!disposed && (ctx.state as string) === "running") {
            gateNode = new AudioWorkletNode(ctx, "voice-gate-processor", {
              numberOfInputs: 1,
              numberOfOutputs: 1,
              outputChannelCount: [1],
            });
          }
        } catch {
          gateNode = null;
        }
      }
      if (disposed) {
        gateNode?.disconnect();
        return;
      }

      // Speech leveler: keeps loud/soft phrases balanced cleanly after smart VAD gating.
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -22;
      compressor.knee.value = 10;
      compressor.ratio.value = 3.2;
      compressor.attack.value = 0.006;
      compressor.release.value = 0.16;

      const makeup = ctx.createGain();
      makeup.gain.value = 1.28;

      // Brickwall ceiling limiter: prevents clipping and acoustic howling spikes at -2.5 dBFS.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2.5;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.05;

      const destination = ctx.createMediaStreamDestination();
      destination.channelCount = 1;

      nodes.push(source, highpass1, highpass2, humNotch, mudCut, lowpass, presence);
      if (gateNode) nodes.push(gateNode);
      nodes.push(compressor, makeup, limiter, destination);

      source.connect(highpass1);
      highpass1.connect(highpass2);
      highpass2.connect(humNotch);
      humNotch.connect(mudCut);
      mudCut.connect(lowpass);
      lowpass.connect(presence);
      if (gateNode) {
        presence.connect(gateNode);
        gateNode.connect(compressor);
      } else {
        presence.connect(compressor);
      }
      compressor.connect(makeup);
      makeup.connect(limiter);
      limiter.connect(destination);

      const nextTrack = destination.stream.getAudioTracks()[0];
      if (!nextTrack) {
        cleanupGraph();
        return;
      }

      nextTrack.enabled = !muted;
      processedTrack = nextTrack;
      activated = true;
      removeGestureListeners();
      onProcessedTrack(nextTrack);
    } catch {
      cleanupGraph();
    } finally {
      activating = false;
    }
  }

  function handleGesture() {
    void tryActivate();
  }

  if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", handleGesture, { capture: true, passive: true });
    window.addEventListener("keydown", handleGesture, { capture: true, passive: true });
    window.addEventListener("touchstart", handleGesture, { capture: true, passive: true });
  }
  void tryActivate();

  return {
    setMuted(nextMuted: boolean) {
      muted = nextMuted;
      rawTrack.enabled = !nextMuted;
      if (processedTrack) processedTrack.enabled = !nextMuted;
    },
    getActiveTrack() {
      return processedTrack && processedTrack.readyState === "live"
        ? processedTrack
        : rawTrack;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      removeGestureListeners();
      cleanupGraph();
    },
  };
}

// Shared read-only AudioContext across all remote participants in a group call
// so 10+ participant calls never hit the browser AudioContext count limit (causes crackling/dropouts).
let sharedRemoteMonitorCtx: AudioContext | null = null;
let sharedRemoteMonitorRefs = 0;

function acquireRemoteMonitorContext(): AudioContext | null {
  if (!sharedRemoteMonitorCtx || sharedRemoteMonitorCtx.state === "closed") {
    sharedRemoteMonitorCtx = createAudioContextCompat();
  }
  if (sharedRemoteMonitorCtx) sharedRemoteMonitorRefs += 1;
  return sharedRemoteMonitorCtx;
}

function releaseRemoteMonitorContext() {
  sharedRemoteMonitorRefs = Math.max(0, sharedRemoteMonitorRefs - 1);
  if (sharedRemoteMonitorRefs === 0 && sharedRemoteMonitorCtx) {
    const toClose = sharedRemoteMonitorCtx;
    sharedRemoteMonitorCtx = null;
    void toClose.close().catch(() => {});
  }
}

/**
 * Read-only remote audio loudness & anti-howl monitor.
 * Keeps playback on the native <audio>/<video> element (preserving browser AEC3 reference)
 * while ducking volume smoothly whenever sustained feedback/clipping spikes occur.
 */
export function attachRemoteAudioGuard(
  mediaEl: HTMLMediaElement,
  stream: MediaStream,
  baseVolume = 0.9
): () => void {
  let disposed = false;
  let acquiredCtx = false;
  let currentVolume = baseVolume;
  let overloadStreak = 0;
  let ctx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timer: number | null = null;

  mediaEl.volume = baseVolume;

  const startMonitor = () => {
    if (disposed || stream.getAudioTracks().length === 0) return;
    ctx = acquireRemoteMonitorContext();
    if (!ctx) return;
    acquiredCtx = true;

    try {
      source = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.25;
      // Read-only tap: NEVER connect to ctx.destination to avoid double audio or breaking AEC3.
      source.connect(analyser);
    } catch {
      releaseRemoteMonitorContext();
      acquiredCtx = false;
      ctx = null;
      return;
    }

    const timeData = new Float32Array(analyser.fftSize);

    timer = window.setInterval(() => {
      if (disposed || !ctx || !analyser) return;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
        return;
      }
      if (mediaEl.paused || mediaEl.muted) return;

      if (typeof analyser.getFloatTimeDomainData === "function") {
        analyser.getFloatTimeDomainData(timeData);
      } else {
        const bytes = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(bytes);
        for (let i = 0; i < bytes.length; i += 1) {
          timeData[i] = (bytes[i] - 128) / 128;
        }
      }

      let sumSq = 0;
      let peak = 0;
      for (let i = 0; i < timeData.length; i += 1) {
        const v = Math.abs(timeData[i]);
        sumSq += v * v;
        if (v > peak) peak = v;
      }
      const rms = Math.sqrt(sumSq / timeData.length);

      const isSustainedLoud = rms > 0.36 || peak > 0.94;
      if (isSustainedLoud) overloadStreak += 1;
      else overloadStreak = 0;

      let targetVolume = baseVolume;
      if (peak > 0.985 || overloadStreak >= 2) {
        const duckRatio = Math.min(1, 0.26 / Math.max(rms, 0.26));
        targetVolume = Math.max(0.22, Math.min(baseVolume, baseVolume * duckRatio));
      }

      const rate = targetVolume < currentVolume ? 0.55 : 0.14;
      currentVolume += (targetVolume - currentVolume) * rate;
      mediaEl.volume = Math.max(0.15, Math.min(1, Number(currentVolume.toFixed(3))));
    }, 35);
  };

  startMonitor();

  return () => {
    if (disposed) return;
    disposed = true;
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    try {
      source?.disconnect();
      analyser?.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
    if (acquiredCtx) {
      acquiredCtx = false;
      ctx = null;
      releaseRemoteMonitorContext();
    }
  };
}
