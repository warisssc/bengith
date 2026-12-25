export type Stage = 'normal' | 'boss';
export type Mode = 'classic' | 'survival' | 'zombie' | 'chaos' | 'sudden';
export type UpgradeId = 'rapid' | 'vital' | 'power' | 'parry' | 'score' | 'charge' | 'medkit' | 'swift';
export type ModId = 'swap' | 'turbo' | 'giant' | 'meteors' | 'nocd' | 'lowg' | 'shuffle';

export interface Hud {
  mode: Mode;
  php: number;
  pmax: number;
  ehp: number;
  emax: number;
  meter: number;
  combo: number;
  comboFrac: number;
  lastStand: boolean;
  stage: Stage;
  superReady: boolean;
  vuln: boolean;
  score: number;
  mult: number;
  wave: number;
  left: number;
  lives: number;
  kills: number;
  round: number;
  timer: number;
  mod: string;
  modColor: string;
  modFrac: number;
}

export interface EndStats {
  mode: Mode;
  win: boolean;
  stage: Stage;
  score: number;
  streak: number;
  extra: number; // wave reached / zombies killed / rounds won / JPEGs beaten
  kills: number;
  time: number; // seconds
}

export type GameEvent =
  | { type: 'popup'; text: string; color: string }
  | { type: 'confetti'; kind: 'parry' | 'super' | 'combo'; x: number; y: number }
  | { type: 'kick'; power: number }
  | { type: 'upgrade'; choices: UpgradeId[] }
  | { type: 'end'; stats: EndStats };
