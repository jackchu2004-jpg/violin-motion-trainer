import type { ParsedScore, ScoreNote } from '../types/violin';
import { detectPitchFromBuffer } from '../audio/pitchDetector';
import { median } from '../engine/calibration';
import {
  assignViolinStringAndFinger,
  midiToFreq,
  midiToNoteName,
} from './noteUtils';

/**
 * Decodes a RIFF/WAVE buffer (16-bit PCM or 32-bit IEEE float, mono or multi-channel)
 * into a mono Float32Array in [-1, 1].
 */
export function decodeWavToMonoFloat32(wavBuffer: ArrayBuffer): {
  samples: Float32Array;
  sampleRate: number;
} {
  const view = new DataView(wavBuffer);
  const bytes = new Uint8Array(wavBuffer);

  const readFourCC = (off: number) =>
    String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);

  if (bytes.length < 44 || readFourCC(0) !== 'RIFF' || readFourCC(8) !== 'WAVE') {
    throw new Error('無效的 WAV 音訊格式');
  }

  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 22050;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = readFourCC(offset);
    const chunkSize = view.getUint32(offset + 4, true);
    if (id === 'fmt ') {
      audioFormat = view.getUint16(offset + 8, true);
      numChannels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (id === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, bytes.length - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) {
    throw new Error('WAV 音訊中找不到 data 區塊');
  }

  const bytesPerSample = bitsPerSample / 8;
  const frameStride = bytesPerSample * numChannels;
  const totalFrames = Math.floor(dataSize / frameStride);
  const out = new Float32Array(totalFrames);

  for (let i = 0; i < totalFrames; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const pos = dataOffset + i * frameStride + ch * bytesPerSample;
      if (audioFormat === 1 && bitsPerSample === 16) {
        sum += view.getInt16(pos, true) / 32768;
      } else if (audioFormat === 3 && bitsPerSample === 32) {
        sum += view.getFloat32(pos, true);
      } else {
        sum += (bytes[pos] - 128) / 128;
      }
    }
    out[i] = sum / numChannels;
  }

  return { samples: out, sampleRate };
}

interface FramePitch {
  timeSec: number;
  midi: number | null;
  rms: number;
  clarity: number;
}

interface RawSegment {
  midi: number; // -1 for rest
  startSec: number;
  endSec: number;
}

const QUANTIZE_BEATS = [0.5, 1.0, 1.5, 2.0, 3.0, 4.0];

function quantizeDurationBeats(rawBeats: number): number {
  let best = 1.0;
  let minDiff = Infinity;
  for (const q of QUANTIZE_BEATS) {
    const d = Math.abs(rawBeats - q);
    if (d < minDiff) {
      minDiff = d;
      best = q;
    }
  }
  return best;
}

/**
 * Pure TypeScript Audio-to-Score DSP transcriber tuned for violin melody audio:
 * - YIN frame pitch tracking with Hann windowing
 * - 5-frame median smoothing to reject vibrato wobble and bow transients
 * - Pitch-change + silence + same-pitch bow re-articulation segmentation
 * - IOI tempo estimation & rhythmic beat quantization into a playable ParsedScore
 */
export function transcribeAudioSamplesToScore(
  samples: Float32Array,
  sampleRate: number,
  options?: { title?: string; maxNotes?: number }
): ParsedScore {
  const title = options?.title?.trim() || 'YouTube 聽音采譜';
  const maxNotes = options?.maxNotes ?? 48;

  // Target ~46ms analysis window, ~23ms hop
  const windowSize = Math.max(512, Math.min(2048, Math.round(sampleRate * 0.046)));
  const hopSize = Math.max(256, Math.round(windowSize / 2));

  // Precompute Hann window
  const hann = new Float32Array(windowSize);
  for (let i = 0; i < windowSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (windowSize - 1)));
  }

  const frameBuf = new Float32Array(windowSize);
  const frames: FramePitch[] = [];

  for (let pos = 0; pos + windowSize <= samples.length; pos += hopSize) {
    for (let i = 0; i < windowSize; i++) {
      frameBuf[i] = samples[pos + i] * hann[i];
    }
    const res = detectPitchFromBuffer(frameBuf, sampleRate);
    const validMidi =
      res.midiNote !== null &&
      res.midiNote !== undefined &&
      res.clarity >= 0.62 &&
      res.midiNote >= 55 &&
      res.midiNote <= 91
        ? res.midiNote
        : null;

    frames.push({
      timeSec: pos / sampleRate,
      midi: validMidi,
      rms: res.rms,
      clarity: res.clarity,
    });
  }

  if (frames.length < 4) {
    throw new Error('音訊長度過短，無法進行采譜');
  }

  // 5-frame sliding median filter over valid MIDI values to smooth vibrato & glitches
  const smoothedMidi: Array<number | null> = frames.map((f, idx) => {
    if (f.midi === null) return null;
    const win: number[] = [];
    for (let k = Math.max(0, idx - 2); k <= Math.min(frames.length - 1, idx + 2); k++) {
      if (frames[k].midi !== null) win.push(frames[k].midi!);
    }
    return win.length >= 2 ? Math.round(median(win)) : f.midi;
  });

  // Segment contiguous notes with bow re-articulation detection
  const segments: RawSegment[] = [];
  let curMidi: number | null = null;
  let segStartSec = 0;
  let peakRms = 0;
  let valleyRms = Infinity;
  let inDip = false;
  let pendingMidi: number | null = null;
  let pendingCount = 0;

  const flushSeg = (endSec: number) => {
    if (curMidi !== null && endSec - segStartSec >= 0.1) {
      segments.push({ midi: curMidi, startSec: segStartSec, endSec });
    }
  };

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const m = smoothedMidi[i];

    if (m === null) {
      pendingMidi = null;
      pendingCount = 0;
      if (curMidi !== null) {
        // Look ahead 2 frames to tolerate 1-frame pitch dropout
        const hasResume =
          (i + 1 < frames.length && smoothedMidi[i + 1] === curMidi) ||
          (i + 2 < frames.length && smoothedMidi[i + 2] === curMidi);
        if (!hasResume) {
          flushSeg(f.timeSec);
          curMidi = null;
          peakRms = 0;
          valleyRms = Infinity;
          inDip = false;
        }
      }
      continue;
    }

    if (curMidi === null) {
      curMidi = m;
      segStartSec = f.timeSec;
      peakRms = f.rms;
      valleyRms = f.rms;
      inDip = false;
      pendingMidi = null;
      pendingCount = 0;
      continue;
    }

    if (m === curMidi) {
      pendingMidi = null;
      pendingCount = 0;
      if (f.rms > peakRms) peakRms = f.rms;

      // Detect same-pitch bow re-articulation dip -> surge
      if (!inDip && f.rms < peakRms * 0.5 && f.timeSec - segStartSec >= 0.16) {
        inDip = true;
        valleyRms = f.rms;
      } else if (inDip) {
        if (f.rms < valleyRms) {
          valleyRms = f.rms;
        } else if (f.rms > valleyRms * 1.48 && f.rms > 0.02) {
          flushSeg(f.timeSec);
          segStartSec = f.timeSec;
          peakRms = f.rms;
          valleyRms = f.rms;
          inDip = false;
        }
      }
    } else {
      // Different pitch: require 2 consecutive frames to confirm real note transition
      if (pendingMidi === m) {
        pendingCount++;
      } else {
        pendingMidi = m;
        pendingCount = 1;
      }
      if (pendingCount >= 2) {
        const splitTime = frames[Math.max(0, i - 1)].timeSec;
        flushSeg(splitTime);
        curMidi = m;
        segStartSec = splitTime;
        peakRms = f.rms;
        valleyRms = f.rms;
        inDip = false;
        pendingMidi = null;
        pendingCount = 0;
      }
    }
  }
  flushSeg(frames[frames.length - 1].timeSec + hopSize / sampleRate);

  if (segments.length === 0) {
    throw new Error('未能從音軌中偵測出清晰的小提琴單音旋律（若背景伴奏太吵，建議改用「擷取畫面 AI 識譜」或「依曲名 AI 生成」）');
  }

  // Estimate ergonomic BPM from median inter-onset interval (IOI)
  const iois: number[] = [];
  for (let i = 1; i < segments.length; i++) {
    const dt = segments[i].startSec - segments[i - 1].startSec;
    if (dt >= 0.16 && dt <= 1.6) {
      iois.push(dt);
    }
  }

  let bpm = 92;
  if (iois.length >= 2) {
    let basePulseSec = median(iois);
    while (basePulseSec < 0.45) basePulseSec *= 2;
    while (basePulseSec > 0.92) basePulseSec /= 2;
    bpm = Math.max(68, Math.min(132, Math.round(60 / basePulseSec)));
  }

  const secPerBeat = 60 / bpm;
  const beatsPerMeasure = 4;
  const notes: ScoreNote[] = [];
  let beatCursor = 0;

  const trimmed = segments.slice(0, maxNotes);
  for (let i = 0; i < trimmed.length; i++) {
    const seg = trimmed[i];

    // Insert rest if noticeable gap (> 0.35 beats) between previous note and this note
    if (i > 0) {
      const gapSec = seg.startSec - trimmed[i - 1].endSec;
      if (gapSec >= secPerBeat * 0.4) {
        const restBeats = quantizeDurationBeats(gapSec / secPerBeat);
        notes.push({
          id: `yta-r${i}`,
          midi: -1,
          isRest: true,
          pitchName: 'Rest',
          frequency: 0,
          startBeat: beatCursor,
          durationBeats: restBeats,
          measure: Math.floor(beatCursor / beatsPerMeasure) + 1,
        });
        beatCursor += restBeats;
      }
    }

    // Use IOI up to next note (if small articulation gap) for cleaner rhythmic duration
    const nextGap = i + 1 < trimmed.length ? trimmed[i + 1].startSec - seg.endSec : 0;
    const effectiveDurSec =
      nextGap > 0 && nextGap < secPerBeat * 0.4
        ? trimmed[i + 1].startSec - seg.startSec
        : seg.endSec - seg.startSec;

    const durationBeats = quantizeDurationBeats(effectiveDurSec / secPerBeat);
    const sf = assignViolinStringAndFinger(seg.midi);

    notes.push({
      id: `yta-n${i}`,
      midi: seg.midi,
      isRest: false,
      pitchName: midiToNoteName(seg.midi),
      frequency: midiToFreq(seg.midi),
      recommendedString: sf.string,
      fingerNumber: sf.finger,
      startBeat: beatCursor,
      durationBeats,
      measure: Math.floor(beatCursor / beatsPerMeasure) + 1,
    });
    beatCursor += durationBeats;
  }

  return {
    id: `yta-${Date.now()}`,
    title,
    bpm,
    beatsPerMeasure,
    beatUnit: 4,
    totalBeats: Math.max(beatCursor, beatsPerMeasure),
    notes,
    sourceType: 'youtube-audio',
  };
}
