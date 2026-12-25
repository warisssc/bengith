import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion } from 'motion/react';
import confetti from 'canvas-confetti';
import { Game, H, W } from './game/engine';
import { audio } from './game/audio';
import { bindKeyboard } from './game/input';
import type { GameEvent, Hud, Stage } from './game/types';
import { HudBar } from './components/HudBar';
import { Controls } from './components/Controls';

type Screen = 'title' | 'playing' | 'clear' | 'over' | 'victory';
interface Popup { id: number; text: string; color: string }

const INITIAL_HUD: Hud = {
  php: 100, ehp: 100, emax: 100, meter: 0, combo: 0, comboFrac: 0,
  lastStand: false, stage: 'normal', superReady: false, vuln: false,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const idRef = useRef(0);
  const lastStage = useRef<Stage>('normal');

  const [hud, setHud] = useState<Hud>(INITIAL_HUD);
  const [screen, setScreen] = useState<Screen>('title');
  const [popups, setPopups] = useState<Popup[]>([]);
  const [muted, setMuted] = useState(false);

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
        if (el) {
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
      case 'end': {
        setScreen(e.win ? (e.stage === 'boss' ? 'victory' : 'clear') : 'over');
        if (e.win) {
          const bursts = e.stage === 'boss' ? 6 : 3;
          for (let i = 0; i < bursts; i++) {
            window.setTimeout(() => {
              void confetti({ particleCount: 90, spread: 100, startVelocity: 45, origin: { x: Math.random() * 0.6 + 0.2, y: 0.7 }, disableForReducedMotion: true });
            }, i * 260);
          }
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

    // iOS: unlock audio on the very first touch / key, block pinch + double-tap zoom + rubber-band
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    const stop = (e: Event) => e.preventDefault();
    document.addEventListener('gesturestart', stop);
    document.addEventListener('gesturechange', stop);
    document.addEventListener('touchmove', stop, { passive: false });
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
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      document.removeEventListener('gesturestart', stop);
      document.removeEventListener('gesturechange', stop);
      document.removeEventListener('touchmove', stop);
      document.removeEventListener('touchend', dbl);
    };
  }, [handleEvent]);

  const begin = (stage: Stage) => {
    audio.unlock();
    audio.play('click');
    lastStage.current = stage;
    setPopups([]);
    setHud({ ...INITIAL_HUD, stage });
    setScreen('playing');
    gameRef.current?.start(stage);
  };

  const toggleMute = () => {
    const m = !muted;
    setMuted(m);
    audio.setMuted(m);
  };

  const overlay = {
    title: { h: 'JPEG FIGHTER', p: null, b: 'START', next: 'normal' as Stage },
    clear: { h: 'STAGE CLEAR!', p: 'FINAL BOSS: faster, louder, with special attacks. Parry his projectiles back at him!', b: 'FIGHT FINAL BOSS', next: 'boss' as Stage },
    over: { h: 'JPEG WINS…', p: 'Tip: tap BLOCK right as the red “!” hits to PARRY.', b: 'REMATCH', next: lastStage.current },
    victory: { h: 'YOU BEAT THE FINAL BOSS!', p: 'Legendary.', b: 'PLAY AGAIN', next: 'normal' as Stage },
  } as const;
  const ov = screen === 'playing' ? null : overlay[screen];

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
            {ov && (
              <motion.div className="overlay" key="ov" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <motion.div
                  className="panel"
                  initial={{ scale: 0.6, y: 40, opacity: 0 }}
                  animate={{ scale: 1, y: 0, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                >
                  <h1>{ov.h}</h1>
                  {screen === 'title' ? (
                    <ul className="how">
                      <li><b>⚔ COMBO</b> chain hits to boost damage up to ×1.8</li>
                      <li><b>🛡 PARRY</b> tap BLOCK as the red “!” lands: stun him &amp; reflect shots</li>
                      <li><b>⚡ SUPER</b> meter fills as you fight, press SUPER for a huge beam</li>
                      <li><b>🔥 LAST STAND</b> below 30% HP: +40% damage &amp; faster meter</li>
                      <li className="keys">PC: A/D move · W jump · J attack · F fire · K block · Q super</li>
                    </ul>
                  ) : (
                    <p>{ov.p}</p>
                  )}
                  <motion.button className="go" whileTap={{ scale: 0.92 }} whileHover={{ scale: 1.05 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }} onClick={() => begin(ov.next)}>
                    {ov.b}
                  </motion.button>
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
