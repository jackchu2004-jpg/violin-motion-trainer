import type { PitchResult, ScoreNote, ViolinString } from '../types/violin';
import { assignViolinStringAndFinger, midiToNoteName } from '../music/noteUtils';
import {
  FINGERBOARD_STRINGS_TOP_TO_BOTTOM,
  STRING_COLORS,
  STRINGS_LOW_TO_HIGH,
} from '../music/stringColors';

interface ViolinFingerboardProps {
  targetNote: ScoreNote | null;
  nextNote: ScoreNote | null;
  latestPitch: PitchResult;
  liveCentsError: number | null;
  isScorePlaying: boolean;
}

const NUT_X = 104;
const OPEN_X = 78;
const BOARD_END_X = 748;
const MAX_DISPLAY_SEMITONES = 10;

function semitoneToX(semitone: number): number {
  if (semitone <= 0) return OPEN_X;
  const clamped = Math.min(MAX_DISPLAY_SEMITONES, semitone);
  const usable = BOARD_END_X - NUT_X;
  return NUT_X + (clamped / MAX_DISPLAY_SEMITONES) * usable;
}

const TAPE_GUIDES: Array<{ semi: number; label: string; isMainTape: boolean }> = [
  { semi: 1, label: '低1', isMainTape: false },
  { semi: 2, label: '1指線', isMainTape: true },
  { semi: 3, label: '低2', isMainTape: false },
  { semi: 4, label: '2指線', isMainTape: true },
  { semi: 5, label: '3指線', isMainTape: true },
  { semi: 6, label: '高3', isMainTape: false },
  { semi: 7, label: '4指線', isMainTape: true },
];

export function ViolinFingerboard({
  targetNote,
  nextNote,
  latestPitch,
  liveCentsError,
  isScorePlaying,
}: ViolinFingerboardProps) {
  // Determine active placement: target score note when playing, or live detected pitch during free play
  const activeMidi =
    isScorePlaying && targetNote && !targetNote.isRest
      ? targetNote.midi
      : !isScorePlaying && latestPitch.midiNote !== null && latestPitch.midiNote !== undefined
        ? latestPitch.midiNote
        : null;

  const activePlacement =
    activeMidi !== null
      ? assignViolinStringAndFinger(
          activeMidi,
          isScorePlaying && targetNote && !targetNote.isRest
            ? targetNote.recommendedString
            : undefined
        )
      : null;
  const activePitchName =
    isScorePlaying && targetNote && !targetNote.isRest
      ? targetNote.pitchName
      : activeMidi !== null
        ? midiToNoteName(activeMidi)
        : null;

  const nextPlacement =
    nextNote && !nextNote.isRest
      ? assignViolinStringAndFinger(nextNote.midi, nextNote.recommendedString)
      : null;

  const stringYMap: Record<ViolinString, number> = {
    E: 42,
    A: 68,
    D: 94,
    G: 120,
  };

  // Compute live pitch micro-offset cursor along the active string when playing a score
  const showLivePitchCursor =
    isScorePlaying &&
    activePlacement !== null &&
    liveCentsError !== null &&
    Math.abs(liveCentsError) <= 110;
  const liveCursorX =
    showLivePitchCursor && activePlacement
      ? Math.max(
          OPEN_X - 10,
          Math.min(
            BOARD_END_X,
            semitoneToX(activePlacement.semitoneOffset) +
              (liveCentsError! / 100) * ((BOARD_END_X - NUT_X) / MAX_DISPLAY_SEMITONES)
          )
        )
      : null;

  return (
    <div className="fingerboard-card">
      {/* Top Bar: 4-String Color Legend + Active Finger Guidance */}
      <div className="fingerboard-header">
        <div className="string-legend-group">
          {STRINGS_LOW_TO_HIGH.map((str) => {
            const theme = STRING_COLORS[str];
            const isActive = activePlacement?.string === str;
            return (
              <span
                key={str}
                className="string-legend-pill"
                style={{
                  borderColor: isActive ? theme.primary : 'rgba(255,255,255,0.1)',
                  background: isActive ? theme.softBg : 'rgba(255,255,255,0.03)',
                  color: isActive ? theme.light : 'var(--text-secondary)',
                }}
              >
                <span
                  className="string-color-dot"
                  style={{ background: theme.primary }}
                />
                {theme.label}
              </span>
            );
          })}
        </div>

        <div className="fingerboard-status-text">
          {isScorePlaying && targetNote?.isRest ? (
            <span>
              休止符（不拉奏）
              {nextNote && nextPlacement && (
                <span style={{ color: STRING_COLORS[nextPlacement.string].light, marginLeft: 8 }}>
                  下一音預備：{nextPlacement.string} 弦 {nextPlacement.fingerLabel} 指 ({nextNote.pitchName})
                </span>
              )}
            </span>
          ) : activePlacement && activePitchName ? (
            <span>
              <strong style={{ color: STRING_COLORS[activePlacement.string].light }}>
                {isScorePlaying ? '目前按弦：' : '即時偵測：'}
                {activePlacement.string} 弦 · {activePlacement.fingerLabel} 指（{activePitchName}）
              </strong>
              <span style={{ color: 'var(--text-secondary)', marginLeft: 8 }}>
                {activePlacement.positionHint}
              </span>
              {isScorePlaying && nextNote && nextPlacement && (
                <span style={{ color: 'var(--text-muted)', marginLeft: 10 }}>
                  ｜ 下一音：{nextPlacement.string}弦 {nextPlacement.fingerLabel}指
                </span>
              )}
            </span>
          ) : (
            <span style={{ color: 'var(--text-secondary)' }}>
              開始跟譜或拉奏時，指板會以四弦專屬顏色即時標示按弦位置與把位線
            </span>
          )}
        </div>
      </div>

      {/* Ebony Violin Fingerboard SVG */}
      <div className="fingerboard-svg-wrap">
        <svg viewBox="0 0 780 154" style={{ width: '100%', height: 'auto', display: 'block' }}>
          <defs>
            <linearGradient id="ebonyGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1c202a" />
              <stop offset="50%" stopColor="#11141c" />
              <stop offset="100%" stopColor="#1b1f29" />
            </linearGradient>
          </defs>

          {/* Fingerboard ebony body */}
          <rect
            x={NUT_X}
            y={26}
            width={BOARD_END_X - NUT_X + 16}
            height={110}
            rx={8}
            fill="url(#ebonyGrad)"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth={1.2}
          />

          {/* Open string zone backdrop */}
          <rect
            x={58}
            y={26}
            width={NUT_X - 58}
            height={110}
            rx={6}
            fill="rgba(255,255,255,0.03)"
          />

          {/* Nut (弦枕) */}
          <rect x={NUT_X - 3} y={24} width={6} height={114} rx={2} fill="#e5a93c" />
          <text
            x={OPEN_X}
            y={18}
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="10.5"
            fontWeight="600"
            fontFamily="Noto Sans TC, sans-serif"
          >
            空弦 0
          </text>
          <text
            x={NUT_X}
            y={149}
            textAnchor="middle"
            fill="#e5a93c"
            fontSize="10"
            fontFamily="Noto Sans TC, sans-serif"
          >
            弦枕
          </text>

          {/* Beginner Finger Tape Guide Lines */}
          {TAPE_GUIDES.map((g) => {
            const x = semitoneToX(g.semi);
            return (
              <g key={g.semi}>
                <line
                  x1={x}
                  y1={28}
                  x2={x}
                  y2={134}
                  stroke={
                    g.isMainTape
                      ? 'rgba(244, 201, 107, 0.34)'
                      : 'rgba(255, 255, 255, 0.1)'
                  }
                  strokeWidth={g.isMainTape ? 1.8 : 1}
                  strokeDasharray={g.isMainTape ? '4 3' : '2 4'}
                />
                <text
                  x={x}
                  y={18}
                  textAnchor="middle"
                  fill={g.isMainTape ? '#f4c96b' : '#64748b'}
                  fontSize="10.5"
                  fontWeight={g.isMainTape ? '700' : '500'}
                  fontFamily="Noto Sans TC, sans-serif"
                >
                  {g.label}
                </text>
              </g>
            );
          })}

          {/* Direction hint toward bridge */}
          <text
            x={BOARD_END_X + 6}
            y={149}
            textAnchor="end"
            fill="#64748b"
            fontSize="10"
            fontFamily="Noto Sans TC, sans-serif"
          >
            往琴橋方向（音更高 ♯） →
          </text>

          {/* 4 Color-Coded Violin Strings */}
          {FINGERBOARD_STRINGS_TOP_TO_BOTTOM.map((str) => {
            const y = stringYMap[str];
            const theme = STRING_COLORS[str];
            const isActive = activePlacement?.string === str;

            return (
              <g key={str}>
                {/* Left String Label Pill */}
                <rect
                  x={10}
                  y={y - 10}
                  width={42}
                  height={20}
                  rx={6}
                  fill={isActive ? theme.primary : theme.softBg}
                  stroke={theme.primary}
                  strokeWidth={isActive ? 1.5 : 1}
                />
                <text
                  x={31}
                  y={y + 4}
                  textAnchor="middle"
                  fill={isActive ? '#0d0f14' : theme.light}
                  fontSize="11"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, sans-serif"
                >
                  {str} 弦
                </text>

                {/* Active String Glow */}
                {isActive && (
                  <line
                    x1={58}
                    y1={y}
                    x2={BOARD_END_X + 14}
                    y2={y}
                    stroke={theme.primary}
                    strokeOpacity={0.35}
                    strokeWidth={theme.thickness + 6}
                    strokeLinecap="round"
                  />
                )}

                {/* String Wire */}
                <line
                  x1={58}
                  y1={y}
                  x2={BOARD_END_X + 14}
                  y2={y}
                  stroke={theme.primary}
                  strokeOpacity={isActive ? 1 : 0.62}
                  strokeWidth={theme.thickness}
                  strokeLinecap="round"
                />
              </g>
            );
          })}

          {/* Next Note Upcoming Ghost Marker (預備下一音) */}
          {isScorePlaying &&
            nextPlacement &&
            nextNote &&
            (!activePlacement ||
              nextPlacement.string !== activePlacement.string ||
              nextPlacement.semitoneOffset !== activePlacement.semitoneOffset) && (
              <g>
                <circle
                  cx={semitoneToX(nextPlacement.semitoneOffset)}
                  cy={stringYMap[nextPlacement.string]}
                  r={11}
                  fill="rgba(13, 15, 20, 0.72)"
                  stroke={STRING_COLORS[nextPlacement.string].primary}
                  strokeWidth={1.8}
                  strokeDasharray="3 2"
                />
                <text
                  x={semitoneToX(nextPlacement.semitoneOffset)}
                  y={stringYMap[nextPlacement.string] + 3.5}
                  textAnchor="middle"
                  fill={STRING_COLORS[nextPlacement.string].light}
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, Noto Sans TC, sans-serif"
                >
                  {nextPlacement.fingerLabel}
                </text>
              </g>
            )}

          {/* Active Target Pressing Marker */}
          {activePlacement && activePitchName && (
            <g>
              <circle
                cx={semitoneToX(activePlacement.semitoneOffset)}
                cy={stringYMap[activePlacement.string]}
                r={17}
                fill={STRING_COLORS[activePlacement.string].primary}
                fillOpacity={0.25}
              />
              <circle
                cx={semitoneToX(activePlacement.semitoneOffset)}
                cy={stringYMap[activePlacement.string]}
                r={12.5}
                fill={STRING_COLORS[activePlacement.string].primary}
                stroke="#ffffff"
                strokeWidth={2}
              />
              <text
                x={semitoneToX(activePlacement.semitoneOffset)}
                y={stringYMap[activePlacement.string] + 4}
                textAnchor="middle"
                fill="#0b0e14"
                fontSize="10.5"
                fontWeight="800"
                fontFamily="JetBrains Mono, Noto Sans TC, sans-serif"
              >
                {activePlacement.fingerLabel}
              </text>
              {/* Note name pill above dot */}
              <rect
                x={semitoneToX(activePlacement.semitoneOffset) - 18}
                y={stringYMap[activePlacement.string] - 28}
                width={36}
                height={15}
                rx={4}
                fill="rgba(13, 15, 20, 0.9)"
                stroke={STRING_COLORS[activePlacement.string].primary}
                strokeWidth={1}
              />
              <text
                x={semitoneToX(activePlacement.semitoneOffset)}
                y={stringYMap[activePlacement.string] - 17.5}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="9.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, sans-serif"
              >
                {activePitchName}
              </text>
            </g>
          )}

          {/* Live Played Pitch Micro-Offset Cursor on Active String */}
          {liveCursorX !== null && activePlacement && liveCentsError !== null && (
            <g>
              <circle
                cx={liveCursorX}
                cy={stringYMap[activePlacement.string]}
                r={5.5}
                fill={
                  Math.abs(liveCentsError) <= 18
                    ? '#22c55e'
                    : Math.abs(liveCentsError) <= 42
                      ? '#f59e0b'
                      : '#ef4444'
                }
                stroke="#0d0f14"
                strokeWidth={1.6}
              />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
