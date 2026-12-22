import { Award, Play, Square, Target } from 'lucide-react';
import type { DrillDefinition } from '../types/violin';
import { BEGINNER_DRILLS, getDrillStepAt } from '../drills/drillDefinitions';

interface DrillsPanelProps {
  activeDrill: DrillDefinition | null;
  elapsedSec: number;
  currentAvgScore: number;
  onStartDrill: (drill: DrillDefinition) => void;
  onStopDrill: () => void;
  disabled?: boolean;
}

export function DrillsPanel({
  activeDrill,
  elapsedSec,
  currentAvgScore,
  onStartDrill,
  onStopDrill,
  disabled = false,
}: DrillsPanelProps) {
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ color: 'var(--accent-gold)', fontSize: '0.94rem' }}>
              {activeDrill.title}
            </strong>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.88rem' }}>
              {Math.min(Math.floor(elapsedSec), activeDrill.durationSec)}s / {activeDrill.durationSec}s
            </span>
          </div>

          {(() => {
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
              style={{
                width: `${Math.min(100, (elapsedSec / activeDrill.durationSec) * 100)}%`,
              }}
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
        <div className="drill-list">
          {BEGINNER_DRILLS.map((drill) => (
            <button
              key={drill.id}
              className="drill-card"
              onClick={() => onStartDrill(drill)}
              disabled={disabled}
            >
              <div>
                <div className="drill-title">{drill.title}</div>
                <div className="drill-desc">
                  {drill.subtitle} · {drill.durationSec} 秒 · 目標 ≥ {drill.targetScore} 分
                </div>
              </div>
              <Play size={16} color="#e5a93c" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
