import { audio } from './audio';
import { input } from './input';
import { MODIFIERS, UPGRADES } from './modes';
import type { EndStats, GameEvent, Hud, ModId, Mode, Stage, UpgradeId } from './types';

export const W = 480;
export const H = 600;
const GY = 540; // ground line
const STEP = 1000 / 60;
const PARRY_BASE = 12; // block pressed within this many frames of impact = PARRY
const MOD_DURATION = 8000; // ms a chaos modifier lasts

type Move = 'none' | 'melee' | 'shot' | 'spread' | 'slam' | 'tele';
type Kind = 'player' | 'jpeg' | 'zombie';

interface Fighter {
  kind: Kind;
  x: number; y: number; w: number; h: number; bw: number; bh: number; vx: number; vy: number;
  hp: number; max: number; face: 1 | -1;
  atk: number; cd: number; fcd: number; stun: number; inv: number;
  bt: number; blockCd: number;
  wind: number; move: Move; armor: number; vuln: number;
  chain: number; chainT: number; hitDone: boolean;
  sx: number; sy: number; svx: number; svy: number; flash: number;
  // enemy AI params
  spd: number; aggr: number; windMul: number; dmg: number; pts: number;
  big: boolean; shots: boolean; tint: string; infected: boolean;
  dead: boolean; deadT: number;
}
interface Shot {
  x: number; y: number; vx: number; vy: number; sz: number; col: string;
  o: 'p' | 'e'; dmg: number; kind: 'shot' | 'super'; dead: boolean; hits: Fighter[];
}
interface Part { x: number; y: number; vx: number; vy: number; l: number; max: number; col: string; s: number }
interface Float { x: number; y: number; l: number; max: number; text: string; col: string; size: number }
interface Hazard { x: number; y: number; warn: number; fall: boolean; done: boolean }
interface Rect { x: number; y: number; w: number; h: number }

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const box = (f: Fighter): Rect => ({ x: f.x, y: f.y, w: f.w, h: f.h });
const ov = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const cx = (f: Fighter) => f.x + f.w / 2;

function mk(x: number, w: number, h: number, face: 1 | -1, hp: number, kind: Kind): Fighter {
  return {
    kind, x, y: GY - h, w, h, bw: w, bh: h, vx: 0, vy: 0, hp, max: hp, face,
    atk: 0, cd: 0, fcd: 0, stun: 0, inv: 0, bt: 0, blockCd: 0,
    wind: 0, move: 'none', armor: 0, vuln: 0, chain: 0, chainT: 0, hitDone: false,
    sx: 1, sy: 1, svx: 0, svy: 0, flash: 0,
    spd: 1.7, aggr: 1, windMul: 1, dmg: 9, pts: 100, big: false, shots: false, tint: '#ffffff', infected: false,
    dead: false, deadT: 0,
  };
}

export class Game {
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private dpr: number;
  private stars: { x: number; y: number; r: number; p: number }[] = [];
  private hudKey = '';

  P: Fighter = mk(70, 44, 96, 1, 100, 'player');
  enemies: Fighter[] = [];
  lastE: Fighter = this.P;

  mode: Mode = 'classic';
  stage: Stage = 'normal';
  boss = false;
  running = false;
  paused = false;
  over = false;
  win = false;
  endT = 0;
  intro = 0;
  t = 0;
  playMs = 0;

  score = 0;
  kills = 0;
  maxCombo = 0;
  meter = 0;
  combo = 0;
  comboT = 0;
  lastStand = false;
  lsUsed = false;
  wasReady = false;
  prevS = false;

  u = { cd: 1, dmg: 1, spd: 1, parry: 0, score: 1, meter: 1 };

  // global rule modifiers
  baseSpeed = 1;
  turbo = 1;
  grav = 0.8;
  swapCtl = false;
  nocd = false;
  meteors = false;
  giant = false;
  dmgOut = 1;
  dmgIn = 1;

  // chaos
  modId: ModId | null = null;
  modLeft = 0;
  modNext = 0;
  lastMod: ModId | null = null;
  chaosN = 0;
  respawnT = 0;
  // survival
  wave = 0;
  waveState: 'fight' | 'clear' = 'fight';
  waveT = 0;
  queue: Fighter[] = [];
  queueT = 0;
  waveHpTotal = 1;
  // zombie
  lives = 3;
  horde = 0;
  zspawnT = 0;
  pendingZ: { x: number; t: number } | null = null;
  // sudden death
  round = 1;
  roundWins = 0;
  roundT = 0;
  roundEndT = 0;

  shake = 0;
  freezeMs = 0;
  shock = -1;
  shots: Shot[] = [];
  parts: Part[] = [];
  floats: Float[] = [];
  hazards: Hazard[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    private img: HTMLImageElement,
    private onHud: (h: Hud) => void,
    private onEvent: (e: GameEvent) => void,
  ) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * this.dpr;
    canvas.height = H * this.dpr;
    const c = canvas.getContext('2d');
    if (!c) throw new Error('2D canvas not supported');
    this.ctx = c;
    for (let i = 0; i < 50; i++) {
      this.stars.push({ x: Math.random() * W, y: Math.random() * GY * 0.8, r: Math.random() * 1.6 + 0.4, p: Math.random() * 6 });
    }
    this.field();
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy(): void { cancelAnimationFrame(this.raf); }

  /* ---------- setup ---------- */
  private jpeg(big: boolean, hp: number): Fighter {
    const f = big ? mk(W - 200, 112, 150, -1, hp, 'jpeg') : mk(W - 160, 92, 120, -1, hp, 'jpeg');
    f.big = big; f.spd = big ? 2.3 : 1.7; f.dmg = big ? 11 : 9; f.pts = big ? 500 : 200; f.shots = !big;
    return f;
  }

  private field(): void {
    this.P = mk(70, 44, 96, 1, 100, 'player');
    this.enemies = []; this.queue = [];
    this.shots = []; this.parts = []; this.floats = []; this.hazards = [];
    this.shock = -1;
    this.combo = 0; this.comboT = 0; this.lastStand = false; this.lsUsed = false; this.prevS = false;
    this.shake = 0; this.freezeMs = 0; this.over = false; this.win = false; this.endT = 0; this.t = 0;
    this.baseSpeed = this.mode === 'sudden' ? 2 : 1;
    this.dmgOut = this.dmgIn = this.mode === 'sudden' ? 4 : 1;
    this.turbo = 1; this.grav = 0.8; this.swapCtl = false; this.nocd = false; this.meteors = false; this.giant = false;
    this.modId = null; this.modLeft = 0; this.modNext = 10000 + Math.random() * 5000; this.lastMod = null;
    this.chaosN = 0; this.respawnT = 0;
    this.wave = 0; this.waveState = 'fight'; this.waveT = 0; this.queueT = 0; this.waveHpTotal = 1;
    this.lives = 3; this.horde = 0; this.zspawnT = 40; this.pendingZ = null;
    this.round = 1; this.roundWins = 0; this.roundT = 15 * 60 * 2; this.roundEndT = 0;
    this.paused = false;
    switch (this.mode) {
      case 'classic': this.enemies = [this.jpeg(this.boss, this.boss ? 140 : 100)]; break;
      case 'chaos': this.enemies = [this.jpeg(false, 120)]; break;
      case 'sudden': this.enemies = [this.suddenEnemy()]; break;
      default: break; // survival / zombie spawn over time
    }
    this.lastE = this.enemies[0] ?? this.P;
  }

  start(mode: Mode, stage: Stage = 'normal', keepRun = false): void {
    this.mode = mode;
    this.stage = mode === 'classic' ? stage : 'normal';
    this.boss = mode === 'classic' && stage === 'boss';
    if (!keepRun) {
      this.score = 0; this.kills = 0; this.maxCombo = 0; this.playMs = 0;
      this.u = { cd: 1, dmg: 1, spd: 1, parry: 0, score: 1, meter: 1 };
      this.meter = 0;
    }
    if (this.boss) this.meter = Math.max(this.meter, 50);
    this.field();
    this.wasReady = this.meter >= 100;
    audio.setBoss(this.boss);
    this.running = true;
    this.intro = this.boss ? 110 : 60;
    const title: Record<Mode, [string, string]> = {
      classic: [this.boss ? 'FINAL BOSS' : 'ROUND 1', this.boss ? '#ff4d6d' : '#ffffff'],
      survival: ['SURVIVE!', '#4dd0ff'],
      zombie: ['ZOMBIE INFECTION', '#7cfc00'],
      chaos: ['CHAOS MODE', '#ff4dff'],
      sudden: ['SUDDEN DEATH', '#ffb300'],
    };
    this.pop(title[mode][0], title[mode][1]);
    audio.play(mode === 'classic' && !this.boss ? 'click' : 'warn');
    this.event({ type: 'kick', power: mode === 'classic' && !this.boss ? 0 : 8 });
  }

  /* ---------- helpers ---------- */
  private event(e: GameEvent): void { this.onEvent(e); }
  private pop(text: string, color: string): void { this.event({ type: 'popup', text, color }); }
  private freeze(ms: number): void { this.freezeMs = Math.max(this.freezeMs, ms); }
  private primary(): Fighter { return this.enemies[0] ?? this.lastE; }
  private mult(): number { return 1 + Math.min(this.combo, 20) * 0.1; }
  private addScore(base: number): void { this.score += Math.round(base * this.mult() * this.u.score); }
  private parryFrames(): number { return Math.round((PARRY_BASE + this.u.parry) * this.baseSpeed); }
  private speed(): number { return this.baseSpeed * this.turbo; }
  private alive(): Fighter[] { return this.enemies.filter((e) => !e.dead); }
  private nearest(): Fighter | null {
    let best: Fighter | null = null;
    let bd = Infinity;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = Math.abs(cx(e) - cx(this.P));
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  private reach(f: Fighter, len: number): Rect {
    const l = len * (f.w / f.bw);
    return { x: f.face > 0 ? f.x + f.w : f.x - l, y: f.y + f.h * 0.15, w: l, h: f.h * 0.55 };
  }
  private burst(x: number, y: number, n: number, col: string): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 2 + Math.random() * 5;
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2, l: 24, max: 24, col, s: 2 + Math.random() * 3 });
    }
  }
  private floatText(x: number, y: number, text: string, col: string, size = 20): void {
    this.floats.push({ x, y, l: 40, max: 40, text, col, size });
  }
  private addMeter(n: number): void {
    this.meter = Math.min(100, this.meter + n * this.u.meter * (this.lastStand ? 1.5 : 1));
    if (this.meter >= 100 && !this.wasReady) {
      this.wasReady = true;
      this.pop('SUPER READY!', '#ffb300');
      audio.play('combo');
    }
  }
  private setScale(f: Fighter, s: number): void {
    const bottom = f.y + f.h;
    f.w = f.bw * s; f.h = f.bh * s;
    f.y = bottom - f.h;
    f.x = clamp(f.x, 0, W - f.w);
  }

  /** Called by the UI when the player chooses a Survival upgrade. */
  pickUpgrade(id: UpgradeId): void {
    const P = this.P, u = this.u;
    switch (id) {
      case 'rapid': u.cd *= 0.75; break;
      case 'vital': P.max += 30; P.hp = Math.min(P.max, P.hp + 30); break;
      case 'power': u.dmg *= 1.25; break;
      case 'parry': u.parry += 6; break;
      case 'score': u.score *= 1.5; break;
      case 'charge': u.meter *= 1.5; this.addMeter(40 / (u.meter * (this.lastStand ? 1.5 : 1))); break;
      case 'medkit': P.hp = P.max; break;
      case 'swift': u.spd *= 1.2; break;
    }
    const info = UPGRADES.find((x) => x.id === id);
    if (info) this.pop(`${info.emoji} ${info.name.toUpperCase()}`, '#ffd54a');
    audio.play('combo');
    this.event({ type: 'confetti', kind: 'combo', x: P.x + P.w / 2, y: P.y });
    this.paused = false;
    this.startWave();
  }

  /* ---------- main loop ---------- */
  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(50, now - (this.last || now));
    this.last = now;
    if (this.running && !this.paused) {
      if (this.freezeMs > 0) {
        this.freezeMs -= dt; // HITSTOP: simulation frozen, rendering continues
      } else {
        this.playMs += dt;
        if (this.mode === 'chaos' && !this.over && this.intro <= 0) this.chaosTick(dt);
        this.acc += dt * this.speed();
        while (this.acc >= STEP) {
          this.step();
          this.acc -= STEP;
          if (this.freezeMs > 0 || !this.running || this.paused) { this.acc = 0; break; }
        }
      }
    }
    this.draw();
    this.emitHud();
  };

  private step(): void {
    const P = this.P;
    this.t++;
    if (this.intro > 0) {
      this.intro--;
      if (this.intro === 0) this.pop('FIGHT!', '#ffe14d');
    }
    const near = this.nearest();
    if (near) P.face = cx(near) > cx(P) ? 1 : -1;
    for (const e of this.enemies) e.face = cx(P) > cx(e) ? 1 : -1;

    if (!this.over) {
      this.playerLogic();
      if (this.intro <= 0) this.enemies.forEach((e) => this.enemyLogic(e));
    }
    if (this.pendingZ) {
      this.pendingZ.t--;
      if (this.pendingZ.t <= 0) { this.spawnInfected(this.pendingZ.x); this.pendingZ = null; }
    }
    if (this.meteors && !this.over && this.t % 34 === 0) this.hazards.push({ x: 30 + Math.random() * (W - 60), y: -40, warn: 45, fall: false, done: false });

    this.physics(P);
    for (const e of this.enemies) {
      this.physics(e);
      if (e.dead && e.deadT > 0) e.deadT--;
    }
    this.separate();
    this.hazardsLogic();
    this.shotsLogic();
    this.fxLogic();
    this.enemies = this.enemies.filter((e) => !e.dead || e.deadT > 0);
    if (this.enemies[0]) this.lastE = this.enemies[0];

    if (!this.over) {
      this.modeLogic();
      const ls = P.hp > 0 && P.hp <= P.max * 0.3;
      if (ls && !this.lastStand) {
        this.pop('LAST STAND!', '#ff5252');
        audio.play('combo');
        this.event({ type: 'kick', power: 6 });
        if (!this.lsUsed) { this.lsUsed = true; this.addMeter(40); }
      }
      this.lastStand = ls;
      if (!this.over && P.hp <= 0) this.playerDown();
    } else {
      this.endT--;
      if (this.endT <= 0 && this.running) {
        this.running = false;
        audio.play(this.win ? 'win' : 'lose');
        this.event({ type: 'end', stats: this.stats() });
      }
    }
  }

  private stats(): EndStats {
    const extraMap: Record<Mode, number> = {
      classic: this.stage === 'boss' && this.win ? 2 : this.win ? 1 : 0,
      survival: this.wave,
      zombie: this.kills,
      chaos: this.chaosN,
      sudden: this.roundWins,
    };
    return {
      mode: this.mode, win: this.win, stage: this.stage, score: this.score, streak: this.maxCombo,
      extra: extraMap[this.mode], kills: this.kills, time: Math.round(this.playMs / 1000),
    };
  }

  private finish(win: boolean): void {
    this.over = true; this.win = win; this.endT = 75;
    this.freeze(160);
    this.shake = 20;
    audio.play(win ? 'boom' : 'hurt');
    this.event({ type: 'kick', power: 14 });
    const f = win ? this.lastE : this.P;
    this.burst(f.x + f.w / 2, f.y + f.h / 2, 40, win ? '#ffd54a' : '#ff5252');
  }

  private playerDown(): void {
    const P = this.P;
    if (this.mode === 'zombie') {
      this.lives--;
      this.pendingZ = { x: P.x, t: 12 }; // INFECTION: the fallen survivor rises as a zombie
      this.burst(cx(P), P.y + P.h / 2, 30, '#7cfc00');
      audio.play('hurt');
      this.shake = 18;
      this.freeze(120);
      this.event({ type: 'kick', power: 12 });
      if (this.lives <= 0) { this.finish(false); return; }
      this.pop(`INFECTED! ${this.lives} ${this.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`, '#7cfc00');
      P.hp = P.max; P.inv = 140; P.stun = 0; P.x = W / 2 - P.w / 2; P.y = GY - P.h; P.vx = 0; P.vy = 0;
      this.combo = 0; this.comboT = 0; this.lsUsed = false; this.lastStand = false;
      return;
    }
    this.finish(false);
  }

  private physics(f: Fighter): void {
    const gy = GY - f.h;
    f.x += f.vx; f.vx *= 0.82;
    f.vy += this.grav; f.y += f.vy;
    if (f.y >= gy) {
      if (f.vy > 6) { f.sx = 1.3; f.sy = 0.72; }
      f.y = gy; f.vy = 0;
    }
    f.x = clamp(f.x, 0, W - f.w);
    if (f.cd > 0) f.cd--;
    if (f.fcd > 0) f.fcd--;
    if (f.stun > 0) f.stun--;
    if (f.inv > 0) f.inv--;
    if (f.flash > 0) f.flash--;
    if (f.armor > 0) f.armor--;
    if (f.vuln > 0) f.vuln--;
    if (f.blockCd > 0) f.blockCd--;
    if (f.chainT > 0) { f.chainT--; if (f.chainT === 0) f.chain = 0; }
    f.svx += (1 - f.sx) * 0.22; f.svx *= 0.72; f.sx += f.svx;
    f.svy += (1 - f.sy) * 0.22; f.svy *= 0.72; f.sy += f.svy;
  }

  private separate(): void {
    const P = this.P;
    const list = this.alive();
    for (const e of list) {
      if (ov(box(P), box(e)) && Math.abs(P.y - (GY - P.h)) < 4) {
        const d = P.x < e.x ? -1 : 1;
        P.x += d * 2; e.x -= d * 2;
        P.x = clamp(P.x, 0, W - P.w); e.x = clamp(e.x, 0, W - e.w);
      }
    }
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (ov(box(a), box(b))) {
          const d = cx(a) < cx(b) ? -1 : 1;
          a.x = clamp(a.x + d * 1.2, 0, W - a.w);
          b.x = clamp(b.x - d * 1.2, 0, W - b.w);
        }
      }
    }
  }

  private fxLogic(): void {
    this.parts.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vy += 0.25; p.l--; });
    this.parts = this.parts.filter((p) => p.l > 0);
    this.floats.forEach((f) => { f.y -= 0.8; f.l--; });
    this.floats = this.floats.filter((f) => f.l > 0);
    this.shake *= 0.86;
    if (this.shake < 0.3) this.shake = 0;
    if (this.comboT > 0) { this.comboT--; if (this.comboT === 0) this.combo = 0; }
    if (this.shock >= 0) { this.shock++; if (this.shock > 34) this.shock = -1; }
  }

  /* ---------- player ---------- */
  private playerLogic(): void {
    const P = this.P, k = input, u = this.u;
    if (P.atk > 0) P.atk--;
    if (this.nocd) { P.cd = 0; P.fcd = 0; }
    if (P.stun > 0) { P.bt = 0; this.prevS = k.s; return; }
    const spd = (P.bt > 0 ? 1.4 : 3.5) * u.spd;
    const left = this.swapCtl ? k.r : k.l;
    const right = this.swapCtl ? k.l : k.r;
    if (left) P.x -= spd;
    if (right) P.x += spd;
    if (k.j && P.y >= GY - P.h - 0.5) {
      P.vy = this.grav < 0.5 ? -8.5 : -14.5; P.sy = 1.3; P.sx = 0.8;
      audio.play('jump');
    }
    if (k.b && P.blockCd <= 0) P.bt++;
    else { if (P.bt > 0 && P.bt < 20) P.blockCd = 14; P.bt = 0; }
    if (P.bt === 0) {
      if (k.a && P.cd <= 0) this.playerMelee();
      if (k.f && P.fcd <= 0) this.playerFire();
    }
    if (k.s && !this.prevS && this.meter >= 100) this.doSuper();
    this.prevS = k.s;
  }

  private playerMelee(): void {
    const P = this.P;
    P.atk = 7; P.cd = Math.max(4, Math.round(15 * this.u.cd)); P.vx = P.face * 1.5;
    audio.play('whoosh');
    audio.voice();
    const r = this.reach(P, 64);
    const targets = this.enemies.filter((e) => !e.dead && ov(r, box(e)));
    targets.forEach((e) => this.hitEnemy(e, 7, 'melee'));
  }

  private playerFire(): void {
    const P = this.P;
    P.fcd = Math.max(6, Math.round((this.boss ? 24 : 30) * this.u.cd)); P.atk = 5;
    audio.play('shoot');
    audio.voice();
    this.shots.push({
      x: P.x + P.w / 2 + P.face * 20, y: P.y + P.h * 0.4, vx: P.face * 9, vy: 0,
      sz: 9, col: '#5ff', o: 'p', dmg: 4, kind: 'shot', dead: false, hits: [],
    });
  }

  private doSuper(): void {
    const P = this.P;
    this.meter = 0; this.wasReady = false;
    P.inv = 50; P.atk = 14; P.sx = 1.4; P.sy = 0.75;
    audio.play('super');
    this.shake = 18;
    this.freeze(100);
    this.pop('SUPER!', '#ffb300');
    this.event({ type: 'kick', power: 12 });
    this.event({ type: 'confetti', kind: 'super', x: P.x + P.w / 2, y: P.y + P.h / 2 });
    this.shots.push({
      x: P.x + P.w / 2, y: P.y + P.h * 0.5, vx: P.face * 11, vy: 0,
      sz: 34, col: '#ffa000', o: 'p', dmg: 24, kind: 'super', dead: false, hits: [],
    });
  }

  /** Player lands a hit: combo, meter, hitstop, shake, particles, score. */
  private hitEnemy(e: Fighter, base: number, kind: 'melee' | 'shot' | 'super'): void {
    if (e.dead) return;
    const P = this.P;
    this.combo = this.comboT > 0 ? this.combo + 1 : 1;
    this.comboT = 100;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    let dmg = base * this.u.dmg * this.dmgOut * (1 + Math.min(this.combo - 1, 10) * 0.08);
    if (this.lastStand) dmg *= 1.4;
    const crit = e.vuln > 0;
    if (crit) dmg *= 1.5;
    dmg = Math.round(dmg * 10) / 10;
    e.hp = Math.max(0, e.hp - dmg);
    this.addScore(dmg);
    this.addMeter(kind === 'melee' ? 9 : kind === 'shot' ? 5 : 0);
    if (this.mode === 'zombie' && kind !== 'super') this.horde = Math.min(100, this.horde + 3);

    const big = kind === 'super' || crit;
    e.flash = 6; e.sx = 1.35; e.sy = 0.7;
    if (kind === 'super') {
      e.stun = 45; e.wind = 0; e.atk = 0; e.move = 'none'; e.armor = 0; e.vx = P.face * 10;
    } else if (e.armor <= 0) {
      e.stun = kind === 'melee' ? 10 : 6; e.wind = 0; e.atk = 0; e.move = 'none';
      e.vx = P.face * (kind === 'melee' ? 5 : 2.5);
      e.chain++; e.chainT = 50;
      if (e.chain >= 4 && e.kind === 'jpeg') { // anti stun-lock: enemy breaks out with armor
        e.armor = 55; e.chain = 0; e.stun = 0;
        this.floatText(cx(e), e.y - 10, 'ARMOR!', '#ffd54a', 22);
        audio.play('warn');
      }
    }
    this.burst(cx(e), e.y + e.h * 0.4, big ? 18 : 9, crit ? '#ffe14d' : e.kind === 'zombie' ? '#8bd450' : '#ffffff');
    this.floatText(cx(e), e.y, (crit ? 'CRIT ' : '') + Math.round(dmg), crit ? '#ffe14d' : '#ffffff', crit ? 26 : 20);
    this.shake = Math.max(this.shake, big ? 14 : kind === 'melee' ? 6 : 3);
    this.freeze(big ? 80 : kind === 'melee' ? 55 : 0);
    audio.play(kind === 'super' ? 'boom' : 'hit');
    if (big) this.event({ type: 'kick', power: 8 });
    if (e.hp <= 0) this.killEnemy(e, false);
    if (this.combo > 0 && this.combo % 5 === 0) {
      this.pop(`${this.combo} HIT COMBO!`, '#ffd54a');
      audio.play('combo');
      this.event({ type: 'confetti', kind: 'combo', x: cx(e), y: e.y + e.h / 2 });
    }
  }

  private killEnemy(e: Fighter, byShock: boolean): void {
    if (e.dead) return;
    e.dead = true; e.deadT = 26; e.hp = 0; e.wind = 0; e.atk = 0; e.stun = 0; e.move = 'none';
    this.kills++;
    this.addScore(e.pts);
    this.floatText(cx(e), e.y - 14, `+${Math.round(e.pts * this.mult() * this.u.score)}`, '#7CFC00', 18);
    this.burst(cx(e), e.y + e.h / 2, e.big ? 36 : 14, e.kind === 'zombie' ? '#8bd450' : '#ffd54a');
    if (e.big) { this.shake = Math.max(this.shake, 16); this.freeze(100); audio.play('boom'); }
    if (this.mode === 'zombie' && e.kind === 'zombie' && !byShock) this.horde = Math.min(100, this.horde + 12);
  }

  /* ---------- enemy ---------- */
  private enemyLogic(e: Fighter): void {
    if (e.dead || e.stun > 0) return;
    const P = this.P;
    const dist = Math.abs(cx(e) - cx(P));

    if (e.wind > 0) {
      e.wind--;
      if (e.wind === 0) this.enemyExecute(e);
      return;
    }
    if (e.atk > 0) {
      e.atk--;
      if (!e.hitDone && ov(this.reach(e, e.move === 'slam' ? 64 : 58), box(P))) {
        e.hitDone = true;
        this.hurtPlayer(e.move === 'slam' ? e.dmg + 3 : e.dmg, 'melee', e);
      }
      if (e.atk === 0) e.move = 'none';
      return;
    }
    if (e.kind === 'zombie') { // relentless advance
      if (dist > 44) e.x += e.face * e.spd;
      if (dist < 70 && e.cd <= 0 && Math.random() < 0.08 * e.aggr) this.enemyStart(e, 'melee', 22, 55);
      return;
    }
    if (dist > 110) e.x += e.face * e.spd;
    else if (dist < 60) e.x -= e.face * e.spd * 0.8;
    if (e.y >= GY - e.h - 0.5 && Math.random() < 0.006) e.vy = -14;

    if (e.cd <= 0) {
      if (dist < 120 && Math.random() < 0.06 * e.aggr) {
        this.enemyStart(e, 'melee', Math.round((e.big ? 14 : 20) * e.windMul), Math.round((e.big ? 40 : 65) / e.aggr));
      } else if (e.big && Math.random() < 0.014 * e.aggr) {
        const r = Math.random();
        if (r < 0.34) this.enemyStart(e, 'spread', 22, 50);
        else if (r < 0.67 && dist > 100) this.enemyStart(e, 'slam', 28, 60);
        else this.enemyStart(e, 'tele', 18, 50);
      } else if (!e.big && e.shots && dist > 180 && Math.random() < 0.012 * e.aggr) {
        this.enemyStart(e, 'shot', 24, 90);
      }
    }
  }

  private enemyStart(e: Fighter, move: Move, wind: number, cd: number): void {
    e.move = move; e.wind = wind; e.cd = cd; e.vx = 0;
    audio.play('warn');
  }

  private enemyShot(e: Fighter, vx: number, vy: number, sz: number, col: string, dmg: number): void {
    this.shots.push({
      x: cx(e) + e.face * 30, y: e.y + e.h * 0.4, vx, vy, sz, col,
      o: 'e', dmg, kind: 'shot', dead: false, hits: [],
    });
  }

  private enemyExecute(e: Fighter): void {
    const P = this.P;
    const aim = (speed: number) => {
      const dx = Math.max(40, Math.abs(cx(P) - cx(e)));
      const dy = P.y + P.h * 0.4 - (e.y + e.h * 0.4);
      return clamp(dy / (dx / speed), -4, 4);
    };
    switch (e.move) {
      case 'melee':
        e.atk = 7; e.hitDone = false; e.vx = e.face * 4;
        audio.play('whoosh');
        break;
      case 'slam':
        e.atk = 16; e.hitDone = false; e.vx = e.face * 13; e.vy = -6;
        audio.play('whoosh'); audio.voice();
        this.shake = Math.max(this.shake, 5);
        break;
      case 'shot':
        this.enemyShot(e, e.face * 4.5, aim(4.5), 11, '#ff8a4d', e.dmg * 0.9);
        audio.play('shoot'); e.move = 'none';
        break;
      case 'spread':
        for (let i = -2; i <= 2; i++) this.enemyShot(e, e.face * 4.5, i * 1.4, 13, '#ff4dff', e.dmg * 0.75);
        audio.play('shoot'); audio.voice(); e.move = 'none';
        break;
      case 'tele':
        this.burst(cx(e), e.y + e.h / 2, 16, '#ffe14d');
        e.x = P.x < W / 2 ? W - e.w - 20 : 20;
        e.face = cx(P) > cx(e) ? 1 : -1;
        this.burst(cx(e), e.y + e.h / 2, 16, '#ffe14d');
        this.enemyShot(e, e.face * 7.5, aim(7.5), 17, '#ffe14d', e.dmg);
        audio.play('shoot'); audio.voice(); e.move = 'none';
        break;
      default:
        e.move = 'none';
    }
  }

  /** Enemy attack reaches the player: PARRY / BLOCK / full hit. */
  private hurtPlayer(rawDmg: number, kind: 'melee' | 'shot' | 'hazard', src?: Fighter, shot?: Shot): void {
    const P = this.P;
    if (P.inv > 0 || this.over) return;
    const dmg = rawDmg * this.dmgIn;

    if (kind !== 'hazard' && P.bt > 0 && P.bt <= this.parryFrames()) { // RISK/REWARD: perfect timing
      P.inv = 24;
      this.addMeter(25);
      this.pop('PARRY!', '#5ff');
      audio.play('parry');
      this.shake = Math.max(this.shake, 8);
      this.freeze(80);
      this.burst(P.x + P.w / 2 + P.face * 20, P.y + P.h * 0.4, 18, '#5ff');
      this.event({ type: 'kick', power: 6 });
      this.event({ type: 'confetti', kind: 'parry', x: P.x + P.w / 2 + P.face * 20, y: P.y + P.h * 0.4 });
      this.addScore(50);
      if (kind === 'melee' && src) {
        src.stun = 70; src.wind = 0; src.atk = 0; src.move = 'none'; src.armor = 0; src.vuln = 100;
        src.vx = P.face * 8;
      } else if (shot) { // reflect projectile back, hits much harder
        shot.o = 'p'; shot.vx *= -1.5; shot.vy *= -1.5; shot.dmg *= 2.5; shot.col = '#5ff';
        shot.dead = false;
      }
      return;
    }
    if (kind !== 'hazard' && P.bt > 0) { // regular block: chip damage only
      P.hp = Math.max(0, P.hp - dmg * 0.15);
      this.addMeter(3);
      audio.play('block');
      P.vx = -P.face * 3; this.shake = Math.max(this.shake, 4);
      this.freeze(30);
      this.burst(P.x + P.w / 2 + P.face * 20, P.y + P.h * 0.4, 6, '#9cf');
      this.floatText(P.x + P.w / 2, P.y - 6, 'BLOCK', '#9cf', 16);
      P.inv = 8;
      if (shot) shot.dead = true;
      return;
    }
    P.hp = Math.max(0, P.hp - dmg);
    this.combo = 0; this.comboT = 0;
    P.stun = 11; P.inv = 25; P.vx = -P.face * 7; P.flash = 6; P.sx = 1.3; P.sy = 0.75;
    this.addMeter(6); // comeback fuel
    audio.play('hurt');
    this.shake = Math.max(this.shake, 10);
    this.freeze(70);
    this.burst(P.x + P.w / 2, P.y + P.h * 0.4, 14, '#ff5252');
    this.floatText(P.x + P.w / 2, P.y - 6, `-${Math.round(dmg)}`, '#ff5252', 22);
    this.event({ type: 'kick', power: 9 });
    if (navigator.vibrate) navigator.vibrate(25);
    if (shot) shot.dead = true;
  }

  private shotsLogic(): void {
    const P = this.P;
    for (const s of this.shots) {
      s.x += s.vx; s.y += s.vy;
      if (s.kind === 'super' && this.t % 2 === 0) this.burst(s.x, s.y + (Math.random() - 0.5) * 30, 1, '#ffd54a');
      const bx: Rect = { x: s.x - s.sz, y: s.y - s.sz, w: s.sz * 2, h: s.sz * 2 };
      if (!this.over) {
        if (s.o === 'p') {
          for (const e of this.enemies) {
            if (s.dead) break;
            if (e.dead || s.hits.includes(e) || !ov(bx, box(e))) continue;
            s.hits.push(e);
            this.hitEnemy(e, s.dmg, s.kind === 'super' ? 'super' : 'shot');
            if (s.kind !== 'super') s.dead = true;
          }
        } else if (!s.dead && ov(bx, box(P))) {
          this.hurtPlayer(s.dmg, 'shot', undefined, s);
        }
      }
      if (s.x < -60 || s.x > W + 60 || s.y < -60 || s.y > H + 60) s.dead = true;
    }
    this.shots = this.shots.filter((s) => !s.dead);
  }

  private hazardsLogic(): void {
    for (const h of this.hazards) {
      if (h.warn > 0) { h.warn--; if (h.warn === 0) h.fall = true; continue; }
      if (!h.fall || h.done) continue;
      h.y += 18;
      if (h.y >= GY - 16) {
        h.done = true;
        this.shake = Math.max(this.shake, 12);
        audio.play('boom', 0.7);
        this.burst(h.x, GY - 10, 22, '#ff8a3d');
        const zone: Rect = { x: h.x - 46, y: GY - 80, w: 92, h: 80 };
        if (ov(zone, box(this.P))) this.hurtPlayer(12, 'hazard');
        for (const e of this.enemies) {
          if (e.dead || !ov(zone, box(e))) continue;
          e.hp = Math.max(0, e.hp - 12 * this.dmgOut); e.flash = 6; e.sx = 1.3; e.sy = 0.75;
          this.floatText(cx(e), e.y, '-12', '#ff8a3d', 20);
          if (e.hp <= 0) this.killEnemy(e, false);
        }
      }
    }
    this.hazards = this.hazards.filter((h) => !h.done);
  }

  /* ---------- game modes ---------- */
  private modeLogic(): void {
    switch (this.mode) {
      case 'classic':
        if (this.primary().dead) { this.addScore(this.boss ? 3000 : 1000); this.finish(true); }
        break;
      case 'survival': this.survivalLogic(); break;
      case 'zombie': this.zombieLogic(); break;
      case 'chaos': this.chaosLogic(); break;
      case 'sudden': this.suddenLogic(); break;
    }
  }

  // --- Survival ---
  private startWave(): void {
    const w = ++this.wave;
    this.waveState = 'fight';
    const bossWave = w % 5 === 0;
    audio.setBoss(bossWave);
    const P = this.P;
    P.hp = Math.min(P.max, P.hp + 10);
    const list: Fighter[] = [];
    if (bossWave) {
      const b = this.jpeg(true, 100 + 25 * w);
      b.aggr = 1 + 0.05 * w; b.pts = 500 + 50 * w; b.tint = '#ff4d6d';
      list.push(b);
    } else {
      const n = 1 + Math.floor(w / 2);
      for (let i = 0; i < Math.min(5, n); i++) {
        const left = (i + w) % 2 === 0;
        const f = mk(left ? 4 : W - 68, 64, 84, 1, 24 + 7 * w, 'jpeg');
        f.spd = Math.min(2.6, 1.3 + 0.08 * w);
        f.aggr = 1 + 0.12 * w;
        f.windMul = Math.max(0.55, 1 - 0.04 * w);
        f.dmg = 7 + 0.5 * w;
        f.pts = 100 + 10 * w;
        f.shots = w >= 3;
        f.tint = ['#ffffff', '#ffe14d', '#ff9a4d', '#ff6b6b'][Math.min(3, Math.floor(w / 3))];
        list.push(f);
      }
    }
    this.waveHpTotal = list.reduce((a, f) => a + f.hp, 0);
    this.enemies = this.enemies.filter((e) => !e.dead);
    const first = list.shift();
    if (first) this.enemies.push(first);
    this.queue = list; this.queueT = 40;
    this.pop(bossWave ? `WAVE ${w}: BOSS` : `WAVE ${w}`, bossWave ? '#ff4d6d' : '#4dd0ff');
    audio.play(bossWave ? 'boom' : 'warn');
    this.shake = Math.max(this.shake, bossWave ? 14 : 5);
    if (bossWave) this.event({ type: 'kick', power: 10 });
  }

  private rollUpgrades(): UpgradeId[] {
    const pool = UPGRADES.map((u) => u.id);
    const out: UpgradeId[] = [];
    while (out.length < 3 && pool.length) {
      out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    }
    return out;
  }

  private survivalLogic(): void {
    if (this.wave === 0) { if (this.intro <= 0) this.startWave(); return; }
    if (this.waveState === 'fight') {
      if (this.queue.length > 0) {
        this.queueT--;
        if (this.queueT <= 0) {
          const f = this.queue.shift();
          if (f) { this.enemies.push(f); audio.play('warn'); }
          this.queueT = 40;
        }
      } else if (this.alive().length === 0) {
        this.waveState = 'clear'; this.waveT = 80;
        this.addScore(100 * this.wave);
        this.pop('WAVE CLEAR!', '#7cfc00');
        audio.play('combo');
        this.event({ type: 'confetti', kind: 'combo', x: cx(this.P), y: this.P.y });
      }
    } else {
      this.waveT--;
      if (this.waveT <= 0) {
        if (this.wave % 3 === 2) { // upgrade after waves 2, 5, 8...
          this.paused = true;
          this.event({ type: 'upgrade', choices: this.rollUpgrades() });
          this.waveState = 'fight'; // will be restarted by pickUpgrade
        } else this.startWave();
      }
    }
  }

  // --- Zombie infection ---
  private spawnZombie(): void {
    const sec = this.t / 60;
    const brute = Math.random() < 0.08;
    const w = brute ? 54 : 36, h = brute ? 104 : 78;
    const left = Math.random() < 0.5;
    const f = mk(left ? 0 : W - w, w, h, left ? 1 : -1, brute ? 44 : 14 + Math.floor(sec / 25) * 2, 'zombie');
    f.spd = (brute ? 0.7 : 0.85 + Math.random() * 0.5) + Math.min(0.6, sec * 0.004);
    f.dmg = brute ? 10 : 6; f.pts = brute ? 150 : 50;
    this.enemies.push(f);
  }

  private spawnInfected(x: number): void {
    const f = mk(clamp(x, 0, W - 40), 40, 90, 1, 20, 'zombie');
    f.infected = true; f.tint = '#4aa3ff'; f.spd = 1.3; f.dmg = 8; f.pts = 150;
    this.enemies.push(f);
    this.burst(cx(f), f.y + f.h / 2, 20, '#4aa3ff');
    this.floatText(cx(f), f.y - 10, 'INFECTED', '#4aa3ff', 18);
    audio.play('warn');
  }

  private shockwave(): void {
    this.horde = 0;
    this.shock = 0;
    this.alive().filter((e) => e.kind === 'zombie').forEach((e) => this.killEnemy(e, true));
    this.freeze(100);
    this.shake = 24;
    this.pop('SHOCKWAVE!', '#7cfc00');
    audio.play('super');
    this.event({ type: 'kick', power: 14 });
    this.event({ type: 'confetti', kind: 'super', x: cx(this.P), y: this.P.y + this.P.h / 2 });
  }

  private zombieLogic(): void {
    if (this.intro > 0) return;
    const sec = this.t / 60;
    if (this.t % 60 === 0) this.addScore(10);
    this.zspawnT--;
    const aliveZ = this.alive().length;
    if (this.zspawnT <= 0 && aliveZ < Math.min(14, 5 + Math.floor(sec / 12))) {
      this.spawnZombie();
      this.zspawnT = Math.max(24, 95 - sec * 1.5);
    }
    if (this.horde >= 100) this.shockwave();
  }

  // --- Chaos randomizer ---
  private chaosTick(dt: number): void {
    if (this.modId) {
      this.modLeft -= dt;
      if (this.modLeft <= 0) this.endModifier();
    }
    this.modNext -= dt;
    if (this.modNext <= 0) {
      this.modNext = 10000 + Math.random() * 5000;
      this.startModifier();
    }
  }

  private endModifier(): void {
    switch (this.modId) {
      case 'swap': this.swapCtl = false; break;
      case 'turbo': this.turbo = 1; break;
      case 'giant': this.giant = false; this.setScale(this.P, 1); this.enemies.forEach((e) => this.setScale(e, 1)); break;
      case 'meteors': this.meteors = false; break;
      case 'nocd': this.nocd = false; break;
      case 'lowg': this.grav = 0.8; break;
      default: break;
    }
    this.modId = null; this.modLeft = 0;
  }

  private startModifier(): void {
    this.endModifier();
    const pool = MODIFIERS.filter((m) => m.id !== this.lastMod);
    const m = pool[Math.floor(Math.random() * pool.length)];
    this.lastMod = m.id;
    this.pop(m.name, m.color);
    audio.play('warn');
    audio.play('boom', 0.8);
    this.shake = Math.max(this.shake, 16);
    this.freeze(60);
    this.event({ type: 'kick', power: 12 });
    this.event({ type: 'confetti', kind: 'combo', x: W / 2, y: H / 2 });
    if (m.instant) { // SWAP PLACES
      const e = this.nearest();
      if (e) {
        const px = this.P.x;
        this.burst(cx(this.P), this.P.y + this.P.h / 2, 14, m.color);
        this.P.x = clamp(e.x, 0, W - this.P.w); e.x = clamp(px, 0, W - e.w);
        this.burst(cx(this.P), this.P.y + this.P.h / 2, 14, m.color);
      }
      return;
    }
    this.modId = m.id; this.modLeft = MOD_DURATION;
    switch (m.id) {
      case 'swap': this.swapCtl = true; break;
      case 'turbo': this.turbo = 1.7; break;
      case 'giant': this.giant = true; this.setScale(this.P, 1.6); this.enemies.forEach((e) => this.setScale(e, 1.6)); break;
      case 'meteors': this.meteors = true; break;
      case 'nocd': this.nocd = true; break;
      case 'lowg': this.grav = 0.28; break;
      default: break;
    }
  }

  private chaosLogic(): void {
    if (this.respawnT > 0) {
      this.respawnT--;
      if (this.respawnT === 0) {
        const n = this.chaosN;
        const f = this.jpeg(n > 0 && n % 3 === 0, 120 + 25 * n);
        f.aggr = 1 + 0.08 * n; f.shots = true;
        if (this.giant) this.setScale(f, 1.6);
        this.enemies = [f];
        this.pop(`JPEG #${n + 1}`, '#ff4dff');
        audio.play('warn');
        audio.setBoss(false);
      }
    } else if (this.primary().dead) {
      this.chaosN++;
      this.addScore(300);
      this.respawnT = 70;
      this.P.hp = Math.min(this.P.max, this.P.hp + 25);
      this.pop('JPEG DOWN! +25 HP', '#7cfc00');
      this.event({ type: 'confetti', kind: 'combo', x: cx(this.primary()), y: this.primary().y });
    }
  }

  // --- Sudden death ---
  private suddenEnemy(): Fighter {
    const r = this.round - 1;
    const f = this.jpeg(false, 100);
    f.aggr = 1 + 0.15 * r; f.spd = Math.min(2.6, 1.7 + 0.1 * r); f.windMul = Math.max(0.6, 1 - 0.05 * r);
    return f;
  }

  private roundWon(timeUp: boolean): void {
    this.roundWins++;
    this.addScore(500 + Math.ceil(this.roundT / 60 / this.baseSpeed) * 20);
    this.roundEndT = 70;
    this.pop(timeUp ? 'TIME! YOU WIN ROUND' : 'K.O.!', '#ffb300');
    audio.play('combo');
    this.shake = Math.max(this.shake, 12);
    this.event({ type: 'confetti', kind: 'combo', x: cx(this.P), y: this.P.y });
  }

  private suddenLogic(): void {
    if (this.intro > 0) return;
    if (this.roundEndT > 0) {
      this.roundEndT--;
      if (this.roundEndT === 0) this.nextRound();
      return;
    }
    const e = this.primary();
    if (e.dead) { this.roundWon(false); return; }
    this.roundT--;
    if (this.roundT <= 0) {
      this.pop("TIME'S UP!", '#ff5252');
      if (this.P.hp / this.P.max > e.hp / e.max) this.roundWon(true);
      else this.finish(false);
    }
  }

  private nextRound(): void {
    this.round++;
    const P = this.P;
    P.x = 70; P.hp = P.max; P.inv = 30; P.vx = 0; P.stun = 0;
    this.shots = [];
    this.enemies = [this.suddenEnemy()];
    this.roundT = 15 * 60 * this.baseSpeed;
    this.intro = 40;
    this.pop(`ROUND ${this.round}`, '#ffb300');
    audio.play('warn');
  }

  /* ---------- hud ---------- */
  private emitHud(): void {
    const { P } = this;
    const pe = this.primary();
    let ehp = pe.hp, emax = pe.max;
    if (this.mode === 'survival') {
      ehp = this.enemies.reduce((a, e) => a + (e.dead ? 0 : e.hp), 0) + this.queue.reduce((a, e) => a + e.hp, 0);
      emax = this.waveHpTotal;
    } else if (this.mode === 'zombie') { ehp = this.horde; emax = 100; }
    const mi = MODIFIERS.find((m) => m.id === this.modId);
    const hud: Hud = {
      mode: this.mode,
      php: Math.ceil(P.hp), pmax: P.max, ehp: Math.ceil(ehp), emax,
      meter: Math.floor(this.meter), combo: this.combo,
      comboFrac: Math.ceil(this.comboT / 10) / 10,
      lastStand: this.lastStand, stage: this.stage,
      superReady: this.meter >= 100, vuln: this.enemies.some((e) => !e.dead && e.vuln > 0),
      score: this.score, mult: Math.round(this.mult() * this.u.score * 10) / 10,
      wave: this.wave, left: this.alive().length + this.queue.length,
      lives: this.lives, kills: this.kills, round: this.round,
      timer: this.mode === 'sudden' ? Math.max(0, Math.ceil(this.roundT / 60 / this.baseSpeed)) : 0,
      mod: mi ? mi.name : '', modColor: mi ? mi.color : '#ffffff',
      modFrac: mi ? Math.round((this.modLeft / MOD_DURATION) * 20) / 20 : 0,
    };
    const key = JSON.stringify(hud);
    if (key !== this.hudKey) { this.hudKey = key; this.onHud(hud); }
  }

  /* ---------- rendering ---------- */
  private draw(): void {
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.save();
    if (this.shake > 0) c.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);

    const g = c.createLinearGradient(0, 0, 0, H);
    if (this.boss) { g.addColorStop(0, '#16000e'); g.addColorStop(1, '#5a0a2a'); }
    else if (this.mode === 'zombie') { g.addColorStop(0, '#07140a'); g.addColorStop(1, '#2d5a2a'); }
    else if (this.mode === 'chaos') { g.addColorStop(0, '#2a0a45'); g.addColorStop(1, '#a04dd0'); }
    else if (this.mode === 'sudden') { g.addColorStop(0, '#3a1500'); g.addColorStop(1, '#d08a2a'); }
    else if (this.mode === 'survival') { g.addColorStop(0, '#06233a'); g.addColorStop(1, '#2a7fb0'); }
    else { g.addColorStop(0, '#1b1245'); g.addColorStop(1, '#4b6fd0'); }
    c.fillStyle = g; c.fillRect(-20, -20, W + 40, H + 40);
    const tt = performance.now() / 600;
    for (const s of this.stars) {
      c.globalAlpha = 0.4 + 0.4 * Math.sin(tt + s.p);
      c.fillStyle = '#fff'; c.fillRect(s.x, s.y, s.r, s.r);
    }
    c.globalAlpha = 1;
    c.fillStyle = '#23233a'; c.fillRect(-20, GY, W + 40, H - GY + 20);
    c.fillStyle = '#6a6a90'; c.fillRect(-20, GY, W + 40, 3);

    // meteor warnings / meteors
    for (const h of this.hazards) {
      if (h.warn > 0) {
        c.globalAlpha = 0.35 + 0.35 * Math.sin(this.t / 2);
        c.fillStyle = '#ff3b3b';
        c.beginPath(); c.ellipse(h.x, GY + 4, 46, 8, 0, 0, Math.PI * 2); c.fill();
        c.globalAlpha = 1;
      } else if (h.fall) {
        c.save();
        c.shadowColor = '#ff8a3d'; c.shadowBlur = 24;
        c.fillStyle = '#ff6a1a';
        c.beginPath(); c.arc(h.x, h.y, 20, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#ffe14d';
        c.beginPath(); c.arc(h.x, h.y, 10, 0, Math.PI * 2); c.fill();
        c.restore();
      }
    }

    this.shadow(this.P);
    this.enemies.forEach((e) => this.shadow(e));
    this.enemies.forEach((e) => (e.kind === 'zombie' ? this.drawZombie(c, e) : this.drawJpeg(c, e)));
    this.drawPlayer(c);

    for (const s of this.shots) {
      c.save();
      c.shadowColor = s.col; c.shadowBlur = 18;
      c.fillStyle = s.col;
      c.beginPath(); c.arc(s.x, s.y, s.sz, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(s.x, s.y, s.sz * 0.45, 0, Math.PI * 2); c.fill();
      c.restore();
    }
    for (const p of this.parts) {
      c.globalAlpha = Math.max(0, p.l / p.max);
      c.fillStyle = p.col; c.fillRect(p.x, p.y, p.s, p.s);
    }
    c.globalAlpha = 1;
    if (this.shock >= 0) { // zombie shockwave ring
      c.save();
      c.strokeStyle = '#7cfc00'; c.lineWidth = 12 * (1 - this.shock / 34);
      c.globalAlpha = 1 - this.shock / 34;
      c.shadowColor = '#7cfc00'; c.shadowBlur = 25;
      c.beginPath(); c.arc(cx(this.P), this.P.y + this.P.h / 2, this.shock * 22, 0, Math.PI * 2); c.stroke();
      c.restore();
    }
    c.textAlign = 'center';
    for (const f of this.floats) {
      c.globalAlpha = Math.min(1, f.l / (f.max * 0.5));
      c.font = `800 ${f.size}px system-ui, sans-serif`;
      c.lineWidth = 4; c.strokeStyle = '#000'; c.strokeText(f.text, f.x, f.y);
      c.fillStyle = f.col; c.fillText(f.text, f.x, f.y);
    }
    c.globalAlpha = 1;
    c.restore();

    if (this.lastStand) {
      const v = c.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
      v.addColorStop(0, 'rgba(255,0,0,0)');
      v.addColorStop(1, `rgba(255,0,0,${0.3 + 0.15 * Math.sin(performance.now() / 150)})`);
      c.fillStyle = v; c.fillRect(0, 0, W, H);
    }
    if (this.boss) {
      c.fillStyle = `rgba(255,0,60,${0.04 + 0.03 * Math.sin(performance.now() / 120)})`;
      c.fillRect(0, 0, W, H);
    }
    if (this.modId) {
      const mi = MODIFIERS.find((m) => m.id === this.modId);
      if (mi) {
        c.globalAlpha = 0.06 + 0.04 * Math.sin(performance.now() / 100);
        c.fillStyle = mi.color; c.fillRect(0, 0, W, H); c.globalAlpha = 1;
      }
    }
  }

  private shadow(f: Fighter): void {
    if (f.dead) return;
    const c = this.ctx;
    const air = clamp((GY - f.h - f.y) / 150, 0, 1);
    c.fillStyle = `rgba(0,0,0,${0.35 * (1 - air * 0.6)})`;
    c.beginPath(); c.ellipse(f.x + f.w / 2, GY + 2, f.w * 0.6 * (1 - air * 0.4), 6, 0, 0, Math.PI * 2); c.fill();
  }

  private drawPlayer(c: CanvasRenderingContext2D): void {
    const P = this.P;
    const w = P.w, h = P.h;
    c.save();
    c.translate(P.x + w / 2, P.y + h);
    c.scale(P.sx, P.sy);
    if (this.over && !this.win) c.rotate(-P.face * Math.min(1.4, (75 - this.endT) / 40));
    if (this.lastStand) { c.shadowColor = '#ff6a00'; c.shadowBlur = 20; }
    c.fillStyle = P.flash > 0 ? '#fff' : '#35a6ff';
    c.fillRect(-w / 2, -h * 0.78, w, h * 0.78);
    c.fillStyle = P.flash > 0 ? '#fff' : '#1c6fc0';
    c.fillRect(-w / 2, -h * 0.35, w, 7);
    c.fillStyle = P.flash > 0 ? '#fff' : '#ffcc99';
    c.beginPath(); c.arc(0, -h * 0.9, w * 0.45, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#000';
    c.fillRect(P.face * w * 0.16 - 2, -h * 0.93, 4, 6);
    c.fillStyle = '#e53935';
    c.fillRect(-w * 0.5, -h * 1.0, w, 7);
    c.shadowBlur = 0;
    if (P.atk > 0) {
      c.fillStyle = '#ffcc99';
      const len = (22 + P.atk * 3) * (P.w / P.bw);
      c.fillRect(P.face > 0 ? w / 2 : -w / 2 - len, -h * 0.62, len, 14);
    }
    if (P.bt > 0 && P.bt <= this.parryFrames()) {
      c.strokeStyle = '#5ff'; c.lineWidth = 4;
      c.shadowColor = '#5ff'; c.shadowBlur = 14;
      c.beginPath(); c.ellipse(P.face * 14, -h * 0.5, w * 1.1, h * 0.65, 0, 0, Math.PI * 2); c.stroke();
    } else if (P.bt > 0) {
      c.strokeStyle = '#9cf'; c.lineWidth = 5;
      c.beginPath(); c.arc(0, -h * 0.5, h * 0.62, P.face > 0 ? -1 : Math.PI - 1, P.face > 0 ? 1 : Math.PI + 1); c.stroke();
    }
    if (P.inv > 0 && P.flash === 0 && this.t % 4 < 2) { c.globalAlpha = 0.4; c.fillStyle = '#fff'; c.fillRect(-w / 2, -h, w, h); }
    c.restore();
  }

  private telegraph(c: CanvasRenderingContext2D, e: Fighter, top: number): void {
    if (e.wind > 0) {
      c.fillStyle = this.t % 6 < 3 ? '#ff2d2d' : '#fff';
      c.font = '900 40px system-ui'; c.textAlign = 'center';
      c.fillText('!', 0, top - 10);
    }
  }

  private drawJpeg(c: CanvasRenderingContext2D, e: Fighter): void {
    c.save();
    c.translate(cx(e) + (e.stun > 0 ? Math.sin(this.t * 2) * 3 : 0), e.y + e.h);
    c.scale(e.sx, e.sy);
    if (e.dead) { c.globalAlpha = Math.max(0, e.deadT / 26); c.rotate(e.face * Math.min(1.5, (26 - e.deadT) / 14)); }
    else if (e.atk > 0) c.rotate(e.face * 0.2);
    if (e.wind > 0) { c.shadowColor = '#f00'; c.shadowBlur = 28; }
    else if (e.armor > 0) { c.shadowColor = '#ffd54a'; c.shadowBlur = 26; }
    else if (e.vuln > 0) { c.shadowColor = '#5ff'; c.shadowBlur = 22; }

    const loaded = this.img.complete && this.img.naturalWidth > 0;
    let dw = e.w, dh = e.h;
    if (loaded) {
      const s = Math.min(e.h / this.img.naturalHeight, (e.w * 1.5) / this.img.naturalWidth);
      dw = this.img.naturalWidth * s; dh = this.img.naturalHeight * s;
      c.drawImage(this.img, -dw / 2, -dh, dw, dh);
    } else { c.fillStyle = '#e33'; c.fillRect(-dw / 2, -dh, dw, dh); }
    c.shadowBlur = 0;
    c.strokeStyle = e.tint; c.lineWidth = 3; c.strokeRect(-dw / 2, -dh, dw, dh);
    if (e.flash > 0) { c.globalAlpha = 0.55; c.fillStyle = '#fff'; c.fillRect(-dw / 2, -dh, dw, dh); c.globalAlpha = 1; }
    this.telegraph(c, e, -dh);
    if (e.vuln > 0) {
      c.fillStyle = '#ffe14d'; c.font = '900 22px system-ui'; c.textAlign = 'center';
      for (let i = 0; i < 3; i++) {
        const a = this.t / 8 + (i * Math.PI * 2) / 3;
        c.fillText('★', Math.cos(a) * dw * 0.4, -dh - 8 + Math.sin(a) * 6);
      }
    }
    c.restore();
  }

  private drawZombie(c: CanvasRenderingContext2D, e: Fighter): void {
    c.save();
    c.translate(cx(e) + (e.stun > 0 ? Math.sin(this.t * 2) * 3 : 0), e.y + e.h);
    c.scale(e.sx, e.sy);
    if (e.dead) { c.globalAlpha = Math.max(0, e.deadT / 26); c.rotate(e.face * Math.min(1.5, (26 - e.deadT) / 14)); }
    const w = e.w, h = e.h;
    const base = e.infected ? '#3f8fe0' : '#5fae4a';
    const dark = e.infected ? '#2a62a0' : '#3d7a30';
    if (e.wind > 0) { c.shadowColor = '#f00'; c.shadowBlur = 24; }
    const sway = Math.sin(this.t / 6 + e.x) * 3;
    c.fillStyle = e.flash > 0 ? '#fff' : dark;
    c.fillRect(-w / 2, -h * 0.35, w, h * 0.35); // legs
    c.fillStyle = e.flash > 0 ? '#fff' : base;
    c.fillRect(-w / 2, -h * 0.72, w, h * 0.4); // torso
    c.beginPath(); c.arc(sway * 0.4, -h * 0.85, w * 0.42, 0, Math.PI * 2); c.fill(); // head
    c.shadowBlur = 0;
    c.fillStyle = '#ff2a2a';
    c.fillRect(e.face * w * 0.12 - 3 + sway * 0.4, -h * 0.9, 4, 5);
    c.fillRect(e.face * w * 0.3 - 3 + sway * 0.4, -h * 0.9, 4, 5);
    c.fillStyle = e.flash > 0 ? '#fff' : base;
    const reach = e.atk > 0 ? w * 1.1 : w * 0.7;
    c.fillRect(e.face > 0 ? w * 0.3 : -w * 0.3 - reach, -h * 0.62 + sway, reach, 8); // arms out
    if (e.infected) { c.fillStyle = '#e53935'; c.fillRect(-w * 0.45, -h * 0.98, w * 0.9, 5); }
    this.telegraph(c, e, -h);
    c.restore();
  }
}
