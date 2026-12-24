import type { DrillDefinition, ViolinString } from '../types/violin';

export const BEGINNER_DRILLS: DrillDefinition[] = [
  {
    id: 'scale-drill-d-major',
    category: 'scale',
    title: 'D 大調單八度按弦音階（初學第一把位）',
    subtitle: '左手腕平直 × 高2指把位音準',
    description:
      '跟隨上方四色指板與五線譜，在 D、A 兩弦練習標準 0–1–高2–3 指距的 D 大調音階與琶音，保持左手腕平直不塌腕。',
    durationSec: 26,
    focusMetrics: ['leftWrist', 'bowStraightness'],
    targetScore: 80,
    linkedScoreId: 'scale-d-major-1oct',
    fingerPatternTag: 'D·A弦 0-1-高2-3',
  },
  {
    id: 'scale-drill-a-major',
    category: 'scale',
    title: 'A 大調單八度按弦音階（A·E 弦換弦按弦）',
    subtitle: '左手腕平直 × A/E 弦手肘平面',
    description:
      '配合《小星星》對應調性，在 A、E 兩弦練習 0–1–高2–3 指距音階與琶音，注意轉到 E 弦時右手肘自然下沉。',
    durationSec: 26,
    focusMetrics: ['leftWrist', 'rightElbow'],
    targetScore: 80,
    linkedScoreId: 'scale-a-major-1oct',
    fingerPatternTag: 'A·E弦 0-1-高2-3',
  },
  {
    id: 'scale-drill-g-major-2oct',
    category: 'scale',
    title: 'G 大調雙八度四弦完整按弦音階',
    subtitle: '四弦手肘階梯 × 高低2指手型轉換',
    description:
      '橫跨 G、D、A、E 四條弦的完整雙八度音階：G/D 弦使用高2指（緊貼3指），換到 A/E 弦切換為低2指（緊貼1指）。',
    durationSec: 32,
    focusMetrics: ['leftWrist', 'rightElbow', 'bowStraightness'],
    targetScore: 78,
    linkedScoreId: 'scale-g-major-2oct',
    fingerPatternTag: '四弦 高2 ↔ 低2 切換',
  },
  {
    id: 'scale-drill-c-major-4th',
    category: 'scale',
    title: 'C 大調低2指與四指（小指）強化音階',
    subtitle: '4指延伸不塌腕 × 空弦同音校正',
    description:
      '專練 D/A 弦低2指以及 G/D/A 弦 4指（小指）按弦，並於高音處與相鄰空弦 E5 直接比對音準，強化小指獨立度。',
    durationSec: 24,
    focusMetrics: ['leftWrist', 'shoulder'],
    targetScore: 80,
    linkedScoreId: 'scale-c-major-4th-finger',
    fingerPatternTag: '低2指 × 4指獨立度',
  },
  {
    id: 'open-string-long-bow',
    category: 'posture',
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
    category: 'posture',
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
    category: 'posture',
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
    category: 'posture',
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
