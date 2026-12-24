/**
 * Manages:
 * 1. Uploaded accompaniment audio (.mp3/.wav/.m4a) with pitch-preserving speed control
 * 2. Web Audio precision metronome click (accented downbeat + subdivisions)
 * 3. Warm, clearly audible violin-like reference guide tone for score notes
 */
export class AccompanimentPlayer {
  private audioCtx: AudioContext | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private audioUrl: string | null = null;
  private volume = 0.7;
  private activeOscillators = new Set<OscillatorNode>();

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

  /**
   * Must be called synchronously inside a user click/tap handler so Chrome, Safari,
   * iPadOS, and embedded webviews unlock Web Audio playback immediately.
   */
  unlockAudio(): boolean {
    const ctx = this.ensureAudioContext();
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      // Play a silent 1-frame buffer to unlock iOS/Safari audio hardware
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      return false;
    }
    return true;
  }

  getAudioState(): AudioContextState | 'unavailable' {
    if (!this.audioCtx) return 'unavailable';
    return this.audioCtx.state;
  }

  playTestChime(): boolean {
    const ok = this.unlockAudio();
    if (!ok) return false;
    this.playReferenceTone(440, 0.45);
    return true;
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

  stopAllTones(): void {
    this.activeOscillators.forEach((osc) => {
      try {
        osc.stop();
      } catch {
        // Already stopped
      }
    });
    this.activeOscillators.clear();
  }

  stopAccompaniment(): void {
    this.stopAllTones();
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
    gain.gain.linearRampToValueAtTime(isDownbeat ? 0.2 : 0.11, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /**
   * Plays a warm, clearly audible violin-like practice guide tone
   * with slight staccato articulation gap so repeated notes stay distinct.
   */
  playReferenceTone(freq: number, durationSec: number): void {
    if (freq <= 0) return;
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const gateDur = Math.max(0.11, Math.min(2.8, durationSec * 0.85));

    const masterGain = ctx.createGain();
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const harmonicGain = ctx.createGain();

    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);
    harmonicGain.gain.setValueAtTime(0.28, now);

    const peak = 0.36 * Math.max(0.5, this.volume);
    masterGain.gain.setValueAtTime(0.001, now);
    masterGain.gain.linearRampToValueAtTime(peak, now + 0.018);
    masterGain.gain.setValueAtTime(peak * 0.85, now + gateDur * 0.72);
    masterGain.gain.exponentialRampToValueAtTime(0.001, now + gateDur);

    osc1.connect(masterGain);
    osc2.connect(harmonicGain);
    harmonicGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.activeOscillators.add(osc1);
    this.activeOscillators.add(osc2);
    osc1.onended = () => {
      this.activeOscillators.delete(osc1);
      this.activeOscillators.delete(osc2);
    };

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + gateDur + 0.02);
    osc2.stop(now + gateDur + 0.02);
  }

  dispose(): void {
    this.unloadAudioFile();
    this.stopAllTones();
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
