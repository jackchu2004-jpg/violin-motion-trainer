import type {
  CalibrationProfile,
  FrameMetrics,
  MetricEvaluation,
  NormalizedLandmark,
  PostureStatus,
  SensitivityLevel,
  ViolinString,
} from '../types/violin';
import { dist2D, POSE_IDX } from './calibration';

export interface WristTrailPoint {
  x: number;
  y: number;
  z: number;
  timestamp: number;
}

const SENSITIVITY_MULT: Record<SensitivityLevel, number> = {
  relaxed: 1.25,
  standard: 1.0,
  strict: 0.78,
};

export const STRING_ELBOW_TARGETS: Record<
  ViolinString,
  { min: number; max: number; label: string }
> = {
  G: { min: 62, max: 88, label: 'G 弦（高平面）' },
  D: { min: 46, max: 70, label: 'D 弦（中高平面）' },
  A: { min: 30, max: 55, label: 'A 弦（中低平面）' },
  E: { min: 15, max: 40, label: 'E 弦（低平面）' },
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function angleBetweenVectors2D(
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const magA = Math.hypot(ax, ay);
  const magB = Math.hypot(bx, by);
  if (magA < 1e-6 || magB < 1e-6) return 180;
  const cos = clamp((ax * bx + ay * by) / (magA * magB), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Interior angle at point B formed by A -> B -> C (in degrees, 0..180).
 */
export function jointAngle2D(
  a: NormalizedLandmark,
  b: NormalizedLandmark,
  c: NormalizedLandmark
): number {
  return angleBetweenVectors2D(a.x - b.x, a.y - b.y, c.x - b.x, c.y - b.y);
}

/**
 * Evaluates shoulder relaxation (shrugging / ear-to-shoulder compression).
 */
export function evaluateShoulders(
  pose: NormalizedLandmark[],
  calibration: CalibrationProfile | null,
  sensitivity: SensitivityLevel = 'standard'
): MetricEvaluation {
  const mult = SENSITIVITY_MULT[sensitivity];
  const lShoulder = pose[POSE_IDX.LEFT_SHOULDER];
  const rShoulder = pose[POSE_IDX.RIGHT_SHOULDER];
  const lEar = pose[POSE_IDX.LEFT_EAR];
  const rEar = pose[POSE_IDX.RIGHT_EAR];

  const sw = Math.max(dist2D(lShoulder, rShoulder), 0.08);
  const currLeftRatio = dist2D(lEar, lShoulder) / sw;
  const currRightRatio = dist2D(rEar, rShoulder) / sw;

  const baseLeftRatio = calibration?.leftEarShoulderDist ?? 0.56;
  const baseRightRatio = calibration?.rightEarShoulderDist ?? 0.56;

  // Compression: positive when shoulder moves closer to ear
  const leftCompression = (baseLeftRatio - currLeftRatio) / Math.max(baseLeftRatio, 0.2);
  const rightCompression = (baseRightRatio - currRightRatio) / Math.max(baseRightRatio, 0.2);

  // Vertical rise (image y decreases upward)
  const leftRise = calibration ? (calibration.leftShoulderY - lShoulder.y) / sw : 0;
  const rightRise = calibration ? (calibration.rightShoulderY - rShoulder.y) / sw : 0;

  const leftTension = Math.max(leftCompression, leftRise * 1.4);
  const rightTension = Math.max(rightCompression, rightRise * 1.4);
  const maxTension = Math.max(0, leftTension, rightTension);

  const warnThresh = 0.12 * mult;
  const alertThresh = 0.23 * mult;

  let status: PostureStatus = 'good';
  let hint = '雙肩自然下沉，放鬆度佳';
  if (maxTension >= alertThresh) {
    status = 'alert';
    hint =
      leftTension >= rightTension
        ? '左肩明顯聳起！請吐氣放下，勿用力夾琴'
        : '右肩聳起緊繃！請讓右上臂自然下垂';
  } else if (maxTension >= warnThresh) {
    status = 'warning';
    hint =
      leftTension >= rightTension
        ? '左肩略微抬高，注意頸部與肩膀放鬆'
        : '右肩稍有緊繃，輕輕往下放鬆';
  }

  const score = Math.round(
    clamp(100 - (maxTension / Math.max(alertThresh * 1.35, 0.05)) * 80, 15, 100)
  );
  const pct = Math.round(maxTension * 100);

  return {
    key: 'shoulder',
    label: '肩膀放鬆',
    status,
    score,
    valueText: pct > 0 ? `抬升 +${pct}%` : '基準平穩',
    hint,
    rawValue: maxTension,
  };
}

/**
 * Evaluates shoulder rest placement & violin hold stability continuously during playing:
 * - Head/neck lateral tilt (too much left tilt indicates shoulder rest is too low or slipping back)
 * - Violin scroll elevation / drooping (left wrist dropping far below left shoulder while holding violin)
 */
export function evaluateShoulderRest(
  pose: NormalizedLandmark[],
  _calibration: CalibrationProfile | null,
  sensitivity: SensitivityLevel = 'standard'
): MetricEvaluation {
  const mult = SENSITIVITY_MULT[sensitivity];
  const lEar = pose[POSE_IDX.LEFT_EAR];
  const rEar = pose[POSE_IDX.RIGHT_EAR];
  const lShoulder = pose[POSE_IDX.LEFT_SHOULDER];
  const rShoulder = pose[POSE_IDX.RIGHT_SHOULDER];
  const lWrist = pose[POSE_IDX.LEFT_WRIST];

  const sw = Math.max(dist2D(lShoulder, rShoulder), 0.08);

  // In unmirrored camera space: subject's left ear has larger x than right ear.
  // Positive headTiltDeg means head tilts toward subject's LEFT shoulder (lEar.y > rEar.y).
  const dxEar = Math.max(0.02, Math.abs(lEar.x - rEar.x));
  const dyEar = lEar.y - rEar.y;
  const headTiltDeg = (Math.atan2(dyEar, dxEar) * 180) / Math.PI;

  const leftWarn = 18 * mult;
  const leftAlert = 26 * mult;
  const rightWarn = -14 * mult;
  const rightAlert = -22 * mult;

  // Check violin scroll drop when left hand is raised in playing zone
  const isHoldingViolin = lWrist && lWrist.y < lShoulder.y + 0.55 * sw;
  const scrollDropRatio = isHoldingViolin ? (lWrist.y - lShoulder.y) / sw : 0;
  const droopWarn = 0.2 * mult;
  const droopAlert = 0.32 * mult;

  let status: PostureStatus = 'good';
  let hint = '肩托支撐與持琴水平角度穩定';
  let penalty = 0;

  if (headTiltDeg >= leftAlert) {
    status = 'alert';
    hint = '頭部過度左傾夾琴！請檢查肩托高度是否過低或位置偏後';
    penalty = Math.max(penalty, 46 + (headTiltDeg - leftAlert) * 1.4);
  } else if (headTiltDeg <= rightAlert) {
    status = 'alert';
    hint = '頭部向右偏斜，請確認腮托與肩托支撐是否貼合鎖骨';
    penalty = Math.max(penalty, 44 + (rightAlert - headTiltDeg) * 1.4);
  } else if (headTiltDeg >= leftWarn) {
    status = 'warning';
    hint = '頭部略向左歪，試著微調肩托腳高讓頸部自然直立';
    penalty = Math.max(penalty, 18 + (headTiltDeg - leftWarn) * 2.2);
  } else if (headTiltDeg <= rightWarn) {
    status = 'warning';
    hint = '頭部微向右偏，確認肩托是否居中穩固貼合左胸鎖骨';
    penalty = Math.max(penalty, 18 + (rightWarn - headTiltDeg) * 2.2);
  }

  if (isHoldingViolin && scrollDropRatio >= droopAlert) {
    status = 'alert';
    hint = '琴頭明顯下垂！請確認肩托未滑落並將琴身水平托穩';
    penalty = Math.max(penalty, 48 + (scrollDropRatio - droopAlert) * 120);
  } else if (isHoldingViolin && scrollDropRatio >= droopWarn) {
    if (status === 'good') status = 'warning';
    if (penalty < 20) {
      hint = '琴頭略微下沉，請微調肩托位置托高琴身';
    }
    penalty = Math.max(penalty, 22 + (scrollDropRatio - droopWarn) * 110);
  }

  const score = Math.round(clamp(100 - penalty, 15, 100));
  const absTilt = Math.round(Math.abs(headTiltDeg));
  const valueText =
    isHoldingViolin && scrollDropRatio >= droopWarn
      ? `琴頭垂 ${Math.round(scrollDropRatio * 100)}%`
      : `頭傾 ${absTilt}°`;

  return {
    key: 'shoulderRest',
    label: '肩托與持琴',
    status,
    score,
    valueText,
    hint,
    rawValue: headTiltDeg,
  };
}

/**
 * Evaluates left wrist straightness (anti-collapse / pancake wrist).
 */
export function evaluateLeftWrist(
  pose: NormalizedLandmark[],
  leftHand: NormalizedLandmark[] | undefined,
  sensitivity: SensitivityLevel = 'standard'
): MetricEvaluation {
  const mult = SENSITIVITY_MULT[sensitivity];
  const lElbow = pose[POSE_IDX.LEFT_ELBOW];
  const lWrist = pose[POSE_IDX.LEFT_WRIST];
  const handPoint =
    leftHand && leftHand.length > 9
      ? leftHand[9] // Middle finger MCP
      : pose[POSE_IDX.LEFT_INDEX];

  if (!lElbow || !lWrist || !handPoint) {
    return {
      key: 'leftWrist',
      label: '左手腕平直',
      status: 'good',
      score: 90,
      valueText: '--°',
      hint: '等待偵測左手位置',
      rawValue: 175,
    };
  }

  const angle = jointAngle2D(lElbow, lWrist, handPoint);
  const dev = Math.max(0, 180 - angle);
  const warnDev = 22 * mult;
  const alertDev = 32 * mult;

  let status: PostureStatus = 'good';
  let hint = '左手腕與前臂成一直線，手型漂亮';
  if (dev >= alertDev) {
    status = 'alert';
    hint = '左手明顯塌腕！請將手腕放平，與前臂保持筆直';
  } else if (dev >= warnDev) {
    status = 'warning';
    hint = '左手腕微折，留意不要頂住琴頸';
  }

  const score = Math.round(
    clamp(100 - (dev / Math.max(alertDev * 1.4, 1)) * 82, 15, 100)
  );

  return {
    key: 'leftWrist',
    label: '左手腕平直',
    status,
    score,
    valueText: `${Math.round(angle)}°`,
    hint,
    rawValue: angle,
  };
}

/**
 * Evaluates Franco-Belgian bow hold posture continuously at playing distance:
 * - Uses 21-joint MediaPipe rightHandLandmarks when detected (curved pinky, flexible thumb, natural spread)
 * - Falls back to right wrist flexion/arch check via Pose landmarks when fingers are blurred during fast strokes
 */
export function evaluateBowHold(
  pose: NormalizedLandmark[],
  rightHand: NormalizedLandmark[] | undefined,
  _isBowing: boolean,
  sensitivity: SensitivityLevel = 'standard'
): MetricEvaluation {
  const mult = SENSITIVITY_MULT[sensitivity];

  if (rightHand && rightHand.length >= 21) {
    const handSize = Math.max(dist2D(rightHand[0], rightHand[9]), 0.025);

    // 1. Pinky curvature (17 -> 18 -> 20): Franco-Belgian pinky rests curved on stick (< 164 deg)
    const pinkyAngle = jointAngle2D(rightHand[17], rightHand[18], rightHand[20]);
    // 2. Thumb bend (1 -> 2 -> 4) & thumb-to-middle-PIP gap
    const thumbAngle = jointAngle2D(rightHand[1], rightHand[2], rightHand[4]);
    const thumbMidGap = dist2D(rightHand[4], rightHand[10]) / handSize;
    // 3. Natural finger spread (index tip 8 to pinky tip 20)
    const fingerSpread = dist2D(rightHand[8], rightHand[20]) / handSize;

    const pinkyWarn = 164 - (1 - mult) * 6;
    const pinkyAlert = 173 - (1 - mult) * 4;
    const thumbAlert = 174 - (1 - mult) * 4;
    const spreadWarn = 0.36 / mult;

    let status: PostureStatus = 'good';
    let hint = '握弓手指自然彎曲、小指與拇指放鬆良好';
    let penalty = 0;

    if (pinkyAngle >= pinkyAlert) {
      status = 'alert';
      hint = '右手小指伸直鎖死！請讓小指自然彎曲立在弓桿頂端平衡';
      penalty = Math.max(penalty, 46 + (pinkyAngle - pinkyAlert) * 2.5);
    } else if (pinkyAngle >= pinkyWarn) {
      status = 'warning';
      hint = '右手小指略顯僵直，輕輕拱起指尖支撐弓重';
      penalty = Math.max(penalty, 20 + (pinkyAngle - pinkyWarn) * 2.4);
    }

    if (thumbAngle >= thumbAlert || thumbMidGap < 0.14 / mult) {
      status = 'alert';
      hint = '右手大拇指過於僵直緊捏！請保持微彎頂住馬尾庫凹槽';
      penalty = Math.max(penalty, 44);
    }

    if (fingerSpread < spreadWarn) {
      if (status === 'good') status = 'warning';
      if (penalty < 24) {
        hint = '握弓五指過度併攏如握拳！請適度拉開食指與小指間距';
      }
      penalty = Math.max(penalty, 24);
    }

    const score = Math.round(clamp(100 - penalty, 15, 100));
    return {
      key: 'bowHold',
      label: '握弓手法',
      status,
      score,
      valueText: `小指 ${Math.round(pinkyAngle)}°`,
      hint,
      rawValue: pinkyAngle,
    };
  }

  // Fallback when right hand fingers are temporarily too far/blurred: check right wrist flexion
  const rElbow = pose[POSE_IDX.RIGHT_ELBOW];
  const rWrist = pose[POSE_IDX.RIGHT_WRIST];
  const rIndex = pose[POSE_IDX.RIGHT_INDEX];

  if (!rElbow || !rWrist || !rIndex) {
    return {
      key: 'bowHold',
      label: '握弓手法',
      status: 'good',
      score: 90,
      valueText: '遠距追蹤',
      hint: '等待偵測右手握弓手型',
      rawValue: 165,
    };
  }

  const wristAngle = jointAngle2D(rElbow, rWrist, rIndex);
  const warnAngle = 140 / mult;
  const alertAngle = 128 / mult;

  let status: PostureStatus = 'good';
  let hint = '右手腕柔軟平順（持續追蹤握弓）';
  let penalty = 0;

  if (wristAngle < alertAngle) {
    status = 'alert';
    hint = '右手腕過度拱起緊繃！請放平手腕柔軟傳導手臂重量';
    penalty = 45 + (alertAngle - wristAngle) * 1.2;
  } else if (wristAngle < warnAngle) {
    status = 'warning';
    hint = '右手腕略微折角，留意運弓時保持手腕彈性';
    penalty = 20 + (warnAngle - wristAngle) * 1.5;
  }

  const score = Math.round(clamp(100 - penalty, 18, 100));
  return {
    key: 'bowHold',
    label: '握弓手法',
    status,
    score,
    valueText: `右腕 ${Math.round(wristAngle)}°`,
    hint,
    rawValue: wristAngle,
  };
}

/**
 * Evaluates right elbow elevation angle relative to the active violin string plane.
 */
export function evaluateRightElbow(
  pose: NormalizedLandmark[],
  activeString: ViolinString,
  sensitivity: SensitivityLevel = 'standard'
): MetricEvaluation {
  const mult = SENSITIVITY_MULT[sensitivity];
  const rShoulder = pose[POSE_IDX.RIGHT_SHOULDER];
  const rElbow = pose[POSE_IDX.RIGHT_ELBOW];

  const vx = rElbow.x - rShoulder.x;
  const vy = rElbow.y - rShoulder.y;
  const abductionDeg = angleBetweenVectors2D(vx, vy, 0, 1);

  const target = STRING_ELBOW_TARGETS[activeString];
  const buffer = 10 * mult;
  const alertMargin = 20 * mult;

  let status: PostureStatus = 'good';
  let hint = `符合 ${activeString} 弦手肘平面高度`;
  let errorDeg = 0;

  if (abductionDeg < target.min) {
    errorDeg = target.min - abductionDeg;
    if (errorDeg >= alertMargin) {
      status = 'alert';
      hint = `拉 ${activeString} 弦右手肘過低！請自然抬高對齊弦面`;
    } else if (errorDeg >= buffer * 0.5) {
      status = 'warning';
      hint = `拉 ${activeString} 弦手肘偏低，可再稍微抬高`;
    }
  } else if (abductionDeg > target.max) {
    errorDeg = abductionDeg - target.max;
    if (errorDeg >= alertMargin) {
      status = 'alert';
      hint = `拉 ${activeString} 弦右手肘過高！請自然放低避免僵硬`;
    } else if (errorDeg >= buffer * 0.5) {
      status = 'warning';
      hint = `拉 ${activeString} 弦手肘略高，稍微放鬆下沉`;
    }
  }

  const score = Math.round(
    clamp(100 - (errorDeg / Math.max(alertMargin * 1.5, 1)) * 80, 15, 100)
  );

  return {
    key: 'rightElbow',
    label: '右手肘高度',
    status,
    score,
    valueText: `${Math.round(abductionDeg)}° (${activeString}弦)`,
    hint,
    rawValue: abductionDeg,
  };
}

/**
 * Evaluates bow straightness from recent right-wrist trajectory linearity,
 * 3D depth drift, and perpendicularity to the estimated violin neck axis.
 */
export function evaluateBowStraightness(
  pose: NormalizedLandmark[],
  trail: WristTrailPoint[],
  sensitivity: SensitivityLevel = 'standard',
  previousScore = 92
): { evaluation: MetricEvaluation; isBowing: boolean; wristSpeed: number } {
  const mult = SENSITIVITY_MULT[sensitivity];
  const lShoulder = pose[POSE_IDX.LEFT_SHOULDER];
  const rShoulder = pose[POSE_IDX.RIGHT_SHOULDER];
  const lWrist = pose[POSE_IDX.LEFT_WRIST];
  const sw = Math.max(dist2D(lShoulder, rShoulder), 0.08);

  let wristSpeed = 0;
  if (trail.length >= 2) {
    const recent = trail.slice(-5);
    const dt = (recent[recent.length - 1].timestamp - recent[0].timestamp) / 1000;
    if (dt > 0.02) {
      let pathLen = 0;
      for (let i = 1; i < recent.length; i++) {
        pathLen += Math.hypot(recent[i].x - recent[i - 1].x, recent[i].y - recent[i - 1].y);
      }
      wristSpeed = pathLen / sw / dt;
    }
  }

  const isBowing = wristSpeed > 0.07;

  if (!isBowing || trail.length < 6) {
    return {
      isBowing,
      wristSpeed,
      evaluation: {
        key: 'bowStraightness',
        label: '運弓直度',
        status: 'good',
        score: Math.round(previousScore),
        valueText: isBowing ? '計算中' : '待機',
        hint: isBowing ? '正在追蹤運弓軌跡...' : '等待運弓動作（靜止不扣分）',
        rawValue: 0,
      },
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let meanX = 0;
  let meanY = 0;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const p of trail) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
    meanX += p.x;
    meanY += p.y;
  }
  meanX /= trail.length;
  meanY /= trail.length;

  const span = Math.hypot(maxX - minX, maxY - minY);
  if (span < sw * 0.16) {
    return {
      isBowing,
      wristSpeed,
      evaluation: {
        key: 'bowStraightness',
        label: '運弓直度',
        status: 'good',
        score: Math.round(previousScore),
        valueText: '小幅度',
        hint: '弓幅較小，試著拉開長弓',
        rawValue: 0,
      },
    };
  }

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of trail) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  sxx /= trail.length;
  syy /= trail.length;
  sxy /= trail.length;

  const trace = sxx + syy;
  const detTerm = Math.sqrt(Math.max(0, (sxx - syy) * (sxx - syy) + 4 * sxy * sxy));
  const lambdaMax = (trace + detTerm) / 2;
  const lambdaMin = Math.max(0, (trace - detTerm) / 2);

  const lateralRatio = Math.sqrt(lambdaMin) / Math.max(Math.sqrt(lambdaMax), 1e-4);

  let dirX = 1;
  let dirY = 0;
  if (Math.abs(sxy) > 1e-7 || Math.abs(lambdaMax - sxx) > 1e-7) {
    dirX = sxy;
    dirY = lambdaMax - sxx;
    if (Math.hypot(dirX, dirY) < 1e-7) {
      dirX = lambdaMax - syy;
      dirY = sxy;
    }
  }

  const neckX = lWrist.x - lShoulder.x;
  const neckY = lWrist.y - lShoulder.y;
  let angleToNeck = angleBetweenVectors2D(dirX, dirY, neckX, neckY);
  if (angleToNeck > 90) angleToNeck = 180 - angleToNeck;
  const angleDevDeg = Math.abs(90 - angleToNeck);

  const zSpread = (maxZ - minZ) / sw;

  const linearityPenalty = clamp((lateralRatio - 0.14 * mult) * 140, 0, 50);
  const anglePenalty = clamp((angleDevDeg - 18 * mult) * 1.4, 0, 40);
  const depthPenalty = clamp((zSpread - 0.55 * mult) * 30, 0, 25);

  const totalPenalty = linearityPenalty + anglePenalty + depthPenalty;
  const score = Math.round(clamp(100 - totalPenalty, 15, 100));

  let status: PostureStatus = 'good';
  let hint = '運弓軌跡平直，與琴橋平行度佳';
  if (score < 62) {
    status = 'alert';
    hint =
      angleDevDeg > 28 * mult
        ? '運弓角度偏斜！下弓至弓尖時手腕請往前推'
        : '運弓軌跡彎曲！請對準中弓方正角度直拉';
  } else if (score < 80) {
    status = 'warning';
    hint = '運弓略微偏移，留意前臂打開與手腕引導';
  }

  return {
    isBowing,
    wristSpeed,
    evaluation: {
      key: 'bowStraightness',
      label: '運弓直度',
      status,
      score,
      valueText: `偏移 ${Math.round(angleDevDeg)}°`,
      hint,
      rawValue: angleDevDeg,
    },
  };
}

export class BiomechanicsAnalyzer {
  private trail: WristTrailPoint[] = [];
  private smoothedScores: Record<string, number> = {
    shoulder: 95,
    shoulderRest: 95,
    leftWrist: 95,
    bowHold: 95,
    rightElbow: 95,
    bowStraightness: 95,
  };
  private readonly alpha = 0.35;
  private readonly windowMs = 1200;

  reset(): void {
    this.trail = [];
    this.smoothedScores = {
      shoulder: 95,
      shoulderRest: 95,
      leftWrist: 95,
      bowHold: 95,
      rightElbow: 95,
      bowStraightness: 95,
    };
  }

  getTrail(): WristTrailPoint[] {
    return this.trail;
  }

  analyze(
    pose: NormalizedLandmark[],
    options: {
      timestamp: number;
      activeString: ViolinString;
      calibration: CalibrationProfile | null;
      sensitivity: SensitivityLevel;
      leftHand?: NormalizedLandmark[];
      rightHand?: NormalizedLandmark[];
      worldPose?: NormalizedLandmark[];
    }
  ): FrameMetrics {
    const rWrist = pose[POSE_IDX.RIGHT_WRIST];
    const worldZ = options.worldPose?.[POSE_IDX.RIGHT_WRIST]?.z ?? rWrist.z;

    this.trail.push({
      x: rWrist.x,
      y: rWrist.y,
      z: worldZ,
      timestamp: options.timestamp,
    });

    const cutoff = options.timestamp - this.windowMs;
    while (this.trail.length > 0 && this.trail[0].timestamp < cutoff) {
      this.trail.shift();
    }
    if (this.trail.length > 40) {
      this.trail.splice(0, this.trail.length - 40);
    }

    const shoulder = evaluateShoulders(pose, options.calibration, options.sensitivity);
    const shoulderRest = evaluateShoulderRest(pose, options.calibration, options.sensitivity);
    const leftWrist = evaluateLeftWrist(pose, options.leftHand, options.sensitivity);
    const rightElbow = evaluateRightElbow(pose, options.activeString, options.sensitivity);
    const bowRes = evaluateBowStraightness(
      pose,
      this.trail,
      options.sensitivity,
      this.smoothedScores.bowStraightness
    );
    const bowHold = evaluateBowHold(
      pose,
      options.rightHand,
      bowRes.isBowing,
      options.sensitivity
    );

    const smooth = (key: string, rawScore: number): number => {
      const next = this.alpha * rawScore + (1 - this.alpha) * this.smoothedScores[key];
      this.smoothedScores[key] = next;
      return Math.round(next);
    };

    shoulder.score = smooth('shoulder', shoulder.score);
    shoulderRest.score = smooth('shoulderRest', shoulderRest.score);
    leftWrist.score = smooth('leftWrist', leftWrist.score);
    bowHold.score = smooth('bowHold', bowHold.score);
    rightElbow.score = smooth('rightElbow', rightElbow.score);
    bowRes.evaluation.score = smooth('bowStraightness', bowRes.evaluation.score);

    const overallScore = Math.round(
      shoulder.score * 0.19 +
        shoulderRest.score * 0.16 +
        leftWrist.score * 0.16 +
        bowHold.score * 0.16 +
        rightElbow.score * 0.15 +
        bowRes.evaluation.score * 0.18
    );

    return {
      timestamp: options.timestamp,
      activeString: options.activeString,
      shoulder,
      shoulderRest,
      leftWrist,
      bowHold,
      rightElbow,
      bowStraightness: bowRes.evaluation,
      overallScore,
      isBowing: bowRes.isBowing,
      wristSpeed: bowRes.wristSpeed,
    };
  }
}
