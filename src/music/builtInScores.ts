import type { ParsedScore, ScoreNote, ViolinString } from '../types/violin';
import { assignViolinStringAndFinger, midiToFreq, midiToNoteName } from './noteUtils';

function buildNotes(
  idPrefix: string,
  seq: Array<{ midi: number; beats: number; string?: ViolinString }>,
  beatsPerMeasure: number
): { notes: ScoreNote[]; totalBeats: number } {
  const notes: ScoreNote[] = [];
  let cursor = 0;

  seq.forEach((item, idx) => {
    const isRest = item.midi < 0;
    const measure = Math.floor(cursor / beatsPerMeasure) + 1;
    const sf = isRest ? undefined : assignViolinStringAndFinger(item.midi, item.string);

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

// 4. D Major 1-Octave Fingered Scale + Arpeggio (D & A strings, High-2 finger pattern: 0-1-2-3)
const dMajorScaleSeq = [
  { midi: 62, beats: 1 }, { midi: 64, beats: 1 }, { midi: 66, beats: 1 }, { midi: 67, beats: 1 },
  { midi: 69, beats: 1 }, { midi: 71, beats: 1 }, { midi: 73, beats: 1 }, { midi: 74, beats: 1 },
  { midi: 74, beats: 1 }, { midi: 73, beats: 1 }, { midi: 71, beats: 1 }, { midi: 69, beats: 1 },
  { midi: 67, beats: 1 }, { midi: 66, beats: 1 }, { midi: 64, beats: 1 }, { midi: 62, beats: 1 },
  { midi: 62, beats: 1 }, { midi: 66, beats: 1 }, { midi: 69, beats: 1 }, { midi: 74, beats: 1 },
  { midi: 69, beats: 1 }, { midi: 66, beats: 1 }, { midi: 62, beats: 2 },
];

// 5. A Major 1-Octave Fingered Scale + Arpeggio (A & E strings, High-2 finger pattern: 0-1-2-3)
const aMajorScaleSeq = [
  { midi: 69, beats: 1 }, { midi: 71, beats: 1 }, { midi: 73, beats: 1 }, { midi: 74, beats: 1 },
  { midi: 76, beats: 1 }, { midi: 78, beats: 1 }, { midi: 80, beats: 1 }, { midi: 81, beats: 1 },
  { midi: 81, beats: 1 }, { midi: 80, beats: 1 }, { midi: 78, beats: 1 }, { midi: 76, beats: 1 },
  { midi: 74, beats: 1 }, { midi: 73, beats: 1 }, { midi: 71, beats: 1 }, { midi: 69, beats: 1 },
  { midi: 69, beats: 1 }, { midi: 73, beats: 1 }, { midi: 76, beats: 1 }, { midi: 81, beats: 1 },
  { midi: 76, beats: 1 }, { midi: 73, beats: 1 }, { midi: 69, beats: 2 },
];

// 6. G Major 2-Octave All-4-String Fingered Scale (High-2 on G/D -> Low-2 on A/E)
const gMajor2OctScaleSeq = [
  { midi: 55, beats: 1 }, { midi: 57, beats: 1 }, { midi: 59, beats: 1 }, { midi: 60, beats: 1 },
  { midi: 62, beats: 1 }, { midi: 64, beats: 1 }, { midi: 66, beats: 1 }, { midi: 67, beats: 1 },
  { midi: 69, beats: 1 }, { midi: 71, beats: 1 }, { midi: 72, beats: 1 }, { midi: 74, beats: 1 },
  { midi: 76, beats: 1 }, { midi: 78, beats: 1 }, { midi: 79, beats: 2 },
  { midi: 78, beats: 1 }, { midi: 76, beats: 1 }, { midi: 74, beats: 1 }, { midi: 72, beats: 1 },
  { midi: 71, beats: 1 }, { midi: 69, beats: 1 }, { midi: 67, beats: 1 }, { midi: 66, beats: 1 },
  { midi: 64, beats: 1 }, { midi: 62, beats: 1 }, { midi: 60, beats: 1 }, { midi: 59, beats: 1 },
  { midi: 57, beats: 2 }, { midi: 55, beats: 2 },
];

// 7. C Major Low-2 & 4th-Finger Strengthening Scale (Explicit 4th finger on G/D/A + open E check)
const cMajor4thScaleSeq: Array<{ midi: number; beats: number; string?: ViolinString }> = [
  { midi: 60, beats: 1, string: 'G' }, { midi: 62, beats: 1, string: 'G' },
  { midi: 64, beats: 1, string: 'D' }, { midi: 65, beats: 1, string: 'D' },
  { midi: 67, beats: 1, string: 'D' }, { midi: 69, beats: 1, string: 'D' },
  { midi: 71, beats: 1, string: 'A' }, { midi: 72, beats: 1, string: 'A' },
  { midi: 74, beats: 1, string: 'A' }, { midi: 76, beats: 1, string: 'A' },
  { midi: 76, beats: 1, string: 'E' }, { midi: 74, beats: 1, string: 'A' },
  { midi: 72, beats: 1, string: 'A' }, { midi: 71, beats: 1, string: 'A' },
  { midi: 69, beats: 1, string: 'D' }, { midi: 67, beats: 1, string: 'D' },
  { midi: 65, beats: 1, string: 'D' }, { midi: 64, beats: 1, string: 'D' },
  { midi: 62, beats: 1, string: 'G' }, { midi: 60, beats: 1, string: 'G' },
];

const twinkleBuilt = buildNotes('twinkle', twinkleSeq, 4);
const odeBuilt = buildNotes('ode', odeSeq, 4);
const openBuilt = buildNotes('open', openStringSeq, 4);
const dMajorBuilt = buildNotes('scale-d', dMajorScaleSeq, 4);
const aMajorBuilt = buildNotes('scale-a', aMajorScaleSeq, 4);
const gMajor2OctBuilt = buildNotes('scale-g2', gMajor2OctScaleSeq, 4);
const cMajor4thBuilt = buildNotes('scale-c4', cMajor4thScaleSeq, 4);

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
    id: 'scale-d-major-1oct',
    title: '音階練習：D 大調單八度按弦音階（D·A 弦高2指手型）',
    composer: '第一把位基礎音階與琶音',
    bpm: 72,
    beatsPerMeasure: 4,
    beatUnit: 4,
    totalBeats: dMajorBuilt.totalBeats,
    notes: dMajorBuilt.notes,
    sourceType: 'builtin',
  },
  {
    id: 'scale-a-major-1oct',
    title: '音階練習：A 大調單八度按弦音階（A·E 弦高2指手型）',
    composer: '鈴木第一冊對應音階與琶音',
    bpm: 72,
    beatsPerMeasure: 4,
    beatUnit: 4,
    totalBeats: aMajorBuilt.totalBeats,
    notes: aMajorBuilt.notes,
    sourceType: 'builtin',
  },
  {
    id: 'scale-g-major-2oct',
    title: '音階練習：G 大調雙八度四弦按弦音階（全四弦高低2指切換）',
    composer: 'G·D·A·E 全把位音階',
    bpm: 76,
    beatsPerMeasure: 4,
    beatUnit: 4,
    totalBeats: gMajor2OctBuilt.totalBeats,
    notes: gMajor2OctBuilt.notes,
    sourceType: 'builtin',
  },
  {
    id: 'scale-c-major-4th-finger',
    title: '音階練習：C 大調低2指與四指（小指）強化按弦音階',
    composer: '低2指 × 4指同音校正練習',
    bpm: 68,
    beatsPerMeasure: 4,
    beatUnit: 4,
    totalBeats: cMajor4thBuilt.totalBeats,
    notes: cMajor4thBuilt.notes,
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
