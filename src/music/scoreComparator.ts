import type {
  IntonationGrade,
  MusicalAccuracySummary,
  NoteComparisonResult,
  ParsedScore,
  PitchResult,
  RhythmGrade,
  ScoreNote,
} from '../types/violin';
import { median } from '../engine/calibration';
import { centsBetween, midiToNoteName } from './noteUtils';

interface NoteAccumulator {
  note: ScoreNote;
  centsSamples: number[];
  playedMidiSamples: number[];
  onsetBeat: number | null;
  finalized: boolean;
}

export interface LiveComparisonFeedback {
  targetNote: ScoreNote | null;
  liveCentsError: number | null;
  liveIntonationLabel: string;
  liveIntonationStatus: 'good' | 'warning' | 'alert' | 'idle';
  liveRhythmLabel: string;
  liveRhythmStatus: 'good' | 'warning' | 'alert' | 'idle';
  completedResults: Record<string, NoteComparisonResult>;
}

const EARLY_ATTACK_WINDOW_BEATS = 0.25;
const IN_TUNE_CENTS = 18;
const SLIGHT_CENTS = 42;
const ON_BEAT_MS = 95;

export class ScoreComparator {
  private readonly score: ParsedScore;
  private readonly speedMultiplier: number;
  private readonly accumulators: NoteAccumulator[];
  private readonly results = new Map<string, NoteComparisonResult>();
  private lastSoundingNoteId: string | null = null;
  private wasSilent = true;
  private lastRhythmLabel = '等待起奏';
  private lastRhythmStatus: 'good' | 'warning' | 'alert' | 'idle' = 'idle';

  constructor(score: ParsedScore, speedMultiplier = 1.0) {
    this.score = score;
    this.speedMultiplier = Math.max(0.4, Math.min(1.5, speedMultiplier));
    this.accumulators = score.notes
      .filter((n) => !n.isRest)
      .map((note) => ({
        note,
        centsSamples: [],
        playedMidiSamples: [],
        onsetBeat: null,
        finalized: false,
      }));
  }

  getEffectiveBpm(): number {
    return Math.round(this.score.bpm * this.speedMultiplier);
  }

  getActiveNoteAt(currentBeat: number): ScoreNote | null {
    for (const n of this.score.notes) {
      if (currentBeat >= n.startBeat && currentBeat < n.startBeat + n.durationBeats) {
        return n;
      }
    }
    return null;
  }

  ingestPitch(currentBeat: number, pitch: PitchResult): LiveComparisonFeedback {
    const effectiveBpm = this.getEffectiveBpm();
    const isSounding =
      pitch.frequency !== null && pitch.rms >= 0.014 && pitch.clarity >= 0.55;

    // Finalize any notes whose window has passed
    for (const acc of this.accumulators) {
      if (!acc.finalized && currentBeat >= acc.note.startBeat + acc.note.durationBeats) {
        this.finalizeAccumulator(acc, effectiveBpm);
      }
    }

    // Find target accumulator (allowing slight early attack window for rushing detection)
    let activeAcc: NoteAccumulator | null = null;
    for (const acc of this.accumulators) {
      const start = acc.note.startBeat;
      const end = start + acc.note.durationBeats;
      if (currentBeat >= start && currentBeat < end) {
        activeAcc = acc;
        break;
      }
    }

    // Check early-attack candidate if currently just before next note
    let earlyCandidate: NoteAccumulator | null = null;
    if (isSounding && pitch.frequency !== null) {
      for (const acc of this.accumulators) {
        if (
          acc.onsetBeat === null &&
          currentBeat >= acc.note.startBeat - EARLY_ATTACK_WINDOW_BEATS &&
          currentBeat < acc.note.startBeat
        ) {
          const c = Math.abs(centsBetween(pitch.frequency, acc.note.frequency));
          if (c < 75) {
            earlyCandidate = acc;
            break;
          }
        }
      }
    }

    const targetAcc = earlyCandidate ?? activeAcc;
    let liveCentsError: number | null = null;
    let liveIntonationLabel = '等待拉奏音高';
    let liveIntonationStatus: 'good' | 'warning' | 'alert' | 'idle' = 'idle';

    if (targetAcc && isSounding && pitch.frequency !== null) {
      const centsErr = centsBetween(pitch.frequency, targetAcc.note.frequency);
      liveCentsError = Math.round(centsErr);

      // Record onset timing on first attack or transition onto this note
      if (
        targetAcc.onsetBeat === null &&
        (this.wasSilent || this.lastSoundingNoteId !== targetAcc.note.id || Math.abs(centsErr) < 80)
      ) {
        targetAcc.onsetBeat = currentBeat;
        this.lastSoundingNoteId = targetAcc.note.id;
        const onsetMs = Math.round(
          ((currentBeat - targetAcc.note.startBeat) / effectiveBpm) * 60_000
        );
        if (Math.abs(onsetMs) <= ON_BEAT_MS) {
          this.lastRhythmLabel = `節拍準確 (${onsetMs >= 0 ? '+' : ''}${onsetMs}ms)`;
          this.lastRhythmStatus = 'good';
        } else if (onsetMs < -ON_BEAT_MS) {
          this.lastRhythmLabel = `⚡ 搶拍 (${onsetMs}ms)`;
          this.lastRhythmStatus = Math.abs(onsetMs) > 180 ? 'alert' : 'warning';
        } else {
          this.lastRhythmLabel = `🐢 拖拍 (+${onsetMs}ms)`;
          this.lastRhythmStatus = Math.abs(onsetMs) > 180 ? 'alert' : 'warning';
        }
      }

      // Accumulate pitch samples inside note window
      if (Math.abs(centsErr) <= 350) {
        targetAcc.centsSamples.push(centsErr);
        if (pitch.midiNote !== undefined && pitch.midiNote !== null) {
          targetAcc.playedMidiSamples.push(pitch.midiNote);
        }
      }

      const absC = Math.abs(liveCentsError);
      if (absC <= IN_TUNE_CENTS) {
        liveIntonationLabel = `音準精確 (${liveCentsError >= 0 ? '+' : ''}${liveCentsError}¢)`;
        liveIntonationStatus = 'good';
      } else if (absC <= SLIGHT_CENTS) {
        liveIntonationLabel =
          liveCentsError > 0
            ? `偏高 ♯ (+${liveCentsError}¢) 手指微往琴頭移`
            : `偏低 ♭ (${liveCentsError}¢) 手指微往琴橋移`;
        liveIntonationStatus = 'warning';
      } else {
        liveIntonationLabel =
          liveCentsError > 0
            ? `明顯偏高 ♯ (+${liveCentsError}¢)`
            : `明顯偏低 ♭ (${liveCentsError}¢)`;
        liveIntonationStatus = 'alert';
      }
    }

    this.wasSilent = !isSounding;

    const completedObj: Record<string, NoteComparisonResult> = {};
    this.results.forEach((v, k) => {
      completedObj[k] = v;
    });

    return {
      targetNote: activeAcc?.note ?? null,
      liveCentsError,
      liveIntonationLabel,
      liveIntonationStatus,
      liveRhythmLabel: this.lastRhythmLabel,
      liveRhythmStatus: this.lastRhythmStatus,
      completedResults: completedObj,
    };
  }

  private finalizeAccumulator(acc: NoteAccumulator, effectiveBpm: number): void {
    acc.finalized = true;
    const { note } = acc;

    if (acc.centsSamples.length < 1) {
      this.results.set(note.id, {
        noteId: note.id,
        measure: note.measure,
        expectedPitch: note.pitchName,
        playedPitch: null,
        centsError: null,
        onsetOffsetMs: null,
        intonationGrade: 'missed',
        rhythmGrade: 'missed',
      });
      return;
    }

    const medCents = Math.round(median(acc.centsSamples));
    const absCents = Math.abs(medCents);
    let intonationGrade: IntonationGrade = 'in-tune';
    if (absCents > SLIGHT_CENTS) {
      intonationGrade = 'out-of-tune';
    } else if (medCents > IN_TUNE_CENTS) {
      intonationGrade = 'slightly-sharp';
    } else if (medCents < -IN_TUNE_CENTS) {
      intonationGrade = 'slightly-flat';
    }

    const playedPitch =
      acc.playedMidiSamples.length > 0
        ? midiToNoteName(Math.round(median(acc.playedMidiSamples)))
        : null;

    let onsetOffsetMs: number | null = null;
    let rhythmGrade: RhythmGrade = 'missed';
    if (acc.onsetBeat !== null) {
      onsetOffsetMs = Math.round(((acc.onsetBeat - note.startBeat) / effectiveBpm) * 60_000);
      if (Math.abs(onsetOffsetMs) <= ON_BEAT_MS) {
        rhythmGrade = 'on-beat';
      } else if (onsetOffsetMs < -ON_BEAT_MS) {
        rhythmGrade = 'rushed';
      } else {
        rhythmGrade = 'dragged';
      }
    }

    this.results.set(note.id, {
      noteId: note.id,
      measure: note.measure,
      expectedPitch: note.pitchName,
      playedPitch,
      centsError: medCents,
      onsetOffsetMs,
      intonationGrade,
      rhythmGrade,
    });
  }

  summarize(): MusicalAccuracySummary {
    const effectiveBpm = this.getEffectiveBpm();
    // Finalize any touched notes before summarizing
    for (const acc of this.accumulators) {
      if (!acc.finalized && acc.centsSamples.length > 0) {
        this.finalizeAccumulator(acc, effectiveBpm);
      }
    }

    const evaluated = Array.from(this.results.values()).filter(
      (r) => r.intonationGrade !== 'missed'
    );

    if (evaluated.length === 0) {
      return {
        scoreTitle: this.score.title,
        originalBpm: this.score.bpm,
        practicedBpm: effectiveBpm,
        intonationScore: 0,
        rhythmScore: 0,
        evaluatedNotes: 0,
        inTuneRatio: 0,
        onBeatRatio: 0,
        pitchTendency: '尚未偵測到有效演奏音符',
        rhythmTendency: '尚未偵測到有效節拍',
        problemMeasures: [],
      };
    }

    let inTuneCount = 0;
    let onBeatCount = 0;
    let intonationSum = 0;
    let rhythmSum = 0;
    const centsList: number[] = [];
    const onsetList: number[] = [];
    const issues: Array<{ severity: number; text: string }> = [];

    for (const r of evaluated) {
      if (r.intonationGrade === 'in-tune') inTuneCount++;
      if (r.rhythmGrade === 'on-beat') onBeatCount++;

      const cErr = r.centsError ?? 0;
      centsList.push(cErr);
      const notePitchScore = Math.max(20, 100 - Math.max(0, Math.abs(cErr) - 10) * 1.45);
      intonationSum += notePitchScore;

      const msErr = r.onsetOffsetMs ?? 0;
      onsetList.push(msErr);
      const noteRhythmScore = Math.max(25, 100 - Math.max(0, Math.abs(msErr) - 55) * 0.35);
      rhythmSum += noteRhythmScore;

      if (r.intonationGrade === 'out-of-tune' || r.intonationGrade === 'slightly-sharp' || r.intonationGrade === 'slightly-flat') {
        const dir = cErr > 0 ? `偏高 +${cErr}¢` : `偏低 ${cErr}¢`;
        issues.push({
          severity: Math.abs(cErr),
          text: `第 ${r.measure} 小節 ${r.expectedPitch} 音準${dir}`,
        });
      } else if (r.rhythmGrade === 'rushed' || r.rhythmGrade === 'dragged') {
        const dir = r.rhythmGrade === 'rushed' ? `搶拍 (${msErr}ms)` : `拖拍 (+${msErr}ms)`;
        issues.push({
          severity: Math.abs(msErr) * 0.25,
          text: `第 ${r.measure} 小節 ${r.expectedPitch} 節拍${dir}`,
        });
      }
    }

    const avgCents = Math.round(centsList.reduce((a, b) => a + b, 0) / centsList.length);
    const avgOnset = Math.round(onsetList.reduce((a, b) => a + b, 0) / onsetList.length);

    let pitchTendency = '整體音準居中穩定';
    if (avgCents > 12) pitchTendency = `整體音準偏高（平均 +${avgCents}¢）`;
    else if (avgCents < -12) pitchTendency = `整體音準偏低（平均 ${avgCents}¢）`;

    let rhythmTendency = '整體節拍與原曲速度貼合良好';
    if (avgOnset < -70) rhythmTendency = `整體有搶拍趨勢（平均早 ${Math.abs(avgOnset)}ms）`;
    else if (avgOnset > 70) rhythmTendency = `整體有拖拍趨勢（平均慢 +${avgOnset}ms）`;

    issues.sort((a, b) => b.severity - a.severity);
    const uniqueMeasures: string[] = [];
    for (const iss of issues) {
      if (!uniqueMeasures.includes(iss.text)) {
        uniqueMeasures.push(iss.text);
      }
      if (uniqueMeasures.length >= 4) break;
    }

    return {
      scoreTitle: this.score.title,
      originalBpm: this.score.bpm,
      practicedBpm: effectiveBpm,
      intonationScore: Math.round(intonationSum / evaluated.length),
      rhythmScore: Math.round(rhythmSum / evaluated.length),
      evaluatedNotes: evaluated.length,
      inTuneRatio: inTuneCount / evaluated.length,
      onBeatRatio: onBeatCount / evaluated.length,
      pitchTendency,
      rhythmTendency,
      problemMeasures: uniqueMeasures,
    };
  }
}
