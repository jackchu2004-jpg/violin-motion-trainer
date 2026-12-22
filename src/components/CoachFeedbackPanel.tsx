import { useState } from 'react';
import { Sparkles, Volume2, VolumeX, Loader2, Camera } from 'lucide-react';
import type { CoachFeedback, IssueKeyframe } from '../types/violin';
import { isTtsSupported, speakFeedback, stopSpeaking } from '../ai/ttsService';

interface CoachFeedbackPanelProps {
  feedback: CoachFeedback | null;
  keyframes: IssueKeyframe[];
  isLoading: boolean;
  onRequestNow?: () => void;
  canRequestNow?: boolean;
}

export function CoachFeedbackPanel({
  feedback,
  keyframes,
  isLoading,
  onRequestNow,
  canRequestNow = false,
}: CoachFeedbackPanelProps) {
  const [speaking, setSpeaking] = useState(false);

  const handleToggleSpeak = () => {
    if (!feedback) return;
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
    } else {
      setSpeaking(true);
      speakFeedback(feedback.text, () => setSpeaking(false));
    }
  };

  return (
    <div className="panel-card">
      <div className="panel-header">
        <div className="panel-title">
          <Sparkles size={18} color="#f4c96b" />
          <span>AI 小提琴老師點評</span>
        </div>

        <div className="btn-group">
          {feedback && isTtsSupported() && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={handleToggleSpeak}
              title="語音朗讀點評"
            >
              {speaking ? <VolumeX size={14} /> : <Volume2 size={14} />}
              <span>{speaking ? '停止朗讀' : '語音朗讀'}</span>
            </button>
          )}
          {onRequestNow && (
            <button
              className="btn btn-primary btn-sm"
              onClick={onRequestNow}
              disabled={isLoading || !canRequestNow}
            >
              {isLoading ? (
                <>
                  <Loader2 size={14} />
                  <span>分析中...</span>
                </>
              ) : (
                <span>立即點評</span>
              )}
            </button>
          )}
        </div>
      </div>

      {isLoading ? (
        <div style={{ padding: '20px 8px', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
          正在整理姿勢數據與關鍵截圖，交給 AI 老師分析中（本機 Gemma 4 首次推論可能需要數秒）...
        </div>
      ) : feedback ? (
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '10px',
              fontSize: '0.76rem',
              color: 'var(--text-secondary)',
            }}
          >
            <span>
              模型：{feedback.modelName}（{feedback.providerUsed}）
            </span>
            <span>{new Date(feedback.createdAt).toLocaleTimeString('zh-TW')}</span>
          </div>

          {feedback.fallbackReason && (
            <div className="coach-fallback-note">{feedback.fallbackReason}</div>
          )}

          <div className="coach-body">{feedback.text}</div>

          {keyframes.length > 0 && (
            <div style={{ marginTop: '14px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '0.78rem',
                  color: 'var(--text-secondary)',
                  marginBottom: '6px',
                }}
              >
                <Camera size={13} />
                <span>關鍵問題截圖（已附於 AI 視覺參考）</span>
              </div>
              <div className="keyframe-strip">
                {keyframes.map((kf) => (
                  <div className="keyframe-thumb" key={kf.id} title={kf.description}>
                    <img src={kf.imageDataUrl} alt={kf.description} />
                    <div className="keyframe-caption">
                      {(kf.timeOffsetMs / 1000).toFixed(1)}s · {kf.issueType}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div style={{ color: 'var(--text-secondary)', fontSize: '0.86rem', lineHeight: 1.6 }}>
          拉奏一段（至少 5 秒）後放下弓休息 3 秒，或點擊「停止並分析 / 立即點評」，系統就會把姿勢數據與截圖送給本機 Gemma 4 產出專屬指導。
        </div>
      )}
    </div>
  );
}
