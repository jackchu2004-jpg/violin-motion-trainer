import { describe, expect, it } from 'vitest';
import { detectPitchFromBuffer, OPEN_STRING_FREQS } from '../pitchDetector';
import type { ViolinString } from '../../types/violin';

function generateSine(freq: number, sampleRate = 44100, length = 2048, amp = 0.25): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    buf[i] = amp * Math.sin((2 * Math.PI * freq * i) / sampleRate);
  }
  return buf;
}

describe('detectPitchFromBuffer (violin open strings)', () => {
  const sampleRate = 44100;

  for (const str of ['G', 'D', 'A', 'E'] as ViolinString[]) {
    it(`accurately detects open ${str} string (${OPEN_STRING_FREQS[str]} Hz)`, () => {
      const targetFreq = OPEN_STRING_FREQS[str];
      const buf = generateSine(targetFreq, sampleRate);
      const res = detectPitchFromBuffer(buf, sampleRate);
      expect(res.detectedString).toBe(str);
      expect(res.frequency).not.toBeNull();
      expect(Math.abs(res.frequency! - targetFreq)).toBeLessThan(3);
      expect(Math.abs(res.centsOff ?? 99)).toBeLessThan(15);
    });
  }

  it('returns null on silence / low RMS noise', () => {
    const silence = new Float32Array(2048);
    const res = detectPitchFromBuffer(silence, sampleRate);
    expect(res.detectedString).toBeNull();
    expect(res.frequency).toBeNull();
  });
});
