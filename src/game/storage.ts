import type { EndStats, Mode } from './types';

export interface Best { score: number; streak: number; extra: number }
const KEY = 'jpeg-fighter-best-v1';

export function loadBest(): Record<Mode, Best> {
  const empty = (): Best => ({ score: 0, streak: 0, extra: 0 });
  const base: Record<Mode, Best> = { classic: empty(), survival: empty(), zombie: empty(), chaos: empty(), sudden: empty() };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<Mode, Partial<Best>>>;
      (Object.keys(base) as Mode[]).forEach((m) => {
        const p = parsed[m];
        if (p) base[m] = { score: Number(p.score) || 0, streak: Number(p.streak) || 0, extra: Number(p.extra) || 0 };
      });
    }
  } catch { /* storage unavailable or corrupted: start fresh */ }
  return base;
}

/** Saves any new records for the mode. Returns which stats were beaten. */
export function recordRun(stats: EndStats): { best: Record<Mode, Best>; newScore: boolean; newStreak: boolean; newExtra: boolean } {
  const best = loadBest();
  const b = best[stats.mode];
  const newScore = stats.score > b.score;
  const newStreak = stats.streak > b.streak;
  const newExtra = stats.extra > b.extra;
  if (newScore) b.score = stats.score;
  if (newStreak) b.streak = stats.streak;
  if (newExtra) b.extra = stats.extra;
  try { localStorage.setItem(KEY, JSON.stringify(best)); } catch { /* ignore */ }
  return { best, newScore, newStreak, newExtra };
}
