import type {
  FrameMetrics,
  IssueKeyframe,
  MetricKey,
  MetricSummaryStats,
  MusicalAccuracySummary,
  NormalizedLandmark,
  PoseTimelineFrame,
  SessionSummary,
  ViolinString,
} from '../types/violin';

const MAX_KEYFRAMES = 3;
const MAX_DURATION_MS = 180_000; // 3 minutes max clip
const TIMELINE_INTERVAL_MS = 65; // ~15 Hz timeline recording

const ALL_METRIC_KEYS: MetricKey[] = [
  'shoulder',
  'shoulderRest',
  'leftWrist',
  'bowHold',
  'rightElbow',
  'bowStraightness',
];

function pickSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return undefined;
}

export function summarizeTimeline(
  timeline: PoseTimelineFrame[],
  modeName: string,
  durationMs: number,
  musicalSummary?: MusicalAccuracySummary
): SessionSummary {
  if (timeline.length === 0) {
    const emptyMetric: MetricSummaryStats = {
      avgScore: 90,
      warningRatio: 0,
      alertRatio: 0,
      worstValueText: '--',
    };
    return {
      durationSec: Math.max(1, durationMs / 1000),
      modeName,
      dominantString: 'A',
      overallScore: 90,
      frameCount: 0,
      metrics: {
        shoulder: { ...emptyMetric },
        shoulderRest: { ...emptyMetric },
        leftWrist: { ...emptyMetric },
        bowHold: { ...emptyMetric },
        rightElbow: { ...emptyMetric },
        bowStraightness: { ...emptyMetric },
      },
      musicalSummary,
    };
  }

  const stringCounts: Record<ViolinString, number> = { G: 0, D: 0, A: 0, E: 0 };
  let overallSum = 0;

  const accum = {} as Record<
    MetricKey,
    { scoreSum: number; warnCount: number; alertCount: number; worstScore: number; worstText: string }
  >;
  for (const k of ALL_METRIC_KEYS) {
    accum[k] = { scoreSum: 0, warnCount: 0, alertCount: 0, worstScore: 101, worstText: '--' };
  }

  for (const frame of timeline) {
    const m = frame.metrics;
    stringCounts[m.activeString] = (stringCounts[m.activeString] ?? 0) + 1;
    overallSum += m.overallScore;

    for (const k of ALL_METRIC_KEYS) {
      const ev = m[k];
      if (!ev) continue;
      const bucket = accum[k];
      bucket.scoreSum += ev.score;
      if (ev.status === 'warning') bucket.warnCount++;
      if (ev.status === 'alert') bucket.alertCount++;
      if (ev.score < bucket.worstScore) {
        bucket.worstScore = ev.score;
        bucket.worstText = ev.valueText;
      }
    }
  }

  let dominantString: ViolinString = 'A';
  let maxStrCount = -1;
  for (const s of ['G', 'D', 'A', 'E'] as ViolinString[]) {
    if (stringCounts[s] > maxStrCount) {
      maxStrCount = stringCounts[s];
      dominantString = s;
    }
  }

  const n = timeline.length;
  const metrics = {} as Record<MetricKey, MetricSummaryStats>;
  for (const k of ALL_METRIC_KEYS) {
    const b = accum[k];
    metrics[k] = {
      avgScore: Math.round(b.scoreSum / n),
      warningRatio: b.warnCount / n,
      alertRatio: b.alertCount / n,
      worstValueText: b.worstText,
    };
  }

  return {
    durationSec: Math.max(1, durationMs / 1000),
    modeName,
    dominantString,
    overallScore: Math.round(overallSum / n),
    frameCount: n,
    metrics,
    musicalSummary,
  };
}

export interface RecorderStopResult {
  summary: SessionSummary;
  timeline: PoseTimelineFrame[];
  keyframes: IssueKeyframe[];
  videoBlob?: Blob;
  videoMimeType?: string;
}

export class PracticeRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private mimeType?: string;
  private startTimeMs = 0;
  private lastTimelinePushMs = 0;
  private timeline: PoseTimelineFrame[] = [];
  private keyframes: IssueKeyframe[] = [];
  private alertStartedAt: Partial<Record<MetricKey, number>> = {};
  private lastKeyframeCaptureMs = -99999;
  private modeName = '自由練習鏡像';
  private recording = false;

  isRecording(): boolean {
    return this.recording;
  }

  getElapsedMs(nowMs = performance.now()): number {
    return this.recording ? Math.max(0, nowMs - this.startTimeMs) : 0;
  }

  start(stream: MediaStream | null, modeName: string, nowMs = performance.now()): void {
    this.modeName = modeName;
    this.startTimeMs = nowMs;
    this.lastTimelinePushMs = 0;
    this.timeline = [];
    this.keyframes = [];
    this.alertStartedAt = {};
    this.lastKeyframeCaptureMs = -99999;
    this.chunks = [];
    this.recording = true;

    if (stream && typeof MediaRecorder !== 'undefined') {
      try {
        this.mimeType = pickSupportedMimeType();
        this.mediaRecorder = this.mimeType
          ? new MediaRecorder(stream, { mimeType: this.mimeType })
          : new MediaRecorder(stream);
        this.mediaRecorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            this.chunks.push(e.data);
          }
        };
        this.mediaRecorder.start(500);
      } catch {
        this.mediaRecorder = null;
      }
    }
  }

  recordFrame(params: {
    nowMs: number;
    poseLandmarks: NormalizedLandmark[];
    leftHandLandmarks?: NormalizedLandmark[];
    rightHandLandmarks?: NormalizedLandmark[];
    metrics: FrameMetrics;
    captureSource?: HTMLVideoElement | HTMLCanvasElement | null;
    mirrorCapture?: boolean;
  }): boolean {
    if (!this.recording) return false;
    const offsetMs = params.nowMs - this.startTimeMs;
    if (offsetMs >= MAX_DURATION_MS) {
      return true;
    }

    if (params.nowMs - this.lastTimelinePushMs >= TIMELINE_INTERVAL_MS) {
      this.lastTimelinePushMs = params.nowMs;
      this.timeline.push({
        timeOffsetMs: offsetMs,
        poseLandmarks: params.poseLandmarks.map((l) => ({
          x: l.x,
          y: l.y,
          z: l.z,
          visibility: l.visibility,
        })),
        leftHandLandmarks: params.leftHandLandmarks?.map((l) => ({
          x: l.x,
          y: l.y,
          z: l.z,
        })),
        rightHandLandmarks: params.rightHandLandmarks?.map((l) => ({
          x: l.x,
          y: l.y,
          z: l.z,
        })),
        metrics: params.metrics,
      });
    }

    if (this.keyframes.length < MAX_KEYFRAMES && params.captureSource) {
      for (const k of ALL_METRIC_KEYS) {
        const ev = params.metrics[k];
        if (!ev) continue;
        if (ev.status === 'alert') {
          if (this.alertStartedAt[k] === undefined) {
            this.alertStartedAt[k] = params.nowMs;
          } else if (
            params.nowMs - this.alertStartedAt[k]! >= 1200 &&
            params.nowMs - this.lastKeyframeCaptureMs >= 4000
          ) {
            const dataUrl = captureSnapshotDataUrl(
              params.captureSource,
              params.mirrorCapture ?? false
            );
            if (dataUrl) {
              this.keyframes.push({
                id: `kf-${Date.now()}-${this.keyframes.length}`,
                timeOffsetMs: offsetMs,
                issueType: k,
                description: `${ev.label}異常（${ev.valueText}）：${ev.hint}`,
                imageDataUrl: dataUrl,
              });
              this.lastKeyframeCaptureMs = params.nowMs;
              this.alertStartedAt[k] = undefined;
              break;
            }
          }
        } else {
          this.alertStartedAt[k] = undefined;
        }
      }
    }

    return false;
  }

  async stop(
    nowMs = performance.now(),
    musicalSummary?: MusicalAccuracySummary
  ): Promise<RecorderStopResult> {
    if (!this.recording) {
      return {
        summary: summarizeTimeline([], this.modeName, 0, musicalSummary),
        timeline: [],
        keyframes: [],
      };
    }

    this.recording = false;
    const durationMs = Math.max(1000, nowMs - this.startTimeMs);

    let videoBlob: Blob | undefined;
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      const rec = this.mediaRecorder;
      videoBlob = await new Promise<Blob | undefined>((resolve) => {
        rec.onstop = () => {
          const type = this.mimeType || 'video/webm';
          resolve(this.chunks.length > 0 ? new Blob(this.chunks, { type }) : undefined);
        };
        try {
          rec.stop();
        } catch {
          resolve(undefined);
        }
      });
    }
    this.mediaRecorder = null;

    const summary = summarizeTimeline(
      this.timeline,
      this.modeName,
      durationMs,
      musicalSummary
    );
    return {
      summary,
      timeline: this.timeline,
      keyframes: this.keyframes,
      videoBlob,
      videoMimeType: this.mimeType || videoBlob?.type,
    };
  }
}

export function captureSnapshotDataUrl(
  source: HTMLVideoElement | HTMLCanvasElement,
  mirror: boolean
): string | null {
  try {
    const outW = 640;
    const outH = 360;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.save();
    if (mirror) {
      ctx.translate(outW, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(source, 0, 0, outW, outH);
    ctx.restore();
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return null;
  }
}
