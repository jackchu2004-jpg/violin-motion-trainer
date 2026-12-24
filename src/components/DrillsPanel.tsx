import { useState } from 'react';
import { Award, Loader2, Music, Play, Square, Target } from 'lucide-react';
import type { DrillCategory, DrillDefinition } from '../types/violin';
import { BEGINNER_DRILLS, getDrillStepAt } from '../drills/drillDefinitions';
import { assignViolinStringAndFinger } from '../music/noteUtils';
import type { ActiveScoreState } from './ScorePracticePanel';

interface DrillsPanelProps {
  activeDrill: DrillDefinition | null;
  elapsedSec: number;
  currentAvgScore: number;
  isTrackingIdle: boolean;
  startingDrillId: string | null;
  activeScoreState?: ActiveScoreState;
  onStartDrill: (drill: DrillDefinition) => void;
  onStopDrill: () => void;
}

type DrillFilter = 'all' | DrillCategory;

export function DrillsPanel({
  activeDrill,
  elapsedSec,
  currentAvgScore,
  isTrackingIdle,
  startingDrillId,
  activeScoreState,
  onStartDrill,
  onStopDrill,
}: DrillsPanelProps) {
  const [filter, setFilter] = useState<DrillFilter>('all');

  const scaleCount = BEGINNER_DRILLS.filter((d) => d.category === 'scale').length;
  const postureCount = BEGINNER_DRILLS.filter((d) => d.category === 'posture').length;
  const visibleDrills =
    filter === 'all'
      ? BEGINNER_DRILLS
      : BEGINNER_DRILLS.filter((d) => d.category === filter);

  const isLinkedScaleActive = Boolean(
    activeDrill?.linkedScoreId && activeScoreState?.isPlaying && activeScoreState.score
  );
  const progressPct = isLinkedScaleActive && activeScoreState?.score
    ? Math.min(
        100,
        (activeScoreState.currentBeat / Math.max(1, activeScoreState.score.totalBeats)) * 100
      )
    : activeDrill
      ? Math.min(100, (elapsedSec / Math.max(1, activeDrill.durationSec)) * 100)
      : 0;

  return (
    <div className="panel-card">
      <div className="panel-header">
        <div className="panel-title">
          <Target size={18} color="#f4c96b" />
          <span>初學引導練習菜單</span>
        </div>
        {activeDrill && (
          <button className="btn btn-danger btn-sm" onClick={onStopDrill}>
            <Square size={13} />
            <span>結束菜單</span>
          </button>
        )}
      </div>

      {activeDrill ? (
        <div
          style={{
            padding: '12px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-amber-soft)',
            border: '1px solid rgba(229, 169, 60, 0.45)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <strong style={{ color: 'var(--accent-gold)', fontSize: '0.94rem' }}>
              {activeDrill.title}
            </strong>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.84rem', whiteSpace: 'nowrap' }}>
              {isLinkedScaleActive && activeScoreState?.score
                ? `${Math.min(Math.floor(activeScoreState.currentBeat), activeScoreState.score.totalBeats)} / ${activeScoreState.score.totalBeats} 拍`
                : `${Math.min(Math.floor(elapsedSec), activeDrill.durationSec)}s / ${activeDrill.durationSec}s`}
            </span>
          </div>

          {(() => {
            if (isLinkedScaleActive && activeScoreState) {
              if (activeScoreState.countInBeatsLeft > 0) {
                return (
                  <div style={{ marginTop: '6px', fontSize: '0.85rem', color: '#fef08a' }}>
                    預備拍倒數：{activeScoreState.countInBeatsLeft}（請看上方四色指板準備按弦）
                  </div>
                );
              }
              const tn = activeScoreState.currentNote;
              if (tn && !tn.isRest) {
                const p = assignViolinStringAndFinger(tn.midi, tn.recommendedString);
                return (
                  <div style={{ marginTop: '6px', fontSize: '0.85rem', color: '#fef08a' }}>
                    目前按弦：{p.string} 弦 · {p.fingerLabel} 指（{tn.pitchName}）— {p.positionHint}
                  </div>
                );
              }
            }
            const step = getDrillStepAt(activeDrill, elapsedSec);
            return step ? (
              <div style={{ marginTop: '6px', fontSize: '0.85rem', color: '#fef08a' }}>
                目前階段：{step.label}
              </div>
            ) : (
              <div style={{ marginTop: '6px', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {activeDrill.description}
              </div>
            );
          })()}

          <div className="drill-progress-bar">
            <div
              className="drill-progress-fill"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginTop: '8px',
              fontSize: '0.78rem',
              color: 'var(--text-secondary)',
            }}
          >
            <span>目標分數：≥ {activeDrill.targetScore} 分</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Award size={13} color={currentAvgScore >= activeDrill.targetScore ? '#4ade80' : '#fbbf24'} />
              目前均分：{currentAvgScore}
            </span>
          </div>
        </div>
      ) : (
        <>
          <div className="drill-filter-bar" role="tablist" aria-label="練習菜單分類">
            <button
              type="button"
              className={`speed-pill ${filter === 'all' ? 'active' : ''}`}
              onClick={() => setFilter('all')}
            >
              全部 ({BEGINNER_DRILLS.length})
            </button>
            <button
              type="button"
              className={`speed-pill ${filter === 'scale' ? 'active' : ''}`}
              onClick={() => setFilter('scale')}
            >
              🎵 按弦音階 Scale ({scaleCount})
            </button>
            <button
              type="button"
              className={`speed-pill ${filter === 'posture' ? 'active' : ''}`}
              onClick={() => setFilter('posture')}
            >
              🎻 持琴與運弓 ({postureCount})
            </button>
          </div>

          {isTrackingIdle && (
            <div className="drill-idle-tip">
              點擊任一菜單即可自動開啟動作追蹤（按弦音階將同步啟動四色指板、五線譜與音準比對）
            </div>
          )}

          <div className="drill-list">
            {visibleDrills.map((drill) => {
              const isStartingThis = startingDrillId === drill.id;
              return (
                <button
                  key={drill.id}
                  type="button"
                  className="drill-card"
                  onClick={() => onStartDrill(drill)}
                  disabled={startingDrillId !== null}
                >
                  <div style={{ minWidth: 0 }}>
                    <div className="drill-title-row">
                      <span className="drill-title">{drill.title}</span>
                      {drill.category === 'scale' && (
                        <span className="drill-badge-scale">
                          <Music size={11} />
                          <span>{drill.fingerPatternTag ?? '按弦音階'}</span>
                        </span>
                      )}
                    </div>
                    <div className="drill-desc">
                      {drill.subtitle} · {drill.durationSec} 秒 · 目標 ≥ {drill.targetScore} 分
                    </div>
                  </div>
                  {isStartingThis ? (
                    <Loader2 size={16} color="#e5a93c" />
                  ) : (
                    <Play size={16} color="#e5a93c" style={{ flexShrink: 0 }} />
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
