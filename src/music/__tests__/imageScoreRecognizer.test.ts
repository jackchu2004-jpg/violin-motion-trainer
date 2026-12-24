import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../types/violin';
import {
  generateScoreFromSongName,
  parseNoteSequenceShorthand,
  parseOmrJsonToScore,
  recognizeScoreFromImage,
  serializeScoreToShorthand,
} from '../imageScoreRecognizer';

describe('imageScoreRecognizer (AI sheet music OMR & shorthand)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('parses AI JSON OMR output with flats, sharps, rests, and 3/4 time signature', () => {
    const raw = '```json\n{"title":"Loin du Bal.","bpm":138,"beatsPerMeasure":3,"beatUnit":4,"notes":[{"pitch":"F4","beats":1},{"pitch":"Rest","beats":1},{"pitch":"Bb4","beats":1},{"pitch":"Eb5","beats":3}]}\n```';
    const score = parseOmrJsonToScore(raw, 'loin.jpg');

    expect(score.title).toBe('Loin du Bal.');
    expect(score.bpm).toBe(138);
    expect(score.beatsPerMeasure).toBe(3);
    expect(score.sourceType).toBe('image-omr');
    expect(score.notes).toHaveLength(4);
    expect(score.notes[0].pitchName).toBe('F4');
    expect(score.notes[1].isRest).toBe(true);
    expect(score.notes[2].pitchName).toBe('Bb4');
    expect(score.notes[3].pitchName).toBe('Eb5');
    expect(score.notes[3].measure).toBe(2);
  });

  it('round-trips score shorthand serialization and parsing cleanly', () => {
    const score = parseNoteSequenceShorthand('F4:1 Rest:1 F4:1 | Bb4:0.5 C5:0.5 D5:2', {
      title: '圓舞曲測試',
      bpm: 132,
      beatsPerMeasure: 3,
    });
    expect(score.notes).toHaveLength(6);
    expect(score.notes[3].measure).toBe(2);

    const text = serializeScoreToShorthand(score);
    expect(text).toContain('F4:1 Rest:1 F4:1');
    expect(text).toContain('Bb4:0.5 C5:0.5 D5:2');
  });

  it('auto-resolves gemma4 to gemma4:26b from Ollama /api/tags and sends vision OMR payload', async () => {
    let chatPayload: Record<string, unknown> | null = null;
    globalThis.fetch = vi.fn(async (url, init) => {
      const u = String(url);
      if (u.endsWith('/api/tags')) {
        return new Response(
          JSON.stringify({ models: [{ name: 'gemma4:26b' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      chatPayload = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              title: 'Loin du Bal.',
              bpm: 138,
              beatsPerMeasure: 3,
              beatUnit: 4,
              notes: [
                { pitch: 'F4', beats: 1 },
                { pitch: 'Rest', beats: 1 },
                { pitch: 'F4', beats: 1 },
              ],
            }),
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const score = await recognizeScoreFromImage(
      'BASE64DATA',
      'data:image/jpeg;base64,BASE64DATA',
      'loin.jpg',
      { ...DEFAULT_SETTINGS, provider: 'ollama', ollamaModel: 'gemma4' }
    );

    expect(score.title).toBe('Loin du Bal.');
    expect(chatPayload).not.toBeNull();
    expect(chatPayload!['model']).toBe('gemma4:26b');
    expect(chatPayload!['format']).toBe('json');
    expect(chatPayload!['think']).toBe(false);
    const msgs = chatPayload!['messages'] as Array<{ images?: string[] }>;
    expect(msgs[1].images).toEqual(['BASE64DATA']);
  });

  it('generates a playable violin score from a song title via Ollama JSON mode', async () => {
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).endsWith('/api/tags')) {
        return new Response(
          JSON.stringify({ models: [{ name: 'gemma4:latest' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              title: 'Amazing Grace',
              bpm: 80,
              beatsPerMeasure: 3,
              beatUnit: 4,
              notes: [
                { pitch: 'D4', beats: 1 },
                { pitch: 'G4', beats: 2 },
                { pitch: 'B4', beats: 1 },
              ],
            }),
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const score = await generateScoreFromSongName('Amazing Grace', {
      ...DEFAULT_SETTINGS,
      provider: 'ollama',
      ollamaModel: 'gemma4',
    });
    expect(score.sourceType).toBe('ai-generated');
    expect(score.title).toBe('Amazing Grace');
    expect(score.beatsPerMeasure).toBe(3);
    expect(score.notes).toHaveLength(3);
    expect(score.notes[0].pitchName).toBe('D4');
  });
});
