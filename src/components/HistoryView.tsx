import { Calendar, Film, History, Trash2 } from 'lucide-react';
import type { RecordedSession } from '../types/violin';

interface HistoryViewProps {
  sessions: RecordedSession[];
  onOpenReplay: (session: RecordedSession) => void;
  onDeleteSession: (id: string) => void;
  onGoPractice: () => void;
}

export function HistoryView({
  sessions,
  onOpenReplay,
  onDeleteSession,
  onGoPractice,
}: HistoryViewProps) {
  const totalSec = sessions.reduce((acc, s) => acc + s.summary.durationSec, 0);
  const avgScore =
    sessions.length > 0
      ? Math.round(
          sessions.reduce((acc, s) => acc + s.summary.overallScore, 0) / sessions.length
        )
      : 0;

  return (
    <div>
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">累積練習片段</div>
          <div className="stat-value">{sessions.length} 次</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">累積動作捕捉時長</div>
          <div className="stat-value">{(totalSec / 60).toFixed(1)} 分鐘</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">平均基本功分數</div>
          <div className="stat-value">{avgScore > 0 ? `${avgScore} 分` : '--'}</div>
        </div>
      </div>

      {sessions.length === 0 ? (
        <div className="empty-state">
          <History size={44} color="#e5a93c" />
          <h3>還沒有儲存的練習紀錄</h3>
          <p>
            在練琴室錄製練習或完成引導菜單後，系統會將分數、關鍵截圖、AI 老師點評與慢動作骨架影片安全儲存於本機瀏覽器。
          </p>
          <button className="btn btn-primary" onClick={onGoPractice}>
            開始第一次練習
          </button>
        </div>
      ) : (
        <div className="history-list">
          {sessions.map((s) => (
            <div key={s.id} className="history-card">
              <div className="history-card-top">
                <div>
                  <div style={{ fontWeight: 700, fontSize: '1rem' }}>
                    {s.modeName}
                    <span
                      style={{
                        marginLeft: '10px',
                        fontSize: '0.82rem',
                        color: 'var(--accent-gold)',
                        fontFamily: 'var(--font-mono)',
                      }}
                    >
                      綜合 {s.summary.overallScore} 分
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      marginTop: '4px',
                      fontSize: '0.78rem',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <Calendar size={12} />
                      {new Date(s.createdAt).toLocaleString('zh-TW')}
                    </span>
                    <span>時長 {s.summary.durationSec.toFixed(0)} 秒</span>
                    <span>主弦位：{s.summary.dominantString} 弦</span>
                    {s.feedback && <span>AI：{s.feedback.modelName}</span>}
                  </div>
                </div>

                <div className="btn-group">
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => onOpenReplay(s)}
                  >
                    <Film size={14} />
                    <span>慢動作回放</span>
                  </button>
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={() => onDeleteSession(s.id)}
                    title="刪除此筆紀錄"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <span className="hud-chip">肩膀放鬆 {s.summary.metrics.shoulder?.avgScore ?? '--'}</span>
                {s.summary.metrics.shoulderRest && (
                  <span className="hud-chip">肩托持琴 {s.summary.metrics.shoulderRest.avgScore}</span>
                )}
                <span className="hud-chip">左手腕 {s.summary.metrics.leftWrist?.avgScore ?? '--'}</span>
                {s.summary.metrics.bowHold && (
                  <span className="hud-chip">握弓手法 {s.summary.metrics.bowHold.avgScore}</span>
                )}
                <span className="hud-chip">運弓直度 {s.summary.metrics.bowStraightness?.avgScore ?? '--'}</span>
                <span className="hud-chip">右手肘 {s.summary.metrics.rightElbow?.avgScore ?? '--'}</span>
                {s.summary.musicalSummary && s.summary.musicalSummary.evaluatedNotes > 0 && (
                  <>
                    <span className="hud-chip demo">
                      音準 {s.summary.musicalSummary.intonationScore} 分
                    </span>
                    <span className="hud-chip demo">
                      節拍 {s.summary.musicalSummary.rhythmScore} 分
                    </span>
                  </>
                )}
              </div>

              {s.feedback && (
                <div
                  style={{
                    fontSize: '0.84rem',
                    color: 'var(--text-secondary)',
                    lineHeight: 1.55,
                    background: 'var(--bg-card)',
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {s.feedback.text}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
