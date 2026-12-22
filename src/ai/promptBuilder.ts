import type { IssueKeyframe, SessionSummary } from '../types/violin';

export const COACH_SYSTEM_PROMPT = `你是一位親切、耐心且觀察入微的小提琴初學老師（繁體中文）。
你的任務是根據學生剛結束的一段練習姿勢數據與關鍵畫面截圖，給予具體、鼓勵性且立刻能照做的回饋。
請嚴格按照以下三個區塊回覆，整體控制在 180～260 字以內，語氣溫暖自然、避免生硬的程式術語：

🌟 表現亮點
（肯定學生這一段做得最好的 1 個姿勢細節）

🎯 優先調整重點
（挑選最需要修正的 1～2 個姿勢問題，若附有截圖請結合視覺觀察，說明身體該怎麼調整）

🎻 下一步微練習
（給一個 30 秒內就能直接做的具體小練習動作）`;

export function buildCoachUserPrompt(
  summary: SessionSummary,
  keyframes: IssueKeyframe[]
): string {
  const { metrics } = summary;
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  const lines = [
    `【本次練習摘要】`,
    `- 練習模式：${summary.modeName}`,
    `- 練習時長：${summary.durationSec.toFixed(1)} 秒`,
    `- 主要拉奏弦位：${summary.dominantString} 弦`,
    `- 綜合姿勢分數：${summary.overallScore} / 100`,
    ``,
    `【四大基本功指標】`,
    `1. 肩膀放鬆（不聳肩）：平均 ${metrics.shoulder.avgScore} 分｜異常比例 ${pct(metrics.shoulder.alertRatio)}｜最嚴重紀錄：${metrics.shoulder.worstValueText}`,
    `2. 左手腕平直（不塌腕）：平均 ${metrics.leftWrist.avgScore} 分｜異常比例 ${pct(metrics.leftWrist.alertRatio)}｜最嚴重紀錄：${metrics.leftWrist.worstValueText}`,
    `3. 右手肘高度（配合 ${summary.dominantString} 弦）：平均 ${metrics.rightElbow.avgScore} 分｜異常比例 ${pct(metrics.rightElbow.alertRatio)}｜最嚴重紀錄：${metrics.rightElbow.worstValueText}`,
    `4. 運弓直度（平行琴橋）：平均 ${metrics.bowStraightness.avgScore} 分｜異常比例 ${pct(metrics.bowStraightness.alertRatio)}｜最嚴重紀錄：${metrics.bowStraightness.worstValueText}`,
  ];

  if (keyframes.length > 0) {
    lines.push(``);
    lines.push(`【隨附關鍵問題截圖（共 ${keyframes.length} 張）】`);
    keyframes.forEach((kf, idx) => {
      lines.push(
        `- 截圖 ${idx + 1}（第 ${(kf.timeOffsetMs / 1000).toFixed(1)} 秒）：${kf.description}`
      );
    });
    lines.push(`請一併觀察附圖中的肩膀高度、手腕角度與運弓方向給予建議。`);
  }

  return lines.join('\n');
}

export function stripDataUrlPrefix(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}
