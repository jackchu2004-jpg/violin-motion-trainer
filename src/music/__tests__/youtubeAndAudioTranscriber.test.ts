import { describe, expect, it } from 'vitest';
import { cleanYouTubeMusicTitle, extractYouTubeVideoId } from '../youtubeService';
import {
  decodeWavToMonoFloat32,
  transcribeAudioSamplesToScore,
} from '../audioToScoreTranscriber';
import { midiToFreq } from '../noteUtils';

function encodeMono16BitWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const dataSize = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return buf;
}

describe('YouTube URL parser & Audio-to-Score DSP transcriber', () => {
  it('extracts 11-char video IDs from standard YouTube URLs and rejects plain song names', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=jNQXAC9IVRw')).toBe('jNQXAC9IVRw');
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=15')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk');
    expect(extractYouTubeVideoId('茉莉花')).toBeNull();
    expect(extractYouTubeVideoId('Canon in D')).toBeNull();
  });

  it('cleans common YouTube title noise cleanly', () => {
    expect(
      cleanYouTubeMusicTitle('Canon in D - Pachelbel [Violin Sheet Music] (Official Video)')
    ).toBe('Canon in D - Pachelbel');
  });

  it('decodes 16-bit PCM WAV and transcribes a 4-note violin melody accurately', () => {
    const sr = 22050;
    const sequence = [69, 71, 73, 74]; // A4, B4, C#5, D5
    const noteDurSec = 0.55;
    const gapSec = 0.08;
    const totalSamples = Math.round((noteDurSec + gapSec) * sequence.length * sr);
    const samples = new Float32Array(totalSamples);

    let cursor = 0;
    for (const midi of sequence) {
      const freq = midiToFreq(midi);
      const nCount = Math.round(noteDurSec * sr);
      for (let i = 0; i < nCount; i++) {
        const t = i / sr;
        // Slight violin vibrato (+-15 cents) + 2nd harmonic
        const vib = Math.sin(2 * Math.PI * 5.5 * t) * 0.006;
        const env = Math.min(1, i / 400) * Math.min(1, (nCount - i) / 400);
        samples[cursor + i] =
          env * (0.35 * Math.sin(2 * Math.PI * freq * (1 + vib) * t) + 0.12 * Math.sin(4 * Math.PI * freq * t));
      }
      cursor += nCount + Math.round(gapSec * sr);
    }

    const wavBuf = encodeMono16BitWav(samples, sr);
    const decoded = decodeWavToMonoFloat32(wavBuf);
    expect(decoded.sampleRate).toBe(sr);

    const score = transcribeAudioSamplesToScore(decoded.samples, decoded.sampleRate, {
      title: 'Test Solo Violin',
    });
    expect(score.sourceType).toBe('youtube-audio');
    const pitches = score.notes.filter((n) => !n.isRest).map((n) => n.pitchName);
    expect(pitches).toEqual(['A4', 'B4', 'C#5', 'D5']);
  });
});
