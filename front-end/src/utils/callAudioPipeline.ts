"use client";

const OPUS_VOICE_PARAMS: Record<string, string> = {
  minptime: "10",
  useinbandfec: "1",
  usedtx: "1",
  stereo: "0",
  "sprop-stereo": "0",
  maxaveragebitrate: "40000",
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
 * Tune Opus SDP parameters for clean mono speech:
 * enables DTX (silence suppression), in-band FEC, mono channel, and 40 kbps voice target.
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
 * Condition local microphone audio for clear, loud, noise-gated speech:
 * - Preserves browser AEC3 by capturing with echoCancellation/noiseSuppression first.
 * - Only replaces the transmitted track once AudioContext is running (never silences on autoplay suspend).
 * - Disables OS/browser AGC only while our noise-gated compressor/limiter is active so silence isn't boosted.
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

      // Prevent browser AGC from pumping room noise/echo while our gated leveler is active.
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

      // 85 Hz high-pass cuts fan hum, AC rumble, and desk thumps.
      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 85;
      highpass.Q.value = 0.707;

      // 7.5 kHz low-pass tames harsh mic hiss and high-frequency feedback screech.
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 7500;
      lowpass.Q.value = 0.707;

      // Subtle 2.6 kHz vocal presence boost for crisp, clear speech intelligibility.
      const presence = ctx.createBiquadFilter();
      presence.type = "peaking";
      presence.frequency.value = 2600;
      presence.Q.value = 0.9;
      presence.gain.value = 2.5;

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

      // Speech leveler: brings normal/soft speech up cleanly without pumping noise.
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value = 12;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.18;

      const makeup = ctx.createGain();
      makeup.gain.value = 1.35;

      // Brickwall ceiling limiter: stops clipping and howling spikes at -3 dBFS.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.05;

      const destination = ctx.createMediaStreamDestination();
      destination.channelCount = 1;

      nodes.push(source, highpass, lowpass, presence);
      if (gateNode) nodes.push(gateNode);
      nodes.push(compressor, makeup, limiter, destination);

      source.connect(highpass);
      highpass.connect(lowpass);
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
  let currentVolume = baseVolume;
  let overloadStreak = 0;
  let ctx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let timer: number | null = null;

  mediaEl.volume = baseVolume;

  const startMonitor = () => {
    if (disposed || stream.getAudioTracks().length === 0) return;
    ctx = createAudioContextCompat();
    if (!ctx) return;

    try {
      source = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.25;
      // Read-only tap: NEVER connect to ctx.destination to avoid double audio or breaking AEC3.
      source.connect(analyser);
    } catch {
      void ctx.close().catch(() => {});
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
    if (ctx) {
      void ctx.close().catch(() => {});
      ctx = null;
    }
  };
}
