import type { Vec2 } from '@legends/shared';

/** Вектор джойстика: dx, dy — смещение пальца от центра в пикселях (y вниз). Результат: x вправо, y вверх, длина 0..1. */
export function joystickVector(dx: number, dy: number, radius: number, deadzone = 0.15): Vec2 {
  const len = Math.hypot(dx, dy);
  if (len === 0 || radius <= 0) return { x: 0, y: 0 };
  const m = Math.min(1, len / radius);
  if (m < deadzone) return { x: 0, y: 0 };
  const scaled = (m - deadzone) / (1 - deadzone);
  return { x: (dx / len) * scaled, y: (-dy / len) * scaled };
}

const KEYS = {
  up: ['w', 'arrowup', 'ц'], down: ['s', 'arrowdown', 'ы'], left: ['a', 'arrowleft', 'ф'], right: ['d', 'arrowright', 'в'],
};
/** Клавиши -> экранное направление длиной 0 или 1. Поддерживает русскую раскладку. */
export function keysToVector(pressed: ReadonlySet<string>): Vec2 {
  const has = (names: string[]) => names.some((n) => pressed.has(n));
  const x = (has(KEYS.right) ? 1 : 0) - (has(KEYS.left) ? 1 : 0);
  const y = (has(KEYS.up) ? 1 : 0) - (has(KEYS.down) ? 1 : 0);
  const len = Math.hypot(x, y);
  return len === 0 ? { x: 0, y: 0 } : { x: x / len, y: y / len };
}
