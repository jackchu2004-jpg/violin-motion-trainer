import {
  FilesetResolver,
  HandLandmarker,
  PoseLandmarker,
} from '@mediapipe/tasks-vision';
import type { NormalizedLandmark } from '../types/violin';
import { dist2D, POSE_IDX } from '../engine/calibration';

export interface VisionDetectionResult {
  poseLandmarks: NormalizedLandmark[] | null;
  worldPoseLandmarks: NormalizedLandmark[] | null;
  leftHandLandmarks?: NormalizedLandmark[];
  rightHandLandmarks?: NormalizedLandmark[];
}

const WASM_ROOT =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class MediaPipeVisionService {
  private poseLandmarker: PoseLandmarker | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private ready = false;
  private frameCounter = 0;
  private cachedLeftHand?: NormalizedLandmark[];
  private cachedRightHand?: NormalizedLandmark[];

  isReady(): boolean {
    return this.ready;
  }

  async init(onStatus?: (msg: string) => void): Promise<void> {
    if (this.ready) return;
    onStatus?.('正在載入 MediaPipe 視覺引擎...');
    const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);

    onStatus?.('正在初始化人體骨架模型 (Pose Landmarker)...');
    this.poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: POSE_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });

    onStatus?.('正在初始化手部關節模型 (Hand Landmarker)...');
    this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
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
    onStatus?.('MediaPipe 追蹤引擎就緒');
  }

  detect(
    video: HTMLVideoElement,
    timestampMs: number,
    currentFps = 30
  ): VisionDetectionResult {
    if (!this.ready || !this.poseLandmarker) {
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

    // Adaptive FPS guard: skip alternate hand inference when FPS drops below 18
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
    this.ready = false;
  }
}
