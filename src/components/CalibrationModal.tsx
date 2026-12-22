import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Crosshair, RotateCcw, X } from 'lucide-react';
import type { CalibrationProfile, NormalizedLandmark } from '../types/violin';
import {
  clearCalibrationProfile,
  computeCalibrationProfile,
  isUpperBodyVisible,
  saveCalibrationProfile,
} from '../engine/calibration';

interface CalibrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentProfile: CalibrationProfile | null;
  latestPoseRef: React.RefObject<NormalizedLandmark[] | null>;
  isTrackingActive: boolean;
  onCalibrated: (profile: CalibrationProfile | null) => void;
}

const CALIBRATION_DURATION_SEC = 5;

export function CalibrationModal({
  isOpen,
  onClose,
  currentProfile,
  latestPoseRef,
  isTrackingActive,
  onCalibrated,
}: CalibrationModalProps) {
  const [phase, setPhase] = useState<'ready' | 'counting' | 'done' | 'error'>('ready');
  const [secondsLeft, setSecondsLeft] = useState(CALIBRATION_DURATION_SEC);
  const [validCount, setValidCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const samplesRef = useRef<NormalizedLandmark[][]>([]);

  useEffect(() => {
    if (!isOpen) {
      setPhase('ready');
      setSecondsLeft(CALIBRATION_DURATION_SEC);
      setValidCount(0);
      setErrorMsg('');
      samplesRef.current = [];
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || phase !== 'counting') return;

    samplesRef.current = [];
    const startMs = performance.now();

    const interval = window.setInterval(() => {
      const elapsedSec = (performance.now() - startMs) / 1000;
      const left = Math.max(0, CALIBRATION_DURATION_SEC - elapsedSec);
      setSecondsLeft(Math.ceil(left));

      const pose = latestPoseRef.current;
      if (pose && isUpperBodyVisible(pose)) {
        samplesRef.current.push(pose);
        setValidCount(samplesRef.current.length);
      }

      if (elapsedSec >= CALIBRATION_DURATION_SEC) {
        window.clearInterval(interval);
        const profile = computeCalibrationProfile(samplesRef.current, 10);
        if (profile) {
          saveCalibrationProfile(profile);
          onCalibrated(profile);
          setPhase('done');
        } else {
          setErrorMsg('收集到的有效骨架幀不足，請確認鏡頭已開啟且頭部與雙肩完整入鏡。');
          setPhase('error');
        }
      }
    }, 100);

    return () => window.clearInterval(interval);
  }, [isOpen, phase, latestPoseRef, onCalibrated]);

  if (!isOpen) return null;

  const handleReset = () => {
    clearCalibrationProfile();
    onCalibrated(null);
    setPhase('ready');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="panel-title">
            <Crosshair size={20} color="#f4c96b" />
            <span>5 秒個人放鬆基準線校正</span>
          </div>
          <button className="pill-btn" onClick={onClose} aria-label="關閉">
            <X size={16} />
          </button>
        </div>

        <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.65, marginBottom: '16px' }}>
          每個人的肩寬與鏡頭距離不同。校正時請<strong>先放下琴與弓</strong>，面對鏡頭自然站直（或坐直）、雙肩完全放鬆下沉，靜止 5 秒建立你的個人基準線。
        </p>

        {!isTrackingActive && (
          <div className="coach-fallback-note">
            尚未啟動鏡頭或模擬模式！請先回到練琴室開啟「啟動鏡頭」或「模擬展示模式」再進行校正。
          </div>
        )}

        {phase === 'counting' && (
          <div
            style={{
              textAlign: 'center',
              padding: '28px 16px',
              background: 'var(--bg-card)',
              borderRadius: 'var(--radius-lg)',
              marginBottom: '16px',
            }}
          >
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '3.2rem',
                fontWeight: 700,
                color: 'var(--accent-gold)',
              }}
            >
              {secondsLeft}
            </div>
            <div style={{ color: 'var(--text-primary)', marginTop: '8px', fontWeight: 600 }}>
              請保持雙肩自然放鬆、直視鏡頭...
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', marginTop: '6px' }}>
              已採樣有效骨架：{validCount} 幀
            </div>
          </div>
        )}

        {phase === 'done' && (
          <div
            style={{
              padding: '18px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--status-good-soft)',
              border: '1px solid rgba(34, 197, 94, 0.45)',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              marginBottom: '16px',
            }}
          >
            <CheckCircle2 size={24} color="#4ade80" />
            <div>
              <div style={{ fontWeight: 700, color: '#86efac' }}>個人基準線校正完成！</div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                之後聳肩與雙肩高度偵測將依據你的個人比例精準計算。
              </div>
            </div>
          </div>
        )}

        {phase === 'error' && (
          <div
            style={{
              padding: '14px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--status-alert-soft)',
              border: '1px solid rgba(239, 68, 68, 0.45)',
              color: '#fca5a5',
              fontSize: '0.86rem',
              marginBottom: '16px',
            }}
          >
            {errorMsg}
          </div>
        )}

        {currentProfile && phase === 'ready' && (
          <div className="code-block" style={{ marginBottom: '16px' }}>
            目前基準線建立時間：{new Date(currentProfile.createdAt).toLocaleString('zh-TW')}
            <br />
            基準肩寬比例：{currentProfile.shoulderWidth.toFixed(3)} ｜ 左耳肩比：
            {currentProfile.leftEarShoulderDist.toFixed(2)} ｜ 右耳肩比：
            {currentProfile.rightEarShoulderDist.toFixed(2)}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
          {currentProfile ? (
            <button className="btn btn-secondary" onClick={handleReset}>
              <RotateCcw size={15} />
              <span>清除基準線</span>
            </button>
          ) : (
            <div />
          )}

          <div className="btn-group">
            <button className="btn btn-secondary" onClick={onClose}>
              關閉
            </button>
            <button
              className="btn btn-primary"
              disabled={!isTrackingActive || phase === 'counting'}
              onClick={() => setPhase('counting')}
            >
              {phase === 'done' ? '重新校正 (5 秒)' : '開始 5 秒校正'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
