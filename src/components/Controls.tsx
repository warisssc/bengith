import type { PointerEvent } from 'react';
import { motion } from 'motion/react';
import { input, type InputKey } from '../game/input';

interface BtnProps {
  k: InputKey;
  label: string;
  cls?: string;
  fill?: number; // 0..100 progress fill (SUPER)
  ready?: boolean;
}

function Btn({ k, label, cls = '', fill, ready }: BtnProps) {
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    input[k] = true;
  };
  const up = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    input[k] = false;
  };
  const style = fill !== undefined
    ? { background: `linear-gradient(to top, rgba(255,170,0,.85) ${fill}%, rgba(255,255,255,.1) ${fill}%)` }
    : undefined;
  return (
    <motion.button
      className={`btn ${cls}${ready ? ' ready' : ''}`}
      style={style}
      whileTap={{ scale: 0.86 }}
      animate={ready ? { scale: [1, 1.1, 1] } : { scale: 1 }}
      transition={ready ? { repeat: Infinity, duration: 0.7 } : { type: 'spring', stiffness: 600, damping: 22 }}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </motion.button>
  );
}

export function Controls({ meter, superReady }: { meter: number; superReady: boolean }) {
  return (
    <footer className="controls">
      <div className="pad">
        <Btn k="j" label="JUMP" cls="jump" />
        <Btn k="l" label="◀" cls="left" />
        <Btn k="r" label="▶" cls="right" />
      </div>
      <div className="act">
        <Btn k="s" label="SUPER" cls="super" fill={meter} ready={superReady} />
        <Btn k="f" label="FIRE" cls="fire" />
        <Btn k="b" label="BLOCK" cls="block" />
        <Btn k="a" label="ATTACK" cls="attack" />
      </div>
    </footer>
  );
}
