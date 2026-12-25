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

const voices: Howl[] = [];
for (let i = 1; i <= 10; i++) {
  voices.push(new Howl({ src: [`${BASE}voice/${i}.mp3`], volume: 1, preload: true }));
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface HowlSound { _node?: { gain?: AudioParam } }
function setGain(h: Howl, id: number, g: number): void {
  const ctx = Howler.ctx;
  const s = (h as unknown as { _soundById: (i: number) => HowlSound | null })._soundById(id);
  if (s && s._node && s._node.gain && ctx) s._node.gain.setValueAtTime(g, ctx.currentTime);
}

let boss = false;
let unlocked = false;
let lastVoice = -1e9;
let current: Howl | null = null;

export const audio = {
  /** Call from the first user gesture: resumes the AudioContext (iOS Safari) and
   *  asks iOS to treat us as media playback so the silent switch doesn't mute us. */
  unlock(): void {
    if (unlocked) return;
    unlocked = true;
    try {
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) nav.audioSession.type = 'playback';
    } catch { /* not supported */ }
    const ctx = Howler.ctx;
    if (ctx && ctx.state !== 'running') void ctx.resume();
  },

  setBoss(b: boolean): void {
    boss = b;
  },

  setMuted(m: boolean): void {
    Howler.mute(m);
  },

  /** Zero-lag (WebAudio) sfx with random pitch 0.95 - 1.05. */
  play(name: Sfx, vol = 1): void {
    const h = sfx[name];
    const id = h.play();
    h.rate(rnd(0.95, 1.05), id);
    if (vol !== 1) h.volume(Math.min(1, SFX_VOL[name] * vol), id);
  },

  /** Random villain voiceline, at most one per second. Boss stage: 5x speed and very loud. */
  voice(): void {
    const now = performance.now();
    if (now - lastVoice < 1000) return;
    lastVoice = now;
    const h = voices[Math.floor(Math.random() * voices.length)];
    if (current) current.stop();
    current = h;
    if (h.state() !== 'loaded') return;
    const id = h.play();
    h.rate(boss ? 5 : 1, id);
    setGain(h, id, boss ? 6 : 1);
  },
};
