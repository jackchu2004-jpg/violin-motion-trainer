import type { CoachFeedback, MetricKey, SessionSummary } from '../types/violin';

const METRIC_LABELS: Record<MetricKey, string> = {
  shoulder: '肩膀放鬆度',
  shoulderRest: '肩托與持琴位置',
  leftWrist: '左手腕平直度',
  bowHold: '握弓手法',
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
  shoulderRest: {
    issue:
      '偵測到頭部明顯側傾或琴頭下垂，這通常是肩托高度過低、位置偏後滑落，或沒有穩穩卡在左胸鎖骨與肩窩之間所造成。',
    drill:
      '先調整肩托腳高（可將靠胸側稍微調高 2–3mm）並微向內斜角固定，接著試著雙手自然下垂只靠頭部重量輕鬆夾住琴 5 秒，確認琴頭能維持水平不下墜。',
  },
  leftWrist: {
    issue:
      '左手腕有向內塌陷（俗稱「塌腕／握拳手型」）的趨勢，這會限制手指獨立按弦與未來換把位的靈活度。',
    drill:
      '把左手輕靠琴頸，想像手腕外側可以平放一支鉛筆而不滑落，維持手背與前臂成一直線，在空弦姿勢下保持 20 秒建立肌肉記憶。',
  },
  bowHold: {
    issue:
      '握弓手指出現僵直鎖死（特別是右手小指伸直或大拇指過緊緊捏），會導致運弓換弓生硬、弓尖容易發抖。',
    drill:
      '將弓桿立直在空中做 5 次「小指點頭（雨刷平衡）」練習：保持大拇指微彎頂住馬尾庫凹槽、小指指尖圓弧立於弓桿頂端，感受指關節的柔軟彈性。',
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
  const keys = (Object.keys(summary.metrics) as MetricKey[]).filter(
    (k) => Boolean(summary.metrics[k])
  );
  const entries = keys.map((key) => ({
    key,
    ...summary.metrics[key],
  }));

  const sortedByBest = [...entries].sort((a, b) => b.avgScore - a.avgScore);
  const best = sortedByBest[0];
  const worstList = [...entries]
    .sort((a, b) => a.avgScore - b.avgScore)
    .filter((item) => item.avgScore < 86 || item.alertRatio > 0.1)
    .slice(0, 2);

  const ms = summary.musicalSummary;
  const musicalHighlight =
    ms && ms.evaluatedNotes > 0
      ? `同時完成了「${ms.scoreTitle}」跟譜比對（音準 ${ms.intonationScore} 分、節拍 ${ms.rhythmScore} 分）。`
      : '';

  const highlightText = `這段 ${summary.durationSec.toFixed(0)} 秒的「${summary.modeName}」練習綜合姿勢分數達 ${summary.overallScore} 分！其中「${METRIC_LABELS[best.key]}」表現最穩健（平均 ${best.avgScore} 分）。${musicalHighlight}`;

  const focusLines: string[] = [];
  if (worstList.length === 0) {
    focusLines.push(
      '六大基本功姿勢（含肩托與握弓）都維持在綠燈理想區間，動作非常放鬆穩定！'
    );
  } else {
    worstList.forEach((item, idx) => {
      focusLines.push(
        `${idx + 1}. 【${METRIC_LABELS[item.key]}｜平均 ${item.avgScore} 分】${FIX_ADVICE[item.key].issue}`
      );
    });
  }

  if (ms && ms.evaluatedNotes > 0) {
    if (ms.intonationScore < 85 || ms.rhythmScore < 85) {
      const detail =
        ms.problemMeasures.length > 0 ? `重點小節：${ms.problemMeasures.slice(0, 2).join('、')}。` : '';
      focusLines.push(
        `• 【曲譜音準與節拍】${ms.pitchTendency}；${ms.rhythmTendency}。${detail}`
      );
    }
  }

  let drillText =
    worstList.length > 0
      ? FIX_ADVICE[worstList[0].key].drill
      : `在 ${summary.dominantString} 弦上進行 4 次「超慢速 6 秒全弓」練習，維持目前放鬆的肩托支撐與柔軟握弓。`;

  if (ms && ms.evaluatedNotes > 0 && (ms.intonationScore < 80 || ms.rhythmScore < 80)) {
    drillText += ` 接著把曲譜速度降到原速的 75%（約 ${Math.round(ms.originalBpm * 0.75)} BPM），跟著節拍器慢練出錯小節 2 遍。`;
  }

  const text = [
    `🌟 表現亮點`,
    highlightText,
    ``,
    `🎯 優先調整重點`,
    focusLines.join('\n'),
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
