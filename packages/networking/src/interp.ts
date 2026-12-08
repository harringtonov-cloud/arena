import type { Vec2 } from '@legends/shared';
import type { Snapshot } from './snapshot';

/** Оценка серверного времени: сглаженная разница между серверным и локальным временем. */
export class ServerClock {
  private offset: number | null = null;
  observe(serverTime: number, localMs: number): void {
    const o = serverTime - localMs / 1000;
    this.offset = this.offset === null ? o : this.offset * 0.9 + o * 0.1;
  }
  /** Серверное время «сейчас» (локальное + смещение). */
  now(localMs: number): number { return localMs / 1000 + (this.offset ?? 0); }
}

interface Frame { t: number; pos: Map<number, Vec2> }

/** Интерполяция чужих юнитов: рисуем немного в прошлом (delay) между двумя полученными снимками. */
export class Interpolator {
  private buf: Frame[] = [];
  constructor(readonly delay = 0.12, private readonly maxFrames = 40, private readonly teleport = 12) {}

  push(snap: Snapshot): void {
    const last = this.buf[this.buf.length - 1];
    const pos = snap.full === 0 && last ? new Map(last.pos) : new Map<number, Vec2>(); // в дельте неизменившиеся юниты остаются на месте
    for (const id of snap.rm ?? []) pos.delete(id);
    for (const t of snap.units) pos.set(t[0], { x: t[3] / 10, y: t[4] / 10 });
    if (this.buf.length && snap.time <= this.buf[this.buf.length - 1]!.t) return; // старый/повторный снимок
    this.buf.push({ t: snap.time, pos });
    if (this.buf.length > this.maxFrames) this.buf.shift();
  }

  /** Позиция юнита на серверное время t. Без экстраполяции: после последнего кадра остаётся на нём. */
  sample(id: number, t: number): Vec2 | null {
    const b = this.buf;
    if (b.length === 0) return null;
    if (t >= b[b.length - 1]!.t) return b[b.length - 1]!.pos.get(id) ?? null;
    if (t <= b[0]!.t) return b[0]!.pos.get(id) ?? null;
    for (let i = b.length - 1; i > 0; i--) {
      const a = b[i - 1]!, c = b[i]!;
      if (t >= a.t && t <= c.t) {
        const pa = a.pos.get(id), pc = c.pos.get(id);
        if (!pc) return null;
        if (!pa) return pc;
        if (Math.hypot(pc.x - pa.x, pc.y - pa.y) > this.teleport) return t - a.t < c.t - t ? pa : pc; // телепорт/возрождение
        const k = (t - a.t) / (c.t - a.t);
        return { x: pa.x + (pc.x - pa.x) * k, y: pa.y + (pc.y - pa.y) * k };
      }
    }
    return null;
  }
}

/** Коррекция предсказанной позиции своего героя по серверной: большая ошибка — прыжок, малая — плавное подтягивание. */
export function reconcile(pred: Vec2, server: Vec2, snapDist = 6, blend = 0.15): Vec2 {
  const err = Math.hypot(server.x - pred.x, server.y - pred.y);
  if (err >= snapDist) return { x: server.x, y: server.y };
  return { x: pred.x + (server.x - pred.x) * blend, y: pred.y + (server.y - pred.y) * blend };
}
