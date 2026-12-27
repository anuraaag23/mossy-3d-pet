import type { AudioSettings } from '../core/types';
import { clamp, rand } from '../core/math';

interface FormantDef {
  f1: number;
  f2: number;
  f3: number;
}

const VOWELS: Record<'a' | 'e' | 'i' | 'o' | 'u', FormantDef> = {
  a: { f1: 760, f2: 1220, f3: 2600 },
  e: { f1: 540, f2: 1900, f3: 2700 },
  i: { f1: 310, f2: 2350, f3: 3000 },
  o: { f1: 450, f2: 880, f3: 2450 },
  u: { f1: 340, f2: 720, f3: 2350 },
};

/**
 * Formant-synthesized Web Audio creature voice & tactile foley engine.
 * Generates expressive Pixar-like chirps, giggles, purrs, chewing, yawns,
 * sneezes, boings, and soft fur/footstep foley with independent Master/Voice/SFX gain buses.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private settings: AudioSettings;
  private unlocked = false;

  constructor(initial: AudioSettings) {
    this.settings = { ...initial };
  }

  public unlock(): void {
    if (this.unlocked && this.ctx?.state === 'running') return;
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!this.ctx) {
        this.ctx = new AudioCtor();
        this.masterGain = this.ctx.createGain();
        this.voiceGain = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();

        this.voiceGain.connect(this.masterGain);
        this.sfxGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
        this.noiseBuffer = this.createPinkishNoise(1.5);
        this.applyGains();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.unlocked = true;
    } catch {
      // Gracefully disable audio if browser blocks AudioContext
    }
  }

  public updateSettings(next: AudioSettings): void {
    this.settings = { ...next };
    this.applyGains();
  }

  private applyGains(): void {
    if (!this.ctx || !this.masterGain || !this.voiceGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const master = this.settings.muted ? 0 : clamp(this.settings.masterVolume, 0, 1);
    this.masterGain.gain.setTargetAtTime(master, now, 0.025);
    this.voiceGain.gain.setTargetAtTime(clamp(this.settings.voiceVolume, 0, 1), now, 0.025);
    this.sfxGain.gain.setTargetAtTime(clamp(this.settings.sfxVolume, 0, 1), now, 0.025);
  }

  private ready(): boolean {
    return Boolean(
      this.unlocked &&
        !this.settings.muted &&
        this.ctx &&
        this.voiceGain &&
        this.sfxGain &&
        this.ctx.state === 'running',
    );
  }

  private createPinkishNoise(seconds: number): AudioBuffer | null {
    if (!this.ctx) return null;
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.18) * 1.4;
    }
    return buffer;
  }

  /** Synthesizes one adorable small-creature formant syllable. */
  private syllable(
    vowelStart: keyof typeof VOWELS,
    vowelEnd: keyof typeof VOWELS,
    f0Start: number,
    f0End: number,
    duration: number,
    delay = 0,
    gainLevel = 0.18,
    vibrato = 0,
  ): void {
    if (!this.ready() || !this.ctx || !this.voiceGain) return;
    const t0 = this.ctx.currentTime + delay;
    const t1 = t0 + duration;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0Start, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(80, f0End), t1);

    if (vibrato > 0) {
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.value = 18;
      lfoGain.gain.value = vibrato;
      lfo.connect(lfoGain).connect(osc.frequency);
      lfo.start(t0);
      lfo.stop(t1 + 0.02);
    }

    const v0 = VOWELS[vowelStart];
    const v1 = VOWELS[vowelEnd];
    const shift = 1.48; // Higher formant scaling for cute compact creature size

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(gainLevel, t0 + Math.min(0.03, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0008, t1);

    const mix = this.ctx.createGain();
    mix.gain.value = 0.7;

    ([
      [v0.f1 * shift, v1.f1 * shift, 7, 1.0],
      [v0.f2 * shift, v1.f2 * shift, 10, 0.55],
      [v0.f3 * shift, v1.f3 * shift, 12, 0.22],
    ] as const).forEach(([a, b, q, w]) => {
      const bp = this.ctx!.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = q;
      bp.frequency.setValueAtTime(Math.min(a, 6500), t0);
      bp.frequency.exponentialRampToValueAtTime(Math.min(Math.max(b, 180), 6500), t1);
      const wg = this.ctx!.createGain();
      wg.gain.value = w;
      osc.connect(bp).connect(wg).connect(mix);
    });

    // Subtle soft breathiness
    if (this.noiseBuffer) {
      const breath = this.ctx.createBufferSource();
      breath.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2100;
      bp.Q.value = 2.5;
      const bg = this.ctx.createGain();
      bg.gain.setValueAtTime(0.04 * gainLevel, t0);
      bg.gain.exponentialRampToValueAtTime(0.0001, t1);
      breath.connect(bp).connect(bg).connect(env);
      breath.start(t0);
      breath.stop(t1 + 0.02);
    }

    mix.connect(env).connect(this.voiceGain);
    osc.start(t0);
    osc.stop(t1 + 0.03);
  }

  public playHappy(): void {
    this.syllable('e', 'i', 340, 520, 0.14, 0, 0.16);
    this.syllable('a', 'u', 460, 620, 0.16, 0.12, 0.17);
  }

  public playExcited(): void {
    this.syllable('i', 'a', 420, 690, 0.11, 0, 0.18, 16);
    this.syllable('e', 'i', 560, 810, 0.12, 0.1, 0.19, 18);
    this.syllable('u', 'i', 640, 920, 0.15, 0.21, 0.16, 20);
  }

  public playGiggle(): void {
    [0, 0.09, 0.19, 0.30].forEach((d, i) => {
      const p = 480 + i * 35 + rand(-25, 25);
      this.syllable('i', 'e', p, p + 120, 0.08, d, 0.15);
    });
  }

  public playLaugh(): void {
    const notes = [440, 510, 540, 500, 590, 520];
    notes.forEach((f, i) => {
      this.syllable(i % 2 === 0 ? 'a' : 'e', 'i', f, f + 90, 0.095, i * 0.105, 0.17, 14);
    });
  }

  public playSurprised(): void {
    this.syllable('o', 'u', 320, 790, 0.19, 0, 0.19);
    if (!this.ready() || !this.ctx || !this.noiseBuffer || !this.voiceGain) return;
    // Soft gasp
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, t0);
    bp.frequency.exponentialRampToValueAtTime(2800, t0 + 0.12);
    bp.Q.value = 3;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.07, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18);
    src.connect(bp).connect(g).connect(this.voiceGain);
    src.start(t0);
    src.stop(t0 + 0.2);
  }

  public playSad(): void {
    this.syllable('o', 'u', 420, 260, 0.28, 0, 0.14);
    this.syllable('u', 'o', 280, 195, 0.34, 0.24, 0.12);
  }

  public playAngry(): void {
    this.syllable('a', 'o', 240, 165, 0.22, 0, 0.18, 28);
    this.syllable('e', 'u', 220, 150, 0.26, 0.2, 0.16, 32);
  }

  public playEat(): void {
    // Crunch + nom-nom chewing
    for (let i = 0; i < 4; i++) {
      const d = 0.08 + i * 0.21;
      this.playCrunch(d, i === 0 ? 0.14 : 0.09);
      this.syllable('o', 'u', 290 + i * 18, 340 + i * 20, 0.09, d + 0.04, 0.08);
    }
    // Happy gulp + chirp
    this.syllable('u', 'o', 240, 390, 0.11, 1.05, 0.12);
    this.syllable('e', 'i', 420, 620, 0.14, 1.25, 0.15);
  }

  public playCrunch(delay = 0, vol = 0.14): void {
    if (!this.ready() || !this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(rand(1100, 1850), t0);
    bp.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.085);
    src.connect(bp).connect(g).connect(this.sfxGain);
    src.start(t0);
    src.stop(t0 + 0.1);
  }

  public playGulp(): void {
    this.syllable('u', 'o', 230, 410, 0.12, 0.02, 0.13);
    this.syllable('e', 'i', 440, 640, 0.14, 0.22, 0.15);
  }

  public playYawn(): void {
    this.syllable('a', 'o', 420, 210, 0.65, 0, 0.12);
  }

  public playSnore(): void {
    if (!this.ready() || !this.ctx || !this.noiseBuffer || !this.voiceGain) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(280, t0);
    lp.frequency.exponentialRampToValueAtTime(420, t0 + 0.45);
    lp.Q.value = 4.5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.06, t0 + 0.2);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.62);
    src.connect(lp).connect(g).connect(this.voiceGain);
    src.start(t0);
    src.stop(t0 + 0.65);
  }

  public playPurr(): void {
    if (!this.ready() || !this.ctx || !this.voiceGain) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoG = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 68;
    lfo.frequency.value = 22;
    lfoG.gain.value = 0.04;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.075, t0 + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.55);
    lfo.connect(lfoG).connect(g.gain);
    osc.connect(g).connect(this.voiceGain);
    osc.start(t0);
    lfo.start(t0);
    osc.stop(t0 + 0.58);
    lfo.stop(t0 + 0.58);
  }

  public playSneeze(): void {
    // Windup inhale
    this.syllable('a', 'i', 340, 520, 0.28, 0, 0.09);
    // "CHOO!"
    if (!this.ready() || !this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    const t0 = this.ctx.currentTime + 0.68;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2400, t0);
    hp.frequency.exponentialRampToValueAtTime(900, t0 + 0.24);
    hp.Q.value = 1.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.24, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.26);
    src.connect(hp).connect(g).connect(this.sfxGain);
    src.start(t0);
    src.stop(t0 + 0.28);
    this.syllable('u', 'o', 640, 260, 0.16, 0.68, 0.14);
  }

  public playDanceBeat(): void {
    if (!this.ready() || !this.ctx || !this.sfxGain) return;
    const notes = [392, 440, 523.25, 587.33, 659.25, 587.33, 523.25, 783.99];
    notes.forEach((f, i) => {
      const t0 = this.ctx!.currentTime + i * 0.28;
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t0);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.065, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
      osc.connect(g).connect(this.sfxGain!);
      osc.start(t0);
      osc.stop(t0 + 0.24);
    });
  }

  public playSing(): void {
    const phrase: Array<[keyof typeof VOWELS, number, number]> = [
      ['a', 440, 0],
      ['e', 494, 0.34],
      ['i', 554, 0.68],
      ['o', 494, 1.02],
      ['u', 659, 1.38],
    ];
    for (const [v, f, d] of phrase) {
      this.syllable(v, v, f, f * 1.03, 0.29, d, 0.14, 10);
    }
  }

  public playBoing(): void {
    if (!this.ready() || !this.ctx || !this.sfxGain) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, t0);
    osc.frequency.exponentialRampToValueAtTime(520, t0 + 0.14);
    osc.frequency.exponentialRampToValueAtTime(410, t0 + 0.24);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.14, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + 0.3);
  }

  /** Springy takeoff lift combining airy push-off whoosh and soft upward boing. */
  public playTakeoff(): void {
    if (!this.ready() || !this.ctx || !this.sfxGain) return;
    this.playBoing();
    if (!this.noiseBuffer) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(420, t0);
    bp.frequency.exponentialRampToValueAtTime(1750, t0 + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.06, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2);
    src.connect(bp).connect(g).connect(this.sfxGain);
    src.start(t0);
    src.stop(t0 + 0.22);
  }

  /** Cushioned plush landing impact thump with subtle radiating air puff. */
  public playLandThump(intensity = 1): void {
    if (!this.ready() || !this.ctx || !this.sfxGain) return;
    const t0 = this.ctx.currentTime;
    const amt = clamp(intensity, 0.35, 1.5);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, t0);
    osc.frequency.exponentialRampToValueAtTime(44, t0 + 0.11);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.11 * amt, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.15);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + 0.16);
    if (this.noiseBuffer) {
      const puff = this.ctx.createBufferSource();
      puff.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(720, t0);
      lp.frequency.exponentialRampToValueAtTime(240, t0 + 0.14);
      const pg = this.ctx.createGain();
      pg.gain.setValueAtTime(0.045 * amt, t0);
      pg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.15);
      puff.connect(lp).connect(pg).connect(this.sfxGain);
      puff.start(t0);
      puff.stop(t0 + 0.16);
    }
  }

  public playFootstep(intensity = 1): void {
    if (!this.ready() || !this.ctx || !this.sfxGain) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, t0);
    osc.frequency.exponentialRampToValueAtTime(48, t0 + 0.065);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.055 * clamp(intensity, 0.2, 1.5), t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.075);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + 0.08);
  }

  public playBallBounce(speed: number): void {
    if (!this.ready() || !this.ctx || !this.sfxGain) return;
    const t0 = this.ctx.currentTime;
    const lvl = clamp(speed / 7, 0.2, 1);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220 + lvl * 110, t0);
    osc.frequency.exponentialRampToValueAtTime(95, t0 + 0.08);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12 * lvl, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + 0.1);
  }

  public playFurRustle(): void {
    if (!this.ready() || !this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'highpass';
    bp.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.032, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
    src.connect(bp).connect(g).connect(this.sfxGain);
    src.start(t0);
    src.stop(t0 + 0.14);
  }

  public playTalk(textLen: number): void {
    const count = clamp(Math.ceil(textLen / 7), 1, 5);
    const vowels: Array<keyof typeof VOWELS> = ['a', 'e', 'i', 'o', 'u'];
    for (let i = 0; i < count; i++) {
      const v0 = vowels[Math.floor(Math.random() * vowels.length)]!;
      const v1 = vowels[Math.floor(Math.random() * vowels.length)]!;
      const f = rand(370, 590);
      this.syllable(v0, v1, f, f * rand(0.88, 1.25), 0.085, i * 0.095, 0.11);
    }
  }

  public playUiTick(): void {
    if (!this.ready() || !this.ctx || !this.sfxGain) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, t0);
    osc.frequency.exponentialRampToValueAtTime(520, t0 + 0.032);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.04, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.036);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + 0.04);
  }

  public playBubblePop(): void {
    if (!this.ready() || !this.ctx || !this.sfxGain) return;
    const t0 = this.ctx.currentTime;
    const base = rand(520, 880);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, t0);
    osc.frequency.exponentialRampToValueAtTime(base * 2.1, t0 + 0.045);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.055, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.055);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + 0.06);
  }

  public playPartyPop(): void {
    if (!this.ready() || !this.ctx || !this.sfxGain) return;
    const t0 = this.ctx.currentTime;
    // Festive cork pop
    const pop = this.ctx.createOscillator();
    pop.type = 'triangle';
    pop.frequency.setValueAtTime(320, t0);
    pop.frequency.exponentialRampToValueAtTime(95, t0 + 0.08);
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.001, t0);
    pg.gain.linearRampToValueAtTime(0.22, t0 + 0.008);
    pg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
    pop.connect(pg).connect(this.sfxGain);
    pop.start(t0);
    pop.stop(t0 + 0.1);
    // Twinkling celebration arpeggio
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const start = t0 + 0.04 + i * 0.065;
      const chime = this.ctx!.createOscillator();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(freq, start);
      const cg = this.ctx!.createGain();
      cg.gain.setValueAtTime(0.001, start);
      cg.gain.linearRampToValueAtTime(0.085, start + 0.015);
      cg.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      chime.connect(cg).connect(this.sfxGain!);
      chime.start(start);
      chime.stop(start + 0.3);
    });
  }

  public playWhoosh(): void {
    if (!this.ready() || !this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, t0);
    bp.frequency.exponentialRampToValueAtTime(1650, t0 + 0.18);
    bp.frequency.exponentialRampToValueAtTime(520, t0 + 0.42);
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.11, t0 + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.44);
    src.connect(bp).connect(g).connect(this.sfxGain);
    src.start(t0);
    src.stop(t0 + 0.46);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
