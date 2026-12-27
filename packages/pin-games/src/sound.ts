/**
 * Every sound is made on the spot with Web Audio: nothing to download. Browsers only allow sound
 * after a touch, so `ready()` is called from the first one.
 */
export interface Loop {
  set: (gain: number) => void;
  stop: () => void;
}

type Tone = { type?: OscillatorType; gain?: number; to?: number; delay?: number };
type Hiss = {
  freq?: number;
  q?: number;
  gain?: number;
  type?: BiquadFilterType;
  to?: number;
  delay?: number;
};

export function createSound(on: boolean) {
  let muted = !on;
  let ctx: AudioContext | null = null;
  let out: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  const loops = new Set<Loop>();

  function ready(): { ctx: AudioContext; out: GainNode; noise: AudioBuffer } | null {
    if (muted) return null;
    if (!ctx || !out || !noise) {
      const Ctor =
        (window.AudioContext as typeof AudioContext | undefined) ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
      out = ctx.createGain();
      out.gain.value = 0.5;
      out.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") void ctx.resume();
    return { ctx, out, noise };
  }

  function tone(freq: number, dur: number, o: Tone = {}) {
    const a = ready();
    if (!a) return;
    const { type = "sine", gain = 0.3, to = freq, delay = 0 } = o;
    const t = a.ctx.currentTime + delay;
    const osc = a.ctx.createOscillator();
    const g = a.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(1e-4, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
    osc.connect(g).connect(a.out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function hiss(dur: number, o: Hiss = {}) {
    const a = ready();
    if (!a) return;
    const { freq = 2000, q = 1, gain = 0.3, type = "bandpass", to = freq, delay = 0 } = o;
    const t = a.ctx.currentTime + delay;
    const src = a.ctx.createBufferSource();
    src.buffer = a.noise;
    src.loop = true;
    const filter = a.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = a.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(1e-4, t + dur);
    src.connect(filter).connect(g).connect(a.out);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  /** A sound that keeps going, silent until `set` gives it a level. */
  function loop({
    freq = 800,
    q = 1,
    osc,
  }: {
    freq?: number;
    q?: number;
    osc?: OscillatorType;
  }): Loop {
    let src: AudioScheduledSourceNode | null = null;
    let g: GainNode | null = null;
    const l: Loop = {
      set(level) {
        const gain = muted || !Number.isFinite(level) ? 0 : Math.max(0, level);
        if (!src || !g) {
          const a = gain > 0 ? ready() : null;
          if (!a) return;
          g = a.ctx.createGain();
          g.gain.value = 0;
          g.connect(a.out);
          const filter = a.ctx.createBiquadFilter();
          if (osc) {
            const o = a.ctx.createOscillator();
            o.type = osc;
            o.frequency.value = freq;
            filter.type = "lowpass";
            filter.frequency.value = 900;
            src = o;
          } else {
            const b = a.ctx.createBufferSource();
            b.buffer = a.noise;
            b.loop = true;
            filter.type = "bandpass";
            filter.frequency.value = freq;
            filter.Q.value = q;
            src = b;
          }
          src.connect(filter).connect(g);
          src.start();
        }
        g.gain.setTargetAtTime(gain, g.context.currentTime, 0.04);
      },
      stop() {
        src?.stop();
        src = null;
        loops.delete(l);
      },
    };
    loops.add(l);
    return l;
  }

  return {
    ready,
    loop,
    get muted() {
      return muted;
    },
    set muted(m: boolean) {
      muted = m;
      if (m) loops.forEach((l) => l.set(0));
    },
    tick(freq = 2600, gain = 0.12) {
      tone(freq, 0.025, { type: "square", gain: gain * 0.5 });
      hiss(0.02, { freq: freq * 1.5, gain });
    },
    click() {
      tone(1500, 0.05, { to: 700, gain: 0.2, type: "triangle" });
      hiss(0.03, { freq: 4000, gain: 0.15 });
    },
    clunk() {
      tone(150, 0.28, { to: 55, gain: 0.55 });
      hiss(0.12, { freq: 900, gain: 0.35, to: 200 });
      tone(620, 0.12, { to: 500, gain: 0.08, type: "triangle", delay: 0.01 });
    },
    thud() {
      tone(110, 0.22, { to: 40, gain: 0.5 });
      hiss(0.1, { freq: 300, type: "lowpass", gain: 0.3 });
    },
    twang() {
      tone(190, 0.35, { to: 70, gain: 0.35, type: "sawtooth" });
      hiss(0.25, { freq: 700, to: 3000, gain: 0.2 });
    },
    whoosh() {
      hiss(0.4, { freq: 400, to: 2400, gain: 0.18, q: 2 });
    },
    note(freq: number) {
      tone(freq, 0.42, { type: "triangle", gain: 0.3 });
      tone(freq * 2, 0.3, { gain: 0.08 });
    },
    shatter() {
      hiss(0.5, { freq: 5200, to: 1800, gain: 0.4, q: 0.7 });
      [2300, 3100, 2700, 3900].forEach((f, i) =>
        tone(f, 0.25, { to: f * 0.8, gain: 0.07, type: "triangle", delay: i * 0.05 }),
      );
    },
    wrong() {
      tone(240, 0.16, { to: 200, gain: 0.2, type: "triangle" });
      tone(180, 0.26, { to: 140, gain: 0.2, type: "triangle", delay: 0.14 });
    },
    chime() {
      [587, 880, 1175, 1760].forEach((f, i) => tone(f, 1.2, { gain: 0.13, delay: i * 0.07 }));
    },
    close() {
      [...loops].forEach((l) => l.stop());
      // Let the last notes ring out before the audio engine goes.
      const c = ctx;
      ctx = out = noise = null;
      muted = true;
      if (c) setTimeout(() => void c.close().catch(() => undefined), 1500);
    },
  };
}

export type Sound = ReturnType<typeof createSound>;
