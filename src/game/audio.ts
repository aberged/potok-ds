// Procedural sound: every blip is made from oscillators and noise in code, so
// the build stays a single file with no audio assets. Nothing is created until
// `unlock()` runs inside a user gesture, which is what autoplay rules require.

export type GameSound =
  | 'pickup'
  | 'golden'
  | 'dash'
  | 'emote'
  | 'find'
  | 'return'
  | 'bait'
  | 'hook';

export type SoundDetail = {
  /** Drops in the current chain; the tone climbs with it. */
  chain?: number;
};

export const AUDIO_MUTED_KEY = 'potok-audio-muted-v1';

const MASTER_GAIN = 0.34;
const AMBIENCE_GAIN = 0.05;
/** A chain longer than this stops raising the pitch. */
const MAX_TONE_STEP = 24;

/** The tone of a drop, higher the longer the chain. Pure, so it can be tested. */
export function pickupTone(chain: number, golden: boolean): number {
  const steps = Number.isFinite(chain) ? Math.round(chain) : 0;
  const step = Math.min(MAX_TONE_STEP, Math.max(0, steps));
  return (golden ? 660 : 440) + step * (golden ? 55 : 45);
}

type AudioContextCtor = new () => AudioContext;

function audioContextCtor(): AudioContextCtor | null {
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

export class ArenaAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambience: AudioBufferSourceNode | null = null;
  private muted = false;

  get isMuted(): boolean {
    return this.muted;
  }

  /** Must run from a user gesture (a click or a key press) the first time. */
  unlock(): void {
    if (!this.context) {
      const Ctor = audioContextCtor();
      if (!Ctor) {
        return;
      }

      try {
        const context = new Ctor();
        const master = context.createGain();
        master.gain.value = this.muted ? 0 : MASTER_GAIN;
        master.connect(context.destination);
        this.context = context;
        this.master = master;
        this.startAmbience(context, master);
      } catch {
        this.context = null;
        this.master = null;
        return;
      }
    }

    const context = this.context;
    if (context && context.state === 'suspended') {
      void context.resume().catch(() => undefined);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    const context = this.context;
    const master = this.master;
    if (context && master) {
      master.gain.setTargetAtTime(muted ? 0 : MASTER_GAIN, context.currentTime, 0.05);
    }
  }

  /** Silences the arena without closing the context, for the start screen. */
  suspend(): void {
    const context = this.context;
    if (context && context.state === 'running') {
      void context.suspend().catch(() => undefined);
    }
  }

  play(event: GameSound, detail?: SoundDetail): void {
    const context = this.context;
    const master = this.master;
    if (!context || !master || this.muted || context.state !== 'running') {
      return;
    }

    const chain = detail?.chain ?? 0;
    switch (event) {
      case 'pickup':
        this.playBlip(context, master, pickupTone(chain, false), 0.16);
        break;
      case 'golden':
        this.playBlip(context, master, pickupTone(chain, true), 0.15);
        this.playBlip(context, master, pickupTone(chain, true) * 1.5, 0.09, 0.06);
        break;
      case 'dash':
        this.playDash(context, master);
        break;
      case 'emote':
        this.playBlip(context, master, 880, 0.08);
        break;
      case 'find':
        this.playBlip(context, master, 880, 0.12);
        this.playBlip(context, master, 1_320, 0.1, 0.09);
        break;
      // A return falls: the tone drops as the accessory goes back to the water.
      case 'return':
        this.playBlip(context, master, 620, 0.13);
        this.playBlip(context, master, 410, 0.11, 0.08);
        break;
      // A bait lands: a short, soft splash.
      case 'bait':
        this.playSplash(context, master);
        break;
      // The hook takes the fish: the reel drops and the line pulls.
      case 'hook':
        this.playBlip(context, master, 300, 0.14);
        this.playBlip(context, master, 190, 0.12, 0.08);
        this.playSplash(context, master, 0.6);
        break;
    }
  }

  dispose(): void {
    this.ambience?.stop();
    this.ambience = null;
    const context = this.context;
    this.context = null;
    this.master = null;
    if (context) {
      void context.close().catch(() => undefined);
    }
  }

  private playBlip(
    context: AudioContext,
    out: GainNode,
    frequency: number,
    volume: number,
    delay = 0,
  ): void {
    const at = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, at);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * 1.35, at + 0.09);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
    oscillator.connect(gain);
    gain.connect(out);
    oscillator.start(at);
    oscillator.stop(at + 0.2);
  }

  private playDash(context: AudioContext, out: GainNode): void {
    const duration = 0.24;
    const at = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = this.noiseBuffer(context, duration);

    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(900, at);
    filter.frequency.exponentialRampToValueAtTime(2_400, at + duration);

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.13, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    source.start(at);
  }

  /** A bait hitting the water: filtered noise that falls in pitch. */
  private playSplash(context: AudioContext, out: GainNode, scale = 1): void {
    const duration = 0.2;
    const at = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = this.noiseBuffer(context, duration);

    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(1_400, at);
    filter.frequency.exponentialRampToValueAtTime(520, at + duration);

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.09 * scale, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    source.start(at);
  }

  // Brown-ish noise reads as water rather than as hiss.
  private startAmbience(context: AudioContext, master: GainNode): void {
    if (this.ambience) {
      return;
    }

    const source = context.createBufferSource();
    source.buffer = this.noiseBuffer(context, 2, true);
    source.loop = true;

    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 620;

    const gain = context.createGain();
    gain.gain.value = AMBIENCE_GAIN;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start();
    this.ambience = source;
  }

  private noiseBuffer(context: AudioContext, seconds: number, brown = false): AudioBuffer {
    const frames = Math.max(1, Math.floor(context.sampleRate * seconds));
    const buffer = context.createBuffer(1, frames, context.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;

    for (let index = 0; index < frames; index += 1) {
      const white = Math.random() * 2 - 1;
      if (brown) {
        last = (last + white * 0.02) * 0.995;
        data[index] = last * 6;
      } else {
        data[index] = white;
      }
    }

    return buffer;
  }
}

