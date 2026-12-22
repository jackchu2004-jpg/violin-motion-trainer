import type { PitchResult, ViolinString } from '../types/violin';

export const OPEN_STRING_FREQS: Record<ViolinString, number> = {
  G: 196.0,
  D: 293.66,
  A: 440.0,
  E: 659.25,
};

const MIN_FREQ = 170;
const MAX_FREQ = 740;
const RMS_GATE = 0.012;
const YIN_THRESHOLD = 0.18;

/**
 * Pure YIN-based pitch detector tuned for violin open strings (G3..E5).
 */
export function detectPitchFromBuffer(
  buffer: Float32Array,
  sampleRate: number
): PitchResult {
  const n = buffer.length;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    sumSq += buffer[i] * buffer[i];
  }
  const rms = Math.sqrt(sumSq / Math.max(n, 1));
  if (rms < RMS_GATE) {
    return {
      detectedString: null,
      frequency: null,
      centsOff: null,
      clarity: 0,
      rms,
    };
  }

  const minTau = Math.max(2, Math.floor(sampleRate / MAX_FREQ));
  const maxTau = Math.min(Math.floor(n / 2) - 1, Math.ceil(sampleRate / MIN_FREQ));
  if (maxTau <= minTau) {
    return { detectedString: null, frequency: null, centsOff: null, clarity: 0, rms };
  }

  const diff = new Float32Array(maxTau + 1);
  const cmnd = new Float32Array(maxTau + 1);
  cmnd[0] = 1;

  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    let d = 0;
    const limit = n - maxTau;
    for (let i = 0; i < limit; i++) {
      const delta = buffer[i] - buffer[i + tau];
      d += delta * delta;
    }
    diff[tau] = d;
    runningSum += d;
    cmnd[tau] = runningSum > 0 ? (d * tau) / runningSum : 1;
  }

  // Find first local minimum below YIN_THRESHOLD in [minTau, maxTau]
  let bestTau = -1;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (cmnd[tau] < YIN_THRESHOLD) {
      while (tau + 1 <= maxTau && cmnd[tau + 1] < cmnd[tau]) {
        tau++;
      }
      bestTau = tau;
      break;
    }
  }

  // Fallback to global minimum in valid range
  if (bestTau === -1) {
    let minVal = Infinity;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (cmnd[tau] < minVal) {
        minVal = cmnd[tau];
        bestTau = tau;
      }
    }
    if (minVal > 0.35 || bestTau === -1) {
      return {
        detectedString: null,
        frequency: null,
        centsOff: null,
        clarity: Math.max(0, 1 - minVal),
        rms,
      };
    }
  }

  // Parabolic interpolation around bestTau
  let refinedTau = bestTau;
  if (bestTau > minTau && bestTau < maxTau) {
    const s0 = cmnd[bestTau - 1];
    const s1 = cmnd[bestTau];
    const s2 = cmnd[bestTau + 1];
    const denom = 2 * (s0 - 2 * s1 + s2);
    if (Math.abs(denom) > 1e-8) {
      refinedTau = bestTau + (s0 - s2) / denom;
    }
  }

  const frequency = sampleRate / refinedTau;
  const clarity = Math.max(0, Math.min(1, 1 - cmnd[bestTau]));

  // Match nearest violin open string
  let nearest: ViolinString = 'A';
  let minAbsCents = Infinity;
  let signedCents = 0;

  for (const str of ['G', 'D', 'A', 'E'] as ViolinString[]) {
    const cents = 1200 * Math.log2(frequency / OPEN_STRING_FREQS[str]);
    if (Math.abs(cents) < minAbsCents) {
      minAbsCents = Math.abs(cents);
      signedCents = cents;
      nearest = str;
    }
  }

  const detectedString = minAbsCents <= 65 && clarity >= 0.65 ? nearest : null;

  return {
    detectedString,
    frequency,
    centsOff: detectedString ? Math.round(signedCents) : null,
    clarity,
    rms,
  };
}

export class MicrophonePitchMonitor {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private buffer: Float32Array | null = null;
  private running = false;

  async start(existingStream?: MediaStream): Promise<boolean> {
    try {
      if (this.running) return true;
      const stream =
        existingStream ??
        (await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        }));
      this.stream = existingStream ? null : stream;
      const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioContextCtor();
      const source = this.audioCtx.createMediaStreamSource(stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 2048;
      source.connect(this.analyser);
      this.buffer = new Float32Array(this.analyser.fftSize);
      this.running = true;
      return true;
    } catch {
      return false;
    }
  }

  sample(): PitchResult {
    if (!this.running || !this.analyser || !this.buffer || !this.audioCtx) {
      return {
        detectedString: null,
        frequency: null,
        centsOff: null,
        clarity: 0,
        rms: 0,
      };
    }
    this.analyser.getFloatTimeDomainData(this.buffer);
    return detectPitchFromBuffer(this.buffer, this.audioCtx.sampleRate);
  }

  stop(): void {
    this.running = false;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.buffer = null;
  }
}
