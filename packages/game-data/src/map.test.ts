import { describe, it, expect } from 'vitest';
import { distToPolyline } from '@legends/game-core';
import { GAME_MAP as M } from './index';

const inMap = (p: { x: number; y: number }) => p.x >= 0 && p.y >= 0 && p.x <= M.size.width && p.y <= M.size.height;

describe('GAME_MAP', () => {
  it('3 линии, по 3 башни на линию у каждой команды', () => {
    expect(M.lanes.map((l) => l.id)).toEqual(['top', 'mid', 'bottom']);
    expect(M.towers).toHaveLength(18);
    for (const team of [0, 1]) for (const lane of ['top', 'mid', 'bottom'])
      expect(M.towers.filter((t) => t.team === team && t.lane === lane).map((t) => t.tier).sort()).toEqual([1, 2, 3]);
  });
  it('башни стоят на своих линиях и внутри карты', () => {
    for (const t of M.towers) {
      expect(inMap(t.pos)).toBe(true);
      const lane = M.lanes.find((l) => l.id === t.lane)!;
      expect(distToPolyline(t.pos, lane.path)).toBeLessThan(0.01);
    }
  });
  it('карта симметрична (поворот на 180°)', () => {
    for (const t of M.towers.filter((x) => x.team === 0)) {
      // при повороте на 180° верхняя линия переходит в нижнюю (и наоборот), средняя — в себя
      const lane = t.lane === 'top' ? 'bottom' : t.lane === 'bottom' ? 'top' : 'mid';
      const twin = M.towers.find((x) => x.team === 1 && x.lane === lane && x.tier === t.tier)!;
      expect(twin.pos.x).toBeCloseTo(200 - t.pos.x, 6);
      expect(twin.pos.y).toBeCloseTo(200 - t.pos.y, 6);
    }
    expect(M.cores[1]).toEqual({ x: 200 - M.cores[0].x, y: 200 - M.cores[0].y });
  });
  it('5 точек появления на команду, все внутри карты и вне препятствий', () => {
    for (const team of [0, 1] as const) {
      expect(M.spawns[team]).toHaveLength(5);
      for (const s of M.spawns[team]) {
        expect(inMap(s)).toBe(true);
        for (const o of M.obstacles) expect(Math.hypot(s.x - o.x, s.y - o.y)).toBeGreaterThan(o.r + 0.6);
      }
    }
  });
  it('джунгли: не меньше 8 лагерей нейтралов, деревья не перекрывают линии', () => {
    expect(M.camps.length).toBeGreaterThanOrEqual(8);
    expect(M.trees.length).toBe(60);
    for (const tr of M.trees) for (const l of M.lanes) expect(distToPolyline(tr, l.path)).toBeGreaterThan(M.laneWidth / 2);
  });
  it('карта детерминирована', () => {
    expect(M.trees[0]).toEqual(M.trees[0]);
    expect(M.obstacles.length).toBe(18 + 2 + 60);
  });
});
