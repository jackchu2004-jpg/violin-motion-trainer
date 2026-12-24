import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Camera,
  Edit3,
  Eye,
  EyeOff,
  FileMusic,
  Headphones,
  Loader2,
  Music2,
  Play,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  Youtube,
} from 'lucide-react';
import type {
  AppSettings,
  MusicalAccuracySummary,
  NoteComparisonResult,
  ParsedScore,
  PitchResult,
  ScoreNote,
} from '../types/violin';
import { BUILT_IN_SCORES } from '../music/builtInScores';
import {
  parseMidiBuffer,
  parseMusicXmlText,
  parseMxlBuffer,
} from '../music/scoreParser';
import {
  generateScoreFromSongName,
  parseNoteSequenceShorthand,
  prepareImageForOmr,
  recognizeScoreFromImage,
  serializeScoreToShorthand,
} from '../music/imageScoreRecognizer';
import {
  extractYouTubeVideoId,
  fetchYouTubeAudioWav,
  fetchYouTubeFrame,
  fetchYouTubeInfo,
  type YouTubeVideoInfo,
} from '../music/youtubeService';
import {
  decodeWavToMonoFloat32,
  transcribeAudioSamplesToScore,
} from '../music/audioToScoreTranscriber';
import {
  ScoreComparator,
  type LiveComparisonFeedback,
} from '../music/scoreComparator';
import { AccompanimentPlayer } from '../music/accompanimentPlayer';
import {
  assignViolinStringAndFinger,
  diatonicStepToMidi,
  midiToDiatonicStep,
  midiToFreq,
  midiToNoteName,
} from '../music/noteUtils';
import { STRING_COLORS } from '../music/stringColors';
import { ViolinFingerboard } from './ViolinFingerboard';

export interface ActiveScoreState {
  isPlaying: boolean;
  score: ParsedScore | null;
  currentNote: ScoreNote | null;
  currentBeat: number;
  countInBeatsLeft: number;
}

export interface ScorePracticePanelHandle {
  unlockAudio: () => void;
  startScoreById: (scoreId: string) => void;
  stopScorePlayback: (emitSummary?: boolean) => MusicalAccuracySummary | undefined;
}

interface ScorePracticePanelProps {
  settings: AppSettings;
  latestPitch: PitchResult;
  isTrackingActive: boolean;
  forceEmitSummaryOnComplete?: boolean;
  onActiveScoreChange: (state: ActiveScoreState) => void;
  onScoreRunCompleted: (summary: MusicalAccuracySummary) => void;
}

const SPEED_PRESETS = [0.6, 0.75, 0.85, 1.0, 1.1];
const BEAT_WIDTH = 56;
const STAFF_LEFT_PAD = 64;
const CUSTOM_SCORES_STORAGE_KEY = 'violin_custom_scores_v1';

function loadInitialScores(): ParsedScore[] {
  try {
    if (typeof localStorage === 'undefined') return BUILT_IN_SCORES;
    const raw = localStorage.getItem(CUSTOM_SCORES_STORAGE_KEY);
    if (!raw) return BUILT_IN_SCORES;
    const custom = JSON.parse(raw) as ParsedScore[];
    if (!Array.isArray(custom)) return BUILT_IN_SCORES;
    const validCustom = custom.filter(
      (s) => s && s.id && s.sourceType !== 'builtin' && Array.isArray(s.notes)
    );
    return [...validCustom, ...BUILT_IN_SCORES];
  } catch {
    return BUILT_IN_SCORES;
  }
}

function getAccuracyRingColor(result?: NoteComparisonResult): string | null {
  if (!result || result.intonationGrade === 'missed') return null;
  if (result.intonationGrade === 'in-tune' && result.rhythmGrade === 'on-beat') {
    return '#22c55e';
  }
  if (result.intonationGrade === 'out-of-tune') return '#ef4444';
  return '#f59e0b';
}

export const ScorePracticePanel = forwardRef<
  ScorePracticePanelHandle,
  ScorePracticePanelProps
>(function ScorePracticePanel(
  {
    settings,
    latestPitch,
    isTrackingActive,
    forceEmitSummaryOnComplete = false,
    onActiveScoreChange,
    onScoreRunCompleted,
  },
  ref
) {
  const [scores, setScores] = useState<ParsedScore[]>(() => loadInitialScores());
  const [selectedScoreId, setSelectedScoreId] = useState<string>(
    () => loadInitialScores()[0]?.id ?? BUILT_IN_SCORES[0].id
  );

  // Reference image / PDF stand (decoupled from playable score so both work simultaneously!)
  const [visualDoc, setVisualDoc] = useState<{
    name: string;
    url: string;
    kind: 'pdf' | 'image';
    showPreview: boolean;
    base64?: string;
    dataUrl?: string;
    omrScoreId?: string;
  } | null>(null);

  const [isRecognizingImage, setIsRecognizingImage] = useState(false);
  const [songQuery, setSongQuery] = useState('');
  const [isGeneratingSong, setIsGeneratingSong] = useState(false);
  const [ytInfo, setYtInfo] = useState<YouTubeVideoInfo | null>(null);
  const [showYtPlayer, setShowYtPlayer] = useState(true);
  const [ytTimestampSec, setYtTimestampSec] = useState(15);
  const [ytBusyAction, setYtBusyAction] = useState<'info' | 'frame' | 'audio' | null>(null);
  const [omrNotice, setOmrNotice] = useState<string>('');
  const [importError, setImportError] = useState<string>('');

  // Inline Shorthand Editor & Drag-and-Drop Staff Edit state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editBpm, setEditBpm] = useState(108);
  const [editBeatsPerMeasure, setEditBeatsPerMeasure] = useState(4);
  const [editShorthand, setEditShorthand] = useState('');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const editorSnapshotRef = useRef<{
    scores: ParsedScore[];
    selectedScoreId: string;
  } | null>(null);

  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [audioVolume, setAudioVolume] = useState<number>(0.75);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1.0);
  const [metronomeOn, setMetronomeOn] = useState<boolean>(true);
  const [guideToneOn, setGuideToneOn] = useState<boolean>(true); // Default ON so practice guide tones play immediately!
  const [showFingerboard, setShowFingerboard] = useState<boolean>(true);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentBeat, setCurrentBeat] = useState<number>(0);
  const [countInLeft, setCountInLeft] = useState<number>(0);
  const [liveFeedback, setLiveFeedback] = useState<LiveComparisonFeedback | null>(null);
  const [lastSummary, setLastSummary] = useState<MusicalAccuracySummary | null>(null);

  const playerRef = useRef<AccompanimentPlayer>(new AccompanimentPlayer());
  const comparatorRef = useRef<ScoreComparator | null>(null);
  const latestPitchRef = useRef<PitchResult>(latestPitch);
  latestPitchRef.current = latestPitch;
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const scoreInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const selectedScore =
    scores.find((s) => s.id === selectedScoreId) ?? scores[0] ?? null;
  const effectiveBpm = Math.round((selectedScore?.bpm ?? 84) * speedMultiplier);

  useEffect(() => {
    try {
      if (typeof localStorage === 'undefined') return;
      const custom = scores.filter((s) => s.sourceType !== 'builtin');
      localStorage.setItem(CUSTOM_SCORES_STORAGE_KEY, JSON.stringify(custom));
    } catch {
      // Ignore storage quota errors
    }
  }, [scores]);

  useEffect(() => {
    const player = playerRef.current;
    return () => {
      player.dispose();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (visualDoc?.url) {
        URL.revokeObjectURL(visualDoc.url);
      }
    };
  }, [visualDoc?.url]);

  useEffect(() => {
    playerRef.current.setVolume(audioVolume);
  }, [audioVolume]);

  useEffect(() => {
    playerRef.current.setAccompanimentSpeed(speedMultiplier);
  }, [speedMultiplier]);

  const openEditorForScore = (sc: ParsedScore) => {
    editorSnapshotRef.current = {
      scores,
      selectedScoreId,
    };
    setEditTitle(sc.title);
    setEditBpm(sc.bpm);
    setEditBeatsPerMeasure(sc.beatsPerMeasure);
    setEditShorthand(serializeScoreToShorthand(sc));
    setSelectedNoteId(null);
    setEditorOpen(true);
  };

  const handleCancelEditor = () => {
    if (editorSnapshotRef.current) {
      setScores(editorSnapshotRef.current.scores);
      setSelectedScoreId(editorSnapshotRef.current.selectedScoreId);
      editorSnapshotRef.current = null;
    }
    setSelectedNoteId(null);
    setEditorOpen(false);
    setImportError('');
  };

  /**
   * Mutates a single note inside the currently selected score (cloning built-in
   * scores to a custom editable copy on first edit) and syncs shorthand + localStorage.
   */
  const applyNoteMutation = (
    noteId: string,
    mutate: (note: ScoreNote) => ScoreNote,
    previewTone = true
  ) => {
    if (!selectedScore) return;
    const isCloning = selectedScore.sourceType === 'builtin';
    const nextId = isCloning ? `custom-${Date.now()}` : selectedScore.id;
    const nextTitle = isCloning ? `${selectedScore.title}（自訂微調）` : selectedScore.title;

    let cursor = 0;
    let previewFreq = 0;
    const updatedNotes: ScoreNote[] = selectedScore.notes.map((n) => {
      const target = n.id === noteId ? mutate(n) : n;
      const isRest = target.isRest || target.midi < 0;
      const pitchChanged = target.midi !== n.midi;
      const sf = isRest
        ? undefined
        : assignViolinStringAndFinger(
            target.midi,
            pitchChanged ? undefined : target.recommendedString
          );
      const rebuilt: ScoreNote = {
        ...target,
        midi: isRest ? -1 : target.midi,
        isRest,
        pitchName: isRest ? 'Rest' : midiToNoteName(target.midi),
        frequency: isRest ? 0 : midiToFreq(target.midi),
        recommendedString: sf?.string,
        fingerNumber: sf?.finger,
        startBeat: cursor,
        measure: Math.floor(cursor / selectedScore.beatsPerMeasure) + 1,
      };
      if (n.id === noteId && !isRest) {
        previewFreq = rebuilt.frequency;
      }
      cursor += rebuilt.durationBeats;
      return rebuilt;
    });

    const updatedScore: ParsedScore = {
      ...selectedScore,
      id: nextId,
      title: nextTitle,
      sourceType: isCloning ? 'custom' : selectedScore.sourceType,
      totalBeats: Math.max(cursor, selectedScore.beatsPerMeasure),
      notes: updatedNotes,
    };

    setScores((prev) =>
      isCloning
        ? [updatedScore, ...prev]
        : prev.map((s) => (s.id === selectedScore.id ? updatedScore : s))
    );
    if (isCloning) {
      setSelectedScoreId(nextId);
      setEditTitle(nextTitle);
    }
    setEditShorthand(serializeScoreToShorthand(updatedScore));
    if (previewTone && previewFreq > 0) {
      playerRef.current.unlockAudio();
      playerRef.current.playReferenceTone(previewFreq, 0.28);
    }
  };

  const selectedEditNote =
    editorOpen && selectedScore && selectedNoteId
      ? selectedScore.notes.find((n) => n.id === selectedNoteId) ?? null
      : null;

  const stopPlayback = (emitSummary = false): MusicalAccuracySummary | undefined => {
    setIsPlaying(false);
    setCountInLeft(0);
    playerRef.current.stopAccompaniment();
    onActiveScoreChange({
      isPlaying: false,
      score: selectedScore,
      currentNote: null,
      currentBeat: 0,
      countInBeatsLeft: 0,
    });

    let summary: MusicalAccuracySummary | undefined;
    if (comparatorRef.current) {
      summary = comparatorRef.current.summarize();
      if (summary.evaluatedNotes > 0) {
        setLastSummary(summary);
      }
      if (emitSummary && (summary.evaluatedNotes > 0 || forceEmitSummaryOnComplete)) {
        onScoreRunCompleted(summary);
      }
    }
    return summary;
  };

  useImperativeHandle(ref, () => ({
    unlockAudio: () => {
      playerRef.current.unlockAudio();
    },
    startScoreById: (scoreId: string) => {
      stopPlayback(false);
      const existing = scores.find((s) => s.id === scoreId);
      if (!existing) {
        const builtin = BUILT_IN_SCORES.find((s) => s.id === scoreId);
        if (builtin) {
          setScores((prev) => [builtin, ...prev]);
        }
      }
      setSelectedScoreId(scoreId);
      setShowFingerboard(true);
      setGuideToneOn(true);
      setEditorOpen(false);
      setLastSummary(null);
      setLiveFeedback(null);
      setIsPlaying(true);
    },
    stopScorePlayback: (emitSummary = false) => stopPlayback(emitSummary),
  }));

  // Main score playback, metronome, guide tone & pitch/tempo comparison loop
  useEffect(() => {
    if (!isPlaying || !selectedScore) return;
    const score = selectedScore;
    const bpm = effectiveBpm;
    const beatsPerMeasure = score.beatsPerMeasure;
    const msPerBeat = 60_000 / Math.max(30, bpm);

    comparatorRef.current = new ScoreComparator(score, speedMultiplier);

    const startTimeMs = performance.now();
    let lastClickedBeatInt = -999;
    let lastGuidedNoteId: string | null = null;
    let audioStarted = false;
    let rafId = 0;

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);
      const elapsedMs = nowMs - startTimeMs;
      const totalBeatsElapsed = elapsedMs / msPerBeat;

      // 1-bar count-in
      const beatRel = totalBeatsElapsed - beatsPerMeasure;
      const beatFloor = Math.floor(beatRel);

      if (beatFloor > lastClickedBeatInt) {
        lastClickedBeatInt = beatFloor;
        const beatInBar = ((beatFloor % beatsPerMeasure) + beatsPerMeasure) % beatsPerMeasure;
        if (metronomeOn || beatRel < 0) {
          playerRef.current.playMetronomeClick(beatInBar === 0);
        }
      }

      if (beatRel < 0) {
        const left = Math.ceil(-beatRel);
        setCountInLeft(left);
        setCurrentBeat(0);
        onActiveScoreChange({
          isPlaying: true,
          score,
          currentNote: null,
          currentBeat: 0,
          countInBeatsLeft: left,
        });
        return;
      }

      if (!audioStarted) {
        audioStarted = true;
        setCountInLeft(0);
        if (playerRef.current.hasAudioTrack()) {
          playerRef.current.startAccompaniment(speedMultiplier);
        }
      }

      setCurrentBeat(beatRel);

      if (beatRel >= score.totalBeats) {
        cancelAnimationFrame(rafId);
        stopPlayback(true);
        return;
      }

      const fb = comparatorRef.current!.ingestPitch(beatRel, latestPitchRef.current);
      setLiveFeedback(fb);

      if (
        guideToneOn &&
        fb.targetNote &&
        !fb.targetNote.isRest &&
        fb.targetNote.id !== lastGuidedNoteId
      ) {
        lastGuidedNoteId = fb.targetNote.id;
        playerRef.current.playReferenceTone(
          fb.targetNote.frequency,
          (fb.targetNote.durationBeats * msPerBeat) / 1000
        );
      }

      onActiveScoreChange({
        isPlaying: true,
        score,
        currentNote: fb.targetNote,
        currentBeat: beatRel,
        countInBeatsLeft: 0,
      });

      if (scrollWrapRef.current) {
        const playheadX = STAFF_LEFT_PAD + beatRel * BEAT_WIDTH;
        const targetScroll = Math.max(0, playheadX - scrollWrapRef.current.clientWidth * 0.32);
        scrollWrapRef.current.scrollLeft = targetScroll;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, effectiveBpm, metronomeOn, guideToneOn, speedMultiplier, selectedScore]);

  const runImageOmr = async (
    base64: string,
    dataUrl: string,
    filename: string,
    replaceScoreId?: string
  ) => {
    setIsRecognizingImage(true);
    setImportError('');
    setOmrNotice(
      '🔍 正在請 AI 視覺模型辨識圖片中的小提琴聲部音符（本機 Gemma 4 約需 15～45 秒），完成後即可播放練習輔助示範音...'
    );
    try {
      const recognized = await recognizeScoreFromImage(base64, dataUrl, filename, settings);
      setScores((prev) => {
        if (replaceScoreId && prev.some((s) => s.id === replaceScoreId)) {
          return prev.map((s) => (s.id === replaceScoreId ? recognized : s));
        }
        return [recognized, ...prev];
      });
      setVisualDoc((prev) => (prev ? { ...prev, omrScoreId: recognized.id } : null));
      setSelectedScoreId(recognized.id);
      setGuideToneOn(true);
      setLastSummary(null);
      setLiveFeedback(null);
      setOmrNotice(
        `✅ 已從圖片辨識出 ${recognized.notes.length} 個音符（${recognized.beatsPerMeasure}/${recognized.beatUnit} 拍 · ${recognized.bpm} BPM）！點擊「開始跟譜練習」即可發出練習輔助示範音，若有個別音符誤差可按「微調音符」。`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setOmrNotice('');
      setImportError(
        `圖片 AI 識譜未成功（${msg}）。你仍可對照上方原譜圖片，點擊「微調音符」手動輸入或選擇內建曲目來播放輔助示範音。`
      );
    } finally {
      setIsRecognizingImage(false);
    }
  };

  const customScoreCount = scores.filter((s) => s.sourceType !== 'builtin').length;

  const handleDeleteSelectedScore = () => {
    if (!selectedScore || selectedScore.sourceType === 'builtin') return;
    stopPlayback(false);
    const idToDelete = selectedScore.id;
    setScores((prev) => {
      const next = prev.filter((s) => s.id !== idToDelete);
      const fallback = next[0] ?? BUILT_IN_SCORES[0];
      setSelectedScoreId(fallback.id);
      return next;
    });
    if (visualDoc?.omrScoreId === idToDelete) {
      setVisualDoc(null);
    }
    setEditorOpen(false);
    setOmrNotice('');
    setLastSummary(null);
    setLiveFeedback(null);
  };

  const handleClearAllImportedScores = () => {
    stopPlayback(false);
    setScores(BUILT_IN_SCORES);
    setSelectedScoreId(BUILT_IN_SCORES[0].id);
    setVisualDoc(null);
    setEditorOpen(false);
    setOmrNotice('已清除全部匯入的樂譜。');
    setLastSummary(null);
    setLiveFeedback(null);
  };

  const isAnyBusy = isRecognizingImage || isGeneratingSong || ytBusyAction !== null;
  const queryIsYouTubeUrl = extractYouTubeVideoId(songQuery) !== null;

  const handleLoadYouTubeInfo = async (urlOverride?: string) => {
    const raw = (urlOverride ?? songQuery).trim();
    if (!raw || isAnyBusy) return;
    stopPlayback(false);
    setYtBusyAction('info');
    setImportError('');
    setOmrNotice('📺 正在讀取 YouTube 影片資訊...');
    try {
      const info = await fetchYouTubeInfo(raw);
      setYtInfo(info);
      setShowYtPlayer(true);
      setOmrNotice(
        `✅ 已載入 YouTube 影片「${info.title}」！請在下方選擇要「擷取畫面 AI 識譜」、「擷取音軌聽音采譜」或「依影片曲名快速生成」。`
      );
    } catch (err) {
      setOmrNotice('');
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setYtBusyAction(null);
    }
  };

  const handleExtractYouTubeFrameOmr = async () => {
    if (!ytInfo || isAnyBusy) return;
    stopPlayback(false);
    setYtBusyAction('frame');
    setImportError('');
    setOmrNotice(
      `📷 正在從 YouTube 影片第 ${ytTimestampSec} 秒擷取高清樂譜畫面並交由 AI 識譜...`
    );
    try {
      const frame = await fetchYouTubeFrame(ytInfo.canonicalUrl, ytTimestampSec);
      setVisualDoc({
        name: `${ytInfo.cleanTitle} (${frame.timestampSec}s 截圖)`,
        url: frame.imageDataUrl,
        kind: 'image',
        showPreview: true,
        base64: frame.base64,
        dataUrl: frame.imageDataUrl,
      });
      const recognized = await recognizeScoreFromImage(
        frame.base64,
        frame.imageDataUrl,
        ytInfo.cleanTitle,
        settings
      );
      const tagged: ParsedScore = {
        ...recognized,
        id: `ytf-${Date.now()}`,
        title: `${ytInfo.cleanTitle} (${frame.timestampSec}s)`,
        sourceType: 'youtube-frame',
      };
      setScores((prev) => [tagged, ...prev]);
      setSelectedScoreId(tagged.id);
      setGuideToneOn(true);
      setShowFingerboard(true);
      setLastSummary(null);
      setLiveFeedback(null);
      setEditorOpen(false);
      setOmrNotice(
        `✅ 已從 YouTube 第 ${frame.timestampSec} 秒畫面辨識出 ${tagged.notes.length} 個音符！可立即開始跟譜，或用「微調音符」直接拖曳修正個別音高。`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setOmrNotice('');
      setImportError(`YouTube 畫面擷取或 AI 識譜失敗（${msg}）。`);
    } finally {
      setYtBusyAction(null);
    }
  };

  const handleTranscribeYouTubeAudio = async () => {
    if (!ytInfo || isAnyBusy) return;
    stopPlayback(false);
    setYtBusyAction('audio');
    setImportError('');
    setOmrNotice('🎧 正在擷取 YouTube 前 45 秒音軌並進行小提琴聽音采譜（約需 6～15 秒）...');
    try {
      const wavBuf = await fetchYouTubeAudioWav(ytInfo.canonicalUrl, 45);
      const { samples, sampleRate } = decodeWavToMonoFloat32(wavBuf);
      const transcribed = transcribeAudioSamplesToScore(samples, sampleRate, {
        title: ytInfo.cleanTitle,
        maxNotes: 48,
      });
      setScores((prev) => [transcribed, ...prev]);
      setSelectedScoreId(transcribed.id);
      setGuideToneOn(true);
      setShowFingerboard(true);
      setLastSummary(null);
      setLiveFeedback(null);
      setEditorOpen(false);
      setOmrNotice(
        `✅ 聽音采譜完成！已從「${ytInfo.cleanTitle}」音軌辨識出 ${transcribed.notes.length} 個音符（推估 ${transcribed.bpm} BPM），點擊「開始跟譜練習」即可搭配四色指板練琴，或用「微調音符」拖曳微調。`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setOmrNotice('');
      setImportError(`YouTube 音軌聽音采譜失敗（${msg}）。`);
    } finally {
      setYtBusyAction(null);
    }
  };

  const handleGenerateBySongName = async (overrideName?: string) => {
    const query = (overrideName ?? songQuery).trim();
    if (!query || isAnyBusy) return;
    if (!overrideName && extractYouTubeVideoId(query) !== null) {
      await handleLoadYouTubeInfo(query);
      return;
    }
    setSongQuery(query);
    stopPlayback(false);
    setIsGeneratingSong(true);
    setImportError('');
    setOmrNotice(
      `✨ 正在請 AI（${settings.provider === 'ollama' ? settings.ollamaModel : settings.provider}）依歌名「${query}」生成小提琴練習旋律...`
    );
    try {
      const generated = await generateScoreFromSongName(query, settings);
      setScores((prev) => [generated, ...prev]);
      setSelectedScoreId(generated.id);
      setGuideToneOn(true);
      setShowFingerboard(true);
      setLastSummary(null);
      setLiveFeedback(null);
      setEditorOpen(false);
      setOmrNotice(
        `✅ 已生成「${generated.title}」（共 ${generated.notes.length} 個音符 · ${generated.beatsPerMeasure}/${generated.beatUnit} 拍 · ${generated.bpm} BPM）！點擊「開始跟譜練習」即可跟隨四色指板與輔助音練習，如有音符誤差可按「微調音符」。`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setOmrNotice('');
      setImportError(`依歌名生成曲譜失敗（${msg}）。`);
    } finally {
      setIsGeneratingSong(false);
    }
  };

  const handleScoreFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    setOmrNotice('');
    stopPlayback(false);

    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.xml') || lower.endsWith('.musicxml')) {
        const text = await file.text();
        const parsed = parseMusicXmlText(text, file.name);
        setScores((prev) => [parsed, ...prev]);
        setSelectedScoreId(parsed.id);
        setGuideToneOn(true);
        setLastSummary(null);
        setLiveFeedback(null);
      } else if (lower.endsWith('.mxl')) {
        const buf = await file.arrayBuffer();
        const parsed = await parseMxlBuffer(buf, file.name);
        setScores((prev) => [parsed, ...prev]);
        setSelectedScoreId(parsed.id);
        setGuideToneOn(true);
        setLastSummary(null);
        setLiveFeedback(null);
      } else if (lower.endsWith('.mid') || lower.endsWith('.midi')) {
        const buf = await file.arrayBuffer();
        const parsed = parseMidiBuffer(buf, file.name);
        setScores((prev) => [parsed, ...prev]);
        setSelectedScoreId(parsed.id);
        setGuideToneOn(true);
        setLastSummary(null);
        setLiveFeedback(null);
      } else if (lower.endsWith('.pdf')) {
        const url = URL.createObjectURL(file);
        setVisualDoc({ name: file.name, url, kind: 'pdf', showPreview: true });
        setOmrNotice(
          '📄 已載入 PDF 電子譜架。若要開啟逐音練習輔助音，建議改匯出 MusicXML / 截圖圖片進行 AI 識譜，或點「微調音符」快速輸入旋律。'
        );
      } else if (/\.(png|jpg|jpeg|webp)$/i.test(lower)) {
        const url = URL.createObjectURL(file);
        const prepared = await prepareImageForOmr(file);
        setVisualDoc({
          name: file.name,
          url,
          kind: 'image',
          showPreview: true,
          base64: prepared.base64,
          dataUrl: prepared.dataUrl,
        });
        await runImageOmr(prepared.base64, prepared.dataUrl, file.name);
      } else {
        setImportError('不支援的曲譜格式，請選擇 .musicxml、.xml、.mxl、.mid、.pdf 或圖片檔。');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setImportError(`曲譜解析失敗：${msg}`);
    }
  };

  const handleApplyShorthandEdit = () => {
    setImportError('');
    try {
      const updated = parseNoteSequenceShorthand(editShorthand, {
        id: selectedScore?.sourceType === 'builtin' ? undefined : selectedScore?.id,
        title: editTitle,
        bpm: editBpm,
        beatsPerMeasure: editBeatsPerMeasure,
      });
      setScores((prev) => {
        const exists = prev.some((s) => s.id === updated.id);
        return exists
          ? prev.map((s) => (s.id === updated.id ? updated : s))
          : [updated, ...prev];
      });
      setSelectedScoreId(updated.id);
      editorSnapshotRef.current = null;
      setSelectedNoteId(null);
      setGuideToneOn(true);
      setEditorOpen(false);
      setOmrNotice(`✅ 已套用自訂／微調曲譜「${updated.title}」（共 ${updated.notes.length} 個音符），可立即播放輔助示範音！`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAudioFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const name = playerRef.current.loadAudioFile(file);
    setAudioFileName(name);
  };

  const handleRemoveAudio = () => {
    playerRef.current.unloadAudioFile();
    setAudioFileName(null);
  };

  const displayCents =
    isPlaying &&
    liveFeedback?.liveCentsError !== null &&
    liveFeedback?.liveCentsError !== undefined
      ? liveFeedback.liveCentsError
      : latestPitch.chromaticCents ?? null;
  const clampedNeedlePct =
    displayCents !== null
      ? Math.max(4, Math.min(96, 50 + (displayCents / 50) * 46))
      : 50;

  const beatsPerMeasure = selectedScore?.beatsPerMeasure ?? 4;
  const currentBeatInBar = Math.floor(currentBeat) % beatsPerMeasure;

  // Find upcoming non-rest note for fingerboard lookahead preview
  const nextNote: ScoreNote | null = (() => {
    if (!selectedScore) return null;
    const refBeat = liveFeedback?.targetNote
      ? liveFeedback.targetNote.startBeat
      : currentBeat - 0.001;
    return (
      selectedScore.notes.find((n) => !n.isRest && n.startBeat > refBeat + 0.001) ?? null
    );
  })();

  return (
    <div className="panel-card score-panel">
      <div className="panel-header" style={{ flexWrap: 'wrap', gap: '10px' }}>
        <div className="panel-title">
          <FileMusic size={18} color="#f4c96b" />
          <span>曲譜與伴奏陪練台（AI 圖片識譜 × 節拍音準比對）</span>
        </div>

        <div className="btn-group">
          <input
            ref={scoreInputRef}
            type="file"
            accept=".musicxml,.xml,.mxl,.mid,.midi,.pdf,.png,.jpg,.jpeg,.webp"
            style={{ display: 'none' }}
            onChange={handleScoreFileUpload}
          />
          <input
            ref={audioInputRef}
            type="file"
            accept=".mp3,.wav,.m4a,.ogg,.aac,audio/*"
            style={{ display: 'none' }}
            onChange={handleAudioFileUpload}
          />

          <button
            className="btn btn-secondary btn-sm"
            onClick={() => scoreInputRef.current?.click()}
            disabled={isPlaying || isRecognizingImage || isGeneratingSong}
          >
            <Upload size={14} />
            <span>匯入曲譜 / 圖片</span>
          </button>

          <button
            className="btn btn-secondary btn-sm"
            onClick={() => audioInputRef.current?.click()}
            disabled={isPlaying}
          >
            <Music2 size={14} />
            <span>匯入伴奏音檔</span>
          </button>

          {selectedScore && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={() =>
                editorOpen ? handleCancelEditor() : openEditorForScore(selectedScore)
              }
              disabled={isPlaying}
            >
              <Edit3 size={14} />
              <span>{editorOpen ? '關閉編輯' : '微調音符'}</span>
            </button>
          )}

          {!isPlaying ? (
            <button
              className="btn btn-primary btn-sm"
              disabled={isRecognizingImage || isGeneratingSong || !selectedScore}
              onClick={() => {
                // Synchronously unlock Web Audio inside direct click gesture
                playerRef.current.unlockAudio();
                setLastSummary(null);
                setLiveFeedback(null);
                setIsPlaying(true);
              }}
            >
              <Play size={14} />
              <span>開始跟譜練習</span>
            </button>
          ) : (
            <button
              className="btn btn-danger btn-sm"
              onClick={() => stopPlayback(true)}
            >
              <Square size={14} />
              <span>停止並結算音準節拍</span>
            </button>
          )}
        </div>
      </div>

      {/* Controls Toolbar */}
      <div className="score-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <select
            className="form-select score-select"
            value={selectedScoreId}
            disabled={isPlaying}
            onChange={(e) => {
              setSelectedScoreId(e.target.value);
              setLastSummary(null);
              setLiveFeedback(null);
              setEditorOpen(false);
            }}
          >
            {scores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.sourceType === 'image-omr'
                  ? '📷 [AI識譜] '
                  : s.sourceType === 'ai-generated'
                    ? '✨ [AI生成] '
                    : s.sourceType === 'youtube-frame'
                      ? '📺 [YT畫面識譜] '
                      : s.sourceType === 'youtube-audio'
                        ? '🎧 [YT聽音采譜] '
                        : ''}
                {s.title}（原速 {s.bpm} BPM · {s.beatsPerMeasure}/{s.beatUnit}）
              </option>
            ))}
          </select>

          {selectedScore && selectedScore.sourceType !== 'builtin' && (
            <button
              className="btn btn-danger btn-sm"
              disabled={isPlaying}
              onClick={handleDeleteSelectedScore}
              title="刪除此匯入曲譜"
            >
              <Trash2 size={13} />
              <span>刪除此譜</span>
            </button>
          )}

          {customScoreCount >= 2 && (
            <button
              className="btn btn-secondary btn-sm"
              disabled={isPlaying}
              onClick={handleClearAllImportedScores}
              title="一次清除所有匯入的樂譜"
            >
              <span>清除全部匯入 ({customScoreCount})</span>
            </button>
          )}

          <div className="speed-pills" title="練習速度（伴奏自動維持原調不變音高）">
            {SPEED_PRESETS.map((sp) => (
              <button
                key={sp}
                className={`speed-pill ${speedMultiplier === sp ? 'active' : ''}`}
                onClick={() => setSpeedMultiplier(sp)}
              >
                {Math.round(sp * 100)}%
              </button>
            ))}
          </div>

          <span className="hud-chip" style={{ fontSize: '0.76rem' }}>
            {effectiveBpm} BPM
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            className={`speed-pill ${metronomeOn ? 'active' : ''}`}
            onClick={() => setMetronomeOn((v) => !v)}
          >
            {metronomeOn ? '節拍器：開' : '節拍器：關'}
          </button>
          <button
            className={`speed-pill ${guideToneOn ? 'active' : ''}`}
            onClick={() => {
              playerRef.current.unlockAudio();
              setGuideToneOn((v) => !v);
            }}
            title="同步播放曲譜練習輔助示範音，幫助對準音高與旋律"
          >
            {guideToneOn ? '練習輔助示範音：開' : '練習輔助示範音：關'}
          </button>
          <button
            type="button"
            className="speed-pill"
            onClick={() => playerRef.current.playTestChime()}
            title="播放 A4 (440 Hz) 測試聲音是否正常輸出"
          >
            🔊 試聽音效
          </button>
          <button
            className={`speed-pill ${showFingerboard ? 'active' : ''}`}
            onClick={() => setShowFingerboard((v) => !v)}
            title="顯示或隱藏四色弦線與按弦指板圖"
          >
            {showFingerboard ? '指板按弦圖：開' : '指板按弦圖：關'}
          </button>
        </div>
      </div>

      {/* Song Name & YouTube Link Bar */}
      <div className="song-search-bar">
        <div className="song-search-input-wrap">
          {queryIsYouTubeUrl ? (
            <Youtube size={16} color="#ef4444" />
          ) : (
            <Search size={14} color="#94a3b8" />
          )}
          <input
            className="song-search-input"
            value={songQuery}
            disabled={isPlaying || isAnyBusy}
            onChange={(e) => setSongQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleGenerateBySongName();
              }
            }}
            placeholder="輸入歌名 或 貼上 YouTube 連結（如 https://youtu.be/...、茉莉花、Canon in D）"
          />
          <button
            className="btn btn-primary btn-sm"
            disabled={isPlaying || isAnyBusy || !songQuery.trim()}
            onClick={() => void handleGenerateBySongName()}
            style={{ whiteSpace: 'nowrap' }}
          >
            {isGeneratingSong || ytBusyAction === 'info' ? (
              <>
                <Loader2 size={13} />
                <span>處理中...</span>
              </>
            ) : queryIsYouTubeUrl ? (
              <>
                <Youtube size={14} />
                <span>載入 YouTube</span>
              </>
            ) : (
              <>
                <Sparkles size={13} />
                <span>AI 生成曲譜</span>
              </>
            )}
          </button>
        </div>
        <div className="song-quick-chips">
          {['茉莉花', 'Canon in D', 'Minuet in G', 'Amazing Grace', '生日快樂'].map((name) => (
            <button
              key={name}
              type="button"
              className="speed-pill"
              disabled={isPlaying || isAnyBusy}
              onClick={() => void handleGenerateBySongName(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>

      {/* 3-in-1 YouTube Score Extraction & Embedded Practice Player */}
      {ytInfo && (
        <div className="youtube-card">
          <div className="youtube-card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <Youtube size={17} color="#ef4444" />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '0.88rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {ytInfo.title}
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                  頻道：{ytInfo.authorName} · 識別曲名：{ytInfo.cleanTitle}
                </div>
              </div>
            </div>
            <div className="btn-group">
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setShowYtPlayer((v) => !v)}
              >
                {showYtPlayer ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{showYtPlayer ? '收合影片' : '展開影片'}</span>
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setYtInfo(null)}
                title="關閉 YouTube 面板"
              >
                <X size={13} />
              </button>
            </div>
          </div>

          <div className="youtube-actions-bar">
            <div className="youtube-frame-control">
              <label style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                秒數
                <input
                  type="number"
                  min={0}
                  max={3600}
                  value={ytTimestampSec}
                  disabled={isAnyBusy}
                  onChange={(e) => setYtTimestampSec(Math.max(0, Number(e.target.value) || 0))}
                  className="form-input"
                  style={{ width: 62, padding: '4px 6px', fontSize: '0.78rem' }}
                />
                s
              </label>
              <button
                className="btn btn-secondary btn-sm"
                disabled={isPlaying || isAnyBusy}
                onClick={() => void handleExtractYouTubeFrameOmr()}
                title="適合畫面上有五線譜的 YouTube 教學片：擷取指定秒數畫面並用 AI 辨識樂譜"
              >
                {ytBusyAction === 'frame' ? <Loader2 size={13} /> : <Camera size={13} />}
                <span>{ytBusyAction === 'frame' ? '畫面識譜中...' : '擷取畫面 AI 識譜'}</span>
              </button>
            </div>

            <button
              className="btn btn-secondary btn-sm"
              disabled={isPlaying || isAnyBusy}
              onClick={() => void handleTranscribeYouTubeAudio()}
              title="適合純小提琴獨奏／示範影片：擷取前 45 秒音軌自動聽音轉成五線譜"
            >
              {ytBusyAction === 'audio' ? <Loader2 size={13} /> : <Headphones size={13} />}
              <span>{ytBusyAction === 'audio' ? '聽音采譜中...' : '擷取音軌聽音采譜 (45s)'}</span>
            </button>

            <button
              className="btn btn-primary btn-sm"
              disabled={isPlaying || isAnyBusy}
              onClick={() => void handleGenerateBySongName(ytInfo.cleanTitle)}
              title="最快方式：直接依 YouTube 影片曲名請 AI 生成第一把位練習譜"
            >
              {isGeneratingSong ? <Loader2 size={13} /> : <Sparkles size={13} />}
              <span>依影片曲名快速生成</span>
            </button>
          </div>

          {showYtPlayer && (
            <div className="youtube-embed-wrap">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${ytInfo.videoId}?rel=0`}
                title={ytInfo.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          )}
        </div>
      )}

      {/* Reference Image / PDF Preview Bar & Collapsible Viewer */}
      {visualDoc && (
        <div className="visual-score-stand">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              marginBottom: visualDoc.showPreview ? '8px' : 0,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--accent-gold)' }}>
              原譜對照：{visualDoc.name}
            </span>
            <div className="btn-group">
              {visualDoc.kind === 'image' && visualDoc.base64 && visualDoc.dataUrl && (
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={isRecognizingImage || isPlaying}
                  onClick={() =>
                    void runImageOmr(
                      visualDoc.base64!,
                      visualDoc.dataUrl!,
                      visualDoc.name,
                      visualDoc.omrScoreId
                    )
                  }
                >
                  {isRecognizingImage ? <Loader2 size={13} /> : <Sparkles size={13} />}
                  <span>{isRecognizingImage ? 'AI 識譜中...' : '重新 AI 識譜'}</span>
                </button>
              )}
              <button
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  setVisualDoc((prev) =>
                    prev ? { ...prev, showPreview: !prev.showPreview } : null
                  )
                }
              >
                {visualDoc.showPreview ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{visualDoc.showPreview ? '收合原譜' : '展開原譜'}</span>
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setVisualDoc(null)}
                title="移除原譜預覽"
              >
                <X size={13} />
              </button>
            </div>
          </div>

          {visualDoc.showPreview &&
            (visualDoc.kind === 'pdf' ? (
              <iframe
                src={visualDoc.url}
                title={visualDoc.name}
                style={{
                  width: '100%',
                  height: '300px',
                  border: 'none',
                  borderRadius: '10px',
                  background: '#fff',
                }}
              />
            ) : (
              <img
                src={visualDoc.url}
                alt={visualDoc.name}
                style={{
                  width: '100%',
                  maxHeight: '300px',
                  objectFit: 'contain',
                  borderRadius: '10px',
                  background: '#fff',
                }}
              />
            ))}
        </div>
      )}

      {/* OMR Status / Error Notices */}
      {omrNotice && (
        <div
          className="score-summary-bar"
          style={{
            background: isRecognizingImage
              ? 'var(--accent-amber-soft)'
              : 'var(--status-good-soft)',
            borderColor: isRecognizingImage
              ? 'rgba(229, 169, 60, 0.45)'
              : 'rgba(34, 197, 94, 0.4)',
          }}
        >
          {omrNotice}
        </div>
      )}
      {importError && <div className="coach-fallback-note">{importError}</div>}

      {/* Inline Quick Shorthand Note Editor */}
      {editorOpen && (
        <div
          style={{
            padding: '12px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-card)',
            border: '1px solid var(--border-strong)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <input
              className="form-input"
              style={{ flex: 2, minWidth: 180 }}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="曲譜標題"
            />
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem' }}>
              BPM
              <input
                type="number"
                className="form-input"
                style={{ width: 72 }}
                value={editBpm}
                onChange={(e) => setEditBpm(Number(e.target.value) || 100)}
              />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem' }}>
              每小節拍數
              <input
                type="number"
                className="form-input"
                style={{ width: 62 }}
                value={editBeatsPerMeasure}
                onChange={(e) => setEditBeatsPerMeasure(Number(e.target.value) || 4)}
              />
            </label>
          </div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
            格式：<code>音名:拍數</code>（以空白或 <code>|</code> 分隔，休止符用 <code>Rest:1</code>，降記號用 <code>Bb4</code>、升記號用 <code>F#5</code>）
          </div>
          <textarea
            className="form-input"
            rows={3}
            style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', resize: 'vertical' }}
            value={editShorthand}
            onChange={(e) => setEditShorthand(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button className="btn btn-secondary btn-sm" onClick={handleCancelEditor}>
              取消並還原
            </button>
            <button className="btn btn-primary btn-sm" onClick={handleApplyShorthandEdit}>
              套用並更新輔助音
            </button>
          </div>
        </div>
      )}

      {/* Accompaniment Audio Bar */}
      {audioFileName && (
        <div className="accompaniment-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <Headphones size={15} color="#f4c96b" />
            <strong style={{ fontSize: '0.82rem' }}>已載入伴奏：{audioFileName}</strong>
            <span style={{ fontSize: '0.76rem', color: '#fcd34d' }}>
              （慢速自動不變調；建議配戴耳機避免喇叭干擾麥克風音準比對）
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {audioVolume > 0 ? <Volume2 size={14} /> : <VolumeX size={14} />}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audioVolume}
              onChange={(e) => setAudioVolume(Number(e.target.value))}
              style={{ width: 84 }}
            />
            <button className="btn btn-secondary btn-sm" onClick={handleRemoveAudio}>
              移除
            </button>
          </div>
        </div>
      )}

      {/* Interactive Playable / Drag-and-Drop Editable SVG Staff */}
      {selectedScore && (
        <>
          {editorOpen && !isPlaying && (
            <div className="staff-edit-bar">
              <div style={{ fontSize: '0.8rem', color: 'var(--accent-gold)' }}>
                🖱️ 拖曳編輯模式：直接在五線譜上<strong>上下拖曳音符</strong>調整音高（放開自動試聽），點擊音符可微調升降記號、拍長或轉休止符
              </div>
              {selectedEditNote && (
                <div className="staff-edit-controls">
                  <span className="hud-chip demo" style={{ fontSize: '0.76rem' }}>
                    已選：M{selectedEditNote.measure} ·{' '}
                    {selectedEditNote.isRest ? '休止符' : selectedEditNote.pitchName}（
                    {selectedEditNote.durationBeats} 拍）
                  </span>
                  {!selectedEditNote.isRest && (
                    <>
                      <button
                        type="button"
                        className="speed-pill"
                        onClick={() =>
                          applyNoteMutation(selectedEditNote.id, (n) => ({
                            ...n,
                            midi: Math.max(55, n.midi - 1),
                          }))
                        }
                      >
                        ♭ -1半音
                      </button>
                      <button
                        type="button"
                        className="speed-pill"
                        onClick={() =>
                          applyNoteMutation(selectedEditNote.id, (n) => ({
                            ...n,
                            midi: Math.min(84, n.midi + 1),
                          }))
                        }
                      >
                        ♯ +1半音
                      </button>
                    </>
                  )}
                  {[0.5, 1, 1.5, 2, 3].map((dur) => (
                    <button
                      key={dur}
                      type="button"
                      className={`speed-pill ${selectedEditNote.durationBeats === dur ? 'active' : ''}`}
                      onClick={() =>
                        applyNoteMutation(
                          selectedEditNote.id,
                          (n) => ({ ...n, durationBeats: dur }),
                          false
                        )
                      }
                    >
                      {dur}拍
                    </button>
                  ))}
                  <button
                    type="button"
                    className="speed-pill"
                    onClick={() =>
                      applyNoteMutation(selectedEditNote.id, (n) =>
                        n.isRest
                          ? { ...n, isRest: false, midi: 69 }
                          : { ...n, isRest: true, midi: -1 }
                      )
                    }
                  >
                    {selectedEditNote.isRest ? '轉音符 (A4)' : '轉休止符'}
                  </button>
                </div>
              )}
            </div>
          )}

          <div ref={scrollWrapRef} className="svg-score-scroll">
            <SvgStaff
              score={selectedScore}
              currentBeat={currentBeat}
              isPlaying={isPlaying}
              countInLeft={countInLeft}
              completedResults={liveFeedback?.completedResults ?? {}}
              activeNoteId={liveFeedback?.targetNote?.id ?? null}
              editMode={editorOpen && !isPlaying}
              selectedNoteId={selectedNoteId}
              onSelectNote={setSelectedNoteId}
              onDragNotePitch={(noteId, newMidi, playPreview) =>
                applyNoteMutation(
                  noteId,
                  (n) => ({ ...n, isRest: false, midi: newMidi }),
                  playPreview
                )
              }
            />
          </div>
        </>
      )}

      {/* Interactive 4-Color Violin Fingerboard Pressing Visualizer */}
      {showFingerboard && (
        <ViolinFingerboard
          targetNote={liveFeedback?.targetNote ?? null}
          nextNote={nextNote}
          latestPitch={latestPitch}
          liveCentsError={liveFeedback?.liveCentsError ?? null}
          isScorePlaying={isPlaying && countInLeft === 0}
        />
      )}

      {/* Live Intonation Needle + Rhythm & Beat Pulse Strip */}
      <div className="musical-hud-strip">
        <div className="musical-hud-col">
          <div className="musical-hud-label">
            {countInLeft > 0
              ? `預備拍倒數：${countInLeft}`
              : liveFeedback?.targetNote && !liveFeedback.targetNote.isRest
                ? (() => {
                    const p = assignViolinStringAndFinger(
                      liveFeedback.targetNote.midi,
                      liveFeedback.targetNote.recommendedString
                    );
                    return `目標音：${liveFeedback.targetNote.pitchName}（${p.string}弦 ${p.fingerLabel}指）`;
                  })()
                : latestPitch.noteName
                  ? `即時音高：${latestPitch.noteName} (${latestPitch.frequency?.toFixed(1)} Hz)`
                  : isTrackingActive
                    ? '全音域即時音準儀（待機中）'
                    : '請先啟動鏡頭或模擬模式以即時比對音準'}
          </div>
          <div className="tuner-track">
            <div className="tuner-center-zone" />
            <div
              className="tuner-needle"
              style={{
                left: `${clampedNeedlePct}%`,
                background:
                  displayCents === null
                    ? '#64748b'
                    : Math.abs(displayCents) <= 18
                      ? '#22c55e'
                      : Math.abs(displayCents) <= 42
                        ? '#f59e0b'
                        : '#ef4444',
              }}
            />
          </div>
          <div className="tuner-scale">
            <span>-50¢ 偏低 ♭</span>
            <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
              {isPlaying && liveFeedback
                ? liveFeedback.liveIntonationLabel
                : displayCents !== null
                  ? `${displayCents >= 0 ? '+' : ''}${displayCents}¢`
                  : '0¢ 標準'}
            </span>
            <span>+50¢ 偏高 ♯</span>
          </div>
        </div>

        <div className="musical-hud-col" style={{ maxWidth: 260 }}>
          <div className="musical-hud-label">節拍脈動與搶拖拍比對</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '6px 0' }}>
            {Array.from({ length: beatsPerMeasure }).map((_, idx) => (
              <span
                key={idx}
                className={`beat-dot ${
                  isPlaying && countInLeft === 0 && currentBeatInBar === idx
                    ? idx === 0
                      ? 'downbeat'
                      : 'active'
                    : ''
                }`}
              >
                {idx + 1}
              </span>
            ))}
          </div>
          <div
            style={{
              fontSize: '0.8rem',
              fontWeight: 600,
              color:
                liveFeedback?.liveRhythmStatus === 'good'
                  ? '#4ade80'
                  : liveFeedback?.liveRhythmStatus === 'warning'
                    ? '#fbbf24'
                    : liveFeedback?.liveRhythmStatus === 'alert'
                      ? '#f87171'
                      : 'var(--text-secondary)',
            }}
          >
            {isPlaying && liveFeedback
              ? liveFeedback.liveRhythmLabel
              : '點擊「開始跟譜練習」啟動輔助音與節拍比對'}
          </div>
        </div>
      </div>

      {/* Post-Run Summary Strip */}
      {lastSummary && lastSummary.evaluatedNotes > 0 && (
        <div className="score-summary-bar">
          <div>
            <strong>{lastSummary.scoreTitle} 演奏結算：</strong>
            <span style={{ color: '#4ade80', marginLeft: 8 }}>
              音準 {lastSummary.intonationScore} 分
            </span>
            <span style={{ color: '#f4c96b', marginLeft: 10 }}>
              節拍 {lastSummary.rhythmScore} 分
            </span>
            <span style={{ color: 'var(--text-secondary)', marginLeft: 10, fontSize: '0.8rem' }}>
              （{lastSummary.pitchTendency} · {lastSummary.rhythmTendency}）
            </span>
          </div>
          {lastSummary.problemMeasures.length > 0 && (
            <div style={{ fontSize: '0.78rem', color: '#fca5a5', marginTop: 4 }}>
              建議重練：{lastSummary.problemMeasures.join(' ｜ ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

function SvgStaff({
  score,
  currentBeat,
  isPlaying,
  countInLeft,
  completedResults,
  activeNoteId,
  editMode = false,
  selectedNoteId = null,
  onSelectNote,
  onDragNotePitch,
}: {
  score: ParsedScore;
  currentBeat: number;
  isPlaying: boolean;
  countInLeft: number;
  completedResults: Record<string, NoteComparisonResult>;
  activeNoteId: string | null;
  editMode?: boolean;
  selectedNoteId?: string | null;
  onSelectNote?: (noteId: string | null) => void;
  onDragNotePitch?: (noteId: string, newMidi: number, playPreview: boolean) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState<{
    noteId: string;
    previewMidi: number;
  } | null>(null);

  const height = 148;
  const lineGap = 11;
  const e4Y = 96;
  const stepToY = (diatonicStep: number) => e4Y - (diatonicStep - 2) * (lineGap / 2);
  const yToStep = (y: number) => Math.round(2 + (e4Y - y) / (lineGap / 2));

  const getSvgY = (clientY: number): number => {
    const svg = svgRef.current;
    if (!svg) return e4Y;
    const rect = svg.getBoundingClientRect();
    return clientY - rect.top;
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!editMode || !dragging) return;
    const step = yToStep(getSvgY(e.clientY));
    const newMidi = diatonicStepToMidi(step, 0);
    if (newMidi !== dragging.previewMidi) {
      setDragging({ noteId: dragging.noteId, previewMidi: newMidi });
    }
  };

  const handlePointerUp = () => {
    if (!dragging) return;
    const { noteId, previewMidi } = dragging;
    setDragging(null);
    onDragNotePitch?.(noteId, previewMidi, true);
  };

  const width = Math.max(680, STAFF_LEFT_PAD + score.totalBeats * BEAT_WIDTH + 60);
  const numMeasures = Math.ceil(score.totalBeats / score.beatsPerMeasure);
  const playheadX = STAFF_LEFT_PAD + currentBeat * BEAT_WIDTH;

  return (
    <svg
      ref={svgRef}
      width={width}
      height={height}
      style={{
        display: 'block',
        touchAction: editMode ? 'none' : 'auto',
        userSelect: 'none',
        cursor: dragging ? 'ns-resize' : 'default',
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      {[2, 4, 6, 8, 10].map((st) => {
        const y = stepToY(st);
        return (
          <line
            key={st}
            x1={14}
            y1={y}
            x2={width - 14}
            y2={y}
            stroke="rgba(255,255,255,0.2)"
            strokeWidth={1}
          />
        );
      })}

      <text x={16} y={96} fill="#e5a93c" fontSize="42" fontFamily="serif">
        𝄞
      </text>
      <text x={46} y={71} fill="#94a3b8" fontSize="13" fontWeight="700" fontFamily="monospace">
        {score.beatsPerMeasure}
      </text>
      <text x={46} y={88} fill="#94a3b8" fontSize="13" fontWeight="700" fontFamily="monospace">
        {score.beatUnit}
      </text>

      {Array.from({ length: numMeasures + 1 }).map((_, idx) => {
        const x = STAFF_LEFT_PAD + idx * score.beatsPerMeasure * BEAT_WIDTH - 10;
        return (
          <g key={idx}>
            <line
              x1={x}
              y1={stepToY(10)}
              x2={x}
              y2={stepToY(2)}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth={idx === numMeasures ? 2.5 : 1}
            />
            {idx < numMeasures && (
              <text x={x + 4} y={22} fill="#64748b" fontSize="10" fontFamily="monospace">
                M{idx + 1}
              </text>
            )}
          </g>
        );
      })}

      {score.notes.map((n) => {
        const x = STAFF_LEFT_PAD + n.startBeat * BEAT_WIDTH + 10;
        const isSelected = editMode && n.id === selectedNoteId;
        const isDraggingThis = dragging?.noteId === n.id;

        if (n.isRest && !isDraggingThis) {
          return (
            <g
              key={n.id}
              style={{ cursor: editMode ? 'pointer' : 'default' }}
              onPointerDown={(e) => {
                if (!editMode) return;
                e.stopPropagation();
                onSelectNote?.(n.id);
              }}
            >
              {isSelected && (
                <circle
                  cx={x}
                  cy={74}
                  r={12}
                  fill="rgba(244, 201, 107, 0.2)"
                  stroke="#f4c96b"
                  strokeWidth={1.5}
                />
              )}
              <rect x={x - 10} y={56} width={20} height={36} fill="transparent" />
              <path
                d={`M ${x - 2} 62 L ${x + 3} 69 L ${x - 3} 77 L ${x + 3} 85`}
                fill="none"
                stroke={isSelected ? '#f4c96b' : '#64748b'}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        }

        const displayMidi = isDraggingThis ? dragging.previewMidi : n.midi;
        const { step, accidental } = midiToDiatonicStep(displayMidi);
        const y = stepToY(step);
        const res = completedResults[n.id];
        const isActive = n.id === activeNoteId;
        const placement = assignViolinStringAndFinger(
          displayMidi,
          isDraggingThis ? undefined : n.recommendedString
        );
        const strColor = STRING_COLORS[placement.string].primary;
        const accuracyColor = getAccuracyRingColor(res);
        const noteColor = res?.intonationGrade === 'missed' && !editMode ? '#64748b' : strColor;
        const isHollow = n.durationBeats >= 2;
        const stemUp = step < 6;

        const ledgerSteps: number[] = [];
        for (let s = 0; s >= step; s -= 2) ledgerSteps.push(s);
        for (let s = 12; s <= step; s += 2) ledgerSteps.push(s);

        return (
          <g
            key={n.id}
            style={{ cursor: editMode ? 'ns-resize' : 'default' }}
            onPointerDown={(e) => {
              if (!editMode) return;
              e.stopPropagation();
              (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
              onSelectNote?.(n.id);
              setDragging({ noteId: n.id, previewMidi: n.midi });
            }}
          >
            {/* Larger invisible hit area for effortless drag & touch */}
            {editMode && <rect x={x - 14} y={y - 16} width={28} height={32} fill="transparent" />}

            {ledgerSteps.map((ls) => (
              <line
                key={ls}
                x1={x - 10}
                y1={stepToY(ls)}
                x2={x + 10}
                y2={stepToY(ls)}
                stroke="rgba(255,255,255,0.35)"
                strokeWidth={1.2}
              />
            ))}

            {(isActive || isSelected || isDraggingThis) && (
              <circle
                cx={x}
                cy={y}
                r={isDraggingThis ? 15 : 13}
                fill={strColor}
                fillOpacity={isDraggingThis ? 0.36 : 0.24}
                stroke={isSelected || isDraggingThis ? '#f4c96b' : '#ffffff'}
                strokeWidth={isSelected || isDraggingThis ? 1.8 : 1.2}
              />
            )}

            {accuracyColor && !isActive && !editMode && (
              <circle
                cx={x}
                cy={y}
                r={10.5}
                fill="none"
                stroke={accuracyColor}
                strokeWidth={2}
              />
            )}

            {accidental && (
              <text x={x - 14} y={y + 4} fill={noteColor} fontSize="13" fontWeight="700">
                {accidental === '#' ? '♯' : '♭'}
              </text>
            )}

            <ellipse
              cx={x}
              cy={y}
              rx={6}
              ry={4.6}
              transform={`rotate(-18 ${x} ${y})`}
              fill={isHollow ? '#0d0f14' : noteColor}
              stroke={noteColor}
              strokeWidth={2}
            />

            {n.durationBeats < 4 && (
              <line
                x1={stemUp ? x + 5.5 : x - 5.5}
                y1={y}
                x2={stemUp ? x + 5.5 : x - 5.5}
                y2={stemUp ? y - 28 : y + 28}
                stroke={noteColor}
                strokeWidth={1.6}
              />
            )}

            {/* Floating pitch tooltip while dragging */}
            {isDraggingThis && (
              <g>
                <rect
                  x={x - 19}
                  y={Math.max(4, y - 34)}
                  width={38}
                  height={16}
                  rx={4}
                  fill="#0d0f14"
                  stroke="#f4c96b"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={Math.max(15.5, y - 22.5)}
                  textAnchor="middle"
                  fill="#f4c96b"
                  fontSize="10"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {midiToNoteName(displayMidi)}
                </text>
              </g>
            )}

            <text
              x={x}
              y={136}
              textAnchor="middle"
              fill={isActive || isSelected ? '#ffffff' : STRING_COLORS[placement.string].light}
              fontSize="10"
              fontWeight={isActive || isSelected ? '800' : '600'}
              fontFamily="JetBrains Mono, Noto Sans TC, sans-serif"
            >
              {placement.string}
              {placement.fingerLabel}
            </text>
          </g>
        );
      })}

      {isPlaying && countInLeft === 0 && (
        <line
          x1={playheadX}
          y1={16}
          x2={playheadX}
          y2={122}
          stroke="#e5a93c"
          strokeWidth={2.5}
        />
      )}
    </svg>
  );
}
