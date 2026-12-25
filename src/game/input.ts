export const input = { l: false, r: false, j: false, a: false, f: false, b: false, s: false };
export type InputKey = keyof typeof input;

const map: Record<string, InputKey> = {
  arrowleft: 'l',
  a: 'l',
  arrowright: 'r',
  d: 'r',
  arrowup: 'j',
  w: 'j',
  ' ': 'a',
  j: 'a',
  f: 'f',
  l: 'f',
  k: 'b',
  shift: 'b',
  q: 's',
  u: 's',
  e: 's',
};

export function clearInput(): void {
  (Object.keys(input) as InputKey[]).forEach((k) => {
    input[k] = false;
  });
}

export function bindKeyboard(): () => void {
  const down = (e: KeyboardEvent) => {
    const k = map[e.key.toLowerCase()];
    if (k) {
      input[k] = true;
      e.preventDefault();
    }
  };
  const up = (e: KeyboardEvent) => {
    const k = map[e.key.toLowerCase()];
    if (k) input[k] = false;
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', clearInput);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', clearInput);
  };
}
