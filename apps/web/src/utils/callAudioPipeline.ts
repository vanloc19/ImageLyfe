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
        withInserted.push(`a=fmtp:${rtpmapMatch[1]} ${mergeOpusFmtp("")}`);
      }
    }
    return withInserted.join(eol);
  }

  return updated.join(eol);
}

export type HowlingPeak = {
  freq: number;
  peakDb: number;
  prominenceDb: number;
};

/**
 * Detect narrowband acoustic feedback / howling tones in an FFT magnitude spectrum (dBFS).
 * Compares each bin in 700–5800 Hz against neighboring sidebands (bins ±3..±10 away) so
 * broadband speech harmonics are preserved while sharp sinusoidal ringing spikes are caught.
 */
export function detectHowlingPeak(
  freqBinsDb: Float32Array,
  sampleRate: number,
  fftSize: number,
  minPeakDb = -42,
  minProminenceDb = 13.5
): HowlingPeak | null {
  if (!freqBinsDb.length || sampleRate <= 0 || fftSize <= 0) return null;
  const binHz = sampleRate / fftSize;
  const minBin = Math.max(4, Math.floor(700 / binHz));
  const maxBin = Math.min(freqBinsDb.length - 5, Math.ceil(5800 / binHz));
  if (minBin >= maxBin) return null;

  let bestPeak: HowlingPeak | null = null;
  for (let i = minBin; i <= maxBin; i += 1) {
    const val = freqBinsDb[i];
    if (!Number.isFinite(val) || val < minPeakDb) continue;
    // Must be a strict local peak among immediate neighbors
    if (val < freqBinsDb[i - 1] || val < freqBinsDb[i + 1]) continue;

    let neighborSum = 0;
    let neighborCount = 0;
    for (let offset = 3; offset <= 10; offset += 1) {
      const leftIdx = i - offset;
      const rightIdx = i + offset;
      if (leftIdx >= 1 && Number.isFinite(freqBinsDb[leftIdx])) {
        neighborSum += Math.max(-100, freqBinsDb[leftIdx]);
        neighborCount += 1;
      }
      if (rightIdx < freqBinsDb.length && Number.isFinite(freqBinsDb[rightIdx])) {
        neighborSum += Math.max(-100, freqBinsDb[rightIdx]);
        neighborCount += 1;
      }
    }
    if (neighborCount < 4) continue;
    const localFloor = neighborSum / neighborCount;
    const prominence = val - localFloor;
    if (prominence >= minProminenceDb) {
      if (!bestPeak || prominence > bestPeak.prominenceDb) {
        bestPeak = {
          freq: Math.round(i * binHz),
          peakDb: val,
          prominenceDb: prominence,
        };
      }
    }
  }
  return bestPeak;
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
 * Condition local microphone audio for clean, feedback-free speech:
 * - Preserves browser AEC3 + NS + AGC on the captured track.
 * - Cascades 24 dB/oct 95 Hz high-pass + 50 Hz mains hum notch + 300 Hz mud cut + 5.8 kHz low-pass + mild +1 dB presence.
 * - Runs 2 dynamic FFT-driven anti-howling notch filters (Q=14) + fast anti-howl ducking to kill acoustic ringing instantly.
 * - Runs smart voice-band VAD + tonal-howl guard + capped auto-leveler in AudioWorklet.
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
  let howlTimer: number | null = null;
  const nodes: AudioNode[] = [];

  rawTrack.enabled = !muted;

  const removeGestureListeners = () => {
    if (typeof window === "undefined") return;
    window.removeEventListener("pointerdown", handleGesture, true);
    window.removeEventListener("keydown", handleGesture, true);
    window.removeEventListener("touchstart", handleGesture, true);
  };

  const cleanupGraph = () => {
    if (howlTimer !== null) {
      window.clearInterval(howlTimer);
      howlTimer = null;
    }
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

      // Keep browser AEC3 + NS + AGC intact so hardware echo cancellation never resets.
      try {
        await rawTrack.applyConstraints({
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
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

      // 5.8 kHz low-pass removes harsh mic hiss and upper feedback frequencies while keeping voice crisp.
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 5800;
      lowpass.Q.value = 0.707;

      // Mild +1 dB presence lift (kept gentle to avoid exciting 2-4 kHz speaker-mic resonance).
      const presence = ctx.createBiquadFilter();
      presence.type = "peaking";
      presence.frequency.value = 2600;
      presence.Q.value = 0.9;
      presence.gain.value = 1.0;

      // Two dynamic anti-howling notch filters, parked harmlessly at 20 kHz until feedback is detected.
      const howlNotch1 = ctx.createBiquadFilter();
      howlNotch1.type = "notch";
      howlNotch1.frequency.value = 20000;
      howlNotch1.Q.value = 14;

      const howlNotch2 = ctx.createBiquadFilter();
      howlNotch2.type = "notch";
      howlNotch2.frequency.value = 20000;
      howlNotch2.Q.value = 14;

      const antiHowlGain = ctx.createGain();
      antiHowlGain.gain.value = 1.0;

      // Read-only FFT analyser inspecting mic signal before dynamic notches so we catch ringing immediately.
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.2;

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

      // Speech leveler: smooths loud/soft phrases cleanly without pumping background noise.
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value = 10;
      compressor.ratio.value = 3.4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.16;

      const makeup = ctx.createGain();
      makeup.gain.value = 1.06;

      // Brickwall ceiling limiter at -4 dBFS prevents harsh clipping or ear-piercing spikes.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -4.0;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.05;

      const destination = ctx.createMediaStreamDestination();
      destination.channelCount = 1;

      nodes.push(
        source,
        highpass1,
        highpass2,
        humNotch,
        mudCut,
        lowpass,
        presence,
        analyser,
        howlNotch1,
        howlNotch2,
        antiHowlGain
      );
      if (gateNode) nodes.push(gateNode);
      nodes.push(compressor, makeup, limiter, destination);

      source.connect(highpass1);
      highpass1.connect(highpass2);
      highpass2.connect(humNotch);
      humNotch.connect(mudCut);
      mudCut.connect(lowpass);
      lowpass.connect(presence);
      presence.connect(analyser);
      presence.connect(howlNotch1);
      howlNotch1.connect(howlNotch2);
      howlNotch2.connect(antiHowlGain);
      if (gateNode) {
        antiHowlGain.connect(gateNode);
        gateNode.connect(compressor);
      } else {
        antiHowlGain.connect(compressor);
      }
      compressor.connect(makeup);
      makeup.connect(limiter);
      limiter.connect(destination);

      // Real-time anti-howling tracker: locks notch filters onto feedback frequencies & ducks gain fast.
      const freqBins = new Float32Array(analyser.frequencyBinCount);
      const notchSlots = [
        { node: howlNotch1, freq: 0, expiresAt: 0 },
        { node: howlNotch2, freq: 0, expiresAt: 0 },
      ];
      let nextSlot = 0;
      let lastCandidateFreq = 0;
      let candidateStreak = 0;
      let howlHoldUntil = 0;
      let notifiedHowling = false;

      const activeCtx = ctx;
      howlTimer = window.setInterval(() => {
        if (disposed || activeCtx.state !== "running" || muted) return;
        analyser.getFloatFrequencyData(freqBins);
        const now = Date.now();
        const peak = detectHowlingPeak(freqBins, activeCtx.sampleRate, analyser.fftSize);

        if (peak) {
          if (Math.abs(peak.freq - lastCandidateFreq) <= 140) {
            candidateStreak += 1;
          } else {
            lastCandidateFreq = peak.freq;
            candidateStreak = 1;
          }
          if (candidateStreak >= 2) {
            howlHoldUntil = now + 260;
            // Reuse an existing nearby notch slot or allocate the oldest one
            const existing = notchSlots.find(
              (s) => s.freq > 0 && Math.abs(s.freq - peak.freq) <= 120
            );
            const target = existing || notchSlots[nextSlot % notchSlots.length];
            if (!existing) nextSlot += 1;
            target.freq = peak.freq;
            target.expiresAt = now + 4500;
            target.node.frequency.setTargetAtTime(peak.freq, activeCtx.currentTime, 0.01);
          }
        } else {
          candidateStreak = 0;
          lastCandidateFreq = 0;
        }

        // Park expired notch slots out of audible range once howling has been gone for 4.5s
        for (const slot of notchSlots) {
          if (slot.freq > 0 && now > slot.expiresAt) {
            slot.freq = 0;
            slot.node.frequency.setTargetAtTime(20000, activeCtx.currentTime, 0.08);
          }
        }

        const howlingActive = now < howlHoldUntil;
        const targetGain = howlingActive ? 0.14 : 1.0;
        antiHowlGain.gain.setTargetAtTime(
          targetGain,
          activeCtx.currentTime,
          howlingActive ? 0.008 : 0.12
        );

        if (gateNode && howlingActive !== notifiedHowling) {
          notifiedHowling = howlingActive;
          try {
            gateNode.port.postMessage({ type: "howling", active: howlingActive });
          } catch {
            // Ignore port errors during teardown.
          }
        }
      }, 25);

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
 * Read-only remote audio loudness & spectral anti-howl monitor.
 * Keeps playback on the native <audio>/<video> element (preserving browser AEC3 reference)
 * while ducking volume rapidly whenever narrowband acoustic howling or clipping spikes occur.
 */
export function attachRemoteAudioGuard(
  mediaEl: HTMLMediaElement,
  stream: MediaStream,
  baseVolume = 0.85
): () => void {
  let disposed = false;
  let acquiredCtx = false;
  let currentVolume = baseVolume;
  let overloadStreak = 0;
  let howlStreak = 0;
  let howlHoldUntil = 0;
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
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.2;
      // Read-only tap: NEVER connect to ctx.destination to avoid double audio or breaking AEC3.
      source.connect(analyser);
    } catch {
      releaseRemoteMonitorContext();
      acquiredCtx = false;
      ctx = null;
      return;
    }

    const timeData = new Float32Array(analyser.fftSize);
    const freqData = new Float32Array(analyser.frequencyBinCount);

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

      let tonalHowl = false;
      if (typeof analyser.getFloatFrequencyData === "function") {
        analyser.getFloatFrequencyData(freqData);
        const howlPeak = detectHowlingPeak(freqData, ctx.sampleRate, analyser.fftSize, -38, 13.5);
        if (howlPeak) {
          howlStreak += 1;
          if (howlStreak >= 2) {
            tonalHowl = true;
            howlHoldUntil = Date.now() + 240;
          }
        } else {
          howlStreak = 0;
        }
      }

      const isSustainedLoud = rms > 0.30 || peak > 0.90;
      if (isSustainedLoud) overloadStreak += 1;
      else overloadStreak = 0;

      const now = Date.now();
      let targetVolume = baseVolume;
      if (tonalHowl || now < howlHoldUntil) {
        // Cut speaker output immediately to break speaker->mic acoustic feedback loop
        targetVolume = 0.08;
      } else if (peak > 0.96 || overloadStreak >= 2) {
        const duckRatio = Math.min(1, 0.22 / Math.max(rms, 0.22));
        targetVolume = Math.max(0.16, Math.min(baseVolume, baseVolume * duckRatio));
      }

      const rate = targetVolume < currentVolume ? 0.72 : 0.14;
      currentVolume += (targetVolume - currentVolume) * rate;
      mediaEl.volume = Math.max(0.06, Math.min(1, Number(currentVolume.toFixed(3))));
    }, 25);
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
