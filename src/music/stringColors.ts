import type { ViolinString } from '../types/violin';

export interface StringColorTheme {
  primary: string;
  light: string;
  softBg: string;
  label: string;
  thickness: number;
}

/**
 * Teaching-app style 4-string color coding (distinct from #22c55e in-tune green
 * and #ef4444 out-of-tune red so string identity and pitch accuracy never collide).
 */
export const STRING_COLORS: Record<ViolinString, StringColorTheme> = {
  G: {
    primary: '#a855f7',
    light: '#d8b4fe',
    softBg: 'rgba(168, 85, 247, 0.2)',
    label: 'G 弦',
    thickness: 3.5,
  },
  D: {
    primary: '#38bdf8',
    light: '#bae6fd',
    softBg: 'rgba(56, 189, 248, 0.2)',
    label: 'D 弦',
    thickness: 2.8,
  },
  A: {
    primary: '#fb923c',
    light: '#fed7aa',
    softBg: 'rgba(251, 146, 60, 0.2)',
    label: 'A 弦',
    thickness: 2.1,
  },
  E: {
    primary: '#f472b6',
    light: '#fbcfe8',
    softBg: 'rgba(244, 114, 182, 0.2)',
    label: 'E 弦',
    thickness: 1.5,
  },
};

export const FINGERBOARD_STRINGS_TOP_TO_BOTTOM: ViolinString[] = ['E', 'A', 'D', 'G'];
export const STRINGS_LOW_TO_HIGH: ViolinString[] = ['G', 'D', 'A', 'E'];
