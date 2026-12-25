import { motion } from 'motion/react';
import type { Hud } from '../game/types';

function Bar({ value, max, color, rev }: { value: number; max: number; color: string; rev?: boolean }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className={`bar${rev ? ' rev' : ''}`}>
      <motion.div className="ghost" animate={{ width: `${pct}%` }} transition={{ delay: 0.35, duration: 0.45, ease: 'easeOut' }} />
      <motion.div
        className="fill"
        style={{ background: color }}
        animate={{ width: `${pct}%` }}
        transition={{ type: 'spring', stiffness: 320, damping: 32 }}
      />
    </div>
  );
}

function enemyLabel(h: Hud): string {
  switch (h.mode) {
    case 'survival': return `WAVE ${h.wave} · ${h.left} LEFT`;
    case 'zombie': return 'SHOCKWAVE CHARGE';
    case 'sudden': return `JPEG · ROUND ${h.round}`;
    case 'chaos': return 'JPEG';
    default: return h.stage === 'boss' ? 'JPEG · FINAL BOSS' : 'JPEG';
  }
}

const POP = { type: 'spring', stiffness: 500, damping: 18 } as const;

export function HudBar({ hud, muted, onMute }: { hud: Hud; muted: boolean; onMute: () => void }) {
  const mult = (1 + Math.min(hud.combo - 1, 10) * 0.08).toFixed(2);
  const enemyColor = hud.mode === 'zombie'
    ? 'linear-gradient(#b6ff5a,#4caf1a)'
    : hud.mode === 'survival' ? 'linear-gradient(#6fd8ff,#1b86c4)' : 'linear-gradient(#ff6b6b,#c62828)';
  return (
    <header className="hud">
      <div className="hud-row">
        <div className="side">
          <div className="name">YOU</div>
          <Bar value={hud.php} max={hud.pmax} color="linear-gradient(#5dff7a,#1fb33a)" />
          <div className="meter-wrap">
            <motion.div
              className="meter"
              animate={hud.superReady ? { boxShadow: ['0 0 0 rgba(255,179,0,0)', '0 0 14px rgba(255,179,0,1)', '0 0 0 rgba(255,179,0,0)'] } : { boxShadow: '0 0 0 rgba(0,0,0,0)' }}
              transition={hud.superReady ? { repeat: Infinity, duration: 0.8 } : { duration: 0.2 }}
            >
              <motion.div className="meter-fill" animate={{ width: `${hud.meter}%` }} transition={{ type: 'spring', stiffness: 260, damping: 28 }} />
            </motion.div>
            <span className={`meter-label${hud.superReady ? ' ready' : ''}`}>{hud.superReady ? 'SUPER READY' : 'SUPER'}</span>
          </div>
        </div>
        <div className="side right">
          <div className="name">{enemyLabel(hud)}</div>
          <Bar value={hud.ehp} max={hud.emax} color={enemyColor} rev />
          <div className="tags">
            {hud.vuln && <motion.span className="tag cyan" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={POP}>STUNNED ×1.5</motion.span>}
            {hud.lastStand && (
              <motion.span className="tag red" animate={{ scale: [1, 1.08, 1] }} transition={{ repeat: Infinity, duration: 0.7 }}>
                LAST STAND +40%
              </motion.span>
            )}
          </div>
        </div>
        <button className="mute" aria-label="Toggle sound" onClick={onMute}>{muted ? '🔇' : '🔊'}</button>
      </div>

      <div className="hud-sub">
        <div className="chip-l">
          <motion.div key={Math.floor(hud.score / 50)} className="score" initial={{ scale: 1.25 }} animate={{ scale: 1 }} transition={POP}>
            {hud.score.toLocaleString()}
          </motion.div>
          <div className="mult">×{hud.mult.toFixed(1)}</div>
        </div>
        <div className="chip-c">
          {hud.combo >= 2 && (
            <motion.div
              key={hud.combo}
              className="combo"
              initial={{ scale: 1.7, rotate: -4 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 520, damping: 16 }}
            >
              {hud.combo} HITS <b>×{mult}</b>
              <div className="combo-timer"><div style={{ width: `${hud.comboFrac * 100}%` }} /></div>
            </motion.div>
          )}
        </div>
        <div className="chip-r">
          {hud.mode === 'zombie' && (
            <motion.div key={hud.lives} className="stat" initial={{ scale: 1.4 }} animate={{ scale: 1 }} transition={POP}>
              {'❤️'.repeat(Math.max(0, hud.lives))} <span>🧟 {hud.kills}</span>
            </motion.div>
          )}
          {hud.mode === 'survival' && <div className="stat">🌊 WAVE {hud.wave}</div>}
          {hud.mode === 'sudden' && (
            <motion.div
              className="stat timer"
              animate={hud.timer <= 5 ? { scale: [1, 1.2, 1], color: '#ff5252' } : { scale: 1, color: '#ffffff' }}
              transition={hud.timer <= 5 ? { repeat: Infinity, duration: 0.5 } : { duration: 0.2 }}
            >
              ⏱ {hud.timer}s
            </motion.div>
          )}
          {hud.mode === 'chaos' && (
            hud.mod ? (
              <motion.div key={hud.mod} className="modchip" style={{ background: hud.modColor }} initial={{ scale: 0.3, rotate: -8 }} animate={{ scale: 1, rotate: 0 }} transition={POP}>
                {hud.mod}
                <div className="mod-timer"><div style={{ width: `${hud.modFrac * 100}%` }} /></div>
              </motion.div>
            ) : <div className="stat dim">🎲 …</div>
          )}
        </div>
      </div>
    </header>
  );
}
