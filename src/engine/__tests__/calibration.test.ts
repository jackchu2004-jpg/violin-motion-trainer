import { describe, expect, it } from 'vitest';
import type { NormalizedLandmark } from '../../types/violin';
import { computeCalibrationProfile, POSE_IDX } from '../calibration';

function makeFrame(shoulderY: number, hipsVisible = false): NormalizedLandmark[] {
  const frame: NormalizedLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
  }));
  frame[POSE_IDX.LEFT_EAR] = { x: 0.6, y: 0.26, z: 0, visibility: 0.98 };
  frame[POSE_IDX.RIGHT_EAR] = { x: 0.4, y: 0.26, z: 0, visibility: 0.98 };
  frame[POSE_IDX.LEFT_SHOULDER] = { x: 0.6, y: shoulderY, z: 0, visibility: 0.98 };
  frame[POSE_IDX.RIGHT_SHOULDER] = { x: 0.4, y: shoulderY, z: 0, visibility: 0.98 };
  frame[POSE_IDX.LEFT_HIP] = { x: 0.58, y: 0.8, z: 0, visibility: hipsVisible ? 0.9 : 0.1 };
  frame[POSE_IDX.RIGHT_HIP] = { x: 0.42, y: 0.8, z: 0, visibility: hipsVisible ? 0.9 : 0.1 };
  return frame;
}

describe('calibration profile computation', () => {
  it('computes robust median baseline even when hips are cropped out on a music stand', () => {
    const frames = [
      ...Array.from({ length: 12 }, () => makeFrame(0.42, false)),
      makeFrame(0.15, false), // single outlier glitch frame
    ];
    const profile = computeCalibrationProfile(frames, 10);
    expect(profile).not.toBeNull();
    expect(profile!.shoulderWidth).toBeCloseTo(0.2, 2);
    expect(profile!.leftShoulderY).toBeCloseTo(0.42, 2);
    expect(profile!.torsoHeight).toBeCloseTo(0.28, 2); // fallback 1.4 * shoulderWidth
  });

  it('returns null when fewer than minimum valid frames are provided', () => {
    const frames = Array.from({ length: 5 }, () => makeFrame(0.42, true));
    expect(computeCalibrationProfile(frames, 10)).toBeNull();
  });
});
