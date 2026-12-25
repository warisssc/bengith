import { motion } from 'motion/react';
import type { Hud } from '../game/types';

function Bar({ value, max, color, rev }: { value: number; max: number; color: string; rev?: boolean }) {
  const pct = Math.max(0, (value / max) * 100);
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

export function HudBar({ hud, muted, onMute }: { hud: Hud; muted: boolean; onMute: () => void }) {
  const mult = (1 + Math.min(hud.combo - 1, 10) * 0.08).toFixed(2);
  return (
    <header className="hud">
      <div className="hud-row">
        <div className="side">
          <div className="name">YOU</div>
          <Bar value={hud.php} max={100} color="linear-gradient(#5dff7a,#1fb33a)" />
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
          <div className="name">{hud.stage === 'boss' ? 'JPEG · FINAL BOSS' : 'JPEG'}</div>
          <Bar value={hud.ehp} max={hud.emax} color="linear-gradient(#ff6b6b,#c62828)" rev />
          <div className="tags">
            {hud.vuln && <motion.span className="tag cyan" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}>STUNNED ×1.5</motion.span>}
          </div>
        </div>
        <button className="mute" aria-label="Toggle sound" onClick={onMute}>{muted ? '🔇' : '🔊'}</button>
      </div>
      <div className="hud-sub">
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
        {hud.lastStand && (
          <motion.div className="tag red" animate={{ scale: [1, 1.08, 1] }} transition={{ repeat: Infinity, duration: 0.7 }}>
            LAST STAND +40% DMG
          </motion.div>
        )}
      </div>
    </header>
  );
}
