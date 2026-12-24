import { describe, expect, it } from 'vitest';
import { parseMidiBuffer, parseMusicXmlText } from '../scoreParser';
import { BUILT_IN_SCORES } from '../builtInScores';
import { BEGINNER_DRILLS } from '../../drills/drillDefinitions';
import { assignViolinStringAndFinger, diatonicStepToMidi, midiToDiatonicStep } from '../noteUtils';
import { STRING_COLORS } from '../stringColors';

const SAMPLE_MUSICXML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Test Violin Etude</work-title></work>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
      </attributes>
      <direction><sound tempo="96"/></direction>
      <note>
        <pitch><step>A</step><octave>4</octave></pitch>
        <duration>2</duration>
      </note>
      <note>
        <pitch><step>F</step><alter>1</alter><octave>5</octave></pitch>
        <duration>2</duration>
      </note>
      <note>
        <rest/>
        <duration>2</duration>
      </note>
      <note>
        <pitch><step>E</step><octave>5</octave></pitch>
        <duration>2</duration>
      </note>
    </measure>
  </part>
</score-partwise>`;

function buildMinimalMidi(): ArrayBuffer {
  // Format 0, 1 track, 480 ticks/beat, 120 BPM (500000 us/beat), A4 (69) quarter + B4 (71) half
  const trackBytes = [
    0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, // SetTempo 500000 us = 120 BPM
    0x00, 0x90, 69, 90,                       // NoteOn A4 at tick 0
    0x83, 0x60, 0x80, 69, 0,                  // NoteOff A4 at tick 480 (1 beat)
    0x00, 0x90, 71, 90,                       // NoteOn B4 at tick 480
    0x87, 0x40, 0x80, 71, 0,                  // NoteOff B4 at tick 1440 (2 beats)
    0x00, 0xff, 0x2f, 0x00,                   // End of track
  ];
  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06, // len 6
    0x00, 0x00,             // format 0
    0x00, 0x01,             // 1 track
    0x01, 0xe0,             // 480 ticks/beat
    0x4d, 0x54, 0x72, 0x6b, // MTrk
    0x00, 0x00, 0x00, trackBytes.length,
    ...trackBytes,
  ];
  return new Uint8Array(header).buffer;
}

describe('scoreParser (MusicXML & MIDI)', () => {
  it('parses MusicXML title, tempo, time signature, sharps, rests, and string/finger mapping', () => {
    const score = parseMusicXmlText(SAMPLE_MUSICXML);
    expect(score.title).toBe('Test Violin Etude');
    expect(score.bpm).toBe(96);
    expect(score.beatsPerMeasure).toBe(4);
    expect(score.notes).toHaveLength(4);

    expect(score.notes[0].pitchName).toBe('A4');
    expect(score.notes[0].recommendedString).toBe('A');
    expect(score.notes[0].fingerNumber).toBe(0);

    expect(score.notes[1].pitchName).toBe('F#5');
    expect(score.notes[1].recommendedString).toBe('E');
    expect(score.notes[1].fingerNumber).toBe(1);

    expect(score.notes[2].isRest).toBe(true);
    expect(score.notes[3].pitchName).toBe('E5');
  });

  it('parses binary Standard MIDI File tempo and note timings', () => {
    const score = parseMidiBuffer(buildMinimalMidi(), 'sample.mid');
    expect(score.title).toBe('sample');
    expect(score.bpm).toBe(120);
    expect(score.notes).toHaveLength(2);
    expect(score.notes[0].pitchName).toBe('A4');
    expect(score.notes[0].durationBeats).toBeCloseTo(1, 2);
    expect(score.notes[1].pitchName).toBe('B4');
    expect(score.notes[1].startBeat).toBeCloseTo(1, 2);
    expect(score.notes[1].durationBeats).toBeCloseTo(2, 2);
  });

  it('does not preload Loin du Bal. and provides 4 distinct string colors with exact fingerboard positions', () => {
    expect(BUILT_IN_SCORES.some((s) => s.id.includes('loin') || s.title.includes('遠離舞會'))).toBe(false);

    const uniqueColors = new Set(Object.values(STRING_COLORS).map((c) => c.primary));
    expect(uniqueColors.size).toBe(4);

    // Open A4 (0), Low-1 Bb4 (+1), Normal-1 B4 (+2), Low-2 C5 (+3), High-2 C#5 (+4), 3rd D5 (+5)
    expect(assignViolinStringAndFinger(69)).toMatchObject({ string: 'A', semitoneOffset: 0, fingerLabel: '0' });
    expect(assignViolinStringAndFinger(70)).toMatchObject({ string: 'A', semitoneOffset: 1, fingerLabel: '低1' });
    expect(assignViolinStringAndFinger(71)).toMatchObject({ string: 'A', semitoneOffset: 2, fingerLabel: '1' });
    expect(assignViolinStringAndFinger(72)).toMatchObject({ string: 'A', semitoneOffset: 3, fingerLabel: '低2' });
    expect(assignViolinStringAndFinger(73)).toMatchObject({ string: 'A', semitoneOffset: 4, fingerLabel: '2' });
    expect(assignViolinStringAndFinger(74)).toMatchObject({ string: 'A', semitoneOffset: 5, fingerLabel: '3' });
  });

  it('converts diatonic staff steps back to MIDI accurately for drag-and-drop note editing', () => {
    for (const midi of [55, 62, 64, 65, 67, 69, 71, 72, 74, 76, 79, 81]) {
      const { step } = midiToDiatonicStep(midi);
      expect(diatonicStepToMidi(step, 0)).toBe(midi);
    }
    expect(diatonicStepToMidi(-99, 0)).toBe(55); // Clamped to G3
    expect(diatonicStepToMidi(99, 0)).toBe(84);  // Clamped to C6
  });

  it('supports preferredString 4th-finger placement and links all scale drills to built-in scale scores', () => {
    // D4 (62) defaults to open D string, but maps to G-string 4th finger when preferredString is 'G'
    expect(assignViolinStringAndFinger(62)).toMatchObject({
      string: 'D',
      finger: 0,
      fingerLabel: '0',
      semitoneOffset: 0,
    });
    expect(assignViolinStringAndFinger(62, 'G')).toMatchObject({
      string: 'G',
      finger: 4,
      fingerLabel: '4',
      semitoneOffset: 7,
    });

    const scaleDrills = BEGINNER_DRILLS.filter((d) => d.category === 'scale');
    expect(scaleDrills.length).toBeGreaterThanOrEqual(4);

    for (const drill of scaleDrills) {
      expect(drill.linkedScoreId).toBeTruthy();
      const linked = BUILT_IN_SCORES.find((s) => s.id === drill.linkedScoreId);
      expect(linked).toBeDefined();
      expect(linked!.notes.length).toBeGreaterThan(8);
      expect(linked!.totalBeats % linked!.beatsPerMeasure).toBe(0);
    }

    // Verify C major 4th-finger scale includes explicit G-string 4th finger (D4)
    const cScale = BUILT_IN_SCORES.find((s) => s.id === 'scale-c-major-4th-finger');
    expect(cScale).toBeDefined();
    expect(cScale!.notes.some((n) => n.midi === 62 && n.recommendedString === 'G' && n.fingerNumber === 4)).toBe(true);
  });
});
