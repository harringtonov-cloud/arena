import { describe, it, expect } from 'vitest';
import { MatchSim, DT } from '@legends/game-core';
import { GAME_MAP, HEROES } from '@legends/game-data';
import { encodeSnapshot, applySnapshot, Interpolator, ServerClock, reconcile, type Snapshot } from './index';

const defs = Object.fromEntries(HEROES.map((h) => [h.id, h]));
const slots = HEROES.map((h, i) => ({ heroId: h.id, team: (i < 5 ? 0 : 1) as 0 | 1, owner: i === 0 ? 1 : null, name: h.name }));
const mk = () => new MatchSim(GAME_MAP, defs, slots);
const run = (s: MatchSim, sec: number) => { for (let i = 0; i < sec / DT; i++) s.step(); };

describe('снимки', () => {
  it('сервер -> зеркало: здоровье, уровни, миньоны и герои совпадают', () => {
    const server = mk(); run(server, 60);
    const mirror = mk();
    const snap = encodeSnapshot(server, 7, server.drainEvents());
    applySnapshot(mirror, JSON.parse(JSON.stringify(snap)) as Snapshot); // через JSON, как по сети
    expect(snap.ack).toBe(7);
    expect(mirror.units.filter((u) => u.kind === 'minion').length).toBe(server.units.filter((u) => u.kind === 'minion').length);
    for (const u of server.units) {
      const m = mirror.get(u.id)!;
      expect(m).toBeDefined();
      expect(m.hp).toBe(Math.round(u.hp)); expect(m.alive).toBe(u.alive);
      if (u.kind === 'hero') { expect(m.level).toBe(u.level); expect(m.gold).toBe(Math.round(u.gold)); expect(m.owner ?? null).toBe(u.owner ?? null); }
    }
  });
  it('миньоны, пропавшие с сервера, удаляются из зеркала', () => {
    const server = mk(); run(server, 5);
    const mirror = mk();
    applySnapshot(mirror, encodeSnapshot(server, 0, []));
    const n = mirror.units.filter((u) => u.kind === 'minion').length;
    expect(n).toBeGreaterThan(0);
    const snap = encodeSnapshot(server, 0, []);
    snap.units = snap.units.filter((t) => t[1] !== 1);
    applySnapshot(mirror, snap);
    expect(mirror.units.filter((u) => u.kind === 'minion')).toHaveLength(0);
  });
  it('урон по миньонам не попадает в события, по героям — попадает', () => {
    const server = mk();
    const snap = encodeSnapshot(server, 0, [
      { t: 'damage', id: 1, x: 0, y: 0, amount: 5, dtype: 'physical', kind: 'minion' },
      { t: 'damage', id: 2, x: 0, y: 0, amount: 5, dtype: 'physical', kind: 'hero' },
    ]);
    expect(snap.events).toHaveLength(1);
  });
  it('снимок компактен: меньше 6 КБ в JSON на полный матч', () => {
    const server = mk(); run(server, 90);
    const bytes = JSON.stringify(encodeSnapshot(server, 0, [])).length;
    expect(bytes).toBeLessThan(6000);
  });
});

describe('интерполяция', () => {
  const snap = (time: number, x: number): Snapshot => ({ tick: 0, time, ack: 0, winner: -1, units: [[5, 0, 0, x * 10, 0, 1, 1, 1, -1]], heroes: [], events: [] });
  it('середина между двумя снимками', () => {
    const i = new Interpolator(); i.push(snap(1, 10)); i.push(snap(2, 20));
    expect(i.sample(5, 1.5)).toEqual({ x: 15, y: 0 });
  });
  it('без экстраполяции за пределами буфера', () => {
    const i = new Interpolator(); i.push(snap(1, 10)); i.push(snap(2, 20));
    expect(i.sample(5, 9)).toEqual({ x: 20, y: 0 }); expect(i.sample(5, 0)).toEqual({ x: 10, y: 0 });
  });
  it('телепорт (возрождение) не растягивается интерполяцией', () => {
    const i = new Interpolator(); i.push(snap(1, 10)); i.push(snap(2, 100));
    const p = i.sample(5, 1.4)!; expect(p.x).toBe(10);
  });
  it('старые и повторные снимки игнорируются, неизвестный id — null', () => {
    const i = new Interpolator(); i.push(snap(2, 20)); i.push(snap(1, 99));
    expect(i.sample(5, 1)).toEqual({ x: 20, y: 0 }); expect(i.sample(77, 2)).toBeNull();
  });
  it('ServerClock: время течёт вместе с локальным', () => {
    const c = new ServerClock(); c.observe(100, 5000);
    expect(c.now(6000)).toBeCloseTo(101);
  });
});

describe('reconcile', () => {
  it('малая ошибка — плавно, большая — прыжок', () => {
    const near = reconcile({ x: 0, y: 0 }, { x: 1, y: 0 });
    expect(near.x).toBeGreaterThan(0); expect(near.x).toBeLessThan(1);
    expect(reconcile({ x: 0, y: 0 }, { x: 50, y: 0 })).toEqual({ x: 50, y: 0 });
  });
});
