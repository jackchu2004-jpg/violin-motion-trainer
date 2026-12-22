import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Film, Pause, Play, RotateCcw } from 'lucide-react';
import type { CalibrationProfile, PoseTimelineFrame, RecordedSession } from '../types/violin';
import { renderViolinOverlay } from '../canvas/overlayRenderer';
import { CoachFeedbackPanel } from './CoachFeedbackPanel';

interface ReplayStudioProps {
  session: RecordedSession | null;
  calibration: CalibrationProfile | null;
  onGoPractice: () => void;
}

const SPEEDS = [0.25, 0.5, 0.75, 1.0];

function findFrameAtTime(
  timeline: PoseTimelineFrame[],
  timeMs: number
): PoseTimelineFrame | null {
  if (timeline.length === 0) return null;
  let lo = 0;
  let hi = timeline.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (timeline[mid].timeOffsetMs < timeMs) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return timeline[lo];
}

export function ReplayStudio({
  session,
  calibration,
  onGoPractice,
}: ReplayStudioProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(0.5);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [currentMs, setCurrentMs] = useState(0);

  const totalMs = useMemo(() => {
    if (!session) return 1000;
    const lastFrameMs =
      session.timeline.length > 0
        ? session.timeline[session.timeline.length - 1].timeOffsetMs
        : 0;
    return Math.max(1000, lastFrameMs, session.summary.durationSec * 1000);
  }, [session]);

  useEffect(() => {
    if (!session?.videoBlob) {
      setVideoUrl(null);
      return;
    }
    const url = URL.createObjectURL(session.videoBlob);
    setVideoUrl(url);
    setCurrentMs(0);
    setPlaying(false);
    return () => URL.revokeObjectURL(url);
  }, [session]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  }, [speed, videoUrl]);

  // Issue markers along the scrubber timeline (deduplicated to avoid overlap)
  const issueMarkers = useMemo(() => {
    if (!session) return [];
    const markers: Array<{ timeMs: number; severity: 'alert' | 'warning'; label: string }> = [];
    let lastMarkerMs = -2000;
    for (const frame of session.timeline) {
      if (frame.timeOffsetMs - lastMarkerMs < 900) continue;
      const m = frame.metrics;
      const alerts = [
        m.shoulder,
        m.shoulderRest,
        m.leftWrist,
        m.bowHold,
        m.rightElbow,
        m.bowStraightness,
      ]
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .filter((x) => x.status === 'alert');
      if (alerts.length > 0) {
        markers.push({
          timeMs: frame.timeOffsetMs,
          severity: 'alert',
          label: `${(frame.timeOffsetMs / 1000).toFixed(1)}s · ${alerts[0].label}：${alerts[0].hint}`,
        });
        lastMarkerMs = frame.timeOffsetMs;
      }
    }
    return markers;
  }, [session]);

  // Render synchronized skeleton overlay on canvas
  useEffect(() => {
    if (!session || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = 960;
    canvas.height = 600;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // If no video blob exists (e.g. segment-only analysis), paint dark studio backdrop
    if (!videoUrl) {
      ctx.fillStyle = '#0e121c';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    if (!showSkeleton) return;
    const frame = findFrameAtTime(session.timeline, currentMs);
    if (!frame) return;

    // Build short wrist trail up to currentMs
    const trail = session.timeline
      .filter((f) => f.timeOffsetMs <= currentMs && f.timeOffsetMs >= currentMs - 1000)
      .map((f) => ({
        x: f.poseLandmarks[16]?.x ?? 0.5,
        y: f.poseLandmarks[16]?.y ?? 0.5,
        z: f.poseLandmarks[16]?.z ?? 0,
        timestamp: f.timeOffsetMs,
      }));

    renderViolinOverlay(ctx, canvas.width, canvas.height, frame.poseLandmarks, frame.metrics, {
      calibration,
      trail,
      leftHandLandmarks: frame.leftHandLandmarks,
      rightHandLandmarks: frame.rightHandLandmarks,
      clearCanvas: Boolean(videoUrl),
    });
  }, [session, currentMs, showSkeleton, calibration, videoUrl]);

  // Playback loop (syncs to <video> if present, or drives synthetic timeline playback)
  useEffect(() => {
    if (!playing || !session) return;
    let rafId = 0;
    let lastTick = performance.now();

    const step = (now: number) => {
      rafId = requestAnimationFrame(step);
      const video = videoRef.current;
      if (video && videoUrl) {
        setCurrentMs(video.currentTime * 1000);
        if (video.ended) {
          setPlaying(false);
        }
      } else {
        const dt = (now - lastTick) * speed;
        lastTick = now;
        setCurrentMs((prev) => {
          const next = prev + dt;
          if (next >= totalMs) {
            setPlaying(false);
            return totalMs;
          }
          return next;
        });
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playing, session, videoUrl, speed, totalMs]);

  if (!session) {
    return (
      <div className="empty-state">
        <Film size={44} color="#e5a93c" />
        <h3>尚未選擇練習影片</h3>
        <p>請先在練琴室錄製一段練習，或從「練習紀錄」選擇過去的練習來進行慢動作骨架回放。</p>
        <button className="btn btn-primary" onClick={onGoPractice}>
          前往練琴室
        </button>
      </div>
    );
  }

  const activeFrame = findFrameAtTime(session.timeline, currentMs);

  const seekTo = (ms: number) => {
    const clamped = Math.max(0, Math.min(totalMs, ms));
    setCurrentMs(clamped);
    if (videoRef.current && videoUrl) {
      videoRef.current.currentTime = clamped / 1000;
    }
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (video && videoUrl) {
      if (playing) {
        video.pause();
        setPlaying(false);
      } else {
        if (currentMs >= totalMs - 100) {
          video.currentTime = 0;
          setCurrentMs(0);
        }
        video.playbackRate = speed;
        void video.play();
        setPlaying(true);
      }
    } else {
      if (!playing && currentMs >= totalMs - 100) {
        setCurrentMs(0);
      }
      setPlaying((p) => !p);
    }
  };

  return (
    <div className="replay-layout">
      <div className="stage-column">
        <div className="stage-card">
          {videoUrl && (
            <video
              ref={videoRef}
              src={videoUrl}
              className="stage-video"
              playsInline
              onEnded={() => setPlaying(false)}
            />
          )}
          <canvas ref={canvasRef} className="stage-canvas" />

          <div className="hud-top">
            <span className="hud-chip demo">
              慢動作骨架回放 · {speed}x · {session.modeName}
            </span>
            <span className="hud-chip">
              {(currentMs / 1000).toFixed(1)}s / {(totalMs / 1000).toFixed(1)}s
            </span>
          </div>
        </div>

        {/* Scrubber + Issue Markers + Playback Controls */}
        <div className="panel-card">
          <div className="scrubber-container">
            <div
              className="scrubber-track"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = (e.clientX - rect.left) / rect.width;
                seekTo(ratio * totalMs);
              }}
            >
              <div
                className="scrubber-fill"
                style={{ width: `${Math.min(100, (currentMs / totalMs) * 100)}%` }}
              />
              {issueMarkers.map((mk, i) => (
                <div
                  key={i}
                  className={`issue-marker ${mk.severity}`}
                  style={{ left: `${Math.min(100, (mk.timeMs / totalMs) * 100)}%` }}
                  title={mk.label}
                  onClick={(e) => {
                    e.stopPropagation();
                    seekTo(mk.timeMs);
                  }}
                />
              ))}
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                marginTop: '6px',
                fontSize: '0.75rem',
                color: 'var(--text-secondary)',
              }}
            >
              <span>點擊紅色刻度可直接跳轉至姿勢異常瞬間（共 {issueMarkers.length} 處）</span>
              <span>{(currentMs / 1000).toFixed(2)}s</span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              marginTop: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div className="btn-group">
              <button className="btn btn-primary btn-sm" onClick={togglePlay}>
                {playing ? <Pause size={15} /> : <Play size={15} />}
                <span>{playing ? '暫停' : '播放'}</span>
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => seekTo(0)}
              >
                <RotateCcw size={14} />
                <span>重頭</span>
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setShowSkeleton((s) => !s)}
              >
                {showSkeleton ? <Eye size={14} /> : <EyeOff size={14} />}
                <span>{showSkeleton ? '隱藏骨架' : '顯示骨架'}</span>
              </button>
            </div>

            <div className="speed-pills">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  className={`speed-pill ${speed === s ? 'active' : ''}`}
                  onClick={() => setSpeed(s)}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right: Frame-by-frame metrics & Coach Feedback */}
      <div className="sidebar-column">
        <div className="panel-card">
          <div className="panel-header">
            <div className="panel-title">
              <span>當下時間點姿勢數值</span>
            </div>
            <span className="overall-score-badge">
              {activeFrame ? `${activeFrame.metrics.overallScore} 分` : '--'}
            </span>
          </div>

          {activeFrame ? (
            <div className="metrics-grid">
              {[
                activeFrame.metrics.shoulder,
                activeFrame.metrics.shoulderRest,
                activeFrame.metrics.leftWrist,
                activeFrame.metrics.bowHold,
                activeFrame.metrics.bowStraightness,
                activeFrame.metrics.rightElbow,
              ]
                .filter((m): m is NonNullable<typeof m> => Boolean(m))
                .map((m) => (
                <div key={m.key} className={`metric-card ${m.status}`}>
                  <div className="metric-top">
                    <span className="metric-label">{m.label}</span>
                    <span className={`status-dot ${m.status}`} />
                  </div>
                  <div className="metric-score-row">
                    <span className="metric-score">{m.score}</span>
                    <span className="metric-value">{m.valueText}</span>
                  </div>
                  <div className="metric-hint">{m.hint}</div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
              此片段無骨架時間軸紀錄。
            </div>
          )}
        </div>

        <CoachFeedbackPanel
          feedback={session.feedback ?? null}
          keyframes={session.keyframes}
          isLoading={false}
        />
      </div>
    </div>
  );
}
