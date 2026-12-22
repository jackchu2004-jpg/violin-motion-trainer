/**
 * Manages:
 * 1. Uploaded accompaniment audio (.mp3/.wav/.m4a) with pitch-preserving speed control
 * 2. Web Audio precision metronome click (accented downbeat + subdivisions)
 * 3. Optional gentle reference guide tone for score notes
 */
export class AccompanimentPlayer {
  private audioCtx: AudioContext | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private audioUrl: string | null = null;
  private volume = 0.7;

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctor) {
        this.audioCtx = new Ctor();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  loadAudioFile(file: File): string {
    this.unloadAudioFile();
    const url = URL.createObjectURL(file);
    this.audioUrl = url;
    const el = new Audio(url);
    el.volume = this.volume;
    el.preservesPitch = true;
    (el as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
    this.audioEl = el;
    return file.name;
  }

  unloadAudioFile(): void {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
      this.audioEl = null;
    }
    if (this.audioUrl) {
      URL.revokeObjectURL(this.audioUrl);
      this.audioUrl = null;
    }
  }

  hasAudioTrack(): boolean {
    return this.audioEl !== null;
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.audioEl) {
      this.audioEl.volume = this.volume;
    }
  }

  startAccompaniment(speedMultiplier = 1.0): void {
    if (!this.audioEl) return;
    this.audioEl.currentTime = 0;
    this.audioEl.playbackRate = Math.max(0.5, Math.min(1.5, speedMultiplier));
    this.audioEl.preservesPitch = true;
    void this.audioEl.play().catch(() => {});
  }

  setAccompanimentSpeed(speedMultiplier: number): void {
    if (!this.audioEl) return;
    this.audioEl.playbackRate = Math.max(0.5, Math.min(1.5, speedMultiplier));
    this.audioEl.preservesPitch = true;
  }

  stopAccompaniment(): void {
    if (!this.audioEl) return;
    this.audioEl.pause();
    this.audioEl.currentTime = 0;
  }

  playMetronomeClick(isDownbeat: boolean): void {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isDownbeat ? 1180 : 820, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isDownbeat ? 0.22 : 0.12, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playReferenceTone(freq: number, durationSec: number): void {
    if (freq <= 0) return;
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = Math.max(0.15, Math.min(2.5, durationSec));

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.03);
    gain.gain.setValueAtTime(0.07, now + dur * 0.75);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  dispose(): void {
    this.unloadAudioFile();
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
