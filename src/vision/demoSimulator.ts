import type {
  NormalizedLandmark,
  PitchResult,
  ScoreNote,
  ViolinString,
} from '../types/violin';
import { OPEN_STRING_FREQS } from '../audio/pitchDetector';
import {
  assignViolinStringAndFinger,
  freqToMidiFloat,
  midiToNoteName,
} from '../music/noteUtils';

export interface DemoFrame {
  poseLandmarks: NormalizedLandmark[];
  worldPoseLandmarks: NormalizedLandmark[];
  leftHandLandmarks: NormalizedLandmark[];
  rightHandLandmarks: NormalizedLandmark[];
  pitch: PitchResult;
  phaseLabel: string;
}

/**
 * Generates realistic animated violin-practice pose & dual-hand landmarks + synthetic pitch
 * so every feature (6 posture metrics, calibration, bow trail, score pitch/tempo comparison,
 * recording, replay, AI coaching) can be previewed and verified without a live webcam.
 */
export function generateDemoFrame(
  elapsedMs: number,
  targetScoreNote?: ScoreNote | null
): DemoFrame {
  const t = elapsedMs / 1000;
  // 20-second repeating demo cycle showcasing all 6 metrics:
  // 0..5s: Clean A-string long bow (all green)
  // 5..10s: D-string with left shoulder shrug, head left-tilt (shoulder rest) & wrist collapse
  // 10..15s: G-string with low elbow, locked straight pinky (bow hold) & crooked bow
  // 15..20s: Clean E-string bowing
  const cycle = t % 20;
  let activeString: ViolinString = 'A';
  let shoulderShrug = 0;
  let headTiltOffset = 0.004;
  let wristCollapseRad = 0.05;
  let pinkyStraight = false;
  let elbowAbductionDeg = 42;
  let bowSkew = 0;
  let phaseLabel = 'A 弦標準長弓示範';

  if (cycle < 5) {
    activeString = 'A';
    elbowAbductionDeg = 42;
    phaseLabel = 'A 弦標準姿勢與握弓示範';
  } else if (cycle < 10) {
    activeString = 'D';
    shoulderShrug = 0.055;
    headTiltOffset = 0.068; // ~28 deg head left tilt -> shoulderRest alert
    wristCollapseRad = 0.62;
    elbowAbductionDeg = 58;
    phaseLabel = 'D 弦示範（模擬肩托偏低歪頭＋左肩聳起）';
  } else if (cycle < 15) {
    activeString = 'G';
    elbowAbductionDeg = 42;
    pinkyStraight = true; // locked straight pinky -> bowHold alert
    bowSkew = 0.065;
    phaseLabel = 'G 弦示範（模擬右手小指僵直鎖死＋運弓偏斜）';
  } else {
    activeString = 'E';
    elbowAbductionDeg = 28;
    phaseLabel = 'E 弦平直運弓示範';
  }

  // If following an active score note, match its recommended string
  if (targetScoreNote && !targetScoreNote.isRest && targetScoreNote.recommendedString) {
    activeString = targetScoreNote.recommendedString;
    if (activeString === 'G') elbowAbductionDeg = 72;
    else if (activeString === 'D') elbowAbductionDeg = 56;
    else if (activeString === 'A') elbowAbductionDeg = 42;
    else elbowAbductionDeg = 28;
    phaseLabel = `跟譜練習示範 · ${targetScoreNote.pitchName} (${activeString}弦)`;
  }

  const bowPhase = Math.sin(t * 2.4);

  const pose: NormalizedLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
  }));

  const lShoulderX = 0.61;
  const rShoulderX = 0.39;
  const baseShoulderY = 0.43;

  const lShoulderY = baseShoulderY - shoulderShrug;
  const rShoulderY = baseShoulderY;

  // Head & Ears (tilted when headTiltOffset > 0)
  pose[0] = { x: 0.51, y: 0.24, z: -0.04, visibility: 0.98 };
  pose[7] = { x: 0.57, y: 0.25 + headTiltOffset, z: 0.0, visibility: 0.98 };
  pose[8] = { x: 0.44, y: 0.25 - headTiltOffset * 0.4, z: 0.0, visibility: 0.98 };

  pose[11] = { x: lShoulderX, y: lShoulderY, z: 0.0, visibility: 0.99 };
  pose[12] = { x: rShoulderX, y: rShoulderY, z: 0.0, visibility: 0.99 };

  // Left arm holding violin
  const lElbowX = 0.66;
  const lElbowY = 0.62;
  const lWristX = 0.72;
  const lWristY = 0.45;
  pose[13] = { x: lElbowX, y: lElbowY, z: -0.08, visibility: 0.98 };
  pose[15] = { x: lWristX, y: lWristY, z: -0.18, visibility: 0.98 };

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

  // Right arm (bowing arm)
  const abdRad = (elbowAbductionDeg * Math.PI) / 180;
  const upperArmLen = 0.19;
  const rElbowX = rShoulderX - Math.sin(abdRad) * upperArmLen;
  const rElbowY = rShoulderY + Math.cos(abdRad) * upperArmLen;
  pose[14] = { x: rElbowX, y: rElbowY, z: -0.04, visibility: 0.98 };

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

  // Build 21-joint Right Hand (bow hold)
  const rightHand: NormalizedLandmark[] = Array.from({ length: 21 }, () => ({
    x: rWristX,
    y: rWristY,
    z: rWristZ,
    visibility: 0.95,
  }));
  rightHand[0] = { x: rWristX, y: rWristY, z: rWristZ, visibility: 0.98 };
  // Thumb (curved when healthy, locked straight when pinkyStraight)
  rightHand[1] = { x: rWristX + 0.015, y: rWristY + 0.008, z: rWristZ };
  rightHand[2] = { x: rWristX + 0.028, y: rWristY + 0.018, z: rWristZ };
  rightHand[3] = { x: rWristX + 0.036, y: rWristY + (pinkyStraight ? 0.024 : 0.012), z: rWristZ };
  rightHand[4] = { x: rWristX + 0.044, y: rWristY + (pinkyStraight ? 0.03 : 0.002), z: rWristZ };
  // Index (5..8)
  rightHand[5] = { x: rWristX + 0.034, y: rWristY - 0.016, z: rWristZ };
  rightHand[6] = { x: rWristX + 0.048, y: rWristY - 0.018, z: rWristZ };
  rightHand[7] = { x: rWristX + 0.056, y: rWristY - 0.01, z: rWristZ };
  rightHand[8] = { x: rWristX + 0.06, y: rWristY + 0.002, z: rWristZ };
  // Middle (9..12)
  rightHand[9] = { x: rWristX + 0.028, y: rWristY - 0.024, z: rWristZ };
  rightHand[10] = { x: rWristX + 0.042, y: rWristY - 0.022, z: rWristZ };
  rightHand[11] = { x: rWristX + 0.048, y: rWristY - 0.008, z: rWristZ };
  rightHand[12] = { x: rWristX + 0.05, y: rWristY + 0.006, z: rWristZ };
  // Ring (13..16)
  rightHand[13] = { x: rWristX + 0.016, y: rWristY - 0.026, z: rWristZ };
  rightHand[14] = { x: rWristX + 0.026, y: rWristY - 0.024, z: rWristZ };
  rightHand[15] = { x: rWristX + 0.032, y: rWristY - 0.012, z: rWristZ };
  rightHand[16] = { x: rWristX + 0.034, y: rWristY, z: rWristZ };
  // Pinky (17..20): curved ~135 deg when healthy, straight ~178 deg when pinkyStraight
  rightHand[17] = { x: rWristX + 0.002, y: rWristY - 0.024, z: rWristZ };
  rightHand[18] = { x: rWristX - 0.006, y: rWristY - 0.036, z: rWristZ };
  if (pinkyStraight) {
    rightHand[19] = { x: rWristX - 0.014, y: rWristY - 0.048, z: rWristZ };
    rightHand[20] = { x: rWristX - 0.022, y: rWristY - 0.06, z: rWristZ };
  } else {
    rightHand[19] = { x: rWristX - 0.002, y: rWristY - 0.046, z: rWristZ };
    rightHand[20] = { x: rWristX + 0.008, y: rWristY - 0.048, z: rWristZ };
  }

  // Hips
  pose[23] = { x: 0.58, y: 0.78, z: 0.0, visibility: 0.9 };
  pose[24] = { x: 0.42, y: 0.78, z: 0.0, visibility: 0.9 };

  // Synthesize pitch (target score note if playing a score, else open string)
  let freq: number;
  let driftCents: number;
  let midiNote: number;
  let noteName: string;
  let detectedString: ViolinString | null = activeString;

  if (targetScoreNote && !targetScoreNote.isRest && targetScoreNote.frequency > 0) {
    // Realistic subtle beginner intonation sway (-22..+22 cents)
    driftCents = Math.round(Math.sin(t * 1.9) * 20);
    freq = targetScoreNote.frequency * Math.pow(2, driftCents / 1200);
    midiNote = Math.round(freqToMidiFloat(freq));
    noteName = midiToNoteName(midiNote);
    const isOpen = [55, 62, 69, 76].includes(targetScoreNote.midi);
    detectedString = isOpen ? activeString : null;
  } else {
    const baseFreq = OPEN_STRING_FREQS[activeString];
    driftCents = Math.round(Math.sin(t * 1.7) * 6);
    freq = baseFreq * Math.pow(2, driftCents / 1200);
    midiNote = Math.round(freqToMidiFloat(freq));
    noteName = midiToNoteName(midiNote);
  }

  return {
    poseLandmarks: pose,
    worldPoseLandmarks: pose,
    leftHandLandmarks: leftHand,
    rightHandLandmarks: rightHand,
    pitch: {
      detectedString,
      frequency: freq,
      centsOff: detectedString ? driftCents : null,
      midiNote,
      noteName,
      chromaticCents: driftCents,
      inferredString: assignViolinStringAndFinger(midiNote).string,
      clarity: 0.92,
      rms: 0.08,
    },
    phaseLabel,
  };
}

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
