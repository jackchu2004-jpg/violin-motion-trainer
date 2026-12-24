import type { AppSettings, ParsedScore, ScoreNote } from '../types/violin';
import {
  assignViolinStringAndFinger,
  midiToFreq,
  midiToNoteName,
  noteNameToMidi,
} from './noteUtils';

const OMR_SYSTEM_PROMPT = `You are an expert Optical Music Recognition (OMR) assistant specialized in Violin sheet music.
Carefully inspect the sheet music image and transcribe ONLY the Violin solo melody into strict JSON.

Critical rules:
1. If the score has multiple staves per system (e.g., a top Violin staff plus two braced Piano accompaniment staves), transcribe ONLY the top Violin staff and ignore the Piano accompaniment completely.
2. Read the Key Signature right after the treble clef (count sharps # or flats b, e.g., 2 flats = Bb and Eb) and apply those accidentals to every affected note name (e.g., "Bb4", "Eb5", "F#5") unless explicitly cancelled by a natural sign.
3. Read the Time Signature (beatsPerMeasure, beatUnit) and estimate the tempo in BPM from markings (e.g., Tempo di Valzer = 138, Allegro = 120, Moderato = 96, Andante = 76).
4. Transcribe the first 16 to 24 measures in reading order (left to right, top system to bottom system).
5. Use standard pitch names like "G3", "D4", "F4", "Bb4", "C#5", "Eb5", "F#5", or "Rest" for rests. Use quarter-note beat durations (e.g., 0.5 for eighth note, 1 for quarter note, 1.5 for dotted quarter, 2 for half note, 3 for dotted half note).

Respond with ONLY valid JSON matching this exact schema (no markdown explanation):
{
  "title": "Piece Title",
  "bpm": 120,
  "beatsPerMeasure": 3,
  "beatUnit": 4,
  "notes": [
    { "pitch": "F4", "beats": 1 },
    { "pitch": "Rest", "beats": 1 },
    { "pitch": "F4", "beats": 1 }
  ]
}`;

const TEXT_SCORE_SYSTEM_PROMPT = `You are a violin teacher and music arranger.
Given a song title (in Traditional Chinese, Simplified Chinese, or English), output a playable, accurate first-position violin melody arrangement for practice (16 to 24 measures max, main recognizable theme).

Rules:
1. Keep pitches inside comfortable beginner/intermediate violin range (G3 to B5), transposing to a friendly key (e.g., G major, D major, A major, F major, Bb major, C major) if helpful.
2. Use standard pitch names like "G3", "A3", "D4", "F#4", "A4", "Bb4", "C#5", "Eb5", "F#5", or "Rest" for rests.
3. Use quarter-note beat durations (0.5 = eighth note, 1 = quarter note, 1.5 = dotted quarter, 2 = half note, 3 = dotted half note, 4 = whole note).
4. Ensure each measure adds up cleanly to beatsPerMeasure.
5. Set an appropriate practice BPM (e.g., 72 to 138).

Respond with ONLY valid JSON matching this exact schema (no markdown explanation):
{
  "title": "Song Title",
  "bpm": 92,
  "beatsPerMeasure": 4,
  "beatUnit": 4,
  "notes": [
    { "pitch": "D4", "beats": 1 },
    { "pitch": "E4", "beats": 1 },
    { "pitch": "F#4", "beats": 1 },
    { "pitch": "G4", "beats": 1 }
  ]
}`;

/**
 * Resolves the best matching installed Ollama model name when a user sets a base tag
 * like "gemma4" while Ollama has "gemma4:26b" installed.
 */
export async function resolveOllamaModelName(preferredModel: string): Promise<string> {
  const target = (preferredModel || 'gemma4').trim();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch('/api/ollama/api/tags', {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return target;
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    if (!Array.isArray(data?.models) || data.models.length === 0) {
      return target;
    }
    const names = data.models.map((m) => m.name);
    if (names.includes(target)) return target;
    const prefixMatch = names.find((n) => n.startsWith(`${target}:`));
    if (prefixMatch) return prefixMatch;
    // Only auto-fallback to another installed model when still using factory default "gemma4"
    if (target === 'gemma4') {
      const gemma4Match = names.find((n) => n.toLowerCase().startsWith('gemma4'));
      if (gemma4Match) return gemma4Match;
      return names[0] ?? target;
    }
    return target;
  } catch {
    return target;
  }
}

export function parsePitchTokenToMidi(token: string): number {
  const clean = token.trim();
  if (!clean || /^(rest|r|-|0)$/i.test(clean)) {
    return -1;
  }
  const normalized = clean.replace(/♯/g, '#').replace(/♭/g, 'b');
  const m = normalized.match(/^([A-Ga-g])([#b]?)(-?\d)$/);
  if (!m) {
    return -1;
  }
  const step = m[1].toUpperCase();
  const alter = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  const octave = Number(m[3]);
  return noteNameToMidi(step, alter, octave);
}

export function parseOmrJsonToScore(
  rawText: string,
  fallbackTitle = 'AI 辨識圖片樂譜'
): ParsedScore {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const startIdx = cleaned.indexOf('{');
  const endIdx = cleaned.lastIndexOf('}');
  if (startIdx < 0 || endIdx <= startIdx) {
    throw new Error('AI 回傳格式不包含有效 JSON 樂譜資料');
  }

  const parsed = JSON.parse(cleaned.slice(startIdx, endIdx + 1)) as {
    title?: string;
    bpm?: number;
    beatsPerMeasure?: number;
    beatUnit?: number;
    notes?: Array<{ pitch?: string; midi?: number; beats?: number; duration?: number }>;
  };

  const title = parsed.title?.trim() || fallbackTitle.replace(/\.[^.]+$/, '');
  const bpm = Math.max(40, Math.min(208, Math.round(Number(parsed.bpm) || 108)));
  const beatsPerMeasure = Math.max(2, Math.min(12, Math.round(Number(parsed.beatsPerMeasure) || 4)));
  const beatUnit = Number(parsed.beatUnit) || 4;
  const rawNotes = Array.isArray(parsed.notes) ? parsed.notes : [];

  const notes: ScoreNote[] = [];
  let cursor = 0;

  for (let i = 0; i < rawNotes.length; i++) {
    const item = rawNotes[i];
    const beats = Math.max(0.25, Math.min(8, Number(item.beats ?? item.duration) || 1));
    const midi =
      typeof item.midi === 'number'
        ? item.midi
        : parsePitchTokenToMidi(String(item.pitch ?? 'Rest'));
    const isRest = midi < 0;
    const sf = isRest ? undefined : assignViolinStringAndFinger(midi);

    notes.push({
      id: `omr-n${i}`,
      midi: isRest ? -1 : midi,
      isRest,
      pitchName: isRest ? 'Rest' : midiToNoteName(midi),
      frequency: isRest ? 0 : midiToFreq(midi),
      recommendedString: sf?.string,
      fingerNumber: sf?.finger,
      startBeat: cursor,
      durationBeats: beats,
      measure: Math.floor(cursor / beatsPerMeasure) + 1,
    });
    cursor += beats;
  }

  if (notes.filter((n) => !n.isRest).length === 0) {
    throw new Error('未能從圖片辨識出有效的小提琴音符');
  }

  return {
    id: `omr-${Date.now()}`,
    title,
    bpm,
    beatsPerMeasure,
    beatUnit,
    totalBeats: Math.max(cursor, beatsPerMeasure),
    notes,
    sourceType: 'image-omr',
  };
}

/**
 * Serializes a ParsedScore into human-editable bar-separated shorthand:
 * e.g. "F4:1 Rest:1 F4:1 | F4:0.5 F4:0.5 F4:0.5 F4:0.5 F4:0.5 F4:0.5"
 */
export function serializeScoreToShorthand(score: ParsedScore): string {
  const byMeasure = new Map<number, string[]>();
  for (const n of score.notes) {
    const list = byMeasure.get(n.measure) ?? [];
    list.push(`${n.isRest ? 'Rest' : n.pitchName}:${n.durationBeats}`);
    byMeasure.set(n.measure, list);
  }
  return Array.from(byMeasure.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, tokens]) => tokens.join(' '))
    .join(' | ');
}

export function parseNoteSequenceShorthand(
  shorthand: string,
  meta: {
    id?: string;
    title: string;
    bpm: number;
    beatsPerMeasure: number;
    beatUnit?: number;
  }
): ParsedScore {
  const rawTokens = shorthand
    .replace(/\|/g, ' ')
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const notes: ScoreNote[] = [];
  let cursor = 0;

  rawTokens.forEach((tok, idx) => {
    const [pitchPart, beatPart] = tok.split(':');
    const beats = Math.max(0.25, Math.min(8, Number(beatPart) || 1));
    const midi = parsePitchTokenToMidi(pitchPart ?? 'Rest');
    const isRest = midi < 0;
    const sf = isRest ? undefined : assignViolinStringAndFinger(midi);

    notes.push({
      id: `custom-n${idx}`,
      midi: isRest ? -1 : midi,
      isRest,
      pitchName: isRest ? 'Rest' : midiToNoteName(midi),
      frequency: isRest ? 0 : midiToFreq(midi),
      recommendedString: sf?.string,
      fingerNumber: sf?.finger,
      startBeat: cursor,
      durationBeats: beats,
      measure: Math.floor(cursor / meta.beatsPerMeasure) + 1,
    });
    cursor += beats;
  });

  if (notes.length === 0) {
    throw new Error('請至少輸入一個有效音符（例如 F4:1 A4:1 C5:1）');
  }

  return {
    id: meta.id ?? `custom-${Date.now()}`,
    title: meta.title.trim() || '自訂曲譜',
    bpm: Math.max(40, Math.min(208, Math.round(meta.bpm || 96))),
    beatsPerMeasure: Math.max(2, Math.min(12, Math.round(meta.beatsPerMeasure || 4))),
    beatUnit: meta.beatUnit ?? 4,
    totalBeats: Math.max(cursor, meta.beatsPerMeasure),
    notes,
    sourceType: 'custom',
  };
}

/**
 * Prepares an uploaded sheet music image for Vision LLM OMR (max 1560px JPEG).
 */
export async function prepareImageForOmr(
  file: File
): Promise<{ dataUrl: string; base64: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('無法讀取圖片檔案'));
      el.src = objectUrl;
    });

    const maxDim = 1560;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const outW = Math.max(1, Math.round(img.naturalWidth * scale));
    const outH = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('無法建立影像處理畫布');
    ctx.drawImage(img, 0, 0, outW, outH);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    return { dataUrl, base64 };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 120_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function recognizeScoreFromImage(
  base64Jpeg: string,
  dataUrl: string,
  filename: string,
  settings: AppSettings
): Promise<ParsedScore> {
  if (settings.provider === 'offline') {
    throw new Error('目前為離線規則模式，無法進行圖片 AI 識譜。請切換至 Ollama (Gemma 4) 或 Gemini API，或使用「微調音符」手動輸入。');
  }

  const userMsg = `Transcribe the top Violin solo staff from this sheet music image ("${filename}") into the required JSON schema. Apply the key signature to all affected notes.`;

  if (settings.provider === 'ollama') {
    const model = await resolveOllamaModelName(settings.ollamaModel);
    const basePayload = {
      model,
      stream: false,
      format: 'json',
      options: { temperature: 0.1, num_predict: 2500 },
      messages: [
        { role: 'system', content: OMR_SYSTEM_PROMPT },
        { role: 'user', content: userMsg, images: [base64Jpeg] },
      ],
    };

    let res = await fetchWithTimeout('/api/ollama/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...basePayload, think: false }),
    });

    // Retry without `think` flag if an Ollama build rejects it
    if (res.status === 400) {
      res = await fetchWithTimeout('/api/ollama/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(basePayload),
      });
    }

    if (!res.ok) {
      throw new Error(`Ollama 識譜失敗 (HTTP ${res.status})，請確認模型 ${model} 支援影像視覺`);
    }
    const data = (await res.json()) as { message?: { content?: string } };
    const text = data.message?.content?.trim();
    if (!text) throw new Error('Ollama 回傳空白識譜內容');
    return parseOmrJsonToScore(text, filename);
  }

  if (settings.provider === 'lmstudio' || settings.provider === 'custom-local') {
    const endpoint =
      settings.provider === 'lmstudio'
        ? '/api/lmstudio/v1/chat/completions'
        : `${settings.customLocalBaseUrl.trim().replace(/\/$/, '')}/chat/completions`;
    const modelName =
      settings.provider === 'lmstudio'
        ? settings.lmstudioModel || 'gemma-4'
        : settings.customLocalModel || 'default';

    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelName,
        temperature: 0.1,
        messages: [
          { role: 'system', content: OMR_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: userMsg },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`${settings.provider} 識譜失敗 (HTTP ${res.status})`);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('本地模型回傳空白識譜內容');
    return parseOmrJsonToScore(text, filename);
  }

  if (settings.provider === 'gemini') {
    if (!settings.geminiApiKey.trim()) {
      throw new Error('請先於設定填寫 Gemini API Key');
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.geminiModel)}:generateContent?key=${encodeURIComponent(settings.geminiApiKey.trim())}`;
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
        contents: [
          {
            parts: [
              { text: `${OMR_SYSTEM_PROMPT}\n\n${userMsg}` },
              { inline_data: { mime_type: 'image/jpeg', data: base64Jpeg } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Gemini API 識譜失敗 (HTTP ${res.status})`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) throw new Error('Gemini API 回傳空白識譜內容');
    return parseOmrJsonToScore(text, filename);
  }

  throw new Error('未知的 AI Provider 設定');
}

/**
 * Generates a playable first-position violin melody from a song name using the
 * user's configured local (Ollama / LM Studio / Custom Local) or cloud (Gemini) LLM.
 */
export async function generateScoreFromSongName(
  songName: string,
  settings: AppSettings
): Promise<ParsedScore> {
  const cleanTitle = songName.trim();
  if (!cleanTitle) {
    throw new Error('請先輸入歌曲名稱');
  }
  if (settings.provider === 'offline') {
    throw new Error('目前為純離線規則模式，無法由 AI 生成曲譜。請先於「模型與設定」切換至 Ollama 或 Gemini API。');
  }

  const userMsg = `Create a playable violin melody JSON for the song: "${cleanTitle}". Include the recognizable main theme (16 to 24 measures), accurate rhythm durations, and appropriate BPM/time signature.`;

  let rawText = '';

  if (settings.provider === 'ollama') {
    const model = await resolveOllamaModelName(settings.ollamaModel);
    const basePayload = {
      model,
      stream: false,
      format: 'json',
      options: { temperature: 0.2, num_predict: 2500 },
      messages: [
        { role: 'system', content: TEXT_SCORE_SYSTEM_PROMPT },
        { role: 'user', content: userMsg },
      ],
    };

    let res = await fetchWithTimeout('/api/ollama/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...basePayload, think: false }),
    });

    if (res.status === 400) {
      res = await fetchWithTimeout('/api/ollama/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(basePayload),
      });
    }

    if (!res.ok) {
      throw new Error(`Ollama 生成曲譜失敗 (HTTP ${res.status})，請確認服務與模型 ${model} 正常`);
    }
    const data = (await res.json()) as { message?: { content?: string } };
    rawText = data.message?.content?.trim() ?? '';
  } else if (settings.provider === 'lmstudio' || settings.provider === 'custom-local') {
    const endpoint =
      settings.provider === 'lmstudio'
        ? '/api/lmstudio/v1/chat/completions'
        : `${settings.customLocalBaseUrl.trim().replace(/\/$/, '')}/chat/completions`;
    const modelName =
      settings.provider === 'lmstudio'
        ? settings.lmstudioModel || 'gemma-4'
        : settings.customLocalModel || 'default';

    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelName,
        temperature: 0.2,
        messages: [
          { role: 'system', content: TEXT_SCORE_SYSTEM_PROMPT },
          { role: 'user', content: userMsg },
        ],
      }),
    });
    if (!res.ok) throw new Error(`${settings.provider} 生成曲譜失敗 (HTTP ${res.status})`);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    rawText = data.choices?.[0]?.message?.content?.trim() ?? '';
  } else if (settings.provider === 'gemini') {
    if (!settings.geminiApiKey.trim()) {
      throw new Error('請先於「模型與設定」填寫 Gemini API Key');
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.geminiModel)}:generateContent?key=${encodeURIComponent(settings.geminiApiKey.trim())}`;
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
        contents: [
          {
            parts: [{ text: `${TEXT_SCORE_SYSTEM_PROMPT}\n\n${userMsg}` }],
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`Gemini API 生成曲譜失敗 (HTTP ${res.status})`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    rawText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
  }

  if (!rawText) {
    throw new Error('AI 回傳空白曲譜內容，請稍後再試或更換模型');
  }

  const parsed = parseOmrJsonToScore(rawText, cleanTitle);
  return {
    ...parsed,
    id: `ai-${Date.now()}`,
    title: parsed.title || cleanTitle,
    sourceType: 'ai-generated',
  };
}
