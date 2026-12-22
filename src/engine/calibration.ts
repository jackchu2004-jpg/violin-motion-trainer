import type { CalibrationProfile, NormalizedLandmark } from '../types/violin';

const CALIBRATION_STORAGE_KEY = 'violin_calibration_v1';

export const POSE_IDX = {
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
} as const;

export function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

export function isUpperBodyVisible(landmarks: NormalizedLandmark[]): boolean {
  if (landmarks.length <= POSE_IDX.RIGHT_WRIST) return false;
  const required = [
    POSE_IDX.LEFT_EAR,
    POSE_IDX.RIGHT_EAR,
    POSE_IDX.LEFT_SHOULDER,
    POSE_IDX.RIGHT_SHOULDER,
  ];
  return required.every((idx) => {
    const lm = landmarks[idx];
    return lm && (lm.visibility === undefined || lm.visibility >= 0.4);
  });
}

/**
 * Computes a personal relaxed posture baseline from a sequence of pose frames.
 * Hips are optional because music-stand cameras frequently crop below the chest.
 */
export function computeCalibrationProfile(
  frames: NormalizedLandmark[][],
  minValidFrames = 10
): CalibrationProfile | null {
  const valid = frames.filter(isUpperBodyVisible);
  if (valid.length < minValidFrames) {
    return null;
  }

  const shoulderWidths: number[] = [];
  const leftShoulderYs: number[] = [];
  const rightShoulderYs: number[] = [];
  const leftEarDists: number[] = [];
  const rightEarDists: number[] = [];
  const torsoHeights: number[] = [];

  for (const lms of valid) {
    const lShoulder = lms[POSE_IDX.LEFT_SHOULDER];
    const rShoulder = lms[POSE_IDX.RIGHT_SHOULDER];
    const lEar = lms[POSE_IDX.LEFT_EAR];
    const rEar = lms[POSE_IDX.RIGHT_EAR];

    const sw = dist2D(lShoulder, rShoulder);
    if (sw < 0.05) continue;

    shoulderWidths.push(sw);
    leftShoulderYs.push(lShoulder.y);
    rightShoulderYs.push(rShoulder.y);
    leftEarDists.push(dist2D(lEar, lShoulder) / sw);
    rightEarDists.push(dist2D(rEar, rShoulder) / sw);

    const lHip = lms[POSE_IDX.LEFT_HIP];
    const rHip = lms[POSE_IDX.RIGHT_HIP];
    const hipsVisible =
      lHip &&
      rHip &&
      (lHip.visibility === undefined || lHip.visibility >= 0.4) &&
      (rHip.visibility === undefined || rHip.visibility >= 0.4);

    if (hipsVisible) {
      const shoulderMidY = (lShoulder.y + rShoulder.y) / 2;
      const hipMidY = (lHip.y + rHip.y) / 2;
      const th = Math.abs(hipMidY - shoulderMidY);
      if (th > sw * 0.5) {
        torsoHeights.push(th);
      }
    }
  }

  if (shoulderWidths.length < minValidFrames) {
    return null;
  }

  const medSW = median(shoulderWidths);
  const medTorso = torsoHeights.length >= 3 ? median(torsoHeights) : medSW * 1.4;

  return {
    createdAt: Date.now(),
    shoulderWidth: medSW,
    leftShoulderY: median(leftShoulderYs),
    rightShoulderY: median(rightShoulderYs),
    leftEarShoulderDist: median(leftEarDists),
    rightEarShoulderDist: median(rightEarDists),
    torsoHeight: medTorso,
  };
}

export function saveCalibrationProfile(profile: CalibrationProfile): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(profile));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCalibrationProfile(): CalibrationProfile | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CALIBRATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CalibrationProfile;
    if (typeof parsed.shoulderWidth === 'number' && parsed.shoulderWidth > 0.05) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearCalibrationProfile(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CALIBRATION_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}
