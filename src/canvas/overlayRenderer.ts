import type {
  CalibrationProfile,
  FrameMetrics,
  NormalizedLandmark,
  PostureStatus,
} from '../types/violin';
import type { WristTrailPoint } from '../engine/biomechanics';
import { POSE_IDX } from '../engine/calibration';

const STATUS_COLORS: Record<PostureStatus, string> = {
  good: '#22c55e',
  warning: '#f59e0b',
  alert: '#ef4444',
};

export interface OverlayRenderOptions {
  calibration: CalibrationProfile | null;
  trail?: WristTrailPoint[];
  leftHandLandmarks?: NormalizedLandmark[];
  showLabels?: boolean;
  clearCanvas?: boolean;
}

/**
 * Renders mirrored violin biomechanics overlays onto a non-CSS-flipped canvas
 * so all angles, labels, and badges remain crisp and readable.
 */
export function renderViolinOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  pose: NormalizedLandmark[],
  metrics: FrameMetrics,
  options: OverlayRenderOptions
): void {
  if (options.clearCanvas !== false) {
    ctx.clearRect(0, 0, width, height);
  }
  if (!pose || pose.length <= POSE_IDX.RIGHT_WRIST) return;

  // Mirror X mathematically (1 - x) to align with CSS-mirrored <video>
  const px = (lm: NormalizedLandmark) => ({
    x: (1 - lm.x) * width,
    y: lm.y * height,
  });

  const lShoulder = px(pose[POSE_IDX.LEFT_SHOULDER]);
  const rShoulder = px(pose[POSE_IDX.RIGHT_SHOULDER]);
  const lElbow = px(pose[POSE_IDX.LEFT_ELBOW]);
  const rElbow = px(pose[POSE_IDX.RIGHT_ELBOW]);
  const lWrist = px(pose[POSE_IDX.LEFT_WRIST]);
  const rWrist = px(pose[POSE_IDX.RIGHT_WRIST]);
  const lEar = px(pose[POSE_IDX.LEFT_EAR]);
  const rEar = px(pose[POSE_IDX.RIGHT_EAR]);

  const shoulderColor = STATUS_COLORS[metrics.shoulder.status];
  const leftWristColor = STATUS_COLORS[metrics.leftWrist.status];
  const rightElbowColor = STATUS_COLORS[metrics.rightElbow.status];
  const bowColor = STATUS_COLORS[metrics.bowStraightness.status];

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Calibrated shoulder baseline dashed line
  const baselineY = options.calibration
    ? ((options.calibration.leftShoulderY + options.calibration.rightShoulderY) / 2) * height
    : (lShoulder.y + rShoulder.y) / 2;

  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle =
    metrics.shoulder.status === 'good'
      ? 'rgba(229, 169, 60, 0.42)'
      : shoulderColor;
  ctx.lineWidth = 2;
  const linePad = Math.abs(lShoulder.x - rShoulder.x) * 0.35;
  ctx.beginPath();
  ctx.moveTo(Math.min(lShoulder.x, rShoulder.x) - linePad, baselineY);
  ctx.lineTo(Math.max(lShoulder.x, rShoulder.x) + linePad, baselineY);
  ctx.stroke();
  ctx.restore();

  // 2. Estimated violin neck axis (left shoulder -> left wrist)
  ctx.save();
  ctx.strokeStyle = 'rgba(244, 201, 107, 0.72)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(lShoulder.x, lShoulder.y);
  ctx.lineTo(lWrist.x, lWrist.y);
  ctx.stroke();

  // Ideal straight-bow perpendicular guide line passing near right wrist
  const neckDx = lWrist.x - lShoulder.x;
  const neckDy = lWrist.y - lShoulder.y;
  const neckLen = Math.hypot(neckDx, neckDy) || 1;
  const perpX = -neckDy / neckLen;
  const perpY = neckDx / neckLen;
  const guideHalfLen = Math.min(width, height) * 0.16;

  ctx.setLineDash([5, 6]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(rWrist.x - perpX * guideHalfLen, rWrist.y - perpY * guideHalfLen);
  ctx.lineTo(rWrist.x + perpX * guideHalfLen, rWrist.y + perpY * guideHalfLen);
  ctx.stroke();
  ctx.restore();

  // 3. Bowing wrist trajectory trail
  const trail = options.trail ?? [];
  if (trail.length >= 2) {
    for (let i = 1; i < trail.length; i++) {
      const alpha = (i / trail.length) * 0.85;
      const p0 = { x: (1 - trail[i - 1].x) * width, y: trail[i - 1].y * height };
      const p1 = { x: (1 - trail[i].x) * width, y: trail[i].y * height };
      ctx.strokeStyle = hexToRgba(bowColor, alpha);
      ctx.lineWidth = 2 + (i / trail.length) * 4;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
  }

  // 4. Upper-body skeleton segments
  const drawBone = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    color: string,
    lineWidth = 4
  ) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };

  // Ear to shoulder subtle tension lines
  drawBone(lEar, lShoulder, hexToRgba(shoulderColor, 0.5), 2);
  drawBone(rEar, rShoulder, hexToRgba(shoulderColor, 0.5), 2);

  // Clavicle / shoulder line
  drawBone(lShoulder, rShoulder, shoulderColor, 4.5);

  // Left arm (violin hold)
  drawBone(lShoulder, lElbow, '#94a3b8', 3.5);
  drawBone(lElbow, lWrist, leftWristColor, 4.5);

  // Left hand extension if available
  const handPoint =
    options.leftHandLandmarks && options.leftHandLandmarks.length > 9
      ? px(options.leftHandLandmarks[9])
      : pose[POSE_IDX.LEFT_INDEX]
        ? px(pose[POSE_IDX.LEFT_INDEX])
        : null;
  if (handPoint) {
    drawBone(lWrist, handPoint, leftWristColor, 4);
  }

  // Right arm (bowing arm)
  drawBone(rShoulder, rElbow, rightElbowColor, 4.5);
  drawBone(rElbow, rWrist, bowColor, 4.5);

  // 5. Glowing joint nodes
  const drawNode = (pt: { x: number; y: number }, color: string, r = 6) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0d0f14';
    ctx.lineWidth = 2;
    ctx.stroke();
  };

  drawNode(lShoulder, shoulderColor, 7);
  drawNode(rShoulder, shoulderColor, 7);
  drawNode(lElbow, '#cbd5e1', 5.5);
  drawNode(lWrist, leftWristColor, 7);
  drawNode(rElbow, rightElbowColor, 7);
  drawNode(rWrist, bowColor, 8);

  // 6. Readable non-mirrored callout pills next to key joints
  if (options.showLabels !== false) {
    drawBadge(
      ctx,
      lWrist.x + 12,
      lWrist.y - 14,
      `左腕 ${metrics.leftWrist.valueText}`,
      leftWristColor
    );
    drawBadge(
      ctx,
      rElbow.x - 108,
      rElbow.y + 4,
      `右肘 ${Math.round(metrics.rightElbow.rawValue)}°`,
      rightElbowColor
    );
  }

  ctx.restore();
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  accent: string
): void {
  ctx.font = '600 12px "JetBrains Mono", "Noto Sans TC", sans-serif';
  const metrics = ctx.measureText(text);
  const padX = 8;
  const w = metrics.width + padX * 2;
  const h = 22;

  ctx.fillStyle = 'rgba(13, 15, 20, 0.82)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y - h / 2, w, h, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.fillText(text, x + padX, y + 4);
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
