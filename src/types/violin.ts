export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export type ViolinString = 'G' | 'D' | 'A' | 'E';
export type StringSelection = ViolinString | 'AUTO';
export type PostureStatus = 'good' | 'warning' | 'alert';
export type SensitivityLevel = 'relaxed' | 'standard' | 'strict';
export type MetricKey = 'shoulder' | 'leftWrist' | 'rightElbow' | 'bowStraightness';
export type LlmProvider = 'ollama' | 'lmstudio' | 'gemini' | 'offline';
export type AppView = 'practice' | 'replay' | 'history';

export interface MetricEvaluation {
  key: MetricKey;
  label: string;
  status: PostureStatus;
  score: number; // 0-100
  valueText: string;
  hint: string;
  rawValue: number;
}

export interface CalibrationProfile {
  createdAt: number;
  shoulderWidth: number;
  leftShoulderY: number;
  rightShoulderY: number;
  leftEarShoulderDist: number;
  rightEarShoulderDist: number;
  torsoHeight: number;
}

export interface PitchResult {
  detectedString: ViolinString | null;
  frequency: number | null;
  centsOff: number | null;
  clarity: number; // 0..1
  rms: number;
}

export interface FrameMetrics {
  timestamp: number;
  activeString: ViolinString;
  shoulder: MetricEvaluation;
  leftWrist: MetricEvaluation;
  rightElbow: MetricEvaluation;
  bowStraightness: MetricEvaluation;
  overallScore: number;
  isBowing: boolean;
  wristSpeed: number;
}

export interface PoseTimelineFrame {
  timeOffsetMs: number;
  poseLandmarks: NormalizedLandmark[];
  leftHandLandmarks?: NormalizedLandmark[];
  rightHandLandmarks?: NormalizedLandmark[];
  metrics: FrameMetrics;
}

export interface IssueKeyframe {
  id: string;
  timeOffsetMs: number;
  issueType: MetricKey;
  description: string;
  imageDataUrl: string;
}

export interface MetricSummaryStats {
  avgScore: number;
  warningRatio: number;
  alertRatio: number;
  worstValueText: string;
}

export interface SessionSummary {
  durationSec: number;
  modeName: string;
  dominantString: ViolinString;
  overallScore: number;
  frameCount: number;
  metrics: Record<MetricKey, MetricSummaryStats>;
}

export interface CoachFeedback {
  id: string;
  createdAt: number;
  text: string;
  providerUsed: LlmProvider;
  modelName: string;
  fallbackReason?: string;
}

export interface RecordedSession {
  id: string;
  createdAt: number;
  modeName: string;
  drillId?: string;
  summary: SessionSummary;
  feedback?: CoachFeedback;
  keyframes: IssueKeyframe[];
  timeline: PoseTimelineFrame[];
  videoBlob?: Blob;
  videoMimeType?: string;
}

export interface DrillStep {
  label: string;
  targetString?: ViolinString;
  durationSec: number;
}

export interface DrillDefinition {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  durationSec: number;
  focusMetrics: MetricKey[];
  targetScore: number;
  defaultString?: ViolinString;
  steps?: DrillStep[];
}

export interface AppSettings {
  provider: LlmProvider;
  ollamaModel: string;
  lmstudioModel: string;
  geminiModel: string;
  geminiApiKey: string;
  autoFallback: boolean;
  autoPauseSec: number; // 0 = disabled
  autoSpeakFeedback: boolean;
  sensitivity: SensitivityLevel;
}

export const DEFAULT_SETTINGS: AppSettings = {
  provider: 'ollama',
  ollamaModel: 'gemma4',
  lmstudioModel: 'gemma-4',
  geminiModel: 'gemini-2.5-flash',
  geminiApiKey: '',
  autoFallback: true,
  autoPauseSec: 3,
  autoSpeakFeedback: false,
  sensitivity: 'standard',
};
