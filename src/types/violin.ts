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
export type MetricKey =
  | 'shoulder'
  | 'shoulderRest'
  | 'leftWrist'
  | 'bowHold'
  | 'rightElbow'
  | 'bowStraightness';
export type LlmProvider = 'ollama' | 'lmstudio' | 'custom-local' | 'gemini' | 'offline';
export type PoseModelVariant = 'lite' | 'full';
export type AppView = 'practice' | 'replay' | 'history';

export interface LocalModelInfo {
  name: string;
  sizeBytes?: number;
  family?: string;
  parameterSize?: string;
  provider: 'ollama' | 'lmstudio' | 'custom-local';
}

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
  midiNote?: number | null;
  noteName?: string | null;
  chromaticCents?: number | null;
  inferredString?: ViolinString | null;
  clarity: number; // 0..1
  rms: number;
}

export interface FrameMetrics {
  timestamp: number;
  activeString: ViolinString;
  shoulder: MetricEvaluation;
  shoulderRest: MetricEvaluation;
  leftWrist: MetricEvaluation;
  bowHold: MetricEvaluation;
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

export interface ScoreNote {
  id: string;
  midi: number; // -1 if rest
  isRest: boolean;
  pitchName: string; // e.g. "A4", "F#5", "Rest"
  frequency: number; // 0 if rest
  recommendedString?: ViolinString;
  fingerNumber?: 0 | 1 | 2 | 3 | 4;
  startBeat: number;
  durationBeats: number;
  measure: number;
}

export interface ParsedScore {
  id: string;
  title: string;
  composer?: string;
  bpm: number;
  beatsPerMeasure: number;
  beatUnit: number;
  totalBeats: number;
  notes: ScoreNote[];
  sourceType:
    | 'builtin'
    | 'musicxml'
    | 'midi'
    | 'image-omr'
    | 'ai-generated'
    | 'youtube-frame'
    | 'youtube-audio'
    | 'custom';
}

export type IntonationGrade =
  | 'in-tune'
  | 'slightly-sharp'
  | 'slightly-flat'
  | 'out-of-tune'
  | 'missed';

export type RhythmGrade = 'on-beat' | 'rushed' | 'dragged' | 'missed';

export interface NoteComparisonResult {
  noteId: string;
  measure: number;
  expectedPitch: string;
  playedPitch: string | null;
  centsError: number | null;
  onsetOffsetMs: number | null;
  intonationGrade: IntonationGrade;
  rhythmGrade: RhythmGrade;
}

export interface MusicalAccuracySummary {
  scoreTitle: string;
  originalBpm: number;
  practicedBpm: number;
  intonationScore: number;
  rhythmScore: number;
  evaluatedNotes: number;
  inTuneRatio: number;
  onBeatRatio: number;
  pitchTendency: string;
  rhythmTendency: string;
  problemMeasures: string[];
}

export interface SessionSummary {
  durationSec: number;
  modeName: string;
  dominantString: ViolinString;
  overallScore: number;
  frameCount: number;
  metrics: Record<MetricKey, MetricSummaryStats>;
  musicalSummary?: MusicalAccuracySummary;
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

export type DrillCategory = 'scale' | 'posture';

export interface DrillStep {
  label: string;
  targetString?: ViolinString;
  durationSec: number;
}

export interface DrillDefinition {
  id: string;
  category: DrillCategory;
  title: string;
  subtitle: string;
  description: string;
  durationSec: number;
  focusMetrics: MetricKey[];
  targetScore: number;
  defaultString?: ViolinString;
  linkedScoreId?: string;
  fingerPatternTag?: string;
  steps?: DrillStep[];
}

export interface AppSettings {
  provider: LlmProvider;
  ollamaModel: string;
  lmstudioModel: string;
  customLocalBaseUrl: string;
  customLocalModel: string;
  geminiModel: string;
  geminiApiKey: string;
  poseModelVariant: PoseModelVariant;
  autoFallback: boolean;
  autoPauseSec: number; // 0 = disabled
  autoSpeakFeedback: boolean;
  sensitivity: SensitivityLevel;
}

export const DEFAULT_SETTINGS: AppSettings = {
  provider: 'ollama',
  ollamaModel: 'gemma4',
  lmstudioModel: 'gemma-4',
  customLocalBaseUrl: 'http://127.0.0.1:8080/v1',
  customLocalModel: 'default',
  geminiModel: 'gemini-2.5-flash',
  geminiApiKey: '',
  poseModelVariant: 'lite',
  autoFallback: true,
  autoPauseSec: 3,
  autoSpeakFeedback: false,
  sensitivity: 'standard',
};
