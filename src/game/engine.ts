import { audio } from './audio';
import { input } from './input';
import type { GameEvent, Hud, Stage } from './types';

export const W = 480;
export const H = 600;
const GY = 540; // ground line
const STEP = 1000 / 60;
const PARRY_FRAMES = 12; // block pressed within this many frames of impact = PARRY

type Move = 'none' | 'melee' | 'shot' | 'spread' | 'slam' | 'tele';

interface Fighter {
  x: number; y: number; w: number; h: number; vx: number; vy: number;
  hp: number; max: number; face: 1 | -1;
  atk: number; cd: number; fcd: number; stun: number; inv: number;
  bt: number; blockCd: number;
  wind: number; move: Move; armor: number; vuln: number;
  chain: number; chainT: number; hitDone: boolean;
  sx: number; sy: number; svx: number; svy: number; flash: number;
}
interface Shot {
  x: number; y: number; vx: number; vy: number; sz: number; col: string;
  o: 'p' | 'e'; dmg: number; kind: 'shot' | 'super'; dead: boolean; done: boolean;
}
interface Part { x: number; y: number; vx: number; vy: number; l: number; max: number; col: string; s: number }
interface Float { x: number; y: number; l: number; max: number; text: string; col: string; size: number }
interface Rect { x: number; y: number; w: number; h: number }

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const box = (f: Fighter): Rect => ({ x: f.x, y: f.y, w: f.w, h: f.h });
const ov = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

function mk(x: number, w: number, h: number, face: 1 | -1, hp: number): Fighter {
  return {
    x, y: GY - h, w, h, vx: 0, vy: 0, hp, max: hp, face,
    atk: 0, cd: 0, fcd: 0, stun: 0, inv: 0, bt: 0, blockCd: 0,
    wind: 0, move: 'none', armor: 0, vuln: 0, chain: 0, chainT: 0, hitDone: false,
    sx: 1, sy: 1, svx: 0, svy: 0, flash: 0,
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

  P: Fighter = mk(80, 44, 96, 1, 100);
  E: Fighter = mk(300, 92, 120, -1, 100);
  stage: Stage = 'normal';
  boss = false;
  running = false;
  over = false;
  win = false;
  endT = 0;
  intro = 0;
  t = 0;

  meter = 0;
  combo = 0;
  comboT = 0;
  lastStand = false;
  lsUsed = false;
  wasReady = false;
  prevS = false;

  shake = 0;
  freezeMs = 0;
  shots: Shot[] = [];
  parts: Part[] = [];
  floats: Float[] = [];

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
    this.setup('normal');
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
  }

  /* ---------- setup ---------- */
  private setup(stage: Stage): void {
    this.stage = stage;
    this.boss = stage === 'boss';
    this.P = mk(70, 44, 96, 1, 100);
    this.E = this.boss ? mk(W - 200, 112, 150, -1, 140) : mk(W - 160, 92, 120, -1, 100);
    this.shots = []; this.parts = []; this.floats = [];
    this.meter = this.boss ? 50 : 0;
    this.combo = 0; this.comboT = 0; this.lastStand = false; this.lsUsed = false;
    this.wasReady = this.meter >= 100; this.prevS = false;
    this.shake = 0; this.freezeMs = 0; this.over = false; this.win = false; this.endT = 0; this.t = 0;
  }

  start(stage: Stage): void {
    this.setup(stage);
    audio.setBoss(this.boss);
    this.running = true;
    this.intro = this.boss ? 110 : 60;
    this.pop(this.boss ? 'FINAL BOSS' : 'ROUND 1', this.boss ? '#ff4d6d' : '#ffffff');
    if (this.boss) this.event({ type: 'kick', power: 8 });
  }

  /* ---------- helpers ---------- */
  private event(e: GameEvent): void { this.onEvent(e); }
  private pop(text: string, color: string): void { this.event({ type: 'popup', text, color }); }
  private freeze(ms: number): void { this.freezeMs = Math.max(this.freezeMs, ms); }
  private reach(f: Fighter, len: number): Rect {
    return { x: f.face > 0 ? f.x + f.w : f.x - len, y: f.y + f.h * 0.15, w: len, h: f.h * 0.55 };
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
    this.meter = Math.min(100, this.meter + n * (this.lastStand ? 1.5 : 1));
    if (this.meter >= 100 && !this.wasReady) {
      this.wasReady = true;
      this.pop('SUPER READY!', '#ffb300');
      audio.play('combo');
    }
  }

  /* ---------- main loop ---------- */
  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(50, now - (this.last || now));
    this.last = now;
    if (this.running) {
      if (this.freezeMs > 0) {
        this.freezeMs -= dt; // HITSTOP: simulation frozen, rendering continues
      } else {
        this.acc += dt;
        while (this.acc >= STEP) {
          this.step();
          this.acc -= STEP;
          if (this.freezeMs > 0 || !this.running) { this.acc = 0; break; }
        }
      }
    }
    this.draw();
    this.emitHud();
  };

  private step(): void {
    const P = this.P, E = this.E;
    this.t++;
    if (this.intro > 0) {
      this.intro--;
      if (this.intro === 0) this.pop('FIGHT!', '#ffe14d');
    }
    P.face = E.x + E.w / 2 > P.x + P.w / 2 ? 1 : -1;
    E.face = (-P.face) as 1 | -1;

    if (!this.over) {
      this.playerLogic();
      if (this.intro <= 0) this.enemyLogic();
    }
    this.physics(P);
    this.physics(E);
    if (ov(box(P), box(E)) && Math.abs(P.y - (GY - P.h)) < 4) {
      const d = P.x < E.x ? -1 : 1;
      P.x += d * 2; E.x -= d * 2;
      P.x = clamp(P.x, 0, W - P.w); E.x = clamp(E.x, 0, W - E.w);
    }
    this.shotsLogic();
    this.fxLogic();

    if (!this.over) {
      const ls = P.hp > 0 && P.hp <= 30;
      if (ls && !this.lastStand) {
        this.pop('LAST STAND!', '#ff5252');
        audio.play('combo');
        this.event({ type: 'kick', power: 6 });
        if (!this.lsUsed) { this.lsUsed = true; this.addMeter(40); }
      }
      this.lastStand = ls;
      if (E.hp <= 0) this.finish(true);
      else if (P.hp <= 0) this.finish(false);
    } else {
      this.endT--;
      if (this.endT <= 0 && this.running) {
        this.running = false;
        audio.play(this.win ? 'win' : 'lose');
        this.event({ type: 'end', win: this.win, stage: this.stage });
      }
    }
  }

  private finish(win: boolean): void {
    this.over = true; this.win = win; this.endT = 75;
    this.freeze(160);
    this.shake = 20;
    audio.play(win ? 'boom' : 'hurt');
    this.event({ type: 'kick', power: 14 });
    const f = win ? this.E : this.P;
    this.burst(f.x + f.w / 2, f.y + f.h / 2, 40, win ? '#ffd54a' : '#ff5252');
  }

  private physics(f: Fighter): void {
    const gy = GY - f.h;
    f.x += f.vx; f.vx *= 0.82;
    f.vy += 0.8; f.y += f.vy;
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
    // spring back to normal scale (squash & stretch)
    f.svx += (1 - f.sx) * 0.22; f.svx *= 0.72; f.sx += f.svx;
    f.svy += (1 - f.sy) * 0.22; f.svy *= 0.72; f.sy += f.svy;
  }

  private fxLogic(): void {
    this.parts.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vy += 0.25; p.l--; });
    this.parts = this.parts.filter((p) => p.l > 0);
    this.floats.forEach((f) => { f.y -= 0.8; f.l--; });
    this.floats = this.floats.filter((f) => f.l > 0);
    this.shake *= 0.86;
    if (this.shake < 0.3) this.shake = 0;
    if (this.comboT > 0) { this.comboT--; if (this.comboT === 0) this.combo = 0; }
  }

  /* ---------- player ---------- */
  private playerLogic(): void {
    const P = this.P, k = input;
    if (P.atk > 0) P.atk--;
    if (P.stun > 0) { P.bt = 0; this.prevS = k.s; return; }
    const spd = P.bt > 0 ? 1.4 : 3.5;
    if (k.l) P.x -= spd;
    if (k.r) P.x += spd;
    if (k.j && P.y >= GY - P.h - 0.5) {
      P.vy = -14.5; P.sy = 1.3; P.sx = 0.8;
      audio.play('jump');
    }
    // block (a fresh press starts a PARRY window)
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
    P.atk = 7; P.cd = 15; P.vx = P.face * 1.5;
    audio.play('whoosh');
    audio.voice();
    if (ov(this.reach(P, 64), box(this.E))) this.hitEnemy(7, 'melee');
  }

  private playerFire(): void {
    const P = this.P;
    P.fcd = this.boss ? 24 : 30; P.atk = 5;
    audio.play('shoot');
    audio.voice();
    this.shots.push({
      x: P.x + P.w / 2 + P.face * 20, y: P.y + P.h * 0.4, vx: P.face * 9, vy: 0,
      sz: 9, col: '#5ff', o: 'p', dmg: 4, kind: 'shot', dead: false, done: false,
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
      sz: 34, col: '#ffa000', o: 'p', dmg: 24, kind: 'super', dead: false, done: false,
    });
  }

  /** Player lands a hit on the enemy: combo, meter, hitstop, shake, particles. */
  private hitEnemy(base: number, kind: 'melee' | 'shot' | 'super'): void {
    const E = this.E, P = this.P;
    // MOMENTUM: combo grows while hits keep landing within ~1.7s
    this.combo = this.comboT > 0 ? this.combo + 1 : 1;
    this.comboT = 100;
    let dmg = base * (1 + Math.min(this.combo - 1, 10) * 0.08);
    if (this.lastStand) dmg *= 1.4;
    const crit = E.vuln > 0; // parried enemy takes extra damage
    if (crit) dmg *= 1.5;
    dmg = Math.round(dmg * 10) / 10;
    E.hp = Math.max(0, E.hp - dmg);
    this.addMeter(kind === 'melee' ? 9 : kind === 'shot' ? 5 : 0);

    const big = kind === 'super' || crit;
    E.flash = 6; E.sx = 1.35; E.sy = 0.7;
    if (kind === 'super') {
      E.stun = 45; E.wind = 0; E.atk = 0; E.move = 'none'; E.armor = 0; E.vx = P.face * 10;
    } else if (E.armor <= 0) {
      E.stun = kind === 'melee' ? 10 : 6; E.wind = 0; E.atk = 0; E.move = 'none';
      E.vx = P.face * (kind === 'melee' ? 5 : 2.5);
      E.chain++; E.chainT = 50;
      if (E.chain >= 4) { // anti stun-lock: enemy breaks out with armor
        E.armor = 55; E.chain = 0; E.stun = 0;
        this.floatText(E.x + E.w / 2, E.y - 10, 'ARMOR!', '#ffd54a', 22);
        audio.play('warn');
      }
    }
    this.burst(E.x + E.w / 2, E.y + E.h * 0.4, big ? 18 : 9, crit ? '#ffe14d' : '#ffffff');
    this.floatText(E.x + E.w / 2, E.y, (crit ? 'CRIT ' : '') + Math.round(dmg), crit ? '#ffe14d' : '#ffffff', crit ? 26 : 20);
    this.shake = Math.max(this.shake, big ? 14 : kind === 'melee' ? 6 : 3);
    this.freeze(big ? 80 : kind === 'melee' ? 55 : 0);
    audio.play(kind === 'super' ? 'boom' : 'hit');
    if (big) this.event({ type: 'kick', power: 8 });
    if (this.combo > 0 && this.combo % 5 === 0) {
      this.pop(`${this.combo} HIT COMBO!`, '#ffd54a');
      audio.play('combo');
      this.event({ type: 'confetti', kind: 'combo', x: E.x + E.w / 2, y: E.y + E.h / 2 });
    }
  }

  /* ---------- enemy ---------- */
  private enemyLogic(): void {
    const E = this.E, P = this.P, boss = this.boss;
    if (E.stun > 0) return;
    const dist = Math.abs(E.x + E.w / 2 - (P.x + P.w / 2));

    if (E.wind > 0) {
      E.wind--;
      if (E.wind === 0) this.enemyExecute();
      return;
    }
    if (E.atk > 0) {
      E.atk--;
      if (!E.hitDone && ov(this.reach(E, E.move === 'slam' ? 64 : 58), box(P))) {
        E.hitDone = true;
        this.hurtPlayer(E.move === 'slam' ? 14 : boss ? 11 : 9, 'melee');
      }
      if (E.atk === 0) E.move = 'none';
      return;
    }
    const sp = boss ? 2.3 : 1.7;
    if (dist > 110) E.x += E.face * sp;
    else if (dist < 60) E.x -= E.face * sp * 0.8;
    if (E.y >= GY - E.h - 0.5 && Math.random() < 0.006) E.vy = -14;

    if (E.cd <= 0) {
      if (dist < 120 && Math.random() < 0.06) this.enemyStart('melee', boss ? 14 : 20, boss ? 40 : 65);
      else if (boss && Math.random() < 0.014) {
        const r = Math.random();
        if (r < 0.34) this.enemyStart('spread', 22, 50);
        else if (r < 0.67 && dist > 100) this.enemyStart('slam', 28, 60);
        else this.enemyStart('tele', 18, 50);
      } else if (!boss && dist > 180 && Math.random() < 0.012) this.enemyStart('shot', 24, 90);
    }
  }

  private enemyStart(move: Move, wind: number, cd: number): void {
    const E = this.E;
    E.move = move; E.wind = wind; E.cd = cd; E.vx = 0;
    audio.play('warn');
  }

  private enemyShot(vx: number, vy: number, sz: number, col: string, dmg: number): void {
    const E = this.E;
    this.shots.push({
      x: E.x + E.w / 2 + E.face * 30, y: E.y + E.h * 0.4, vx, vy, sz, col,
      o: 'e', dmg, kind: 'shot', dead: false, done: false,
    });
  }

  private enemyExecute(): void {
    const E = this.E, P = this.P;
    const aim = (speed: number) => {
      const dx = Math.max(40, Math.abs(P.x + P.w / 2 - (E.x + E.w / 2)));
      const dy = P.y + P.h * 0.4 - (E.y + E.h * 0.4);
      return clamp(dy / (dx / speed), -4, 4);
    };
    switch (E.move) {
      case 'melee':
        E.atk = 7; E.hitDone = false; E.vx = E.face * 4;
        audio.play('whoosh');
        break;
      case 'slam':
        E.atk = 16; E.hitDone = false; E.vx = E.face * 13; E.vy = -6;
        audio.play('whoosh'); audio.voice();
        this.shake = Math.max(this.shake, 5);
        break;
      case 'shot':
        this.enemyShot(E.face * 4.5, aim(4.5), 11, '#ff8a4d', 8);
        audio.play('shoot'); E.move = 'none';
        break;
      case 'spread':
        for (let i = -2; i <= 2; i++) this.enemyShot(E.face * 4.5, i * 1.4, 13, '#ff4dff', 8);
        audio.play('shoot'); audio.voice(); E.move = 'none';
        break;
      case 'tele':
        this.burst(E.x + E.w / 2, E.y + E.h / 2, 16, '#ffe14d');
        E.x = P.x < W / 2 ? W - E.w - 20 : 20;
        E.face = P.x + P.w / 2 > E.x + E.w / 2 ? 1 : -1;
        this.burst(E.x + E.w / 2, E.y + E.h / 2, 16, '#ffe14d');
        this.enemyShot(E.face * 7.5, aim(7.5), 17, '#ffe14d', 11);
        audio.play('shoot'); audio.voice(); E.move = 'none';
        break;
      default:
        E.move = 'none';
    }
  }

  /** Enemy attack reaches the player: PARRY / BLOCK / full hit. */
  private hurtPlayer(dmg: number, kind: 'melee' | 'shot', shot?: Shot): void {
    const P = this.P, E = this.E;
    if (P.inv > 0 || this.over) return;

    if (P.bt > 0 && P.bt <= PARRY_FRAMES) { // RISK/REWARD: perfect timing
      P.inv = 24;
      this.addMeter(25);
      this.pop('PARRY!', '#5ff');
      audio.play('parry');
      this.shake = Math.max(this.shake, 8);
      this.freeze(80);
      this.burst(P.x + P.w / 2 + P.face * 20, P.y + P.h * 0.4, 18, '#5ff');
      this.event({ type: 'kick', power: 6 });
      this.event({ type: 'confetti', kind: 'parry', x: P.x + P.w / 2 + P.face * 20, y: P.y + P.h * 0.4 });
      if (kind === 'melee') {
        E.stun = 70; E.wind = 0; E.atk = 0; E.move = 'none'; E.armor = 0; E.vuln = 100;
        E.vx = P.face * 8;
      } else if (shot) { // reflect projectile back, hits much harder
        shot.o = 'p'; shot.vx *= -1.5; shot.vy *= -1.5; shot.dmg *= 2.5; shot.col = '#5ff';
        shot.dead = false;
      }
      return;
    }
    if (P.bt > 0) { // regular block: chip damage only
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
    const P = this.P, E = this.E;
    for (const s of this.shots) {
      s.x += s.vx; s.y += s.vy;
      if (s.kind === 'super' && this.t % 2 === 0) this.burst(s.x, s.y + (Math.random() - 0.5) * 30, 1, '#ffd54a');
      const bx: Rect = { x: s.x - s.sz, y: s.y - s.sz, w: s.sz * 2, h: s.sz * 2 };
      if (!this.over) {
        if (s.o === 'p') {
          if (!s.done && !s.dead && ov(bx, box(E))) {
            this.hitEnemy(s.dmg, s.kind === 'super' ? 'super' : 'shot');
            if (s.kind === 'super') s.done = true; else s.dead = true;
          }
        } else if (!s.dead && ov(bx, box(P))) {
          this.hurtPlayer(s.dmg, 'shot', s);
        }
      }
      if (s.x < -60 || s.x > W + 60 || s.y < -60 || s.y > H + 60) s.dead = true;
    }
    this.shots = this.shots.filter((s) => !s.dead);
  }

  /* ---------- hud ---------- */
  private emitHud(): void {
    const { P, E } = this;
    const hud: Hud = {
      php: Math.ceil(P.hp), ehp: Math.ceil(E.hp), emax: E.max,
      meter: Math.floor(this.meter), combo: this.combo,
      comboFrac: Math.ceil(this.comboT / 10) / 10,
      lastStand: this.lastStand, stage: this.stage,
      superReady: this.meter >= 100, vuln: E.vuln > 0,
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

    this.shadow(this.P); this.shadow(this.E);
    this.drawEnemy(c);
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
    c.textAlign = 'center';
    for (const f of this.floats) {
      c.globalAlpha = Math.min(1, f.l / (f.max * 0.5));
      c.font = `800 ${f.size}px system-ui, sans-serif`;
      c.lineWidth = 4; c.strokeStyle = '#000'; c.strokeText(f.text, f.x, f.y);
      c.fillStyle = f.col; c.fillText(f.text, f.x, f.y);
    }
    c.globalAlpha = 1;
    c.restore();

    if (this.lastStand) { // red pulsing vignette
      const v = c.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
      v.addColorStop(0, 'rgba(255,0,0,0)');
      v.addColorStop(1, `rgba(255,0,0,${0.3 + 0.15 * Math.sin(performance.now() / 150)})`);
      c.fillStyle = v; c.fillRect(0, 0, W, H);
    }
    if (this.boss) {
      c.fillStyle = `rgba(255,0,60,${0.04 + 0.03 * Math.sin(performance.now() / 120)})`;
      c.fillRect(0, 0, W, H);
    }
  }

  private shadow(f: Fighter): void {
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
    c.fillRect(-w * 0.5, -h * 1.0, w, 7); // headband
    c.shadowBlur = 0;
    if (P.atk > 0) {
      c.fillStyle = '#ffcc99';
      const len = 22 + P.atk * 3;
      c.fillRect(P.face > 0 ? w / 2 : -w / 2 - len, -h * 0.62, len, 14);
    }
    if (P.bt > 0 && P.bt <= PARRY_FRAMES) { // PARRY window visual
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

  private drawEnemy(c: CanvasRenderingContext2D): void {
    const E = this.E;
    c.save();
    c.translate(E.x + E.w / 2 + (E.stun > 0 ? Math.sin(this.t * 2) * 3 : 0), E.y + E.h);
    c.scale(E.sx, E.sy);
    if (this.over && this.win) c.rotate(E.face * Math.min(1.5, (75 - this.endT) / 30));
    else if (E.atk > 0) c.rotate(E.face * 0.2);
    if (E.wind > 0) { c.shadowColor = '#f00'; c.shadowBlur = 28; }
    else if (E.armor > 0) { c.shadowColor = '#ffd54a'; c.shadowBlur = 26; }
    else if (E.vuln > 0) { c.shadowColor = '#5ff'; c.shadowBlur = 22; }

    const loaded = this.img.complete && this.img.naturalWidth > 0;
    let dw = E.w, dh = E.h;
    if (loaded) {
      const s = Math.min(E.h / this.img.naturalHeight, (E.w * 1.5) / this.img.naturalWidth);
      dw = this.img.naturalWidth * s; dh = this.img.naturalHeight * s;
      c.drawImage(this.img, -dw / 2, -dh, dw, dh);
    } else { c.fillStyle = '#e33'; c.fillRect(-dw / 2, -dh, dw, dh); }
    c.shadowBlur = 0;
    c.strokeStyle = '#fff'; c.lineWidth = 3; c.strokeRect(-dw / 2, -dh, dw, dh);
    if (E.flash > 0) { c.globalAlpha = 0.55; c.fillStyle = '#fff'; c.fillRect(-dw / 2, -dh, dw, dh); c.globalAlpha = 1; }
    if (E.wind > 0) { // telegraph: PARRY NOW
      c.fillStyle = this.t % 6 < 3 ? '#ff2d2d' : '#fff';
      c.font = '900 40px system-ui'; c.textAlign = 'center';
      c.fillText('!', 0, -dh - 10);
    }
    if (E.vuln > 0) {
      c.fillStyle = '#ffe14d'; c.font = '900 22px system-ui'; c.textAlign = 'center';
      for (let i = 0; i < 3; i++) {
        const a = this.t / 8 + (i * Math.PI * 2) / 3;
        c.fillText('★', Math.cos(a) * dw * 0.4, -dh - 8 + Math.sin(a) * 6);
      }
    }
    c.restore();
  }
}
