export interface PauseDetectorState {
  activeBowingMs: number;
  pausedMs: number;
  isCountingDown: boolean;
  remainingPauseMs: number;
  triggered: boolean;
}

export class PauseDetector {
  private activeBowingMs = 0;
  private pausedMs = 0;
  private lastTimestamp: number | null = null;
  private cooldownUntil = 0;

  private minActiveMs: number;
  private pauseThresholdMs: number;
  private cooldownMs: number;

  constructor(options?: {
    minActiveMs?: number;
    pauseThresholdMs?: number;
    cooldownMs?: number;
  }) {
    this.minActiveMs = options?.minActiveMs ?? 5000;
    this.pauseThresholdMs = options?.pauseThresholdMs ?? 3000;
    this.cooldownMs = options?.cooldownMs ?? 6000;
  }

  setPauseThresholdSec(sec: number): void {
    this.pauseThresholdMs = Math.max(0, sec * 1000);
  }

  reset(): void {
    this.activeBowingMs = 0;
    this.pausedMs = 0;
    this.lastTimestamp = null;
    this.cooldownUntil = 0;
  }

  update(isBowing: boolean, timestamp: number): PauseDetectorState {
    if (this.pauseThresholdMs <= 0) {
      return {
        activeBowingMs: this.activeBowingMs,
        pausedMs: 0,
        isCountingDown: false,
        remainingPauseMs: 0,
        triggered: false,
      };
    }

    if (this.lastTimestamp === null) {
      this.lastTimestamp = timestamp;
      return {
        activeBowingMs: 0,
        pausedMs: 0,
        isCountingDown: false,
        remainingPauseMs: this.pauseThresholdMs,
        triggered: false,
      };
    }

    const dt = Math.max(0, Math.min(timestamp - this.lastTimestamp, 500));
    this.lastTimestamp = timestamp;

    if (timestamp < this.cooldownUntil) {
      return {
        activeBowingMs: 0,
        pausedMs: 0,
        isCountingDown: false,
        remainingPauseMs: this.pauseThresholdMs,
        triggered: false,
      };
    }

    if (isBowing) {
      this.activeBowingMs += dt;
      this.pausedMs = 0;
      return {
        activeBowingMs: this.activeBowingMs,
        pausedMs: 0,
        isCountingDown: false,
        remainingPauseMs: this.pauseThresholdMs,
        triggered: false,
      };
    }

    // Not bowing
    if (this.activeBowingMs >= this.minActiveMs) {
      this.pausedMs += dt;
      if (this.pausedMs >= this.pauseThresholdMs) {
        this.activeBowingMs = 0;
        this.pausedMs = 0;
        this.cooldownUntil = timestamp + this.cooldownMs;
        return {
          activeBowingMs: 0,
          pausedMs: 0,
          isCountingDown: false,
          remainingPauseMs: 0,
          triggered: true,
        };
      }
      return {
        activeBowingMs: this.activeBowingMs,
        pausedMs: this.pausedMs,
        isCountingDown: true,
        remainingPauseMs: Math.max(0, this.pauseThresholdMs - this.pausedMs),
        triggered: false,
      };
    }

    // Brief idle before hitting minActiveMs decays active counter slowly
    this.activeBowingMs = Math.max(0, this.activeBowingMs - dt * 0.25);
    return {
      activeBowingMs: this.activeBowingMs,
      pausedMs: 0,
      isCountingDown: false,
      remainingPauseMs: this.pauseThresholdMs,
      triggered: false,
    };
  }
}
