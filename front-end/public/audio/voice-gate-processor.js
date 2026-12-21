// Adaptive soft-knee speech noise gate running on the Web Audio rendering thread.
class VoiceGateProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.noiseFloorDb = -54;
    this.gateGain = 1;
    this.holdBlocks = 0;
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

    let sumSq = 0;
    for (let i = 0; i < frames; i += 1) {
      const s = primary[i];
      sumSq += s * s;
    }

    const rms = Math.sqrt(sumSq / frames);
    const db = 20 * Math.log10(rms + 1e-7);

    // Track ambient room noise slowly when the input is non-speech / quiet.
    if (db < -32) {
      if (db < this.noiseFloorDb) {
        this.noiseFloorDb += (db - this.noiseFloorDb) * 0.04;
      } else {
        this.noiseFloorDb += (db - this.noiseFloorDb) * 0.002;
      }
      if (this.noiseFloorDb < -66) this.noiseFloorDb = -66;
      if (this.noiseFloorDb > -38) this.noiseFloorDb = -38;
    }

    const openDb = Math.min(-30, Math.max(-48, this.noiseFloorDb + 8));
    const closeDb = openDb - 4;
    const holdLimit = Math.max(1, Math.round((0.18 * sampleRate) / frames));

    let targetGain;
    if (db >= openDb) {
      this.holdBlocks = holdLimit;
      targetGain = 1;
    } else if (this.holdBlocks > 0 && db >= closeDb - 4) {
      this.holdBlocks -= 1;
      targetGain = 1;
    } else if (this.holdBlocks > 0) {
      this.holdBlocks -= 1;
      targetGain = 1;
    } else {
      // Soft-knee attenuation (-24 dB floor) avoids choppy dead-air cuts.
      targetGain = 0.06;
    }

    const blockSeconds = frames / sampleRate;
    const tau = targetGain > this.gateGain ? 0.006 : 0.22;
    const alpha = 1 - Math.exp(-blockSeconds / tau);
    const perSampleStep = (targetGain - this.gateGain) * alpha / frames;

    const outChannels = output.length;
    for (let i = 0; i < frames; i += 1) {
      this.gateGain += perSampleStep;
      let sample = primary[i] * this.gateGain;
      // Gentle soft-clipping guard before downstream compressor/limiter.
      if (sample > 0.92 || sample < -0.92) {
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
