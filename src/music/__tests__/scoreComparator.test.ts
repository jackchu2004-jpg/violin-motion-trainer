import { describe, expect, it } from 'vitest';
import type { ParsedScore, PitchResult } from '../../types/violin';
import { ScoreComparator } from '../scoreComparator';
import { midiToFreq } from '../noteUtils';

const miniScore: ParsedScore = {
  id: 'mini',
  title: '測試兩音譜',
  bpm: 60, // 1 beat = 1000 ms for easy exact timing math
  beatsPerMeasure: 4,
  beatUnit: 4,
  totalBeats: 4,
  sourceType: 'builtin',
  notes: [
    {
      id: 'n1',
      midi: 69, // A4 = 440 Hz
      isRest: false,
      pitchName: 'A4',
      frequency: midiToFreq(69),
      recommendedString: 'A',
      fingerNumber: 0,
      startBeat: 0,
      durationBeats: 2,
      measure: 1,
    },
    {
      id: 'n2',
      midi: 76, // E5 = 659.25 Hz
      isRest: false,
      pitchName: 'E5',
      frequency: midiToFreq(76),
      recommendedString: 'E',
      fingerNumber: 0,
      startBeat: 2,
      durationBeats: 2,
      measure: 1,
    },
  ],
};

function makePitch(freq: number | null, midiNote?: number): PitchResult {
  return {
    detectedString: null,
    frequency: freq,
    centsOff: null,
    midiNote: midiNote ?? null,
    clarity: freq ? 0.92 : 0,
    rms: freq ? 0.08 : 0,
  };
}

describe('ScoreComparator (pitch & tempo comparison)', () => {
  it('grades accurate on-beat pitch as in-tune and on-beat', () => {
    const comp = new ScoreComparator(miniScore, 1.0);
    // Play A4 accurately right on beat 0.02
    comp.ingestPitch(0.02, makePitch(440.5, 69));
    comp.ingestPitch(0.5, makePitch(440.0, 69));
    comp.ingestPitch(1.2, makePitch(439.5, 69));
    // Brief bow lift then E5 right on beat 2.03
    comp.ingestPitch(1.9, makePitch(null));
    comp.ingestPitch(2.03, makePitch(659.25, 76));
    comp.ingestPitch(2.6, makePitch(659.0, 76));
    comp.ingestPitch(4.1, makePitch(null));

    const summary = comp.summarize();
    expect(summary.evaluatedNotes).toBe(2);
    expect(summary.inTuneRatio).toBe(1);
    expect(summary.onBeatRatio).toBe(1);
    expect(summary.intonationScore).toBeGreaterThanOrEqual(92);
    expect(summary.rhythmScore).toBeGreaterThanOrEqual(92);
  });

  it('detects flat intonation and dragged onset timing and reports problem measures', () => {
    const comp = new ScoreComparator(miniScore, 1.0);
    // Dragged by +250ms (starts at beat 0.25) and flat by -35 cents
    const flatA4 = 440 * Math.pow(2, -35 / 1200);
    comp.ingestPitch(0.05, makePitch(null));
    comp.ingestPitch(0.25, makePitch(flatA4, 69));
    comp.ingestPitch(0.8, makePitch(flatA4, 69));
    comp.ingestPitch(2.1, makePitch(null));

    const summary = comp.summarize();
    expect(summary.evaluatedNotes).toBe(1);
    expect(summary.inTuneRatio).toBe(0);
    expect(summary.onBeatRatio).toBe(0);
    expect(summary.pitchTendency).toContain('偏低');
    expect(summary.rhythmTendency).toContain('拖拍');
    expect(summary.problemMeasures.length).toBeGreaterThan(0);
  });
});
