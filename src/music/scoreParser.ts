import type { ParsedScore, ScoreNote } from '../types/violin';
import {
  assignViolinStringAndFinger,
  midiToFreq,
  midiToNoteName,
  noteNameToMidi,
} from './noteUtils';

function stripExt(filename: string): string {
  return filename.replace(/\.[^.]+$/, '');
}

function readTagText(xml: string, tag: string): string | null {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? m[1].trim() : null;
}

/**
 * Pure TypeScript MusicXML (<score-partwise>) parser that works in both browser
 * and Node/Vitest environments without requiring external XML libraries.
 */
export function parseMusicXmlText(
  xmlText: string,
  fallbackTitle = '匯入的 MusicXML 曲譜'
): ParsedScore {
  const title =
    readTagText(xmlText, 'movement-title') ||
    readTagText(xmlText, 'work-title') ||
    stripExt(fallbackTitle);

  // Extract first <part>...</part>
  const partMatch = xmlText.match(/<part\b[^>]*>([\s\S]*?)<\/part>/i);
  const partContent = partMatch ? partMatch[1] : xmlText;

  // Tempo detection (<sound tempo="96"/> or <per-minute>96</per-minute>)
  let bpm = 88;
  const soundTempo = partContent.match(/<sound\b[^>]*tempo="([\d.]+)"/i);
  const perMinute = readTagText(partContent, 'per-minute');
  if (soundTempo && Number(soundTempo[1]) > 20) {
    bpm = Math.round(Number(soundTempo[1]));
  } else if (perMinute && Number(perMinute) > 20) {
    bpm = Math.round(Number(perMinute));
  }

  let divisions = 1;
  let beatsPerMeasure = 4;
  let beatUnit = 4;
  let beatCursor = 0;

  const notes: ScoreNote[] = [];
  const measureRegex = /<measure\b[^>]*>([\s\S]*?)<\/measure>/gi;
  let measureIdx = 0;
  let mMatch: RegExpExecArray | null;

  while ((mMatch = measureRegex.exec(partContent)) !== null) {
    measureIdx++;
    const measureBody = mMatch[1];

    const divText = readTagText(measureBody, 'divisions');
    if (divText && Number(divText) > 0) {
      divisions = Number(divText);
    }

    const timeMatch = measureBody.match(/<time\b[^>]*>([\s\S]*?)<\/time>/i);
    if (timeMatch) {
      const b = Number(readTagText(timeMatch[1], 'beats'));
      const bt = Number(readTagText(timeMatch[1], 'beat-type'));
      if (b > 0) beatsPerMeasure = b;
      if (bt > 0) beatUnit = bt;
    }

    const noteRegex = /<note\b[^>]*>([\s\S]*?)<\/note>/gi;
    let nMatch: RegExpExecArray | null;
    while ((nMatch = noteRegex.exec(measureBody)) !== null) {
      const noteXml = nMatch[1];
      // Skip secondary chord notes, grace notes, and non-primary voices
      if (/<chord\b/i.test(noteXml) || /<grace\b/i.test(noteXml)) {
        continue;
      }
      const voice = readTagText(noteXml, 'voice');
      if (voice && voice !== '1') {
        continue;
      }

      const durRaw = Number(readTagText(noteXml, 'duration') ?? divisions);
      const durationBeats = Math.max(0.125, durRaw / divisions);
      const isRest = /<rest\b/i.test(noteXml);
      const isTieStop = /<tie\b[^>]*type="stop"/i.test(noteXml);

      if (isRest) {
        notes.push({
          id: `xml-n${notes.length}`,
          midi: -1,
          isRest: true,
          pitchName: 'Rest',
          frequency: 0,
          startBeat: beatCursor,
          durationBeats,
          measure: measureIdx,
        });
        beatCursor += durationBeats;
        continue;
      }

      const pitchBlock = readTagText(noteXml, 'pitch');
      if (!pitchBlock) {
        beatCursor += durationBeats;
        continue;
      }

      const step = readTagText(pitchBlock, 'step') ?? 'A';
      const alter = Number(readTagText(pitchBlock, 'alter') ?? '0');
      const octave = Number(readTagText(pitchBlock, 'octave') ?? '4');
      const midi = noteNameToMidi(step, alter, octave);

      // Merge tied continuation onto previous note if same pitch
      const prev = notes[notes.length - 1];
      if (isTieStop && prev && !prev.isRest && prev.midi === midi) {
        prev.durationBeats += durationBeats;
        beatCursor += durationBeats;
        continue;
      }

      const sf = assignViolinStringAndFinger(midi);
      notes.push({
        id: `xml-n${notes.length}`,
        midi,
        isRest: false,
        pitchName: midiToNoteName(midi),
        frequency: midiToFreq(midi),
        recommendedString: sf.string,
        fingerNumber: sf.finger,
        startBeat: beatCursor,
        durationBeats,
        measure: measureIdx,
      });
      beatCursor += durationBeats;
    }
  }

  if (notes.length === 0) {
    throw new Error('MusicXML 檔案中未找到可解析的音符');
  }

  return {
    id: `xml-${Date.now()}`,
    title,
    bpm,
    beatsPerMeasure,
    beatUnit,
    totalBeats: Math.max(beatCursor, beatsPerMeasure),
    notes,
    sourceType: 'musicxml',
  };
}

/**
 * Extracts and parses a compressed .mxl (ZIP-packaged MusicXML) file
 * using standard ZIP local headers + native browser DecompressionStream.
 */
export async function parseMxlBuffer(
  buffer: ArrayBuffer,
  filename = 'score.mxl'
): Promise<ParsedScore> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8');

  const entries: Array<{ name: string; method: number; compressed: Uint8Array }> = [];
  let offset = 0;

  while (offset + 30 <= bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break; // PK\x03\x04
    const method = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);

    const nameStart = offset + 30;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const dataStart = nameStart + nameLen + extraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compSize);
    entries.push({ name, method, compressed });
    offset = dataStart + compSize;
  }

  const inflateEntry = async (entry: { method: number; compressed: Uint8Array }): Promise<string> => {
    if (entry.method === 0) {
      return decoder.decode(entry.compressed);
    }
    if (entry.method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      const copy = new Uint8Array(entry.compressed.byteLength);
      copy.set(entry.compressed);
      void writer.write(copy);
      void writer.close();
      const resp = new Response(ds.readable);
      return await resp.text();
    }
    throw new Error('瀏覽器不支援解壓縮此 .mxl 檔案格式，建議匯出為未壓縮 .musicxml');
  };

  // Pick rootfile from META-INF/container.xml or first non-META-INF .xml/.musicxml
  let targetEntry = entries.find(
    (e) => !e.name.startsWith('META-INF/') && /\.(musicxml|xml)$/i.test(e.name)
  );
  const containerEntry = entries.find((e) => e.name.toLowerCase() === 'meta-inf/container.xml');
  if (containerEntry) {
    try {
      const containerXml = await inflateEntry(containerEntry);
      const rootMatch = containerXml.match(/full-path="([^"]+)"/i);
      if (rootMatch) {
        const found = entries.find((e) => e.name === rootMatch[1]);
        if (found) targetEntry = found;
      }
    } catch {
      // Fallback to first XML entry
    }
  }

  if (!targetEntry) {
    throw new Error('壓縮曲譜 (.mxl) 中找不到有效的 MusicXML 檔案');
  }

  const xmlText = await inflateEntry(targetEntry);
  return parseMusicXmlText(xmlText, filename);
}

/**
 * Pure TypeScript Standard MIDI File (SMF Format 0 & 1) binary parser.
 */
export function parseMidiBuffer(
  buffer: ArrayBuffer,
  filename = 'score.mid'
): ParsedScore {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const readStr = (pos: number, len: number) =>
    String.fromCharCode(...bytes.subarray(pos, pos + len));

  if (bytes.length < 14 || readStr(0, 4) !== 'MThd') {
    throw new Error('無效的 MIDI 檔案格式（缺少 MThd 檔頭）');
  }

  const headerLen = view.getUint32(4, false);
  const numTracks = view.getUint16(10, false);
  const ticksPerBeat = view.getUint16(12, false) & 0x7fff;
  let pos = 8 + headerLen;

  let bpm = 90;
  let beatsPerMeasure = 4;
  let beatUnit = 4;

  interface RawMidiNote {
    midi: number;
    startTick: number;
    endTick: number;
  }

  const tracksNotes: RawMidiNote[][] = [];

  for (let tr = 0; tr < numTracks && pos + 8 <= bytes.length; tr++) {
    if (readStr(pos, 4) !== 'MTrk') break;
    const trackLen = view.getUint32(pos + 4, false);
    const trackEnd = Math.min(bytes.length, pos + 8 + trackLen);
    pos += 8;

    let tick = 0;
    let runningStatus = 0;
    const activeStarts = new Map<number, number>();
    const trackNotes: RawMidiNote[] = [];

    const readVarLen = (): number => {
      let val = 0;
      while (pos < trackEnd) {
        const b = bytes[pos++];
        val = (val << 7) | (b & 0x7f);
        if ((b & 0x80) === 0) break;
      }
      return val;
    };

    while (pos < trackEnd) {
      const delta = readVarLen();
      tick += delta;
      if (pos >= trackEnd) break;

      let status = bytes[pos];
      if (status < 0x80) {
        status = runningStatus;
      } else {
        pos++;
        if (status < 0xf0) {
          runningStatus = status;
        }
      }

      if (status === 0xff) {
        // Meta event
        const metaType = bytes[pos++];
        const len = readVarLen();
        if (metaType === 0x51 && len === 3 && pos + 3 <= trackEnd) {
          const microSecPerBeat =
            (bytes[pos] << 16) | (bytes[pos + 1] << 8) | bytes[pos + 2];
          if (microSecPerBeat > 0) {
            bpm = Math.round(60_000_000 / microSecPerBeat);
          }
        } else if (metaType === 0x58 && len >= 2 && pos + 2 <= trackEnd) {
          beatsPerMeasure = bytes[pos];
          beatUnit = Math.pow(2, bytes[pos + 1]);
        }
        pos += len;
      } else if (status === 0xf0 || status === 0xf7) {
        const len = readVarLen();
        pos += len;
      } else {
        const cmd = status & 0xf0;
        if (cmd === 0x90) {
          const noteNum = bytes[pos++];
          const vel = bytes[pos++];
          if (vel > 0) {
            activeStarts.set(noteNum, tick);
          } else if (activeStarts.has(noteNum)) {
            const st = activeStarts.get(noteNum)!;
            activeStarts.delete(noteNum);
            if (tick > st) {
              trackNotes.push({ midi: noteNum, startTick: st, endTick: tick });
            }
          }
        } else if (cmd === 0x80) {
          const noteNum = bytes[pos++];
          pos++; // velocity
          if (activeStarts.has(noteNum)) {
            const st = activeStarts.get(noteNum)!;
            activeStarts.delete(noteNum);
            if (tick > st) {
              trackNotes.push({ midi: noteNum, startTick: st, endTick: tick });
            }
          }
        } else if (cmd === 0xc0 || cmd === 0xd0) {
          pos += 1;
        } else {
          pos += 2;
        }
      }
    }

    if (trackNotes.length > 0) {
      tracksNotes.push(trackNotes);
    }
    pos = trackEnd;
  }

  if (tracksNotes.length === 0) {
    throw new Error('MIDI 檔案中未找到音符軌');
  }

  // Pick track with the most notes in violin range (G3=55 .. C7=96)
  let bestTrack = tracksNotes[0];
  let bestScore = -1;
  for (const tr of tracksNotes) {
    const violinCount = tr.filter((n) => n.midi >= 52 && n.midi <= 96).length;
    if (violinCount > bestScore) {
      bestScore = violinCount;
      bestTrack = tr;
    }
  }

  bestTrack.sort((a, b) => a.startTick - b.startTick || b.midi - a.midi);

  // Deduplicate simultaneous chords by keeping highest melody note
  const melody: RawMidiNote[] = [];
  for (const n of bestTrack) {
    const prev = melody[melody.length - 1];
    if (prev && Math.abs(n.startTick - prev.startTick) < ticksPerBeat * 0.08) {
      continue;
    }
    melody.push(n);
  }

  const notes: ScoreNote[] = melody.map((n, idx) => {
    const startBeat = n.startTick / ticksPerBeat;
    const durationBeats = Math.max(0.25, (n.endTick - n.startTick) / ticksPerBeat);
    const sf = assignViolinStringAndFinger(n.midi);
    return {
      id: `mid-n${idx}`,
      midi: n.midi,
      isRest: false,
      pitchName: midiToNoteName(n.midi),
      frequency: midiToFreq(n.midi),
      recommendedString: sf.string,
      fingerNumber: sf.finger,
      startBeat,
      durationBeats,
      measure: Math.floor(startBeat / beatsPerMeasure) + 1,
    };
  });

  const last = notes[notes.length - 1];
  const totalBeats = last ? last.startBeat + last.durationBeats : beatsPerMeasure;

  return {
    id: `mid-${Date.now()}`,
    title: stripExt(filename),
    bpm,
    beatsPerMeasure,
    beatUnit,
    totalBeats,
    notes,
    sourceType: 'midi',
  };
}
