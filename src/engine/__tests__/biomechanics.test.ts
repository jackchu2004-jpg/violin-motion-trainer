import { describe, expect, it } from 'vitest';
import type { CalibrationProfile, NormalizedLandmark } from '../../types/violin';
import {
  evaluateBowStraightness,
  evaluateLeftWrist,
  evaluateRightElbow,
  evaluateShoulders,
  type WristTrailPoint,
} from '../biomechanics';
import { POSE_IDX } from '../calibration';

function makeBasePose(): NormalizedLandmark[] {
  const pose: NormalizedLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.99,
  }));
  pose[POSE_IDX.LEFT_EAR] = { x: 0.6, y: 0.28, z: 0, visibility: 0.99 };
  pose[POSE_IDX.RIGHT_EAR] = { x: 0.4, y: 0.28, z: 0, visibility: 0.99 };
  pose[POSE_IDX.LEFT_SHOULDER] = { x: 0.6, y: 0.42, z: 0, visibility: 0.99 };
  pose[POSE_IDX.RIGHT_SHOULDER] = { x: 0.4, y: 0.42, z: 0, visibility: 0.99 };
  // Left arm: straight wrist (180 deg along vector from elbow -> wrist -> hand)
  pose[POSE_IDX.LEFT_ELBOW] = { x: 0.65, y: 0.6, z: 0, visibility: 0.99 };
  pose[POSE_IDX.LEFT_WRIST] = { x: 0.7, y: 0.45, z: 0, visibility: 0.99 };
  pose[POSE_IDX.LEFT_INDEX] = { x: 0.725, y: 0.375, z: 0, visibility: 0.99 };
  // Right arm: ~45 deg abduction (ideal for A string)
  pose[POSE_IDX.RIGHT_ELBOW] = { x: 0.26, y: 0.56, z: 0, visibility: 0.99 };
  pose[POSE_IDX.RIGHT_WRIST] = { x: 0.44, y: 0.56, z: 0, visibility: 0.99 };
  return pose;
}

const baseCal: CalibrationProfile = {
  createdAt: 1,
  shoulderWidth: 0.2,
  leftShoulderY: 0.42,
  rightShoulderY: 0.42,
  leftEarShoulderDist: 0.7,
  rightEarShoulderDist: 0.7,
  torsoHeight: 0.28,
};

describe('biomechanics evaluators', () => {
  it('scores relaxed neutral shoulders as good and detects shrugged shoulders as alert', () => {
    const pose = makeBasePose();
    const good = evaluateShoulders(pose, baseCal, 'standard');
    expect(good.status).toBe('good');
    expect(good.score).toBeGreaterThanOrEqual(85);

    // Raise left shoulder dramatically toward ear
    const shrugged = makeBasePose();
    shrugged[POSE_IDX.LEFT_SHOULDER] = { x: 0.6, y: 0.35, z: 0, visibility: 0.99 };
    const bad = evaluateShoulders(shrugged, baseCal, 'standard');
    expect(bad.status).toBe('alert');
    expect(bad.score).toBeLessThan(65);
  });

  it('detects straight left wrist vs collapsed pancake wrist', () => {
    const pose = makeBasePose();
    const straight = evaluateLeftWrist(pose, undefined, 'standard');
    expect(straight.status).toBe('good');
    expect(straight.rawValue).toBeGreaterThan(170);

    // Collapse wrist inward (~125 deg)
    const collapsed = makeBasePose();
    collapsed[POSE_IDX.LEFT_INDEX] = { x: 0.63, y: 0.39, z: 0, visibility: 0.99 };
    const bad = evaluateLeftWrist(collapsed, undefined, 'standard');
    expect(bad.status).toBe('alert');
    expect(bad.rawValue).toBeLessThan(148);
  });

  it('adapts right elbow height target between G string (high) and E string (low)', () => {
    // Upper arm at ~75 deg abduction (high elbow -> good for G string, too high for E string)
    const highElbowPose = makeBasePose();
    highElbowPose[POSE_IDX.RIGHT_ELBOW] = {
      x: 0.4 - Math.sin((75 * Math.PI) / 180) * 0.2,
      y: 0.42 + Math.cos((75 * Math.PI) / 180) * 0.2,
      z: 0,
      visibility: 0.99,
    };

    const gRes = evaluateRightElbow(highElbowPose, 'G', 'standard');
    expect(gRes.status).toBe('good');

    const eRes = evaluateRightElbow(highElbowPose, 'E', 'standard');
    expect(eRes.status).toBe('alert');
    expect(eRes.hint).toContain('E 弦');
  });

  it('distinguishes straight perpendicular bow trajectory from crooked bow path', () => {
    const pose = makeBasePose();
    // Neck vector: (0.7 - 0.6, 0.45 - 0.42) = (0.1, 0.03)
    // Perpendicular unit vector: (-0.287, 0.958)
    const neckX = 0.1;
    const neckY = 0.03;
    const len = Math.hypot(neckX, neckY);
    const perpX = -neckY / len;
    const perpY = neckX / len;

    const straightTrail: WristTrailPoint[] = [];
    for (let i = 0; i < 15; i++) {
      const s = (i / 14 - 0.5) * 0.22;
      straightTrail.push({
        x: 0.45 + perpX * s,
        y: 0.55 + perpY * s,
        z: -0.1,
        timestamp: i * 60,
      });
    }
    const straightRes = evaluateBowStraightness(pose, straightTrail, 'standard');
    expect(straightRes.isBowing).toBe(true);
    expect(straightRes.evaluation.status).toBe('good');
    expect(straightRes.evaluation.score).toBeGreaterThanOrEqual(85);

    // Crooked trail: parallel to neck + curved + large z drift
    const crookedTrail: WristTrailPoint[] = [];
    for (let i = 0; i < 15; i++) {
      const s = (i / 14 - 0.5) * 0.22;
      const curve = Math.sin((i / 14) * Math.PI) * 0.08;
      crookedTrail.push({
        x: 0.45 + (neckX / len) * s + perpX * curve,
        y: 0.55 + (neckY / len) * s + perpY * curve,
        z: -0.1 + s * 1.2,
        timestamp: i * 60,
      });
    }
    const crookedRes = evaluateBowStraightness(pose, crookedTrail, 'standard');
    expect(crookedRes.evaluation.status).toBe('alert');
    expect(crookedRes.evaluation.score).toBeLessThan(62);
  });
});
