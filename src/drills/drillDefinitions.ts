import type { DrillDefinition, ViolinString } from '../types/violin';

export const BEGINNER_DRILLS: DrillDefinition[] = [
  {
    id: 'open-string-long-bow',
    title: '空弦長弓 60 秒穩定挑戰',
    subtitle: '運弓直度 × 肩膀放鬆',
    description:
      '鎖定 A 弦慢拉均勻全弓，對準螢幕垂直參考線保持弓毛平行琴橋，同時避免聳肩。',
    durationSec: 60,
    focusMetrics: ['bowStraightness', 'shoulder'],
    targetScore: 78,
    defaultString: 'A',
  },
  {
    id: 'shoulder-rest-bow-hold',
    title: '肩托持琴與法比派握弓穩定挑戰',
    subtitle: '肩托位置 × 握弓手法',
    description:
      '保持頭部自然直立不歪斜、琴頭水平托穩（確認肩托未滑脫），同時讓右手小指彎曲、大拇指放鬆握弓。',
    durationSec: 50,
    focusMetrics: ['shoulderRest', 'bowHold'],
    targetScore: 80,
    defaultString: 'A',
  },
  {
    id: 'relaxed-hold-check',
    title: '夾琴放鬆與左手腕定型',
    subtitle: '肩膀放鬆 × 左手腕平直',
    description:
      '專注建立無張力的持琴手型：雙肩自然沉於金色基準線下，左手腕維持與前臂成一直線不塌腕。',
    durationSec: 45,
    focusMetrics: ['shoulder', 'leftWrist'],
    targetScore: 82,
    defaultString: 'D',
  },
  {
    id: 'four-string-staircase',
    title: 'G → D → A → E 四弦手肘階梯',
    subtitle: '右手肘平面 × 換弦流暢度',
    description:
      '每 20 秒依序切換 G、D、A、E 四條弦，體會右手肘由高到低的四段階梯平面與穩定運弓。',
    durationSec: 80,
    focusMetrics: ['rightElbow', 'bowStraightness'],
    targetScore: 76,
    defaultString: 'G',
    steps: [
      { label: '第 1 階：G 弦（高平面）', targetString: 'G', durationSec: 20 },
      { label: '第 2 階：D 弦（中高平面）', targetString: 'D', durationSec: 20 },
      { label: '第 3 階：A 弦（中低平面）', targetString: 'A', durationSec: 20 },
      { label: '第 4 階：E 弦（低平面）', targetString: 'E', durationSec: 20 },
    ],
  },
];

export function getDrillStepAt(
  drill: DrillDefinition,
  elapsedSec: number
): { label: string; targetString?: ViolinString; stepIndex: number } | null {
  if (!drill.steps || drill.steps.length === 0) {
    return null;
  }
  let acc = 0;
  for (let i = 0; i < drill.steps.length; i++) {
    acc += drill.steps[i].durationSec;
    if (elapsedSec < acc) {
      return {
        label: drill.steps[i].label,
        targetString: drill.steps[i].targetString,
        stepIndex: i,
      };
    }
  }
  const last = drill.steps[drill.steps.length - 1];
  return {
    label: last.label,
    targetString: last.targetString,
    stepIndex: drill.steps.length - 1,
  };
}
