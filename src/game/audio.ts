import { Howl, Howler } from 'howler';

const BASE = import.meta.env.BASE_URL;

export type Sfx =
  | 'hit' | 'whoosh' | 'shoot' | 'block' | 'parry' | 'super' | 'boom'
  | 'combo' | 'warn' | 'jump' | 'hurt' | 'win' | 'lose' | 'click';

const SFX_VOL: Record<Sfx, number> = {
  hit: 0.9, whoosh: 0.5, shoot: 0.5, block: 0.8, parry: 0.9, super: 1, boom: 1,
  combo: 0.7, warn: 0.45, jump: 0.4, hurt: 0.9, win: 0.9, lose: 0.9, click: 0.6,
};

const sfx = {} as Record<Sfx, Howl>;
(Object.keys(SFX_VOL) as Sfx[]).forEach((n) => {
  sfx[n] = new Howl({ src: [`${BASE}sfx/${n}.wav`], volume: SFX_VOL[n], preload: true });
});

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/* ------------------------------------------------------------------ *
 *  Villain voice: <audio> elements -> Web Audio graph (always 1.0x speed)
 *  boss stage: real-time +6 semitone pitch shift (two crossfaded, sawtooth-
 *  modulated delay lines), loud, through a limiter.
 * ------------------------------------------------------------------ */
const VOICE_COUNT = 10;
const BOSS_SEMITONES = 6;
const BOSS_LOUDNESS = 6;

let ctx: AudioContext | null = null;
function getCtx(): AudioContext {
  if (!ctx) ctx = (Howler.ctx as AudioContext | undefined) ?? new AudioContext();
  return ctx;
}

interface PitchShifter { input: GainNode; output: GainNode; setSemitones: (st: number) => void }

function createPitchShifter(c: AudioContext): PitchShifter {
  const T = 0.1; // grain period (s)
  const sr = c.sampleRate;
  const len = Math.floor(T * sr);
  const half = Math.floor(len / 2);
  // delay-time ramp 1 -> 0 (delay shrinking = pitch up)
  const ramp = c.createBuffer(1, len, sr);
  const rd = ramp.getChannelData(0);
  for (let i = 0; i < len; i++) rd[i] = (len - i) / len;
  // equal-power triangular crossfade window
  const fade = c.createBuffer(1, len, sr);
  const fd = fade.getChannelData(0);
  for (let i = 0; i < len; i++) fd[i] = i < half ? Math.sqrt(i / half) : Math.sqrt(1 - (i - half) / (len - half));

  const input = c.createGain();
  const output = c.createGain();
  const modGains: GainNode[] = [];
  const t0 = c.currentTime + 0.05;
  for (let k = 0; k < 2; k++) {
    const delay = c.createDelay(1);
    delay.delayTime.value = 0;
    const modGain = c.createGain();
    modGain.gain.value = 0;
    modGains.push(modGain);
    const mod = c.createBufferSource();
    mod.buffer = ramp; mod.loop = true;
    mod.connect(modGain); modGain.connect(delay.delayTime);
    const fadeSrc = c.createBufferSource();
    fadeSrc.buffer = fade; fadeSrc.loop = true;
    const mix = c.createGain();
    mix.gain.value = 0;
    fadeSrc.connect(mix.gain);
    input.connect(delay); delay.connect(mix); mix.connect(output);
    const st = t0 + (k === 0 ? 0 : T / 2);
    mod.start(st); fadeSrc.start(st);
  }
  return {
    input, output,
    setSemitones(st: number) {
      const sweep = (Math.pow(2, st / 12) - 1) * T; // delay sweep per period => pitch ratio
      modGains.forEach((g) => g.gain.setTargetAtTime(sweep, c.currentTime, 0.01));
    },
  };
}

interface VoiceGraph { els: HTMLAudioElement[]; bus: GainNode; dry: GainNode; wet: GainNode; out: GainNode }
let vg: VoiceGraph | null = null;
let boss = false;
let muted = false;
let unlocked = false;
let lastVoice = -1e9;

function applyGains(): void {
  if (!vg) return;
  const t = getCtx().currentTime;
  vg.dry.gain.setTargetAtTime(boss ? 0 : 1, t, 0.01);
  vg.wet.gain.setTargetAtTime(boss ? 1 : 0, t, 0.01);
  vg.out.gain.setTargetAtTime(muted ? 0 : boss ? BOSS_LOUDNESS : 1, t, 0.01);
}

function buildVoiceGraph(): VoiceGraph {
  if (vg) return vg;
  const c = getCtx();
  const bus = c.createGain();
  const dry = c.createGain();
  const wet = c.createGain();
  const out = c.createGain();
  const limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -6; limiter.knee.value = 0; limiter.ratio.value = 20;
  limiter.attack.value = 0.003; limiter.release.value = 0.1;
  const shifter = createPitchShifter(c);
  shifter.setSemitones(BOSS_SEMITONES);
  bus.connect(dry); dry.connect(out);
  bus.connect(shifter.input); shifter.output.connect(wet); wet.connect(out);
  out.connect(limiter); limiter.connect(c.destination);
  const els: HTMLAudioElement[] = [];
  for (let i = 1; i <= VOICE_COUNT; i++) {
    const a = new Audio(`${BASE}voice/${i}.mp3`);
    a.preload = 'auto';
    a.playbackRate = 1; // normal speed, always
    a.setAttribute('playsinline', '');
    c.createMediaElementSource(a).connect(bus);
    els.push(a);
  }
  vg = { els, bus, dry, wet, out };
  applyGains();
  return vg;
}

export const audio = {
  /** Safe to call on every tap/click/key: resumes the AudioContext (required by iOS Safari
   *  and desktop autoplay policies) and, once, unlocks each <audio> element for later playback. */
  unlock(): void {
    const c = getCtx();
    if (c.state !== 'running') void c.resume();
    if (unlocked) return;
    unlocked = true;
    try {
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) nav.audioSession.type = 'playback'; // ignore iOS silent switch
    } catch { /* not supported */ }
    // play a silent buffer inside the gesture (classic iOS unlock)
    const sb = c.createBufferSource();
    sb.buffer = c.createBuffer(1, 1, 22050);
    sb.connect(c.destination);
    sb.start(0);
    // iOS requires each media element to be started from a user gesture once
    const g = buildVoiceGraph();
    g.bus.gain.value = 0; // keep the unlock silent
    void Promise.all(
      g.els.map((el) => el.play().then(() => { el.pause(); el.currentTime = 0; }).catch(() => undefined)),
    ).then(() => { g.bus.gain.value = 1; });
  },

  setBoss(b: boolean): void {
    boss = b;
    applyGains();
  },

  setMuted(m: boolean): void {
    muted = m;
    Howler.mute(m);
    applyGains();
  },

  /** Zero-lag (WebAudio) sfx with random pitch 0.95 - 1.05. */
  play(name: Sfx, vol = 1): void {
    const h = sfx[name];
    const id = h.play();
    h.rate(rnd(0.95, 1.05), id);
    if (vol !== 1) h.volume(Math.min(1, SFX_VOL[name] * vol), id);
  },

  /** Random villain voiceline, at most one per second. Always 1.0x speed;
   *  boss stage: pitched up +6 semitones, very loud. */
  voice(): void {
    const now = performance.now();
    if (now - lastVoice < 1000) return;
    lastVoice = now;
    const g = buildVoiceGraph();
    const c = getCtx();
    if (c.state !== 'running') void c.resume();
    applyGains();
    const el = g.els[Math.floor(Math.random() * g.els.length)];
    g.els.forEach((e) => e.pause());
    el.currentTime = 0;
    el.playbackRate = 1;
    void el.play().catch(() => undefined);
  },
};
