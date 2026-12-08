import type { Vec2 } from './types';
import { MAP_SIZE } from './constants';

/** Команды, которые клиент вправе отправлять серверу. Итог (позиция, урон, золото) считает только сервер. */
export type ClientCommand =
  | { type: 'move'; seq: number; target: Vec2 }
  | { type: 'stop'; seq: number }
  | { type: 'moveDir'; seq: number; x: number; y: number } // направление на карте, длина 0..1
  | { type: 'learn'; seq: number; slot: 0 | 1 | 2 | 3 }
  | { type: 'attack'; seq: number; targetId: number }
  | { type: 'cast'; seq: number; slot: 0 | 1 | 2 | 3; target?: Vec2; targetId?: number }
  | { type: 'buy'; seq: number; itemId: string }
  | { type: 'sell'; seq: number; slot: number };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown, min: number, max: number): v is number => isNum(v) && Number.isInteger(v) && v >= min && v <= max;

function parseVec(v: unknown): Vec2 | null {
  if (typeof v !== 'object' || v === null) return null;
  const { x, y } = v as Record<string, unknown>;
  if (!isNum(x) || !isNum(y)) return null;
  if (x < 0 || y < 0 || x > MAP_SIZE.width || y > MAP_SIZE.height) return null;
  return { x, y };
}

/** Проверяет произвольные данные из сети. Возвращает команду или null, если данные недопустимы. */
export function parseClientCommand(raw: unknown): ClientCommand | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  if (!isInt(m.seq, 0, 2_147_483_647)) return null;
  const seq = m.seq;
  switch (m.type) {
    case 'move': {
      const target = parseVec(m.target);
      return target ? { type: 'move', seq, target } : null;
    }
    case 'stop':
      return { type: 'stop', seq };
    case 'moveDir': {
      if (!isNum(m.x) || !isNum(m.y) || Math.abs(m.x) > 1 || Math.abs(m.y) > 1) return null;
      const len = Math.hypot(m.x, m.y);
      const k = len > 1 ? 1 / len : 1;
      return { type: 'moveDir', seq, x: m.x * k, y: m.y * k };
    }
    case 'learn':
      return isInt(m.slot, 0, 3) ? { type: 'learn', seq, slot: m.slot as 0 | 1 | 2 | 3 } : null;
    case 'attack':
      return isInt(m.targetId, 0, 1_000_000) ? { type: 'attack', seq, targetId: m.targetId } : null;
    case 'buy':
      return typeof m.itemId === 'string' && /^[a-z0-9_]{1,24}$/.test(m.itemId) ? { type: 'buy', seq, itemId: m.itemId } : null;
    case 'sell':
      return isInt(m.slot, 0, 5) ? { type: 'sell', seq, slot: m.slot } : null;
    case 'cast': {
      if (!isInt(m.slot, 0, 3)) return null;
      const slot = m.slot as 0 | 1 | 2 | 3;
      const cmd: ClientCommand = { type: 'cast', seq, slot };
      if (m.target !== undefined) {
        const t = parseVec(m.target);
        if (!t) return null;
        cmd.target = t;
      }
      if (m.targetId !== undefined) {
        if (!isInt(m.targetId, 0, 1_000_000)) return null;
        cmd.targetId = m.targetId;
      }
      return cmd;
    }
    default:
      return null;
  }
}
