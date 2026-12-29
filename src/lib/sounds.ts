export type SoundEffect =
  | "deal"
  | "chip"
  | "check"
  | "fold"
  | "yourTurn"
  | "timerWarning"
  | "win"
  | "reaction";

const MUTE_KEY = "poker_lounge_muted";

class SoundManager {
  private ctx: AudioContext | null = null;
  private muted: boolean = localStorage.getItem(MUTE_KEY) === "true";

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(value: boolean): void {
    this.muted = value;
    localStorage.setItem(MUTE_KEY, String(value));
  }

  unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume = 0.08,
    delay = 0
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  /** Also with the sound off: it is silent, and a missed turn costs the hand. */
  private vibrate(pattern: number[]): void {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(pattern);
  }

  play(effect: SoundEffect): void {
    switch (effect) {
      case "deal":
        this.tone(420, 0.05, "triangle", 0.05);
        this.tone(620, 0.04, "triangle", 0.04, 0.04);
        break;
      case "chip":
        this.tone(1850, 0.04, "sine", 0.06);
        this.tone(2400, 0.05, "sine", 0.05, 0.03);
        break;
      case "check":
        this.tone(160, 0.07, "sine", 0.09);
        this.tone(130, 0.06, "sine", 0.07, 0.06);
        break;
      case "fold":
        this.tone(260, 0.08, "triangle", 0.05);
        break;
      case "yourTurn":
        this.tone(523.25, 0.11, "sine", 0.08);
        this.tone(659.25, 0.14, "sine", 0.08, 0.09);
        this.vibrate([60, 40, 60]);
        break;
      case "timerWarning":
        this.tone(880, 0.08, "square", 0.04);
        this.vibrate([120]);
        break;
      case "win":
        this.tone(523.25, 0.12, "triangle", 0.08);
        this.tone(659.25, 0.12, "triangle", 0.08, 0.08);
        this.tone(783.99, 0.18, "triangle", 0.09, 0.16);
        break;
      case "reaction":
        this.tone(720, 0.07, "sine", 0.05);
        break;
    }
  }
}

export const soundManager = new SoundManager();
