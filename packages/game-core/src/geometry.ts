import type { Vec2 } from '@legends/shared';

export function polylineLength(path: readonly Vec2[]): number {
  let L = 0;
  for (let i = 1; i < path.length; i++) L += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y);
  return L;
}

/** Точка на ломаной на расстоянии d от начала (значение ограничивается длиной пути). */
export function pointAtDistance(path: readonly Vec2[], d: number): Vec2 {
  if (path.length === 0) throw new Error('пустой путь');
  let rest = Math.max(0, d);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (rest <= seg && seg > 0) { const k = rest / seg; return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }; }
    rest -= seg;
  }
  const last = path[path.length - 1]!;
  return { x: last.x, y: last.y };
}

export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function distToPolyline(p: Vec2, path: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 1; i < path.length; i++) best = Math.min(best, distToSegment(p, path[i - 1]!, path[i]!));
  return best;
}

/** Расстояние вдоль ломаной до ближайшей к p точки (проекция). */
export function projectOnPolyline(p: Vec2, path: readonly Vec2[]): number {
  let best = Infinity, bestAlong = 0, acc = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, seg = Math.sqrt(l2);
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    const d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    if (d < best) { best = d; bestAlong = acc + t * seg; }
    acc += seg;
  }
  return bestAlong;
}
