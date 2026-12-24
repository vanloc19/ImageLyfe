// Smart voice-band VAD, anti-howling tonal feedback guard, adaptive noise gate,
// and speech-only auto-leveler running on the Web Audio rendering thread (zero external deps).
class VoiceGateProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.noiseFloorDb = -54;
    this.speechLevelDb = -22;
    this.gateGain = 0.015;
    this.levelGain = 1.0;
    this.holdBlocks = 0;
    this.isSpeechOpen = false;

    // External howling signal from main-thread FFT analyser
    this.externalHowling = false;

    // Pure-tone / acoustic howling & steady background-playback detectors
    this.prevRms = 0;
    this.prevZcr = 0;
    this.tonalStreak = 0;
    this.steadyStreak = 0;

    // 2-stage low-band splitter (<260 Hz) + voice upper limit (3600 Hz)
    this.lpLow1 = 0;
    this.lpLow2 = 0;
    this.lpVoice = 0;
    this.prevSample = 0;

    const sr = typeof sampleRate === "number" && sampleRate > 0 ? sampleRate : 48000;
    this.alphaLow = 1 - Math.exp((-2 * Math.PI * 260) / sr);
    this.alphaVoice = 1 - Math.exp((-2 * Math.PI * 3600) / sr);

    if (this.port) {
      this.port.onmessage = (event) => {
        if (event.data && event.data.type === "howling") {
          this.externalHowling = Boolean(event.data.active);
          if (this.externalHowling && this.levelGain > 1.0) {
            this.levelGain = 1.0;
          }
        }
      };
    }
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) {
      return true;
    }

    const primary = input[0];
    const frames = primary.length;
    if (!frames) return true;

    const sr = typeof sampleRate === "number" && sampleRate > 0 ? sampleRate : 48000;
    const blockSeconds = frames / sr;

    let lowEnergy = 0;
    let voiceEnergy = 0;
    let highEnergy = 0;
    let totalEnergy = 0;
    let peak = 0;
    let zeroCrossings = 0;

    let lpLow1 = this.lpLow1;
    let lpLow2 = this.lpLow2;
    let lpVoice = this.lpVoice;
    let prev = this.prevSample;
    const aLow = this.alphaLow;
    const aVoice = this.alphaVoice;

    for (let i = 0; i < frames; i += 1) {
      const s = primary[i];
      const absS = s < 0 ? -s : s;
      if (absS > peak) peak = absS;
      totalEnergy += s * s;

      lpLow1 += aLow * (s - lpLow1);
      lpLow2 += aLow * (lpLow1 - lpLow2);
      lpVoice += aVoice * (s - lpVoice);

      const lowSample = lpLow2;
      const highSample = s - lpVoice;
      const voiceSample = lpVoice - lpLow2;

      lowEnergy += lowSample * lowSample;
      voiceEnergy += voiceSample * voiceSample;
      highEnergy += highSample * highSample;

      if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) {
        zeroCrossings += 1;
      }
      prev = s;
    }

    this.lpLow1 = lpLow1;
    this.lpLow2 = lpLow2;
    this.lpVoice = lpVoice;
    this.prevSample = prev;

    const totalRms = Math.sqrt(totalEnergy / frames);
    const voiceRms = Math.sqrt(voiceEnergy / frames);
    const voiceDb = 20 * Math.log10(voiceRms + 1e-7);
    const bandSum = lowEnergy + voiceEnergy + highEnergy + 1e-12;
    const voiceShare = voiceEnergy / bandSum;
    const zcr = zeroCrossings / frames;
    const crestFactor = totalRms > 1e-5 ? peak / totalRms : 3.0;
    const rmsRelDelta = Math.abs(totalRms - this.prevRms) / (this.prevRms + 1e-4);
    const zcrDelta = Math.abs(zcr - this.prevZcr);
    this.prevRms = totalRms;
    this.prevZcr = zcr;

    // Narrowband acoustic feedback / howling signature:
    // Pure or near-pure sine wave has crestFactor near sqrt(2) (<= 1.68), stable ZCR, and flat envelope.
    const looksLikeHowlBlock =
      totalRms > 0.012 &&
      crestFactor <= 1.68 &&
      zcr >= 0.025 &&
      zcrDelta <= 0.022 &&
      rmsRelDelta <= 0.25;
    if (looksLikeHowlBlock) {
      this.tonalStreak = Math.min(80, this.tonalStreak + 1);
    } else {
      this.tonalStreak = Math.max(0, this.tonalStreak - 2);
    }
    const isHowling = this.externalHowling || this.tonalStreak >= 14;

    // Continuous non-modulated ambient playback (e.g., nearby phone/laptop video or fan)
    // stays at steady level for >1s without speech syllable modulation.
    const looksSteadyBackground =
      totalRms > 0.004 && rmsRelDelta < 0.14 && zcrDelta < 0.045;
    if (looksSteadyBackground) {
      this.steadyStreak = Math.min(600, this.steadyStreak + 1);
    } else {
      this.steadyStreak = Math.max(0, this.steadyStreak - 4);
    }
    const steadyBlocksThreshold = Math.round((1.1 * sr) / frames);
    const isSteadyBackground = this.steadyStreak >= steadyBlocksThreshold;

    // Speech vs junk-noise discrimination:
    // - AC hum / desk thumps / wind have low ZCR (<0.008) & heavy sub-260Hz energy
    // - Mic static / hiss / fan rush have high ZCR (>0.38) & heavy >3.6kHz energy
    // - Acoustic howling is rejected immediately via tonal crest/ZCR lock + main-thread FFT flag
    const looksLikeVoice =
      !isHowling && voiceShare >= 0.48 && zcr >= 0.008 && zcr <= 0.36;

    // Track ambient noise floor during non-speech, quiet blocks, OR prolonged steady background audio
    // so nearby constant video/fan playback raises the floor (up to -24 dBFS) instead of bleeding through.
    if (!looksLikeVoice || voiceDb < -30 || isSteadyBackground) {
      const adaptRate =
        voiceDb < this.noiseFloorDb
          ? 0.05
          : isSteadyBackground
          ? 0.012
          : 0.003;
      this.noiseFloorDb += (voiceDb - this.noiseFloorDb) * adaptRate;
      if (this.noiseFloorDb < -68) this.noiseFloorDb = -68;
      if (this.noiseFloorDb > -24) this.noiseFloorDb = -24;
    }

    const openDb = Math.min(-18, Math.max(-44, this.noiseFloorDb + 11));
    const closeDb = openDb - 5;
    const holdLimit = Math.max(1, Math.round((0.2 * sr) / frames));

    let speechActive = false;
    if (isHowling) {
      this.isSpeechOpen = false;
      this.holdBlocks = 0;
      speechActive = false;
    } else if (looksLikeVoice && voiceDb >= openDb) {
      this.isSpeechOpen = true;
      this.holdBlocks = holdLimit;
      speechActive = true;
    } else if (this.isSpeechOpen && looksLikeVoice && voiceDb >= closeDb) {
      this.holdBlocks = Math.max(this.holdBlocks, Math.round(holdLimit * 0.55));
      speechActive = true;
    } else if (this.holdBlocks > 0) {
      this.holdBlocks -= 1;
      speechActive = true;
    } else {
      this.isSpeechOpen = false;
    }

    // Speech-only gentle auto-leveler: capped at +4.5 dB (prevents feedback loop runaway)
    // and immediately resets toward <= 1.0 whenever howling is detected.
    if (isHowling) {
      const dropAlpha = 1 - Math.exp(-blockSeconds / 0.02);
      this.levelGain += (0.6 - this.levelGain) * dropAlpha;
    } else if (speechActive && looksLikeVoice && voiceDb >= openDb && !isSteadyBackground) {
      this.speechLevelDb += (voiceDb - this.speechLevelDb) * 0.05;
      const desiredDb = Math.max(-3.0, Math.min(4.5, -20 - this.speechLevelDb));
      const targetLevel = Math.pow(10, desiredDb / 20);
      const levelTau = targetLevel < this.levelGain ? 0.035 : 0.3;
      const levelAlpha = 1 - Math.exp(-blockSeconds / levelTau);
      this.levelGain += (targetLevel - this.levelGain) * levelAlpha;
    }

    // Deep clean floor (-38 dB when closed, -42 dB on howling) so noise/howl is killed & Opus DTX engages.
    const targetGate = isHowling ? 0.008 : speechActive ? 1.0 : 0.012;
    const gateTau = isHowling ? 0.004 : targetGate > this.gateGain ? 0.006 : 0.16;
    const gateAlpha = 1 - Math.exp(-blockSeconds / gateTau);
    const perSampleGateStep = ((targetGate - this.gateGain) * gateAlpha) / frames;
    const levelGain = this.levelGain;

    const outChannels = output.length;
    for (let i = 0; i < frames; i += 1) {
      this.gateGain += perSampleGateStep;
      let sample = primary[i] * this.gateGain * levelGain;
      // Smooth soft-clip guard before downstream limiter prevents harsh digital crackle
      if (sample > 0.85 || sample < -0.85) {
        sample = Math.tanh(sample);
      }
      for (let ch = 0; ch < outChannels; ch += 1) {
        output[ch][i] = sample;
      }
    }

    return true;
  }
}

registerProcessor("voice-gate-processor", VoiceGateProcessor);
