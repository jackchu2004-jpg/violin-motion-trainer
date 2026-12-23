import {
  FilesetResolver,
  HandLandmarker,
  PoseLandmarker,
} from '@mediapipe/tasks-vision';
import type { NormalizedLandmark, PoseModelVariant } from '../types/violin';
import { dist2D, POSE_IDX } from '../engine/calibration';

export interface VisionDetectionResult {
  poseLandmarks: NormalizedLandmark[] | null;
  worldPoseLandmarks: NormalizedLandmark[] | null;
  leftHandLandmarks?: NormalizedLandmark[];
  rightHandLandmarks?: NormalizedLandmark[];
}

const BASE = import.meta.env.BASE_URL || '/';
const WASM_ROOT = `${BASE}mediapipe/wasm`;
const POSE_MODEL_URLS: Record<PoseModelVariant, string> = {
  lite: `${BASE}mediapipe/models/pose_landmarker_lite.task`,
  full: `${BASE}mediapipe/models/pose_landmarker_full.task`,
};
const HAND_MODEL_URL = `${BASE}mediapipe/models/hand_landmarker.task`;

export class MediaPipeVisionService {
  private visionFileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
  private poseLandmarker: PoseLandmarker | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private currentVariant: PoseModelVariant = 'lite';
  private ready = false;
  private switching = false;
  private frameCounter = 0;
  private cachedLeftHand?: NormalizedLandmark[];
  private cachedRightHand?: NormalizedLandmark[];

  isReady(): boolean {
    return this.ready;
  }

  getPoseVariant(): PoseModelVariant {
    return this.currentVariant;
  }

  async init(
    onStatus?: (msg: string) => void,
    variant: PoseModelVariant = 'lite'
  ): Promise<void> {
    if (this.ready) {
      if (variant !== this.currentVariant) {
        await this.setPoseVariant(variant, onStatus);
      }
      return;
    }

    onStatus?.('正在載入 MediaPipe 視覺引擎...');
    this.visionFileset = await FilesetResolver.forVisionTasks(WASM_ROOT);

    await this.loadPoseLandmarker(variant, onStatus);

    onStatus?.('正在初始化手部關節模型 (Hand Landmarker)...');
    this.handLandmarker = await HandLandmarker.createFromOptions(this.visionFileset, {
      baseOptions: {
        modelAssetPath: HAND_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.45,
      minHandPresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
    });

    this.ready = true;
    onStatus?.(`MediaPipe 追蹤引擎就緒 (${variant === 'full' ? 'Full 高精度' : 'Lite 輕量高速'})`);
  }

  private async loadPoseLandmarker(
    variant: PoseModelVariant,
    onStatus?: (msg: string) => void
  ): Promise<void> {
    if (!this.visionFileset) return;
    const label = variant === 'full' ? 'Full 高精度' : 'Lite 輕量高速';
    onStatus?.(`正在載入人體骨架模型 (${label})...`);
    const next = await PoseLandmarker.createFromOptions(this.visionFileset, {
      baseOptions: {
        modelAssetPath: POSE_MODEL_URLS[variant],
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    const prev = this.poseLandmarker;
    this.poseLandmarker = next;
    this.currentVariant = variant;
    prev?.close();
  }

  async setPoseVariant(
    variant: PoseModelVariant,
    onStatus?: (msg: string) => void
  ): Promise<void> {
    if (!this.ready || !this.visionFileset || variant === this.currentVariant || this.switching) {
      return;
    }
    this.switching = true;
    try {
      await this.loadPoseLandmarker(variant, onStatus);
      onStatus?.('');
    } finally {
      this.switching = false;
    }
  }

  detect(
    video: HTMLVideoElement,
    timestampMs: number,
    currentFps = 30
  ): VisionDetectionResult {
    if (!this.ready || this.switching || !this.poseLandmarker) {
      return { poseLandmarks: null, worldPoseLandmarks: null };
    }

    this.frameCounter++;
    const poseRes = this.poseLandmarker.detectForVideo(video, timestampMs);
    const poseLandmarks =
      poseRes.landmarks && poseRes.landmarks.length > 0
        ? (poseRes.landmarks[0] as NormalizedLandmark[])
        : null;
    const worldPoseLandmarks =
      poseRes.worldLandmarks && poseRes.worldLandmarks.length > 0
        ? (poseRes.worldLandmarks[0] as NormalizedLandmark[])
        : null;

    if (!poseLandmarks) {
      return { poseLandmarks: null, worldPoseLandmarks: null };
    }

    const shouldRunHands = currentFps >= 18 || this.frameCounter % 2 === 0;
    if (this.handLandmarker && shouldRunHands) {
      const handRes = this.handLandmarker.detectForVideo(video, timestampMs);
      let leftHand: NormalizedLandmark[] | undefined;
      let rightHand: NormalizedLandmark[] | undefined;

      const poseLeftWrist = poseLandmarks[POSE_IDX.LEFT_WRIST];
      const poseRightWrist = poseLandmarks[POSE_IDX.RIGHT_WRIST];

      if (handRes.landmarks && handRes.landmarks.length > 0) {
        for (const hand of handRes.landmarks as NormalizedLandmark[][]) {
          if (hand.length === 0) continue;
          const handWrist = hand[0];
          const dLeft = dist2D(handWrist, poseLeftWrist);
          const dRight = dist2D(handWrist, poseRightWrist);
          if (dLeft <= dRight && dLeft < 0.22) {
            leftHand = hand;
          } else if (dRight < 0.22) {
            rightHand = hand;
          }
        }
      }
      this.cachedLeftHand = leftHand;
      this.cachedRightHand = rightHand;
    }

    return {
      poseLandmarks,
      worldPoseLandmarks,
      leftHandLandmarks: this.cachedLeftHand,
      rightHandLandmarks: this.cachedRightHand,
    };
  }

  dispose(): void {
    this.poseLandmarker?.close();
    this.handLandmarker?.close();
    this.poseLandmarker = null;
    this.handLandmarker = null;
    this.visionFileset = null;
    this.ready = false;
  }
}
