import { describe, it, expect } from 'vitest';
import { MatchSim, DT } from '@legends/game-core';
import { GAME_MAP, HEROES } from '@legends/game-data';
import { DeltaState, KEYFRAME_EVERY, encodeSnapshot, applySnapshot, Interpolator, ServerClock, reconcile, type Snapshot } from './index';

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

describe('дельта-снимки (Фаза 11)', () => {
  const wire = (x: Snapshot) => JSON.parse(JSON.stringify(x)) as Snapshot;
  const same = (a: MatchSim, b: MatchSim) => {
    for (const u of a.units) {
      const m = b.get(u.id); expect(m, `юнит ${u.id}`).toBeDefined();
      expect(m!.hp).toBe(Math.round(u.hp)); expect(m!.alive).toBe(u.alive);
      if (u.kind === 'hero') { expect(m!.level).toBe(u.level); expect(m!.gold).toBe(Math.round(u.gold)); expect(m!.items).toEqual(u.items); }
    }
    expect(b.units.filter((u) => u.kind === 'minion').length).toBe(a.units.filter((u) => u.kind === 'minion').length);
  };
  it('зеркало по дельтам совпадает с сервером на протяжении всего матча (включая гибель миньонов)', () => {
    const server = mk(), mirror = mk(), d = new DeltaState();
    for (let step = 0; step < 15 * 120; step++) {
      for (let k = 0; k < 2; k++) server.step();
      applySnapshot(mirror, wire(encodeSnapshot(server, 0, server.drainEvents(), d)));
      if (step % 7 === 0 || step > 15 * 120 - 3) same(server, mirror);
    }
  });
  it('первый снимок полный, потом дельты, ключевой кадр раз в KEYFRAME_EVERY', () => {
    const server = mk(), d = new DeltaState(); run(server, 5);
    const fulls: number[] = [];
    for (let i = 0; i < KEYFRAME_EVERY * 2 + 1; i++) { server.step(); server.step(); fulls.push(encodeSnapshot(server, 0, [], d).full!); }
    expect(fulls[0]).toBe(1); expect(fulls[1]).toBe(0); expect(fulls[KEYFRAME_EVERY]).toBe(1); expect(fulls.filter((f) => f === 1)).toHaveLength(3);
    d.reset(); expect(encodeSnapshot(server, 0, [], d).full).toBe(1); // после переподключения
  });
  it('дельта заметно меньше полного снимка (трафик, измерено в JSON)', () => {
    const server = mk(), d = new DeltaState(); run(server, 60);
    let full = 0, delta = 0;
    for (let i = 0; i < 15 * 60; i++) { server.step(); server.step(); full += JSON.stringify(encodeSnapshot(server, 0, [])).length; delta += JSON.stringify(encodeSnapshot(server, 0, [], d)).length; }
    const ratio = delta / full;
    console.log(`[трафик] полный: ${(full / 900).toFixed(0)} Б/снимок, дельта: ${(delta / 900).toFixed(0)} Б/снимок, экономия ${((1 - ratio) * 100).toFixed(0)}%`);
    expect(ratio).toBeLessThan(0.85);
  });
  it('интерполятор в дельте держит неподвижных юнитов на месте', () => {
    const i = new Interpolator();
    i.push({ tick: 0, time: 1, ack: 0, winner: -1, full: 1, units: [[5, 0, 0, 100, 0, 1, 1, 1, -1], [6, 2, 0, 50, 0, 1, 1, 1, -1]], heroes: [], events: [] });
    i.push({ tick: 1, time: 2, ack: 0, winner: -1, full: 0, units: [[5, 0, 0, 200, 0, 1, 1, 1, -1]], heroes: [], events: [] });
    expect(i.sample(6, 1.5)).toEqual({ x: 5, y: 0 }); expect(i.sample(5, 1.5)).toEqual({ x: 15, y: 0 });
    i.push({ tick: 2, time: 3, ack: 0, winner: -1, full: 0, units: [], rm: [6], heroes: [], events: [] });
    expect(i.sample(6, 3)).toBeNull();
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
