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

/**
 * Maps a MIDI note in 1st-position violin range (G3=55 .. B5=83+) to
 * its ergonomic string and beginner finger number (0=open, 1..4).
 */
export function assignViolinStringAndFinger(midi: number): {
  string: ViolinString;
  finger: 0 | 1 | 2 | 3 | 4;
} {
  let str: ViolinString;
  let openMidi: number;

  if (midi < 62) {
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

  const semitones = Math.max(0, midi - openMidi);
  let finger: 0 | 1 | 2 | 3 | 4 = 0;
  if (semitones === 0) finger = 0;
  else if (semitones <= 2) finger = 1;
  else if (semitones <= 4) finger = 2;
  else if (semitones <= 6) finger = 3;
  else finger = 4;

  return { string: str, finger };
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
