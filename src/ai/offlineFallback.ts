import type { CoachFeedback, MetricKey, SessionSummary } from '../types/violin';

const METRIC_LABELS: Record<MetricKey, string> = {
  shoulder: '肩膀放鬆度',
  leftWrist: '左手腕平直度',
  rightElbow: '右手肘高度',
  bowStraightness: '運弓直度',
};

const FIX_ADVICE: Record<MetricKey, { issue: string; drill: string }> = {
  shoulder: {
    issue:
      '練習過程中出現聳肩或頸部用力緊繃的現象。夾琴時請把琴自然「放」在鎖骨上，用頭部的自然重量輕輕壓住腮托，而不是把左肩往上頂去迎合琴身。',
    drill:
      '放下弓，先做 3 次深呼吸吐氣讓雙肩完全沉下，對著鏡子只用左手持琴維持 15 秒，確認肩膀始終停在金色基準虛線以下。',
  },
  leftWrist: {
    issue:
      '左手腕有向內塌陷（俗稱「塌腕／握拳手型」）的趨勢，這會限制手指獨立按弦與未來換把位的靈活度。',
    drill:
      '把左手輕靠琴頸，想像手腕外側可以平放一支鉛筆而不滑落，維持手背與前臂成一直線，在空弦姿勢下保持 20 秒建立肌肉記憶。',
  },
  rightElbow: {
    issue:
      '右手肘高度與目前拉奏的弦面略有落差。小提琴四條弦就像四層樓梯（G 弦最高、E 弦最低），手肘必須先對齊該弦的平面再運弓。',
    drill:
      '先不出聲，將弓輕放在目標弦上，上下緩慢微調右手肘感受手腕與前臂呈同一平面，接著拉 4 次慢速空弦長弓。',
  },
  bowStraightness: {
    issue:
      '運弓軌跡在接近弓尖或弓根時出現偏斜，容易導致音色發虛或碰到鄰弦。下弓到中弓之後，前臂需自然往前外側打開，手腕微向前推以維持弓毛與琴橋平行。',
    drill:
      '對著螢幕上的白色垂直參考虛線，只用中弓區段慢拉 5 次空弦（每弓 4 秒），專注讓右手腕軌跡緊貼直線移動。',
  },
};

export function generateOfflineFeedback(
  summary: SessionSummary,
  fallbackReason?: string
): CoachFeedback {
  const entries = (Object.keys(summary.metrics) as MetricKey[]).map((key) => ({
    key,
    ...summary.metrics[key],
  }));

  const sortedByBest = [...entries].sort((a, b) => b.avgScore - a.avgScore);
  const best = sortedByBest[0];
  const worstList = [...entries]
    .sort((a, b) => a.avgScore - b.avgScore)
    .filter((item) => item.avgScore < 86 || item.alertRatio > 0.1)
    .slice(0, 2);

  const highlightText = `這段 ${summary.durationSec.toFixed(0)} 秒的「${summary.modeName}」練習綜合分數達 ${summary.overallScore} 分！其中「${METRIC_LABELS[best.key]}」表現最穩健（平均 ${best.avgScore} 分），為音色與動作打下了很好的基礎。`;

  let focusText: string;
  let drillText: string;

  if (worstList.length === 0) {
    focusText =
      '四大基本功都維持在綠燈理想區間，沒有明顯的代償或緊繃動作！接下來可以試著把弓速放得更慢、拉滿全弓，觀察弓根與弓尖換弓瞬間是否同樣平穩。';
    drillText = `在 ${summary.dominantString} 弦上進行 4 次「超慢速 6 秒全弓」練習，全程保持目前放鬆的肩膀與筆直手腕。`;
  } else {
    focusText = worstList
      .map(
        (item, idx) =>
          `${idx + 1}. 【${METRIC_LABELS[item.key]}｜平均 ${item.avgScore} 分】${FIX_ADVICE[item.key].issue}`
      )
      .join('\n');
    drillText = FIX_ADVICE[worstList[0].key].drill;
  }

  const text = [
    `🌟 表現亮點`,
    highlightText,
    ``,
    `🎯 優先調整重點`,
    focusText,
    ``,
    `🎻 下一步微練習`,
    drillText,
  ].join('\n');

  return {
    id: `fb-${Date.now()}`,
    createdAt: Date.now(),
    text,
    providerUsed: 'offline',
    modelName: '內建規則教練',
    fallbackReason,
  };
}
