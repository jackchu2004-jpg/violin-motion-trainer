import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Circle,
  Mic,
  MicOff,
  PlayCircle,
  Sparkles,
  Square,
  Activity,
} from 'lucide-react';
import type {
  AppSettings,
  CalibrationProfile,
  CoachFeedback,
  DrillDefinition,
  FrameMetrics,
  IssueKeyframe,
  MusicalAccuracySummary,
  NormalizedLandmark,
  PitchResult,
  RecordedSession,
  StringSelection,
  ViolinString,
} from '../types/violin';
import { BiomechanicsAnalyzer } from '../engine/biomechanics';
import { PauseDetector } from '../engine/pauseDetector';
import { MicrophonePitchMonitor } from '../audio/pitchDetector';
import { MediaPipeVisionService } from '../vision/mediapipeService';
import { generateDemoFrame, renderDemoBackdrop } from '../vision/demoSimulator';
import { renderViolinOverlay } from '../canvas/overlayRenderer';
import { PracticeRecorder, summarizeTimeline } from '../recorder/practiceRecorder';
import { requestCoachFeedback } from '../ai/coachClient';
import { speakFeedback } from '../ai/ttsService';
import { getDrillStepAt } from '../drills/drillDefinitions';
import { STRING_COLORS } from '../music/stringColors';
import { CoachFeedbackPanel } from './CoachFeedbackPanel';
import { DrillsPanel } from './DrillsPanel';
import {
  ScorePracticePanel,
  type ActiveScoreState,
  type ScorePracticePanelHandle,
} from './ScorePracticePanel';

interface PracticeStudioProps {
  settings: AppSettings;
  calibration: CalibrationProfile | null;
  latestPoseRef: React.MutableRefObject<NormalizedLandmark[] | null>;
  onTrackingChange: (active: boolean) => void;
  onSessionSaved: (session: RecordedSession) => void;
  onOpenReplay: (session: RecordedSession) => void;
}

const STRING_OPTIONS: StringSelection[] = ['AUTO', 'G', 'D', 'A', 'E'];

export function PracticeStudio({
  settings,
  calibration,
  latestPoseRef,
  onTrackingChange,
  onSessionSaved,
  onOpenReplay,
}: PracticeStudioProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const visionRef = useRef<MediaPipeVisionService | null>(null);
  const analyzerRef = useRef<BiomechanicsAnalyzer>(new BiomechanicsAnalyzer());
  const pauseDetectorRef = useRef<PauseDetector>(
    new PauseDetector({ pauseThresholdMs: settings.autoPauseSec * 1000 })
  );
  const pitchMonitorRef = useRef<MicrophonePitchMonitor>(new MicrophonePitchMonitor());
  const recorderRef = useRef<PracticeRecorder>(new PracticeRecorder());
  const rafRef = useRef<number | null>(null);

  const segmentTimelineRef = useRef<
    Array<{
      timeOffsetMs: number;
      poseLandmarks: NormalizedLandmark[];
      leftHandLandmarks?: NormalizedLandmark[];
      rightHandLandmarks?: NormalizedLandmark[];
      metrics: FrameMetrics;
    }>
  >([]);
  const segmentStartRef = useRef<number>(performance.now());

  const [mode, setMode] = useState<'idle' | 'camera' | 'demo'>('idle');
  const modeRef = useRef<'idle' | 'camera' | 'demo'>('idle');
  const scorePanelRef = useRef<ScorePracticePanelHandle | null>(null);
  const [startingDrillId, setStartingDrillId] = useState<string | null>(null);
  const [liveScoreState, setLiveScoreState] = useState<ActiveScoreState>({
    isPlaying: false,
    score: null,
    currentNote: null,
    currentBeat: 0,
    countInBeatsLeft: 0,
  });
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [micActive, setMicActive] = useState(false);
  const [fps, setFps] = useState(0);

  const [stringSelection, setStringSelection] = useState<StringSelection>('AUTO');
  const [detectedPitch, setDetectedPitch] = useState<PitchResult>({
    detectedString: null,
    frequency: null,
    centsOff: null,
    clarity: 0,
    rms: 0,
  });
  const [metrics, setMetrics] = useState<FrameMetrics | null>(null);
  const [pauseCountdownSec, setPauseCountdownSec] = useState<number | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [activeDrill, setActiveDrill] = useState<DrillDefinition | null>(null);
  const [drillElapsedSec, setDrillElapsedSec] = useState(0);
  const [drillAvgScore, setDrillAvgScore] = useState(0);
  const drillStartRef = useRef<number>(0);
  const drillScoreAccRef = useRef<{ sum: number; count: number }>({ sum: 0, count: 0 });

  const [feedback, setFeedback] = useState<CoachFeedback | null>(null);
  const [keyframes, setKeyframes] = useState<IssueKeyframe[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [lastSavedSession, setLastSavedSession] = useState<RecordedSession | null>(null);

  // Synced refs for animation loop
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const calibrationRef = useRef(calibration);
  calibrationRef.current = calibration;
  const stringSelectionRef = useRef(stringSelection);
  stringSelectionRef.current = stringSelection;
  const activeDrillRef = useRef(activeDrill);
  activeDrillRef.current = activeDrill;
  const lastDetectedStringRef = useRef<ViolinString>('A');
  const isAnalyzingRef = useRef(isAnalyzing);
  isAnalyzingRef.current = isAnalyzing;
  const activeScoreRef = useRef<ActiveScoreState>({
    isPlaying: false,
    score: null,
    currentNote: null,
    currentBeat: 0,
    countInBeatsLeft: 0,
  });

  useEffect(() => {
    pauseDetectorRef.current.setPauseThresholdSec(settings.autoPauseSec);
  }, [settings.autoPauseSec]);

  useEffect(() => {
    if (visionRef.current?.isReady()) {
      void visionRef.current.setPoseVariant(settings.poseModelVariant, (msg) =>
        setStatusMessage(msg)
      );
    }
  }, [settings.poseModelVariant]);

  const stopAll = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    pitchMonitorRef.current.stop();
    scorePanelRef.current?.stopScorePlayback(false);
    setMicActive(false);
    modeRef.current = 'idle';
    setMode('idle');
    setIsRecording(false);
    setActiveDrill(null);
    activeDrillRef.current = null;
    setPauseCountdownSec(null);
    latestPoseRef.current = null;
    onTrackingChange(false);
  }, [latestPoseRef, onTrackingChange]);

  useEffect(() => {
    return () => {
      stopAll();
      visionRef.current?.dispose();
    };
  }, [stopAll]);

  const runAnalysis = useCallback(
    async (params: {
      summary: RecordedSession['summary'];
      timeline: RecordedSession['timeline'];
      kfs: IssueKeyframe[];
      videoBlob?: Blob;
      videoMimeType?: string;
      drillId?: string;
    }) => {
      if (isAnalyzingRef.current) return;
      setIsAnalyzing(true);
      setKeyframes(params.kfs);

      try {
        const fb = await requestCoachFeedback(
          params.summary,
          params.kfs,
          settingsRef.current
        );
        setFeedback(fb);

        if (settingsRef.current.autoSpeakFeedback) {
          speakFeedback(fb.text);
        }

        const session: RecordedSession = {
          id: `sess-${Date.now()}`,
          createdAt: Date.now(),
          modeName: params.summary.modeName,
          drillId: params.drillId,
          summary: params.summary,
          feedback: fb,
          keyframes: params.kfs,
          timeline: params.timeline,
          videoBlob: params.videoBlob,
          videoMimeType: params.videoMimeType,
        };
        setLastSavedSession(session);
        onSessionSaved(session);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMsg(`AI 點評失敗：${msg}`);
      } finally {
        setIsAnalyzing(false);
      }
    },
    [onSessionSaved]
  );

  const handleStopRecordingAndAnalyze = useCallback(
    async (musicalSummary?: MusicalAccuracySummary) => {
      if (!recorderRef.current.isRecording()) return;
      const drillId = activeDrillRef.current?.id;
      const result = await recorderRef.current.stop(performance.now(), musicalSummary);
      setIsRecording(false);
      setActiveDrill(null);
      await runAnalysis({
        summary: result.summary,
        timeline: result.timeline,
        kfs: result.keyframes,
        videoBlob: result.videoBlob,
        videoMimeType: result.videoMimeType,
        drillId,
      });
    },
    [runAnalysis]
  );

  const handleAnalyzeSegmentNow = useCallback(
    async (musicalSummary?: MusicalAccuracySummary) => {
      if (recorderRef.current.isRecording()) {
        await handleStopRecordingAndAnalyze(musicalSummary);
        return;
      }
      const timeline = [...segmentTimelineRef.current];
      if (timeline.length === 0 && !musicalSummary) return;
      const durationMs = Math.max(2000, performance.now() - segmentStartRef.current);
      const modeName = musicalSummary
        ? `曲譜陪練 · ${musicalSummary.scoreTitle}`
        : activeDrillRef.current?.title ?? '自由練習鏡像';
      const summary = summarizeTimeline(timeline, modeName, durationMs, musicalSummary);
      segmentTimelineRef.current = [];
      segmentStartRef.current = performance.now();

      await runAnalysis({
        summary,
        timeline,
        kfs: [],
        drillId: activeDrillRef.current?.id,
      });
    },
    [handleStopRecordingAndAnalyze, runAnalysis]
  );

  const handleScoreRunCompleted = useCallback(
    (musicalSummary: MusicalAccuracySummary) => {
      void handleAnalyzeSegmentNow(musicalSummary);
    },
    [handleAnalyzeSegmentNow]
  );

  const startDemoMode = (noticeMsg = '') => {
    setErrorMsg(noticeMsg);
    stopAll();
    analyzerRef.current.reset();
    pauseDetectorRef.current.reset();
    segmentTimelineRef.current = [];
    segmentStartRef.current = performance.now();
    setMicActive(true);
    modeRef.current = 'demo';
    setMode('demo');
    onTrackingChange(true);
  };

  const startCameraMode = async (opts?: {
    fallbackToDemo?: boolean;
  }): Promise<{ activeMode: 'camera' | 'demo' | 'idle'; stream: MediaStream | null }> => {
    setErrorMsg('');
    stopAll();
    try {
      setStatusMessage('正在請求攝影機與麥克風權限...');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length > 0) {
        const audioOnlyStream = new MediaStream(audioTracks);
        const ok = await pitchMonitorRef.current.start(audioOnlyStream);
        setMicActive(ok);
      }

      if (!visionRef.current) {
        visionRef.current = new MediaPipeVisionService();
      }
      await visionRef.current.init(
        (msg) => setStatusMessage(msg),
        settingsRef.current.poseModelVariant
      );

      analyzerRef.current.reset();
      pauseDetectorRef.current.reset();
      segmentTimelineRef.current = [];
      segmentStartRef.current = performance.now();
      setStatusMessage('');
      modeRef.current = 'camera';
      setMode('camera');
      onTrackingChange(true);
      return { activeMode: 'camera', stream };
    } catch (err) {
      let detail = '未知錯誤';
      if (err instanceof DOMException) {
        if (err.name === 'NotAllowedError') {
          detail = '瀏覽器未允許攝影機或麥克風權限，請點擊網址列左側允許存取';
        } else if (err.name === 'NotFoundError') {
          detail = '找不到可用的攝影機裝置';
        } else if (err.name === 'NotReadableError') {
          detail = '攝影機正被其他應用程式佔用中';
        } else {
          detail = `${err.name}: ${err.message}`;
        }
      } else if (err instanceof Error) {
        detail = err.message;
      } else if (typeof Event !== 'undefined' && err instanceof Event) {
        detail = 'MediaPipe 視覺模型或 WASM 載入失敗（請確認本機模型檔案完整）';
      } else {
        detail = String(err);
      }
      setStatusMessage('');
      if (opts?.fallbackToDemo) {
        startDemoMode(
          `未能開啟攝影機（${detail}），已自動切換為「模擬展示模式」啟動練習菜單。`
        );
        return { activeMode: 'demo', stream: null };
      }
      setErrorMsg(
        `無法啟動鏡頭追蹤（${detail}）。你也可以先點選「模擬展示模式」體驗完整功能。`
      );
      stopAll();
      return { activeMode: 'idle', stream: null };
    }
  };

  const beginRecordingSession = (
    activeMode: 'camera' | 'demo',
    stream: MediaStream | null,
    drill?: DrillDefinition
  ) => {
    let recordStream: MediaStream | null = null;
    if (activeMode === 'camera' && stream) {
      recordStream = stream;
    }

    const modeName = drill ? drill.title : '自由練習鏡像';
    recorderRef.current.start(recordStream, modeName);
    setIsRecording(true);
    setRecordElapsedSec(0);

    if (drill) {
      setActiveDrill(drill);
      activeDrillRef.current = drill;
      drillStartRef.current = performance.now();
      drillScoreAccRef.current = { sum: 0, count: 0 };
      setDrillElapsedSec(0);
      setDrillAvgScore(0);
      if (drill.linkedScoreId) {
        setStringSelection('AUTO');
        scorePanelRef.current?.startScoreById(drill.linkedScoreId);
      } else {
        scorePanelRef.current?.stopScorePlayback(false);
        if (drill.defaultString) {
          setStringSelection(drill.defaultString);
        }
      }
    }
  };

  const handleStartRecording = (drill?: DrillDefinition) => {
    if (modeRef.current === 'idle') return;
    setErrorMsg('');
    beginRecordingSession(modeRef.current, streamRef.current, drill);
  };

  const handleSelectDrill = async (drill: DrillDefinition) => {
    if (startingDrillId) return;
    // Synchronously unlock Web Audio inside click gesture before any async work
    scorePanelRef.current?.unlockAudio();
    setStartingDrillId(drill.id);
    try {
      let currentMode = modeRef.current;
      let currentStream = streamRef.current;
      if (currentMode === 'idle') {
        const started = await startCameraMode({ fallbackToDemo: true });
        currentMode = started.activeMode;
        currentStream = started.stream;
      }
      if (currentMode === 'idle') return;

      if (recorderRef.current.isRecording()) {
        await recorderRef.current.stop(performance.now());
      }

      beginRecordingSession(currentMode, currentStream, drill);
      if (drill.linkedScoreId && typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } finally {
      setStartingDrillId(null);
    }
  };

  const handleStopDrill = async () => {
    const musicalSummary = activeDrillRef.current?.linkedScoreId
      ? scorePanelRef.current?.stopScorePlayback(false)
      : undefined;
    await handleStopRecordingAndAnalyze(musicalSummary);
  };

  // Main real-time 30 FPS processing loop
  useEffect(() => {
    if (mode === 'idle') return;

    let cancelled = false;
    const demoStartMs = performance.now();
    let fpsFrames = 0;
    let fpsLastTick = performance.now();
    let currentFps = 30;
    let lastUiCommit = 0;
    let lastSegmentPush = 0;

    const tick = (nowMs: number) => {
      if (cancelled) return;
      rafRef.current = requestAnimationFrame(tick);

      fpsFrames++;
      if (nowMs - fpsLastTick >= 1000) {
        currentFps = Math.round((fpsFrames * 1000) / (nowMs - fpsLastTick));
        setFps(currentFps);
        fpsFrames = 0;
        fpsLastTick = nowMs;
      }

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      let poseLandmarks: NormalizedLandmark[] | null = null;
      let worldPoseLandmarks: NormalizedLandmark[] | null = null;
      let leftHandLandmarks: NormalizedLandmark[] | undefined;
      let rightHandLandmarks: NormalizedLandmark[] | undefined;
      let pitch: PitchResult = {
        detectedString: null,
        frequency: null,
        centsOff: null,
        clarity: 0,
        rms: 0,
      };
      let demoPhaseLabel = '';

      if (mode === 'camera') {
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
          canvas.width = video.videoWidth || 960;
          canvas.height = video.videoHeight || 600;
        }
        const det = visionRef.current?.detect(video, nowMs, currentFps);
        poseLandmarks = det?.poseLandmarks ?? null;
        worldPoseLandmarks = det?.worldPoseLandmarks ?? null;
        leftHandLandmarks = det?.leftHandLandmarks;
        rightHandLandmarks = det?.rightHandLandmarks;
        pitch = pitchMonitorRef.current.sample();
      } else {
        if (canvas.width !== 960 || canvas.height !== 600) {
          canvas.width = 960;
          canvas.height = 600;
        }
        const scoreTarget = activeScoreRef.current.isPlaying
          ? activeScoreRef.current.currentNote
          : null;
        const demo = generateDemoFrame(nowMs - demoStartMs, scoreTarget);
        poseLandmarks = demo.poseLandmarks;
        worldPoseLandmarks = demo.worldPoseLandmarks;
        leftHandLandmarks = demo.leftHandLandmarks;
        rightHandLandmarks = demo.rightHandLandmarks;
        pitch = demo.pitch;
        demoPhaseLabel = demo.phaseLabel;
        renderDemoBackdrop(ctx, canvas.width, canvas.height, demoPhaseLabel);
      }

      if (pitch.detectedString) {
        lastDetectedStringRef.current = pitch.detectedString;
      } else if (pitch.inferredString) {
        lastDetectedStringRef.current = pitch.inferredString;
      }

      // Priority: Drill Step > Manual Lock > Active Score Note String > Auto Pitch
      let activeString: ViolinString = lastDetectedStringRef.current;
      if (
        stringSelectionRef.current === 'AUTO' &&
        activeScoreRef.current.isPlaying &&
        activeScoreRef.current.currentNote?.recommendedString
      ) {
        activeString = activeScoreRef.current.currentNote.recommendedString;
      } else if (stringSelectionRef.current !== 'AUTO') {
        activeString = stringSelectionRef.current;
      }

      const drill = activeDrillRef.current;
      if (drill) {
        const dElapsed = (nowMs - drillStartRef.current) / 1000;
        const step = getDrillStepAt(drill, dElapsed);
        if (step?.targetString) {
          activeString = step.targetString;
        }
        // For scale drills linked to ScorePracticePanel, let score completion finish the drill
        // so 60%–110% tempo adjustments are never cut off prematurely.
        if (!drill.linkedScoreId && dElapsed >= drill.durationSec) {
          void handleStopRecordingAndAnalyze();
        }
      }

      if (!poseLandmarks) {
        if (mode === 'camera') {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        return;
      }

      latestPoseRef.current = poseLandmarks;

      const frameMetrics = analyzerRef.current.analyze(poseLandmarks, {
        timestamp: nowMs,
        activeString,
        calibration: calibrationRef.current,
        sensitivity: settingsRef.current.sensitivity,
        leftHand: leftHandLandmarks,
        rightHand: rightHandLandmarks,
        worldPose: worldPoseLandmarks ?? undefined,
      });

      renderViolinOverlay(ctx, canvas.width, canvas.height, poseLandmarks, frameMetrics, {
        calibration: calibrationRef.current,
        trail: analyzerRef.current.getTrail(),
        leftHandLandmarks,
        rightHandLandmarks,
        clearCanvas: mode === 'camera',
      });

      if (recorderRef.current.isRecording()) {
        const hitMax = recorderRef.current.recordFrame({
          nowMs,
          poseLandmarks,
          leftHandLandmarks,
          rightHandLandmarks,
          metrics: frameMetrics,
          captureSource: mode === 'camera' ? videoRef.current : canvas,
          mirrorCapture: mode === 'camera',
        });
        if (hitMax) {
          void handleStopRecordingAndAnalyze();
        }
      } else if (nowMs - lastSegmentPush >= 100) {
        lastSegmentPush = nowMs;
        segmentTimelineRef.current.push({
          timeOffsetMs: nowMs - segmentStartRef.current,
          poseLandmarks,
          leftHandLandmarks,
          rightHandLandmarks,
          metrics: frameMetrics,
        });
        if (segmentTimelineRef.current.length > 600) {
          segmentTimelineRef.current.shift();
        }
      }

      if (!drill && !activeScoreRef.current.isPlaying && settingsRef.current.autoPauseSec > 0) {
        const pauseState = pauseDetectorRef.current.update(frameMetrics.isBowing, nowMs);
        if (pauseState.isCountingDown) {
          setPauseCountdownSec(Number((pauseState.remainingPauseMs / 1000).toFixed(1)));
        } else {
          setPauseCountdownSec(null);
        }
        if (pauseState.triggered && !isAnalyzingRef.current) {
          void handleAnalyzeSegmentNow();
        }
      } else {
        setPauseCountdownSec(null);
      }

      if (drill) {
        drillScoreAccRef.current.sum += frameMetrics.overallScore;
        drillScoreAccRef.current.count += 1;
      }

      if (nowMs - lastUiCommit >= 80) {
        lastUiCommit = nowMs;
        setMetrics(frameMetrics);
        setDetectedPitch(pitch);
        if (recorderRef.current.isRecording()) {
          setRecordElapsedSec(Math.floor(recorderRef.current.getElapsedMs(nowMs) / 1000));
        }
        if (drill) {
          setDrillElapsedSec((nowMs - drillStartRef.current) / 1000);
          if (drillScoreAccRef.current.count > 0) {
            setDrillAvgScore(
              Math.round(drillScoreAccRef.current.sum / drillScoreAccRef.current.count)
            );
          }
          if (drill.linkedScoreId) {
            setLiveScoreState({ ...activeScoreRef.current });
          }
        }
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [mode, latestPoseRef, handleStopRecordingAndAnalyze, handleAnalyzeSegmentNow]);

  const metricList = metrics
    ? [
        metrics.shoulder,
        metrics.shoulderRest,
        metrics.leftWrist,
        metrics.bowHold,
        metrics.bowStraightness,
        metrics.rightElbow,
      ]
    : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Top: Interactive Sheet Music, Accompaniment & Tempo/Pitch Comparator */}
      <ScorePracticePanel
        ref={scorePanelRef}
        settings={settings}
        latestPitch={detectedPitch}
        isTrackingActive={mode !== 'idle'}
        forceEmitSummaryOnComplete={Boolean(activeDrill?.linkedScoreId)}
        onActiveScoreChange={(st) => {
          activeScoreRef.current = st;
        }}
        onScoreRunCompleted={handleScoreRunCompleted}
      />

      <div className="studio-grid">
        {/* Left: Mirrored Video / Skeleton Stage */}
        <div className="stage-column">
          <div className="stage-card">
            <video
              ref={videoRef}
              className="stage-video"
              playsInline
              muted
              style={{ display: mode === 'camera' ? 'block' : 'none' }}
            />
            <canvas
              ref={canvasRef}
              className="stage-canvas"
              style={{ display: mode !== 'idle' ? 'block' : 'none' }}
            />

            {mode === 'idle' && (
              <div className="stage-empty">
                <Activity size={46} color="#e5a93c" />
                <h2>準備開始小提琴動作捕捉練習</h2>
                <p>
                  將筆電或 iPad 放在譜架正面，系統會以 30 FPS 本地追蹤肩膀放鬆、肩托持琴、左手腕平直、法比派握弓手法、運弓直度與右手肘平面高度，並即時比對曲譜音準與節拍。
                </p>
                {statusMessage && <div className="hud-chip demo">{statusMessage}</div>}
                {errorMsg && (
                  <div className="coach-fallback-note" style={{ maxWidth: 460 }}>
                    {errorMsg}
                  </div>
                )}
                <div className="stage-cta-row">
                  <button className="btn btn-primary" onClick={() => void startCameraMode()}>
                    <Camera size={17} />
                    <span>啟動鏡頭與麥克風</span>
                  </button>
                  <button className="btn btn-secondary" onClick={() => startDemoMode()}>
                    <PlayCircle size={17} />
                    <span>模擬展示模式（免鏡頭）</span>
                  </button>
                </div>
              </div>
            )}

            {mode !== 'idle' && (
              <>
                <div className="hud-top">
                  <div className="hud-badges">
                    <span className="hud-chip">
                      <span className="status-dot good" />
                      {fps} FPS
                    </span>
                    {mode === 'demo' && (
                      <span className="hud-chip demo">模擬骨架示範中</span>
                    )}
                    <span className="hud-chip">
                      {micActive ? <Mic size={13} color="#4ade80" /> : <MicOff size={13} />}
                      {micActive ? '全音域收音中' : '麥克風關閉'}
                    </span>
                    {isRecording && (
                      <span className="hud-chip rec">
                        <Circle size={10} fill="#ef4444" color="#ef4444" />
                        REC {String(Math.floor(recordElapsedSec / 60)).padStart(2, '0')}:
                        {String(recordElapsedSec % 60).padStart(2, '0')}
                      </span>
                    )}
                    {activeDrill && (
                      <span className="hud-chip demo">
                        🎯 {activeDrill.title}
                      </span>
                    )}
                  </div>

                  {pauseCountdownSec !== null && (
                    <div className="pause-banner">
                      偵測到停頓 · {pauseCountdownSec}s 後自動請 AI 老師點評
                    </div>
                  )}
                </div>

                <div className="hud-bottom">
                  <div className="string-selector-bar" title="選擇或自動偵測目前拉奏弦位">
                    {STRING_OPTIONS.map((opt) => {
                      const isSelected = stringSelection === opt;
                      const isDetected =
                        opt !== 'AUTO' &&
                        (detectedPitch.detectedString === opt ||
                          detectedPitch.inferredString === opt);
                      return (
                        <button
                          key={opt}
                          className={`string-pill ${isSelected ? 'active' : ''} ${
                            !isSelected && isDetected ? 'detected' : ''
                          }`}
                          style={
                            opt !== 'AUTO' && !isSelected
                              ? { borderBottom: `2.5px solid ${STRING_COLORS[opt].primary}` }
                              : undefined
                          }
                          onClick={() => setStringSelection(opt)}
                        >
                          {opt === 'AUTO' ? '自動弦' : `${opt} 弦`}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pitch-readout">
                    {detectedPitch.noteName && detectedPitch.frequency
                      ? `${detectedPitch.noteName} · ${detectedPitch.frequency.toFixed(1)} Hz (${
                          (detectedPitch.chromaticCents ?? 0) >= 0 ? '+' : ''
                        }${detectedPitch.chromaticCents ?? 0}¢)`
                      : `目前基準：${metrics?.activeString ?? 'A'} 弦平面`}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Non-blocking notice when tracking is active (e.g. auto-fallback to demo mode) */}
          {mode !== 'idle' && errorMsg && (
            <div className="coach-fallback-note" style={{ marginBottom: 0 }}>
              {errorMsg}
            </div>
          )}

          {/* Controls Bar */}
          <div className="controls-bar">
            <div className="btn-group">
              {mode !== 'idle' ? (
                <>
                  {!isRecording ? (
                    <button
                      className="btn btn-primary"
                      onClick={() => handleStartRecording()}
                    >
                      <Circle size={15} fill="#111318" />
                      <span>開始錄影練習</span>
                    </button>
                  ) : (
                    <button
                      className="btn btn-danger"
                      onClick={() => handleStopRecordingAndAnalyze()}
                    >
                      <Square size={15} />
                      <span>停止錄影並交給 AI 點評</span>
                    </button>
                  )}

                  <button
                    className="btn btn-secondary"
                    onClick={() => handleAnalyzeSegmentNow()}
                    disabled={isAnalyzing}
                  >
                    <Sparkles size={15} color="#f4c96b" />
                    <span>立即點評剛才段落</span>
                  </button>
                </>
              ) : (
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
                  請先啟動鏡頭或模擬展示模式開始動作追蹤
                </span>
              )}
            </div>

            <div className="btn-group">
              {lastSavedSession && (
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => onOpenReplay(lastSavedSession)}
                >
                  <PlayCircle size={15} color="#f4c96b" />
                  <span>慢動作回放最新練習</span>
                </button>
              )}
              {mode !== 'idle' && (
                <button className="btn btn-secondary btn-sm" onClick={stopAll}>
                  <CameraOff size={15} />
                  <span>停止追蹤</span>
                </button>
              )}
            </div>
          </div>

          <CoachFeedbackPanel
            feedback={feedback}
            keyframes={keyframes}
            isLoading={isAnalyzing}
            onRequestNow={mode !== 'idle' ? () => handleAnalyzeSegmentNow() : undefined}
            canRequestNow={mode !== 'idle'}
          />
        </div>

        {/* Right: 6 Large Traffic-Light Posture Cards + Beginner Drills */}
        <div className="sidebar-column">
          <div className="panel-card">
            <div className="panel-header">
              <div className="panel-title">
                <span>即時六大姿勢儀表板</span>
              </div>
              <span className="overall-score-badge">
                {metrics ? `${metrics.overallScore} 分` : '-- 分'}
              </span>
            </div>

            {metrics ? (
              <div className="metrics-grid">
                {metricList.map((m) => (
                  <div key={m.key} className={`metric-card ${m.status}`}>
                    <div className="metric-top">
                      <span className="metric-label">{m.label}</span>
                      <span className={`status-dot ${m.status}`} />
                    </div>
                    <div className="metric-score-row">
                      <span className="metric-score">{m.score}</span>
                      <span className="metric-value">{m.valueText}</span>
                    </div>
                    <div className="metric-bar-track">
                      <div
                        className="metric-bar-fill"
                        style={{ width: `${m.score}%` }}
                      />
                    </div>
                    <div className="metric-hint">{m.hint}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.6 }}>
                啟動鏡頭或模擬展示模式後，這裡會即時以大字體紅綠燈顯示：
                <strong>肩膀放鬆</strong>、<strong>肩托與持琴</strong>、<strong>左手腕平直</strong>、
                <strong>握弓手法</strong>、<strong>運弓直度</strong>與<strong>右手肘高度</strong>。
              </div>
            )}
          </div>

          <DrillsPanel
            activeDrill={activeDrill}
            elapsedSec={drillElapsedSec}
            currentAvgScore={drillAvgScore}
            isTrackingIdle={mode === 'idle'}
            startingDrillId={startingDrillId}
            activeScoreState={liveScoreState}
            onStartDrill={(drill) => void handleSelectDrill(drill)}
            onStopDrill={() => void handleStopDrill()}
          />
        </div>
      </div>
    </div>
  );
}
