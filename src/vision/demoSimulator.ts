import type { NormalizedLandmark, PitchResult, ViolinString } from '../types/violin';
import { OPEN_STRING_FREQS } from '../audio/pitchDetector';

export interface DemoFrame {
  poseLandmarks: NormalizedLandmark[];
  worldPoseLandmarks: NormalizedLandmark[];
  leftHandLandmarks: NormalizedLandmark[];
  pitch: PitchResult;
  phaseLabel: string;
}

/**
 * Generates realistic animated violin-practice pose landmarks & synthetic pitch
 * so every feature (HUD, calibration, bow trail, recording, replay, AI coaching)
 * can be previewed and verified without requiring a live webcam.
 */
export function generateDemoFrame(elapsedMs: number): DemoFrame {
  const t = elapsedMs / 1000;
  // 18-second repeating demo cycle:
  // 0..5s: Good A-string long bow
  // 5..9s: Slight left shoulder shrug & wrist collapse on D string
  // 9..13s: G string with slightly low elbow & crooked bow
  // 13..18s: Clean E string bowing
  const cycle = t % 18;
  let activeString: ViolinString = 'A';
  let shoulderShrug = 0;
  let wristCollapseRad = 0.05;
  let elbowAbductionDeg = 42;
  let bowSkew = 0;
  let phaseLabel = 'A 弦標準長弓示範';

  if (cycle < 5) {
    activeString = 'A';
    elbowAbductionDeg = 42;
    phaseLabel = 'A 弦標準長弓示範';
  } else if (cycle < 9) {
    activeString = 'D';
    shoulderShrug = 0.055; // noticeable left shoulder raise
    wristCollapseRad = 0.62; // collapsed left wrist (~144 deg)
    elbowAbductionDeg = 58;
    phaseLabel = 'D 弦示範（模擬左肩聳起＋微塌腕）';
  } else if (cycle < 13) {
    activeString = 'G';
    elbowAbductionDeg = 42; // too low for G string (target 62-88)
    bowSkew = 0.065; // curved bow path
    phaseLabel = 'G 弦示範（模擬手肘過低＋運弓偏斜）';
  } else {
    activeString = 'E';
    elbowAbductionDeg = 28;
    phaseLabel = 'E 弦平直運弓示範';
  }

  // Smooth sinusoidal bow stroke (~0.45 Hz)
  const bowPhase = Math.sin(t * 2.4);

  const pose: NormalizedLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
  }));

  // Note: Landmarks are in unmirrored camera space (subject's left is larger x)
  const lShoulderX = 0.61;
  const rShoulderX = 0.39;
  const baseShoulderY = 0.43;

  const lShoulderY = baseShoulderY - shoulderShrug;
  const rShoulderY = baseShoulderY;

  // Head & Ears
  pose[0] = { x: 0.51, y: 0.24, z: -0.04, visibility: 0.98 }; // nose
  pose[7] = { x: 0.57, y: 0.25, z: 0.0, visibility: 0.98 }; // left ear
  pose[8] = { x: 0.44, y: 0.25, z: 0.0, visibility: 0.98 }; // right ear

  // Shoulders
  pose[11] = { x: lShoulderX, y: lShoulderY, z: 0.0, visibility: 0.99 };
  pose[12] = { x: rShoulderX, y: rShoulderY, z: 0.0, visibility: 0.99 };

  // Left arm holding violin neck forward-left
  const lElbowX = 0.66;
  const lElbowY = 0.62;
  const lWristX = 0.72;
  const lWristY = 0.45;
  pose[13] = { x: lElbowX, y: lElbowY, z: -0.08, visibility: 0.98 };
  pose[15] = { x: lWristX, y: lWristY, z: -0.18, visibility: 0.98 };

  // Left hand MCP (#9) aligned with forearm unless collapsed
  const foreDx = lWristX - lElbowX;
  const foreDy = lWristY - lElbowY;
  const foreLen = Math.hypot(foreDx, foreDy) || 1;
  const ux = foreDx / foreLen;
  const uy = foreDy / foreLen;
  const cosC = Math.cos(wristCollapseRad);
  const sinC = Math.sin(wristCollapseRad);
  const handDx = ux * cosC - uy * sinC;
  const handDy = ux * sinC + uy * cosC;

  const leftHand: NormalizedLandmark[] = Array.from({ length: 21 }, (_, i) => ({
    x: lWristX + handDx * 0.065 * (i / 20),
    y: lWristY + handDy * 0.065 * (i / 20),
    z: -0.2,
    visibility: 0.95,
  }));
  leftHand[0] = { x: lWristX, y: lWristY, z: -0.18, visibility: 0.98 };
  leftHand[9] = {
    x: lWristX + handDx * 0.065,
    y: lWristY + handDy * 0.065,
    z: -0.2,
    visibility: 0.98,
  };
  pose[19] = leftHand[9];

  // Right arm (bowing arm) positioned by elbow abduction angle + bow stroke
  const abdRad = (elbowAbductionDeg * Math.PI) / 180;
  const upperArmLen = 0.19;
  const rElbowX = rShoulderX - Math.sin(abdRad) * upperArmLen;
  const rElbowY = rShoulderY + Math.cos(abdRad) * upperArmLen;
  pose[14] = { x: rElbowX, y: rElbowY, z: -0.04, visibility: 0.98 };

  // Perpendicular to violin neck (11 -> 15) for clean bowing
  const neckX = lWristX - lShoulderX;
  const neckY = lWristY - lShoulderY;
  const neckLen = Math.hypot(neckX, neckY) || 1;
  const perpX = -neckY / neckLen;
  const perpY = neckX / neckLen;

  const bowCenterX = 0.44;
  const bowCenterY = 0.56;
  const strokeAmp = 0.12;
  const curveOffset = bowSkew * (bowPhase * bowPhase - 0.5);
  const rWristX = bowCenterX + perpX * bowPhase * strokeAmp + (neckX / neckLen) * curveOffset;
  const rWristY = bowCenterY + perpY * bowPhase * strokeAmp + (neckY / neckLen) * curveOffset;
  const rWristZ = -0.12 + (bowSkew > 0 ? bowPhase * 0.18 : 0);

  pose[16] = { x: rWristX, y: rWristY, z: rWristZ, visibility: 0.98 };
  pose[20] = { x: rWristX + 0.03, y: rWristY - 0.02, z: rWristZ, visibility: 0.95 };

  // Hips
  pose[23] = { x: 0.58, y: 0.78, z: 0.0, visibility: 0.9 };
  pose[24] = { x: 0.42, y: 0.78, z: 0.0, visibility: 0.9 };

  const baseFreq = OPEN_STRING_FREQS[activeString];
  const driftCents = Math.round(Math.sin(t * 1.7) * 6);

  return {
    poseLandmarks: pose,
    worldPoseLandmarks: pose,
    leftHandLandmarks: leftHand,
    pitch: {
      detectedString: activeString,
      frequency: baseFreq * Math.pow(2, driftCents / 1200),
      centsOff: driftCents,
      clarity: 0.92,
      rms: 0.08,
    },
    phaseLabel,
  };
}

/**
 * Draws a clean dark-studio silhouette backdrop on a canvas for Demo Mode
 * (so Demo Mode recordings also have a real visual video stream).
 */
export function renderDemoBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  phaseLabel: string
): void {
  const grad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.4,
    30,
    width * 0.5,
    height * 0.5,
    width * 0.72
  );
  grad.addColorStop(0, '#1d2436');
  grad.addColorStop(1, '#0b0e15');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle studio reference grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.lineWidth = 1;
  const step = 48;
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(244, 201, 107, 0.85)';
  ctx.font = '600 14px "Noto Sans TC", sans-serif';
  ctx.fillText(`模擬練琴模式 · ${phaseLabel}`, 18, height - 64);
}
