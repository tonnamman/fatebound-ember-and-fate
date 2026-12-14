import type { BiomeId } from '../../shared/types.js';

export type AmbientMode = 'camp' | BiomeId;

export interface SoundEngine {
  playCardFlip(): void;
  playHitPhysical(): void;
  playHitMagic(): void;
  playShieldGuard(): void;
  playHealChime(): void;
  playEventSuccess(): void;
  playEventFail(): void;
  playFateToken(): void;
  playForgeHammer(): void;
  playUiClick(): void;
  startAmbient(mode: AmbientMode): void;
  stopAmbient(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
}

interface AmbientNodes {
  mode: AmbientMode;
  gain: GainNode;
  oscillators: OscillatorNode[];
  noiseSource: AudioBufferSourceNode | null;
  chimeTimer: ReturnType<typeof setInterval> | null;
}

class WebAudioSoundEngine implements SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private ambient: AmbientNodes | null = null;

  private ensureContext(): AudioContext | null {
    if (this.muted) {
      return null;
    }
    if (typeof window === 'undefined') {
      return null;
    }

    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) {
          return null;
        }
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.75;
        this.masterGain.connect(this.ctx.destination);
      }

      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {
          // Ignore autoplay restriction errors in headless / pre-gesture contexts
        });
      }

      return this.ctx;
    } catch {
      return null;
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    try {
      if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
        return this.noiseBuffer;
      }
      const length = Math.floor(ctx.sampleRate * 2);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
      return buffer;
    } catch {
      return null;
    }
  }

  private playTone(options: {
    type: OscillatorType;
    freqStart: number;
    freqEnd?: number;
    attack?: number;
    duration: number;
    peakGain: number;
    delay?: number;
    filterFreq?: number;
    filterType?: BiquadFilterType;
  }): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    try {
      const now = ctx.currentTime + (options.delay ?? 0);
      const attack = Math.max(0.002, options.attack ?? 0.008);
      const duration = Math.max(attack + 0.01, options.duration);

      const osc = ctx.createOscillator();
      const env = ctx.createGain();

      osc.type = options.type;
      osc.frequency.setValueAtTime(options.freqStart, now);
      if (options.freqEnd !== undefined && options.freqEnd !== options.freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.freqEnd), now + duration);
      }

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(options.peakGain, now + attack);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      if (options.filterFreq) {
        const filter = ctx.createBiquadFilter();
        filter.type = options.filterType ?? 'lowpass';
        filter.frequency.setValueAtTime(options.filterFreq, now);
        osc.connect(filter);
        filter.connect(env);
      } else {
        osc.connect(env);
      }

      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Safe no-op if audio nodes fail
    }
  }

  private playFilteredNoise(options: {
    duration: number;
    peakGain: number;
    filterType: BiquadFilterType;
    freqStart: number;
    freqEnd?: number;
    q?: number;
    delay?: number;
    attack?: number;
  }): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const buf = this.getNoiseBuffer(ctx);
    if (!buf) return;

    try {
      const now = ctx.currentTime + (options.delay ?? 0);
      const attack = Math.max(0.002, options.attack ?? 0.006);
      const duration = Math.max(attack + 0.01, options.duration);

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = options.filterType;
      filter.frequency.setValueAtTime(options.freqStart, now);
      if (options.freqEnd !== undefined) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, options.freqEnd), now + duration);
      }
      if (options.q !== undefined) {
        filter.Q.setValueAtTime(options.q, now);
      }

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(options.peakGain, now + attack);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      src.connect(filter);
      filter.connect(env);
      env.connect(this.masterGain);

      src.start(now);
      src.stop(now + duration + 0.02);
    } catch {
      // Safe no-op
    }
  }

  playCardFlip(): void {
    // Crisp parchment swish + soft tabletop placement tap
    this.playFilteredNoise({
      duration: 0.11,
      peakGain: 0.16,
      filterType: 'bandpass',
      freqStart: 1200,
      freqEnd: 2800,
      q: 1.8,
      attack: 0.008,
    });
    this.playTone({
      type: 'triangle',
      freqStart: 220,
      freqEnd: 110,
      duration: 0.07,
      peakGain: 0.12,
      delay: 0.04,
    });
  }

  playHitPhysical(): void {
    // Punchy low impact + steel slash burst
    this.playTone({
      type: 'triangle',
      freqStart: 155,
      freqEnd: 42,
      duration: 0.18,
      peakGain: 0.36,
      attack: 0.003,
    });
    this.playFilteredNoise({
      duration: 0.12,
      peakGain: 0.25,
      filterType: 'bandpass',
      freqStart: 1800,
      freqEnd: 420,
      q: 1.2,
      attack: 0.002,
    });
  }

  playHitMagic(): void {
    // Arcane resonant sweep + crystalline shimmer
    this.playTone({
      type: 'sawtooth',
      freqStart: 640,
      freqEnd: 220,
      duration: 0.28,
      peakGain: 0.18,
      filterFreq: 2400,
      attack: 0.01,
    });
    this.playTone({
      type: 'sine',
      freqStart: 980,
      freqEnd: 1480,
      duration: 0.22,
      peakGain: 0.15,
      delay: 0.03,
    });
    this.playFilteredNoise({
      duration: 0.24,
      peakGain: 0.12,
      filterType: 'highpass',
      freqStart: 2400,
      freqEnd: 4800,
      attack: 0.01,
    });
  }

  playShieldGuard(): void {
    // Metallic shield clang + solid bass brace
    this.playTone({
      type: 'triangle',
      freqStart: 280,
      freqEnd: 190,
      duration: 0.24,
      peakGain: 0.22,
      attack: 0.003,
    });
    this.playTone({
      type: 'sine',
      freqStart: 740,
      freqEnd: 710,
      duration: 0.32,
      peakGain: 0.16,
      attack: 0.002,
    });
    this.playTone({
      type: 'sine',
      freqStart: 1125,
      freqEnd: 1090,
      duration: 0.28,
      peakGain: 0.11,
      attack: 0.002,
    });
  }

  playHealChime(): void {
    // Warm ascending restorative triad + octave shimmer
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playTone({
        type: 'sine',
        freqStart: freq,
        duration: 0.36,
        peakGain: 0.14,
        delay: idx * 0.065,
        attack: 0.012,
      });
    });
  }

  playEventSuccess(): void {
    // Bright heroic RPG progression
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, idx) => {
      this.playTone({
        type: 'triangle',
        freqStart: freq,
        duration: idx === notes.length - 1 ? 0.45 : 0.2,
        peakGain: 0.18,
        delay: idx * 0.075,
        filterFreq: 3200,
        attack: 0.008,
      });
    });
  }

  playEventFail(): void {
    // Ominous descending minor/tritone warning
    this.playTone({
      type: 'sawtooth',
      freqStart: 233.08,
      freqEnd: 164.81,
      duration: 0.26,
      peakGain: 0.18,
      filterFreq: 850,
      attack: 0.01,
    });
    this.playTone({
      type: 'sawtooth',
      freqStart: 155.56,
      freqEnd: 98.0,
      duration: 0.42,
      peakGain: 0.22,
      delay: 0.16,
      filterFreq: 680,
      attack: 0.012,
    });
  }

  playFateToken(): void {
    // Crystalline mystic chime
    this.playTone({
      type: 'sine',
      freqStart: 880,
      duration: 0.35,
      peakGain: 0.16,
      attack: 0.005,
    });
    this.playTone({
      type: 'sine',
      freqStart: 1318.5,
      duration: 0.42,
      peakGain: 0.14,
      delay: 0.055,
      attack: 0.005,
    });
    this.playTone({
      type: 'triangle',
      freqStart: 1760,
      duration: 0.38,
      peakGain: 0.08,
      delay: 0.11,
      attack: 0.005,
    });
  }

  playForgeHammer(): void {
    // Heavy hammer strike + bright anvil ring + ember hiss
    this.playTone({
      type: 'square',
      freqStart: 190,
      freqEnd: 75,
      duration: 0.15,
      peakGain: 0.18,
      filterFreq: 950,
      attack: 0.002,
    });
    this.playTone({
      type: 'sine',
      freqStart: 1240,
      freqEnd: 1210,
      duration: 0.5,
      peakGain: 0.16,
      attack: 0.002,
    });
    this.playTone({
      type: 'sine',
      freqStart: 1860,
      freqEnd: 1830,
      duration: 0.42,
      peakGain: 0.1,
      attack: 0.002,
    });
    this.playFilteredNoise({
      duration: 0.22,
      peakGain: 0.1,
      filterType: 'highpass',
      freqStart: 3200,
      freqEnd: 1800,
      delay: 0.03,
    });
  }

  playUiClick(): void {
    this.playTone({
      type: 'triangle',
      freqStart: 560,
      freqEnd: 290,
      duration: 0.045,
      peakGain: 0.1,
      attack: 0.002,
    });
  }

  startAmbient(mode: AmbientMode): void {
    if (this.ambient && this.ambient.mode === mode) {
      return;
    }

    this.stopAmbient();

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    try {
      const config: Record<
        AmbientMode,
        {
          freqs: [number, number];
          filterHz: number;
          noiseHz: number;
          noiseGain: number;
          chimes: number[];
        }
      > = {
        camp: {
          freqs: [73.42, 110.0], // D2 + A2 warm hearth drone
          filterHz: 260,
          noiseHz: 420,
          noiseGain: 0.025,
          chimes: [293.66, 329.63, 440, 587.33],
        },
        cursed_forest: {
          freqs: [61.74, 92.5], // B1 + F#2 eerie woodland mist
          filterHz: 220,
          noiseHz: 520,
          noiseGain: 0.03,
          chimes: [246.94, 293.66, 369.99, 493.88],
        },
        ancient_ruins: {
          freqs: [69.3, 103.83], // C#2 + G#2 temple monoliths
          filterHz: 240,
          noiseHz: 360,
          noiseGain: 0.02,
          chimes: [277.18, 329.63, 415.3, 554.37],
        },
        underground_mine: {
          freqs: [55.0, 82.41], // A1 + E2 deep forge cavern
          filterHz: 185,
          noiseHz: 280,
          noiseGain: 0.035,
          chimes: [220, 261.63, 329.63, 440],
        },
      };

      const spec = config[mode];
      const ambientGain = ctx.createGain();
      ambientGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      ambientGain.gain.linearRampToValueAtTime(0.14, ctx.currentTime + 1.2);
      ambientGain.connect(this.masterGain);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(spec.filterHz, ctx.currentTime);
      lp.connect(ambientGain);

      const oscillators: OscillatorNode[] = spec.freqs.map((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(f, ctx.currentTime);
        const subGain = ctx.createGain();
        subGain.gain.value = idx === 0 ? 0.55 : 0.25;
        osc.connect(subGain);
        subGain.connect(lp);
        osc.start();
        return osc;
      });

      let noiseSource: AudioBufferSourceNode | null = null;
      const buf = this.getNoiseBuffer(ctx);
      if (buf) {
        noiseSource = ctx.createBufferSource();
        noiseSource.buffer = buf;
        noiseSource.loop = true;

        const noiseFilter = ctx.createBiquadFilter();
        noiseFilter.type = 'bandpass';
        noiseFilter.frequency.setValueAtTime(spec.noiseHz, ctx.currentTime);
        noiseFilter.Q.setValueAtTime(0.9, ctx.currentTime);

        const nGain = ctx.createGain();
        nGain.gain.value = spec.noiseGain;

        noiseSource.connect(noiseFilter);
        noiseFilter.connect(nGain);
        nGain.connect(ambientGain);
        noiseSource.start();
      }

      let chimeStep = 0;
      const chimeTimer = setInterval(() => {
        if (this.muted || !this.ambient || this.ambient.mode !== mode) return;
        const note = spec.chimes[chimeStep % spec.chimes.length];
        chimeStep += 1;
        this.playTone({
          type: 'sine',
          freqStart: note,
          duration: 1.4,
          peakGain: 0.035,
          attack: 0.08,
          filterFreq: 1400,
        });
      }, 3600);

      this.ambient = {
        mode,
        gain: ambientGain,
        oscillators,
        noiseSource,
        chimeTimer,
      };
    } catch {
      // Safe no-op
    }
  }

  stopAmbient(): void {
    const active = this.ambient;
    if (!active) return;
    this.ambient = null;

    if (active.chimeTimer !== null) {
      clearInterval(active.chimeTimer);
    }

    try {
      const ctx = this.ctx;
      const stopTime = ctx ? ctx.currentTime + 0.15 : 0;
      if (ctx) {
        active.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05);
      }
      for (const osc of active.oscillators) {
        try {
          osc.stop(stopTime);
        } catch {
          // ignore
        }
      }
      if (active.noiseSource) {
        try {
          active.noiseSource.stop(stopTime);
        } catch {
          // ignore
        }
      }
    } catch {
      // Safe no-op
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      try {
        this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.75, this.ctx.currentTime, 0.02);
      } catch {
        // ignore
      }
    }
    if (muted) {
      this.stopAmbient();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }
}

export const soundEngine: SoundEngine = new WebAudioSoundEngine();
