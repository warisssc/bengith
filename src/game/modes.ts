import type { ModId, Mode, UpgradeId } from './types';

export interface ModeInfo {
  id: Mode;
  name: string;
  emoji: string;
  rules: string;
  color: string;
  extraLabel: string; // what the "extra" stat means for this mode
}

export const MODES: ModeInfo[] = [
  { id: 'classic', name: 'Classic', emoji: '🥊', rules: 'Beat the JPEG, then the FINAL BOSS.', color: '#ff5a5a', extraLabel: 'Stages' },
  { id: 'survival', name: 'Endless Survival', emoji: '🌊', rules: 'Endless waves. Pick a buff every few waves.', color: '#4dd0ff', extraLabel: 'Wave' },
  { id: 'zombie', name: 'Zombie Infection', emoji: '🧟', rules: 'Hold off the horde. Die and you join them.', color: '#7cfc00', extraLabel: 'Zombies' },
  { id: 'chaos', name: 'Chaos Randomizer', emoji: '🎲', rules: 'A wild modifier hits every 10–15 seconds.', color: '#ff4dff', extraLabel: 'JPEGs beaten' },
  { id: 'sudden', name: 'Sudden Death', emoji: '💥', rules: '2× speed, 4× damage, 15-second rounds.', color: '#ffb300', extraLabel: 'Rounds won' },
];

export interface UpgradeInfo { id: UpgradeId; name: string; emoji: string; desc: string }
export const UPGRADES: UpgradeInfo[] = [
  { id: 'rapid', name: 'Rapid Fire', emoji: '⚡', desc: 'Attack & fire cooldowns −25%' },
  { id: 'vital', name: 'Vitality', emoji: '❤️', desc: '+30 max HP and heal 30' },
  { id: 'power', name: 'Power Fists', emoji: '💪', desc: '+25% damage' },
  { id: 'parry', name: 'Parry Master', emoji: '🛡️', desc: 'Parry window +6 frames' },
  { id: 'score', name: 'Gold Rush', emoji: '⭐', desc: '+50% score from everything' },
  { id: 'charge', name: 'Super Charge', emoji: '🔋', desc: '+50% meter gain, +40 meter now' },
  { id: 'medkit', name: 'Medkit', emoji: '🩹', desc: 'Fully heal right now' },
  { id: 'swift', name: 'Swift Boots', emoji: '👢', desc: '+20% move speed' },
];

export interface ModifierInfo { id: ModId; name: string; color: string; instant?: boolean }
export const MODIFIERS: ModifierInfo[] = [
  { id: 'swap', name: 'SWAPPED CONTROLS!', color: '#ff4dff' },
  { id: 'turbo', name: 'TURBO MODE!', color: '#ffb300' },
  { id: 'giant', name: 'GIANT MODE!', color: '#7cfc00' },
  { id: 'meteors', name: 'METEOR SHOWER!', color: '#ff6a3d' },
  { id: 'nocd', name: 'NO COOLDOWNS!', color: '#4dd0ff' },
  { id: 'lowg', name: 'MOON GRAVITY!', color: '#b39dff' },
  { id: 'shuffle', name: 'SWAP PLACES!', color: '#ffe14d', instant: true },
];
