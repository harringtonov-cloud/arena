import { describe, it, expect } from 'vitest';
import { polylineLength, pointAtDistance, distToPolyline } from './geometry';
import { pushOut, stepMovement, type MoveWorld } from './movement';
import { MinionSim } from './minions';

const path = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];

describe('geometry', () => {
  it('длина и точка на ломаной', () => {
    expect(polylineLength(path)).toBe(20);
    expect(pointAtDistance(path, 5)).toEqual({ x: 5, y: 0 });
    expect(pointAtDistance(path, 15)).toEqual({ x: 10, y: 5 });
    expect(pointAtDistance(path, 999)).toEqual({ x: 10, y: 10 });
  });
  it('расстояние до ломаной', () => {
    expect(distToPolyline({ x: 5, y: 3 }, path)).toBe(3);
  });
});

describe('movement', () => {
  const world: MoveWorld = { width: 100, height: 100, obstacles: [{ x: 50, y: 50, r: 5 }] };
  it('pushOut выталкивает из препятствия', () => {
    const p = pushOut({ x: 51, y: 50 }, 1, world.obstacles);
    expect(Math.hypot(p.x - 50, p.y - 50)).toBeGreaterThanOrEqual(6 - 1e-9);
  });
  it('герой не заходит в препятствие и не выходит за карту', () => {
    let pos = { x: 20, y: 50 };
    for (let i = 0; i < 600; i++) {
      pos = stepMovement(pos, { target: { x: 90, y: 50 } }, 8, 1 / 30, 0.6, world);
      expect(Math.hypot(pos.x - 50, pos.y - 50)).toBeGreaterThanOrEqual(5.6 - 1e-6);
      expect(pos.x).toBeGreaterThanOrEqual(0.6); expect(pos.x).toBeLessThanOrEqual(99.4);
    }
  });
  it('направление двигает с заданной скоростью, аналог масштабирует скорость', () => {
    const full = stepMovement({ x: 10, y: 10 }, { dir: { x: 1, y: 0 } }, 6, 1, 0.5, world);
    const half = stepMovement({ x: 10, y: 10 }, { dir: { x: 0.5, y: 0 } }, 6, 1, 0.5, world);
    expect(full.x).toBeCloseTo(16); expect(half.x).toBeCloseTo(13);
  });
  it('без намерения стоит на месте', () => {
    expect(stepMovement({ x: 10, y: 10 }, {}, 6, 1, 0.5, world)).toEqual({ x: 10, y: 10 });
  });
});

describe('MinionSim', () => {
  const lanes = { top: path, mid: path, bottom: path };
  it('первая волна: по 3 миньона на линию от каждой команды', () => {
    const s = new MinionSim(lanes);
    s.step(1 / 30);
    expect(s.all).toHaveLength(18);
  });
  it('команда 1 идёт по линии в обратную сторону', () => {
    const s = new MinionSim(lanes, { speed: 1, waveEvery: 1000, count: 1, spacing: 1 });
    s.step(0.001);
    for (let i = 0; i < 5 * 30; i++) s.step(1 / 30);
    const a = s.all.find((m) => m.team === 0 && m.lane === 'mid')!;
    const b = s.all.find((m) => m.team === 1 && m.lane === 'mid')!;
    expect(a.pos.y).toBe(0); expect(a.pos.x).toBeGreaterThan(4);
    expect(b.pos.y).toBeGreaterThan(4); expect(b.pos.x).toBe(10);
  });
  it('миньоны исчезают, дойдя до конца пути', () => {
    const s = new MinionSim(lanes, { speed: 100, waveEvery: 1000, count: 1, spacing: 1 });
    s.step(0.001); s.step(1); s.step(1);
    expect(s.all).toHaveLength(0);
  });
});
