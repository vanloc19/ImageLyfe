// Smart voice-band VAD, adaptive soft-knee noise gate, and speech-only auto-leveler
// running on the Web Audio rendering thread (zero external dependencies).
class VoiceGateProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.noiseFloorDb = -56;
    this.speechLevelDb = -22;
    this.gateGain = 0.015;
    this.levelGain = 1.0;
    this.holdBlocks = 0;
    this.isSpeechOpen = false;

    // 2-stage low-band splitter (<260 Hz) + voice upper limit (3600 Hz)
    this.lpLow1 = 0;
    this.lpLow2 = 0;
    this.lpVoice = 0;
    this.prevSample = 0;

    const sr = typeof sampleRate === "number" && sampleRate > 0 ? sampleRate : 48000;
    this.alphaLow = 1 - Math.exp((-2 * Math.PI * 260) / sr);
    this.alphaVoice = 1 - Math.exp((-2 * Math.PI * 3600) / sr);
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
    let zeroCrossings = 0;

    let lpLow1 = this.lpLow1;
    let lpLow2 = this.lpLow2;
    let lpVoice = this.lpVoice;
    let prev = this.prevSample;
    const aLow = this.alphaLow;
    const aVoice = this.alphaVoice;

    for (let i = 0; i < frames; i += 1) {
      const s = primary[i];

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

    const voiceRms = Math.sqrt(voiceEnergy / frames);
    const voiceDb = 20 * Math.log10(voiceRms + 1e-7);
    const bandSum = lowEnergy + voiceEnergy + highEnergy + 1e-12;
    const voiceShare = voiceEnergy / bandSum;
    const zcr = zeroCrossings / frames;

    // Speech vs junk-noise discrimination:
    // - AC hum / desk thumps / wind have low ZCR (<0.008) & heavy sub-260Hz energy
    // - Mic static / hiss / fan rush have high ZCR (>0.38) & heavy >3.6kHz energy
    // - Human speech concentrates energy in 260-3600 Hz with ZCR in [0.008, 0.38]
    const looksLikeVoice = voiceShare >= 0.45 && zcr >= 0.008 && zcr <= 0.38;

    // Track ambient room noise floor ONLY during non-speech / quiet blocks
    if (!looksLikeVoice || voiceDb < -30) {
      const adaptRate = voiceDb < this.noiseFloorDb ? 0.05 : 0.0025;
      this.noiseFloorDb += (voiceDb - this.noiseFloorDb) * adaptRate;
      if (this.noiseFloorDb < -68) this.noiseFloorDb = -68;
      if (this.noiseFloorDb > -36) this.noiseFloorDb = -36;
    }

    const openDb = Math.min(-26, Math.max(-46, this.noiseFloorDb + 9));
    const closeDb = openDb - 5;
    const holdLimit = Math.max(1, Math.round((0.24 * sr) / frames));

    let speechActive = false;
    if (looksLikeVoice && voiceDb >= openDb) {
      this.isSpeechOpen = true;
      this.holdBlocks = holdLimit;
      speechActive = true;
    } else if (this.isSpeechOpen && looksLikeVoice && voiceDb >= closeDb) {
      this.holdBlocks = Math.max(this.holdBlocks, Math.round(holdLimit * 0.6));
      speechActive = true;
    } else if (this.holdBlocks > 0) {
      this.holdBlocks -= 1;
      speechActive = true;
    } else {
      this.isSpeechOpen = false;
    }

    // Speech-only auto-leveler: raises quiet voices cleanly to -18 dBFS without ever pumping noise
    if (speechActive && looksLikeVoice && voiceDb >= openDb) {
      this.speechLevelDb += (voiceDb - this.speechLevelDb) * 0.06;
      const desiredDb = Math.max(-2.5, Math.min(8.5, -18 - this.speechLevelDb));
      const targetLevel = Math.pow(10, desiredDb / 20);
      const levelTau = targetLevel < this.levelGain ? 0.04 : 0.25;
      const levelAlpha = 1 - Math.exp(-blockSeconds / levelTau);
      this.levelGain += (targetLevel - this.levelGain) * levelAlpha;
    }

    // Deep clean floor (-36.5 dB) when closed so static/hiss is silenced and Opus DTX engages
    const targetGate = speechActive ? 1.0 : 0.015;
    const gateTau = targetGate > this.gateGain ? 0.005 : 0.18;
    const gateAlpha = 1 - Math.exp(-blockSeconds / gateTau);
    const perSampleGateStep = ((targetGate - this.gateGain) * gateAlpha) / frames;
    const levelGain = this.levelGain;

    const outChannels = output.length;
    for (let i = 0; i < frames; i += 1) {
      this.gateGain += perSampleGateStep;
      let sample = primary[i] * this.gateGain * levelGain;
      // Smooth soft-clip guard before downstream limiter prevents harsh digital crackle
      if (sample > 0.88 || sample < -0.88) {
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
