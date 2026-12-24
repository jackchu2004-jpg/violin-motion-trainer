import type { ViolinString } from '../types/violin';

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'] as const;

const STEP_TO_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

export function midiToFreq(midi: number, a4 = 440): number {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidiFloat(freq: number, a4 = 440): number {
  return 69 + 12 * Math.log2(freq / a4);
}

export function midiToNoteName(midi: number): string {
  if (midi < 0) return 'Rest';
  const rounded = Math.round(midi);
  const octave = Math.floor(rounded / 12) - 1;
  const pc = ((rounded % 12) + 12) % 12;
  return `${NOTE_NAMES[pc]}${octave}`;
}

export function noteNameToMidi(step: string, alter: number, octave: number): number {
  const base = STEP_TO_SEMITONE[step.toUpperCase()] ?? 0;
  return (octave + 1) * 12 + base + alter;
}

export function centsBetween(freqA: number, freqB: number): number {
  if (freqA <= 0 || freqB <= 0) return 0;
  return 1200 * Math.log2(freqA / freqB);
}

export interface ViolinFingerPlacement {
  string: ViolinString;
  finger: 0 | 1 | 2 | 3 | 4;
  semitoneOffset: number;
  fingerLabel: string;
  positionHint: string;
}

const OPEN_STRING_MIDI: Record<ViolinString, number> = {
  G: 55,
  D: 62,
  A: 69,
  E: 76,
};

/**
 * Maps a MIDI note in 1st-position violin range (G3=55 .. B5=83+) to
 * its ergonomic string, beginner finger number (0=open, 1..4), exact semitone offset,
 * and pedagogical fingerboard placement hint (distinguishing low-1, low-2, high-2, 4th finger, etc.).
 * When `preferredString` is supplied and the pitch fits comfortably on that string (0..9 semitones),
 * that string is honored (e.g. D4 on G string -> 4th finger).
 */
export function assignViolinStringAndFinger(
  midi: number,
  preferredString?: ViolinString
): ViolinFingerPlacement {
  let str: ViolinString;
  let openMidi: number;

  if (preferredString) {
    const prefOpen = OPEN_STRING_MIDI[preferredString];
    const diff = Math.round(midi - prefOpen);
    if (diff >= 0 && diff <= 9) {
      str = preferredString;
      openMidi = prefOpen;
    } else if (midi < 62) {
      str = 'G';
      openMidi = 55;
    } else if (midi < 69) {
      str = 'D';
      openMidi = 62;
    } else if (midi < 76) {
      str = 'A';
      openMidi = 69;
    } else {
      str = 'E';
      openMidi = 76;
    }
  } else if (midi < 62) {
    str = 'G';
    openMidi = 55; // G3
  } else if (midi < 69) {
    str = 'D';
    openMidi = 62; // D4
  } else if (midi < 76) {
    str = 'A';
    openMidi = 69; // A4
  } else {
    str = 'E';
    openMidi = 76; // E5
  }

  const semitoneOffset = Math.max(0, Math.round(midi - openMidi));
  let finger: 0 | 1 | 2 | 3 | 4 = 0;
  let fingerLabel = '0';
  let positionHint = '空弦（不按弦）';

  if (semitoneOffset === 0) {
    finger = 0;
    fingerLabel = '0';
    positionHint = '空弦（不按弦）';
  } else if (semitoneOffset === 1) {
    finger = 1;
    fingerLabel = '低1';
    positionHint = '低1指（退近弦枕半音）';
  } else if (semitoneOffset === 2) {
    finger = 1;
    fingerLabel = '1';
    positionHint = '1指（對齊第1條把位線）';
  } else if (semitoneOffset === 3) {
    finger = 2;
    fingerLabel = '低2';
    positionHint = '低2指（緊貼1指）';
  } else if (semitoneOffset === 4) {
    finger = 2;
    fingerLabel = '2';
    positionHint = '高2指（緊貼3指把位線）';
  } else if (semitoneOffset === 5) {
    finger = 3;
    fingerLabel = '3';
    positionHint = '3指（對齊第3條把位線）';
  } else if (semitoneOffset === 6) {
    finger = 3;
    fingerLabel = '高3';
    positionHint = '高3指（向4指延伸半音）';
  } else if (semitoneOffset === 7) {
    finger = 4;
    fingerLabel = '4';
    positionHint = '4指（對齊第4條把位線）';
  } else {
    finger = 4;
    fingerLabel = '4+';
    positionHint = `高把位 (+${semitoneOffset} 半音)`;
  }

  return {
    string: str,
    finger,
    semitoneOffset,
    fingerLabel,
    positionHint,
  };
}

/**
 * Diatonic staff step relative to C4 (Middle C = 0, D4 = 1, E4 = 2, ..., A4 = 5, E5 = 9).
 * Useful for placing notes cleanly on an SVG Treble Clef staff.
 */
export function midiToDiatonicStep(midi: number): { step: number; accidental: '#' | 'b' | '' } {
  const rounded = Math.round(midi);
  const octave = Math.floor(rounded / 12) - 1;
  const pc = ((rounded % 12) + 12) % 12;
  const map: Array<{ d: number; acc: '#' | 'b' | '' }> = [
    { d: 0, acc: '' },  // C
    { d: 0, acc: '#' }, // C#
    { d: 1, acc: '' },  // D
    { d: 2, acc: 'b' }, // Eb
    { d: 2, acc: '' },  // E
    { d: 3, acc: '' },  // F
    { d: 3, acc: '#' }, // F#
    { d: 4, acc: '' },  // G
    { d: 4, acc: '#' }, // G#
    { d: 5, acc: '' },  // A
    { d: 6, acc: 'b' }, // Bb
    { d: 6, acc: '' },  // B
  ];
  const entry = map[pc];
  return {
    step: (octave - 4) * 7 + entry.d,
    accidental: entry.acc,
  };
}

/**
 * Inverse of midiToDiatonicStep: converts a diatonic staff step (relative to C4=0)
 * plus optional accidental (-1=b, 0=natural, +1=#) back to a MIDI pitch number,
 * clamped to comfortable violin range (G3=55 .. C6=84).
 */
export function diatonicStepToMidi(step: number, alter: -1 | 0 | 1 = 0): number {
  const clampedStep = Math.max(-3, Math.min(14, Math.round(step)));
  const octaveOffset = Math.floor(clampedStep / 7);
  const degree = ((clampedStep % 7) + 7) % 7;
  const degreeSemitones = [0, 2, 4, 5, 7, 9, 11];
  const midi = (octaveOffset + 5) * 12 + degreeSemitones[degree] + alter;
  return Math.max(55, Math.min(84, midi));
}
