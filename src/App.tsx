import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion } from 'motion/react';
import confetti from 'canvas-confetti';
import { Game, H, W } from './game/engine';
import { audio } from './game/audio';
import { bindKeyboard } from './game/input';
import { MODES, UPGRADES } from './game/modes';
import { loadBest, recordRun, type Best } from './game/storage';
import type { EndStats, GameEvent, Hud, Mode, Stage, UpgradeId } from './game/types';
import { HudBar } from './components/HudBar';
import { Controls } from './components/Controls';

type Screen = 'title' | 'playing' | 'clear' | 'over' | 'victory' | 'upgrade' | 'summary';
interface Popup { id: number; text: string; color: string }
interface Summary { stats: EndStats; newScore: boolean; newStreak: boolean; newExtra: boolean }

const INITIAL_HUD: Hud = {
  mode: 'classic', php: 100, pmax: 100, ehp: 100, emax: 100, meter: 0, combo: 0, comboFrac: 0,
  lastStand: false, stage: 'normal', superReady: false, vuln: false, score: 0, mult: 1, wave: 0,
  left: 0, lives: 3, kills: 0, round: 1, timer: 0, mod: '', modColor: '#fff', modFrac: 0,
};

const SPRING = { type: 'spring', stiffness: 500, damping: 18 } as const;

function CountUp({ value }: { value: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const c = animate(0, value, { duration: 0.9, ease: 'easeOut', onUpdate: (v) => setN(Math.round(v)) });
    return () => c.stop();
  }, [value]);
  return <>{n.toLocaleString()}</>;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const idRef = useRef(0);
  const lastRun = useRef<{ mode: Mode; stage: Stage }>({ mode: 'classic', stage: 'normal' });

  const [hud, setHud] = useState<Hud>(INITIAL_HUD);
  const [screen, setScreen] = useState<Screen>('title');
  const [popups, setPopups] = useState<Popup[]>([]);
  const [muted, setMuted] = useState(false);
  const [selected, setSelected] = useState<Mode>('classic');
  const [best, setBest] = useState<Record<Mode, Best>>(() => loadBest());
  const [choices, setChoices] = useState<UpgradeId[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  /** world (canvas) coords -> viewport 0..1 coords for canvas-confetti */
  const toViewport = useCallback((x: number, y: number) => {
    const cv = canvasRef.current;
    if (!cv) return { x: 0.5, y: 0.5 };
    const r = cv.getBoundingClientRect();
    const s = Math.min(r.width / W, r.height / H);
    const ox = r.left + (r.width - W * s) / 2;
    const oy = r.top + (r.height - H * s) / 2;
    return { x: (ox + x * s) / window.innerWidth, y: (oy + y * s) / window.innerHeight };
  }, []);

  const handleEvent = useCallback((e: GameEvent) => {
    switch (e.type) {
      case 'popup': {
        const id = ++idRef.current;
        setPopups((p) => [...p.slice(-1), { id, text: e.text, color: e.color }]);
        window.setTimeout(() => setPopups((p) => p.filter((x) => x.id !== id)), 1000);
        break;
      }
      case 'kick': {
        const el = playRef.current;
        if (el && e.power > 0) {
          const p = e.power;
          void animate(el, { x: [0, -p, p * 0.8, -p * 0.5, p * 0.2, 0], y: [0, p * 0.5, -p * 0.4, p * 0.2, 0, 0] }, { duration: 0.3 });
        }
        break;
      }
      case 'confetti': {
        const o = toViewport(e.x, e.y);
        if (e.kind === 'parry') {
          void confetti({ particleCount: 35, spread: 80, startVelocity: 28, origin: o, colors: ['#55ffff', '#ffffff', '#9ff'], scalar: 0.7, ticks: 60, gravity: 1.2, disableForReducedMotion: true });
        } else if (e.kind === 'super') {
          void confetti({ particleCount: 90, spread: 130, startVelocity: 38, origin: o, colors: ['#ffb300', '#ffe14d', '#ff6d00', '#ffffff'], ticks: 90, disableForReducedMotion: true });
        } else {
          void confetti({ particleCount: 45, spread: 90, startVelocity: 30, origin: o, colors: ['#ffd54a', '#ffffff', '#ff8a4d'], scalar: 0.8, ticks: 70, disableForReducedMotion: true });
        }
        break;
      }
      case 'upgrade':
        setChoices(e.choices);
        setScreen('upgrade');
        break;
      case 'end': {
        const st = e.stats;
        const rec = recordRun(st);
        setBest(rec.best);
        setSummary({ stats: st, newScore: rec.newScore, newStreak: rec.newStreak, newExtra: rec.newExtra });
        if (st.mode === 'classic') setScreen(st.win ? (st.stage === 'boss' ? 'victory' : 'clear') : 'over');
        else setScreen('summary');
        const bursts = st.mode === 'classic' && st.win ? (st.stage === 'boss' ? 6 : 3) : rec.newScore ? 3 : 0;
        for (let i = 0; i < bursts; i++) {
          window.setTimeout(() => {
            void confetti({ particleCount: 90, spread: 100, startVelocity: 45, origin: { x: Math.random() * 0.6 + 0.2, y: 0.7 }, disableForReducedMotion: true });
          }, i * 260);
        }
        break;
      }
    }
  }, [toViewport]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const img = new Image();
    img.src = `${import.meta.env.BASE_URL}photo.jpg`;
    const game = new Game(canvas, img, setHud, handleEvent);
    gameRef.current = game;
    const unbind = bindKeyboard();

    // iOS: unlock audio on every gesture (idempotent), block pinch + double-tap zoom + rubber-band
    const unlock = () => audio.unlock();
    const unlockEvents = ['pointerdown', 'touchend', 'click', 'keydown'] as const;
    unlockEvents.forEach((n) => window.addEventListener(n, unlock));
    const stop = (e: Event) => e.preventDefault();
    const moveStop = (e: TouchEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest && t.closest('.scroll')) return; // menus may scroll
      e.preventDefault();
    };
    document.addEventListener('gesturestart', stop);
    document.addEventListener('gesturechange', stop);
    document.addEventListener('touchmove', moveStop, { passive: false });
    let lastTouch = 0;
    const dbl = (e: TouchEvent) => {
      const n = Date.now();
      if (n - lastTouch < 300) e.preventDefault();
      lastTouch = n;
    };
    document.addEventListener('touchend', dbl, { passive: false });

    return () => {
      game.destroy();
      unbind();
      unlockEvents.forEach((n) => window.removeEventListener(n, unlock));
      document.removeEventListener('gesturestart', stop);
      document.removeEventListener('gesturechange', stop);
      document.removeEventListener('touchmove', moveStop);
      document.removeEventListener('touchend', dbl);
    };
  }, [handleEvent]);

  const begin = (mode: Mode, stage: Stage = 'normal', keepRun = false) => {
    audio.unlock();
    audio.play('click');
    lastRun.current = { mode, stage };
    setPopups([]);
    setSummary(null);
    setHud({ ...INITIAL_HUD, mode, stage });
    setScreen('playing');
    gameRef.current?.start(mode, stage, keepRun);
  };

  const pick = (id: UpgradeId) => {
    audio.play('click');
    setScreen('playing');
    gameRef.current?.pickUpgrade(id);
  };

  const toMenu = () => {
    audio.play('click');
    setSelected(lastRun.current.mode);
    setScreen('title');
  };

  const toggleMute = () => {
    const m = !muted;
    setMuted(m);
    audio.setMuted(m);
  };

  const info = MODES.find((m) => m.id === selected) ?? MODES[0];
  const showOverlay = screen !== 'playing';

  const renderPanel = () => {
    if (screen === 'title') {
      return (
        <>
          <h1>JPEG FIGHTER</h1>
          <div className="modes" role="radiogroup" aria-label="Game mode">
            {MODES.map((m, i) => {
              const b = best[m.id];
              const on = m.id === selected;
              return (
                <motion.button
                  key={m.id}
                  role="radio"
                  aria-checked={on}
                  className={`mode${on ? ' on' : ''}`}
                  style={{ ['--mc' as string]: m.color }}
                  initial={{ opacity: 0, x: -30 }}
                  animate={{ opacity: 1, x: 0, scale: on ? 1.02 : 1 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 22, delay: i * 0.05 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => { audio.play('click'); setSelected(m.id); }}
                >
                  <span className="emoji">{m.emoji}</span>
                  <span className="mtext">
                    <b>{m.name}</b>
                    <small>{m.rules}</small>
                  </span>
                  <span className="mbest">{b.score > 0 ? <>BEST<br />{b.score.toLocaleString()}</> : 'NEW'}</span>
                </motion.button>
              );
            })}
          </div>
          <button className="help-toggle" onClick={() => setShowHelp((v) => !v)}>{showHelp ? '▲ Hide tips' : '▼ Controls & tips'}</button>
          <AnimatePresence initial={false}>
            {showHelp && (
              <motion.ul className="how" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                <li><b>⚔ COMBO</b> chain hits to boost damage up to ×1.8</li>
                <li><b>🛡 PARRY</b> tap BLOCK as the red “!” lands: stun him &amp; reflect shots</li>
                <li><b>⚡ SUPER</b> meter fills as you fight, press SUPER for a huge beam</li>
                <li><b>🔥 LAST STAND</b> below 30% HP: +40% damage &amp; faster meter</li>
                <li className="keys">PC: A/D move · W jump · J attack · F fire · K block · Q super</li>
              </motion.ul>
            )}
          </AnimatePresence>
          <div className="sticky-go">
            <motion.button
              className="go"
              style={{ ['--mc' as string]: info.color }}
              whileTap={{ scale: 0.94 }}
              whileHover={{ scale: 1.04 }}
              transition={SPRING}
              onClick={() => begin(selected)}
            >
              PLAY {info.name.toUpperCase()}
            </motion.button>
          </div>
        </>
      );
    }
    if (screen === 'upgrade') {
      return (
        <>
          <h1>CHOOSE A BUFF</h1>
          <p>Wave {hud.wave} survived. Pick one:</p>
          <div className="cards">
            {choices.map((id, i) => {
              const u = UPGRADES.find((x) => x.id === id);
              if (!u) return null;
              return (
                <motion.button
                  key={id}
                  className="card"
                  initial={{ opacity: 0, y: 60, rotate: -4 }}
                  animate={{ opacity: 1, y: 0, rotate: 0 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.1 + i * 0.1 }}
                  whileTap={{ scale: 0.93 }}
                  whileHover={{ scale: 1.04 }}
                  onClick={() => pick(id)}
                >
                  <span className="emoji big">{u.emoji}</span>
                  <b>{u.name}</b>
                  <small>{u.desc}</small>
                </motion.button>
              );
            })}
          </div>
        </>
      );
    }
    if (screen === 'summary' && summary) {
      const s = summary.stats;
      const mi = MODES.find((m) => m.id === s.mode) ?? MODES[0];
      const b = best[s.mode];
      const rows: { label: string; value: number; fresh: boolean; suffix?: string }[] = [
        { label: mi.extraLabel, value: s.extra, fresh: summary.newExtra },
        { label: 'Best streak', value: s.streak, fresh: summary.newStreak, suffix: ' hits' },
        { label: 'Kills', value: s.kills, fresh: false },
        { label: 'Time', value: s.time, fresh: false, suffix: 's' },
      ];
      return (
        <>
          <motion.h1 initial={{ scale: 0.4, rotate: -6 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 12 }} style={{ color: mi.color }}>
            GAME OVER
          </motion.h1>
          <div className="mode-tag">{mi.emoji} {mi.name}</div>
          <div className="bigscore">
            <CountUp value={s.score} />
            {summary.newScore && <motion.span className="newbest" initial={{ scale: 0 }} animate={{ scale: 1, rotate: -8 }} transition={{ ...SPRING, delay: 0.9 }}>NEW BEST!</motion.span>}
          </div>
          <div className="best-line">Best: {b.score.toLocaleString()}</div>
          <div className="stats">
            {rows.map((r, i) => (
              <motion.div key={r.label} className="stat-cell" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.08, ...SPRING }}>
                <small>{r.label}</small>
                <b>{r.value}{r.suffix ?? ''}</b>
                {r.fresh && <span className="mini-new">NEW</span>}
              </motion.div>
            ))}
          </div>
          <div className="btn-row">
            <motion.button className="go" style={{ ['--mc' as string]: mi.color }} whileTap={{ scale: 0.92 }} transition={SPRING} onClick={() => begin(s.mode)}>PLAY AGAIN</motion.button>
            <motion.button className="go ghost" whileTap={{ scale: 0.92 }} transition={SPRING} onClick={toMenu}>MENU</motion.button>
          </div>
        </>
      );
    }
    // classic results
    const sc = summary?.stats.score ?? 0;
    const text = {
      clear: { h: 'STAGE CLEAR!', p: 'FINAL BOSS: faster, louder, with special attacks. Parry his projectiles back at him!', b: 'FIGHT FINAL BOSS', run: () => begin('classic', 'boss', true) },
      over: { h: 'JPEG WINS…', p: 'Tip: tap BLOCK right as the red “!” hits to PARRY.', b: 'REMATCH', run: () => begin('classic', lastRun.current.stage) },
      victory: { h: 'YOU BEAT THE FINAL BOSS!', p: 'Legendary.', b: 'PLAY AGAIN', run: () => begin('classic') },
    } as const;
    const t = text[screen === 'clear' || screen === 'victory' ? screen : 'over'];
    return (
      <>
        <h1>{t.h}</h1>
        <p>{t.p}</p>
        <div className="best-line">Score: {sc.toLocaleString()} · Best: {best.classic.score.toLocaleString()}</div>
        <div className="btn-row">
          <motion.button className="go" whileTap={{ scale: 0.92 }} whileHover={{ scale: 1.05 }} transition={SPRING} onClick={t.run}>{t.b}</motion.button>
          <motion.button className="go ghost" whileTap={{ scale: 0.92 }} transition={SPRING} onClick={toMenu}>MENU</motion.button>
        </div>
      </>
    );
  };

  return (
    <div className="app">
      <div className="play" ref={playRef}>
        <HudBar hud={hud} muted={muted} onMute={toggleMute} />
        <div className="stage">
          <canvas ref={canvasRef} className="game" />
          <div className="popups">
            <AnimatePresence>
              {popups.map((p) => (
                <motion.div
                  key={p.id}
                  className="popup"
                  style={{ color: p.color }}
                  initial={{ scale: 0.2, opacity: 0, y: 20 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 1.4, opacity: 0, y: -30 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 15 }}
                >
                  {p.text}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
          <AnimatePresence>
            {showOverlay && (
              <motion.div className="overlay scroll" key="ov" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <motion.div
                  className="panel"
                  key={screen}
                  initial={{ scale: 0.7, y: 40, opacity: 0 }}
                  animate={{ scale: 1, y: 0, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                >
                  {renderPanel()}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
      <Controls meter={hud.meter} superReady={hud.superReady} />
    </div>
  );
}
