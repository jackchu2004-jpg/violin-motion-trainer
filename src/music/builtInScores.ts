import type { ParsedScore, ScoreNote } from '../types/violin';
import { assignViolinStringAndFinger, midiToFreq, midiToNoteName } from './noteUtils';

function buildNotes(
  idPrefix: string,
  seq: Array<{ midi: number; beats: number }>,
  beatsPerMeasure: number
): { notes: ScoreNote[]; totalBeats: number } {
  const notes: ScoreNote[] = [];
  let cursor = 0;

  seq.forEach((item, idx) => {
    const isRest = item.midi < 0;
    const measure = Math.floor(cursor / beatsPerMeasure) + 1;
    const sf = isRest ? undefined : assignViolinStringAndFinger(item.midi);

    notes.push({
      id: `${idPrefix}-n${idx}`,
      midi: item.midi,
      isRest,
      pitchName: isRest ? 'Rest' : midiToNoteName(item.midi),
      frequency: isRest ? 0 : midiToFreq(item.midi),
      recommendedString: sf?.string,
      fingerNumber: sf?.finger,
      startBeat: cursor,
      durationBeats: item.beats,
      measure,
    });
    cursor += item.beats;
  });

  return { notes, totalBeats: cursor };
}

// 1. Twinkle, Twinkle, Little Star (A Major — Suzuki Book 1 classic, A & E strings)
const twinkleSeq = [
  { midi: 69, beats: 1 }, { midi: 69, beats: 1 }, { midi: 76, beats: 1 }, { midi: 76, beats: 1 },
  { midi: 78, beats: 1 }, { midi: 78, beats: 1 }, { midi: 76, beats: 2 },
  { midi: 74, beats: 1 }, { midi: 74, beats: 1 }, { midi: 73, beats: 1 }, { midi: 73, beats: 1 },
  { midi: 71, beats: 1 }, { midi: 71, beats: 1 }, { midi: 69, beats: 2 },
  { midi: 76, beats: 1 }, { midi: 76, beats: 1 }, { midi: 74, beats: 1 }, { midi: 74, beats: 1 },
  { midi: 73, beats: 1 }, { midi: 73, beats: 1 }, { midi: 71, beats: 2 },
  { midi: 69, beats: 1 }, { midi: 69, beats: 1 }, { midi: 76, beats: 1 }, { midi: 76, beats: 1 },
  { midi: 78, beats: 1 }, { midi: 78, beats: 1 }, { midi: 76, beats: 2 },
];

// 2. Ode to Joy (D Major 1st position — D & A strings)
const odeSeq = [
  { midi: 66, beats: 1 }, { midi: 66, beats: 1 }, { midi: 67, beats: 1 }, { midi: 69, beats: 1 },
  { midi: 69, beats: 1 }, { midi: 67, beats: 1 }, { midi: 66, beats: 1 }, { midi: 64, beats: 1 },
  { midi: 62, beats: 1 }, { midi: 62, beats: 1 }, { midi: 64, beats: 1 }, { midi: 66, beats: 1 },
  { midi: 66, beats: 1.5 }, { midi: 64, beats: 0.5 }, { midi: 64, beats: 2 },
  { midi: 66, beats: 1 }, { midi: 66, beats: 1 }, { midi: 67, beats: 1 }, { midi: 69, beats: 1 },
  { midi: 69, beats: 1 }, { midi: 67, beats: 1 }, { midi: 66, beats: 1 }, { midi: 64, beats: 1 },
  { midi: 62, beats: 1 }, { midi: 62, beats: 1 }, { midi: 64, beats: 1 }, { midi: 66, beats: 1 },
  { midi: 64, beats: 1.5 }, { midi: 62, beats: 0.5 }, { midi: 62, beats: 2 },
];

// 3. Four-String Open-String Rhythm & Crossing Etude (G3 D4 A4 E5)
const openStringSeq = [
  { midi: 55, beats: 2 }, { midi: 55, beats: 2 },
  { midi: 62, beats: 2 }, { midi: 62, beats: 2 },
  { midi: 69, beats: 2 }, { midi: 69, beats: 2 },
  { midi: 76, beats: 2 }, { midi: 76, beats: 2 },
  { midi: 55, beats: 1 }, { midi: 62, beats: 1 }, { midi: 69, beats: 1 }, { midi: 76, beats: 1 },
  { midi: 76, beats: 1 }, { midi: 69, beats: 1 }, { midi: 62, beats: 1 }, { midi: 55, beats: 1 },
];

const twinkleBuilt = buildNotes('twinkle', twinkleSeq, 4);
const odeBuilt = buildNotes('ode', odeSeq, 4);
const openBuilt = buildNotes('open', openStringSeq, 4);

export const BUILT_IN_SCORES: ParsedScore[] = [
  {
    id: 'twinkle-a-major',
    title: '小星星（A 大調初學版）',
    composer: '鈴木第一冊經典主題',
    bpm: 84,
    beatsPerMeasure: 4,
    beatUnit: 4,
    totalBeats: twinkleBuilt.totalBeats,
    notes: twinkleBuilt.notes,
    sourceType: 'builtin',
  },
  {
    id: 'ode-to-joy-d-major',
    title: '歡樂頌（D 大調第一把位）',
    composer: 'Beethoven',
    bpm: 92,
    beatsPerMeasure: 4,
    beatUnit: 4,
    totalBeats: odeBuilt.totalBeats,
    notes: odeBuilt.notes,
    sourceType: 'builtin',
  },
  {
    id: 'open-string-crossing',
    title: '四弦空弦節拍與換弦練習曲',
    composer: 'G · D · A · E 基本功',
    bpm: 72,
    beatsPerMeasure: 4,
    beatUnit: 4,
    totalBeats: openBuilt.totalBeats,
    notes: openBuilt.notes,
    sourceType: 'builtin',
  },
];
