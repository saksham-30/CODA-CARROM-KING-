const STORAGE_KEY = 'codacarrom:sound-effects';
const IMPACT_INTERVAL_MS = 42;
const POCKET_INTERVAL_MS = 65;

/** Small synthesized carrom sounds; keeping them procedural avoids asset fetches. */
class GameSoundEffects {
  private context: AudioContext | null = null;
  private lastImpactAt = 0;
  private lastPocketAt = 0;
  private enabled = this.readPreference();

  constructor() {
    if (typeof window !== 'undefined') {
      // Resume audio only from a trusted gesture, as required by browsers.
      window.addEventListener('pointerdown', this.unlock, { capture: true, passive: true });
      window.addEventListener('keydown', this.unlock, { capture: true });
    }
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    try {
      localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
      // Audio remains usable when storage is unavailable.
    }
    if (enabled) this.unlock();
    else if (this.context?.state === 'running') void this.context.suspend();
  }

  unlock = (): void => {
    if (!this.enabled || typeof window === 'undefined') return;
    const AudioContextType = window.AudioContext;
    if (!AudioContextType) return;
    this.context ??= new AudioContextType();
    if (this.context.state === 'suspended') void this.context.resume().catch(() => undefined);
  };

  strike(power: number): void {
    if (!this.ready()) return;
    const strength = this.clamp(power);
    this.tone(165 - strength * 35, 72, 0.095, 0.075 + strength * 0.075, 'triangle');
    this.noise(0.018 + strength * 0.018, 0.028 + strength * 0.022, 1900);
  }

  impact(strength: number): void {
    if (strength < 0.12 || !this.ready()) return;
    const now = performance.now();
    if (now - this.lastImpactAt < IMPACT_INTERVAL_MS) return;
    this.lastImpactAt = now;
    const force = this.clamp(strength);
    this.tone(610 + force * 190, 190 + force * 70, 0.04 + force * 0.02, 0.026 + force * 0.038, 'triangle');
    this.noise(0.009 + force * 0.008, 0.012 + force * 0.022, 3100);
  }

  pocket(): void {
    if (!this.ready()) return;
    const now = performance.now();
    if (now - this.lastPocketAt < POCKET_INTERVAL_MS) return;
    this.lastPocketAt = now;
    this.tone(245, 78, 0.16, 0.11, 'sine');
    this.tone(115, 52, 0.19, 0.045, 'triangle', 0.015);
  }

  foul(): void {
    if (!this.ready()) return;
    this.tone(390, 155, 0.14, 0.07, 'triangle');
    this.tone(260, 105, 0.16, 0.05, 'sine', 0.055);
  }

  turn(): void {
    if (!this.ready()) return;
    this.tone(680, 520, 0.055, 0.035, 'sine');
  }

  private ready(): boolean {
    if (!this.enabled) return false;
    this.unlock();
    return Boolean(this.context && this.context.state === 'running');
  }

  private tone(
    fromHz: number,
    toHz: number,
    duration: number,
    volume: number,
    type: OscillatorType,
    delay = 0,
  ): void {
    if (!this.context) return;
    const start = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator();
    const envelope = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(fromHz, start);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, toHz), start + duration);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.006);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope);
    envelope.connect(this.context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.01);
  }

  private noise(duration: number, volume: number, cutoffHz: number): void {
    if (!this.context) return;
    const sampleRate = this.context.sampleRate;
    const buffer = this.context.createBuffer(1, Math.ceil(sampleRate * duration), sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < channel.length; i += 1) {
      channel[i] = (Math.random() * 2 - 1) * (1 - i / channel.length);
    }
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const envelope = this.context.createGain();
    const start = this.context.currentTime;
    source.buffer = buffer;
    filter.type = 'lowpass';
    filter.frequency.value = cutoffHz;
    envelope.gain.setValueAtTime(volume, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.context.destination);
    source.start(start);
    source.stop(start + duration + 0.005);
  }

  private readPreference(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEY) !== 'off';
    } catch {
      return true;
    }
  }

  private clamp(value: number): number {
    return Math.max(0, Math.min(1, value));
  }
}

export const gameSoundEffects = new GameSoundEffects();
