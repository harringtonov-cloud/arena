import type { Vec2 } from '@legends/shared';
import { moveTowards } from './vec';

export interface Circle extends Vec2 { r: number }
export interface MoveWorld { obstacles: readonly Circle[]; width: number; height: number }
export interface MoveIntent {
  /** Направление (аналоговое: длина 0..1). Приоритетнее цели. */
  dir?: Vec2 | null;
  target?: Vec2 | null;
}

/** Выталкивает круг радиуса radius из препятствий (скольжение вдоль стен). */
export function pushOut(p: Vec2, radius: number, obstacles: readonly Circle[]): Vec2 {
  let x = p.x, y = p.y;
  for (let iter = 0; iter < 3; iter++) {
    for (const o of obstacles) {
      const dx = x - o.x, dy = y - o.y, min = o.r + radius, d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      if (d === 0) { x = o.x + min; continue; }
      const k = min / d;
      x = o.x + dx * k; y = o.y + dy * k;
    }
  }
  return { x, y };
}

const clampTo = (p: Vec2, r: number, w: MoveWorld): Vec2 => ({
  x: Math.min(w.width - r, Math.max(r, p.x)),
  y: Math.min(w.height - r, Math.max(r, p.y)),
});

/** Один шаг движения. Сервер (Фаза 5) использует ту же функцию, поэтому предсказание клиента совпадает с сервером. */
export function stepMovement(pos: Vec2, intent: MoveIntent, speed: number, dt: number, radius: number, world: MoveWorld): Vec2 {
  let next: Vec2 = pos;
  const d = intent.dir;
  const len = d ? Math.hypot(d.x, d.y) : 0;
  if (d && len > 1e-6) {
    const k = (Math.min(len, 1) * speed * dt) / len;
    next = { x: pos.x + d.x * k, y: pos.y + d.y * k };
  } else if (intent.target) {
    next = moveTowards(pos, intent.target, speed * dt);
  }
  return clampTo(pushOut(clampTo(next, radius, world), radius, world.obstacles), radius, world);
}
