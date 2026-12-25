export type Stage = 'normal' | 'boss';

export interface Hud {
  php: number;
  ehp: number;
  emax: number;
  meter: number;
  combo: number;
  comboFrac: number;
  lastStand: boolean;
  stage: Stage;
  superReady: boolean;
  vuln: boolean;
}

export type GameEvent =
  | { type: 'popup'; text: string; color: string }
  | { type: 'confetti'; kind: 'parry' | 'super' | 'combo'; x: number; y: number }
  | { type: 'kick'; power: number }
  | { type: 'end'; win: boolean; stage: Stage };
