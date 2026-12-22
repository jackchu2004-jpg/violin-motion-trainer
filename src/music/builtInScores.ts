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
  // Measure 1: A4 A4 E5 E5
  { midi: 69, beats: 1 }, { midi: 69, beats: 1 }, { midi: 76, beats: 1 }, { midi: 76, beats: 1 },
  // Measure 2: F#5 F#5 E5(2)
  { midi: 78, beats: 1 }, { midi: 78, beats: 1 }, { midi: 76, beats: 2 },
  // Measure 3: D5 D5 C#5 C#5
  { midi: 74, beats: 1 }, { midi: 74, beats: 1 }, { midi: 73, beats: 1 }, { midi: 73, beats: 1 },
  // Measure 4: B4 B4 A4(2)
  { midi: 71, beats: 1 }, { midi: 71, beats: 1 }, { midi: 69, beats: 2 },
  // Measure 5: E5 E5 D5 D5
  { midi: 76, beats: 1 }, { midi: 76, beats: 1 }, { midi: 74, beats: 1 }, { midi: 74, beats: 1 },
  // Measure 6: C#5 C#5 B4(2)
  { midi: 73, beats: 1 }, { midi: 73, beats: 1 }, { midi: 71, beats: 2 },
  // Measure 7: A4 A4 E5 E5
  { midi: 69, beats: 1 }, { midi: 69, beats: 1 }, { midi: 76, beats: 1 }, { midi: 76, beats: 1 },
  // Measure 8: F#5 F#5 E5(2)
  { midi: 78, beats: 1 }, { midi: 78, beats: 1 }, { midi: 76, beats: 2 },
];

// 2. Ode to Joy (D Major 1st position — D & A strings)
const odeSeq = [
  // M1: F#4 F#4 G4 A4
  { midi: 66, beats: 1 }, { midi: 66, beats: 1 }, { midi: 67, beats: 1 }, { midi: 69, beats: 1 },
  // M2: A4 G4 F#4 E4
  { midi: 69, beats: 1 }, { midi: 67, beats: 1 }, { midi: 66, beats: 1 }, { midi: 64, beats: 1 },
  // M3: D4 D4 E4 F#4
  { midi: 62, beats: 1 }, { midi: 62, beats: 1 }, { midi: 64, beats: 1 }, { midi: 66, beats: 1 },
  // M4: F#4(1.5) E4(0.5) E4(2)
  { midi: 66, beats: 1.5 }, { midi: 64, beats: 0.5 }, { midi: 64, beats: 2 },
  // M5: F#4 F#4 G4 A4
  { midi: 66, beats: 1 }, { midi: 66, beats: 1 }, { midi: 67, beats: 1 }, { midi: 69, beats: 1 },
  // M6: A4 G4 F#4 E4
  { midi: 69, beats: 1 }, { midi: 67, beats: 1 }, { midi: 66, beats: 1 }, { midi: 64, beats: 1 },
  // M7: D4 D4 E4 F#4
  { midi: 62, beats: 1 }, { midi: 62, beats: 1 }, { midi: 64, beats: 1 }, { midi: 66, beats: 1 },
  // M8: E4(1.5) D4(0.5) D4(2)
  { midi: 64, beats: 1.5 }, { midi: 62, beats: 0.5 }, { midi: 62, beats: 2 },
];

// 3. Four-String Open-String Rhythm & Crossing Etude (G3 D4 A4 E5)
const openStringSeq = [
  // M1: G3(2) G3(2)
  { midi: 55, beats: 2 }, { midi: 55, beats: 2 },
  // M2: D4(2) D4(2)
  { midi: 62, beats: 2 }, { midi: 62, beats: 2 },
  // M3: A4(2) A4(2)
  { midi: 69, beats: 2 }, { midi: 69, beats: 2 },
  // M4: E5(2) E5(2)
  { midi: 76, beats: 2 }, { midi: 76, beats: 2 },
  // M5: G3 D4 A4 E5
  { midi: 55, beats: 1 }, { midi: 62, beats: 1 }, { midi: 69, beats: 1 }, { midi: 76, beats: 1 },
  // M6: E5 A4 D4 G3
  { midi: 76, beats: 1 }, { midi: 69, beats: 1 }, { midi: 62, beats: 1 }, { midi: 55, beats: 1 },
];

// 4. Loin du Bal. (Ernest Gillet — Page 1 Violin Solo Theme, Bb Major 3/4 Tempo di Valzer)
const loinDuBalSeq = [
  // M1-M2 (pizz. pp): F4 quarter, rest, F4 quarter
  { midi: 65, beats: 1 }, { midi: -1, beats: 1 }, { midi: 65, beats: 1 },
  { midi: 65, beats: 1 }, { midi: -1, beats: 1 }, { midi: 65, beats: 1 },
  // M3-M4 (arco cresc.): rest, A4 half | rest, C5 half
  { midi: -1, beats: 1 }, { midi: 69, beats: 2 },
  { midi: -1, beats: 1 }, { midi: 72, beats: 2 },
  // M5-M8: Whispering waltz staccato eighth notes on F4
  { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 },
  { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 },
  { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 },
  { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 },
  // M9-M12: Main theme phrase 1 (F4 x6 | F4 G4 A4 Bb4 C5 D5 | Eb5 Rest Eb5 | D5 dotted half)
  { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 },
  { midi: 65, beats: 0.5 }, { midi: 67, beats: 0.5 }, { midi: 69, beats: 0.5 }, { midi: 70, beats: 0.5 }, { midi: 72, beats: 0.5 }, { midi: 74, beats: 0.5 },
  { midi: 75, beats: 1 }, { midi: -1, beats: 1 }, { midi: 75, beats: 1 },
  { midi: 74, beats: 3 },
  // M13-M16: Main theme phrase 2 (F4 x6 | F4 G4 A4 Bb4 C5 D5 | Eb5 Rest Eb5 | C5 dotted half)
  { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 65, beats: 0.5 },
  { midi: 65, beats: 0.5 }, { midi: 67, beats: 0.5 }, { midi: 69, beats: 0.5 }, { midi: 70, beats: 0.5 }, { midi: 72, beats: 0.5 }, { midi: 74, beats: 0.5 },
  { midi: 75, beats: 1 }, { midi: -1, beats: 1 }, { midi: 75, beats: 1 },
  { midi: 72, beats: 3 },
];

const twinkleBuilt = buildNotes('twinkle', twinkleSeq, 4);
const odeBuilt = buildNotes('ode', odeSeq, 4);
const openBuilt = buildNotes('open', openStringSeq, 4);
const loinBuilt = buildNotes('loindubal', loinDuBalSeq, 3);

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
    id: 'loin-du-bal-waltz',
    title: 'Loin du Bal.（遠離舞會 — 小提琴主題）',
    composer: 'Ernest Gillet (3/4 圓舞曲 · B♭大調)',
    bpm: 138,
    beatsPerMeasure: 3,
    beatUnit: 4,
    totalBeats: loinBuilt.totalBeats,
    notes: loinBuilt.notes,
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
