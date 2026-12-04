import { describe, it, expect } from 'vitest';
import { moveTowards, distance, createRng, FixedStepLoop, RateLimiter } from './index';

describe('vec', () => {
  it('moveTowards не перелетает цель', () => {
    expect(moveTowards({ x: 0, y: 0 }, { x: 3, y: 4 }, 10)).toEqual({ x: 3, y: 4 });
  });
  it('moveTowards двигает на заданный шаг', () => {
    const p = moveTowards({ x: 0, y: 0 }, { x: 10, y: 0 }, 2);
    expect(distance(p, { x: 2, y: 0 })).toBeLessThan(1e-9);
  });
});

describe('rng', () => {
  it('одинаковое зерно — одинаковая последовательность', () => {
    const a = createRng(42), b = createRng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
  it('значения в диапазоне [0, 1)', () => {
    const r = createRng(7);
    for (let i = 0; i < 1000; i++) { const v = r(); expect(v >= 0 && v < 1).toBe(true); }
  });
});

describe('FixedStepLoop', () => {
  it('ровно 30 шагов за секунду при любой частоте вызовов', () => {
    for (const dt of [5, 16, 33, 100]) {
      let steps = 0;
      const loop = new FixedStepLoop(30, () => steps++, 100);
      loop.update(0);
      for (let t = dt; t <= 1000; t += dt) loop.update(t);
      expect(Math.abs(steps - 30)).toBeLessThanOrEqual(1);
    }
  });
  it('ограничивает число шагов после долгой паузы', () => {
    let steps = 0;
    const loop = new FixedStepLoop(30, () => steps++, 5);
    loop.update(0);
    loop.update(60_000);
    expect(steps).toBe(5);
  });
});

describe('RateLimiter', () => {
  it('пропускает всплеск и блокирует превышение', () => {
    const rl = new RateLimiter(10, 10, 0);
    let ok = 0;
    for (let i = 0; i < 20; i++) if (rl.allow(0)) ok++;
    expect(ok).toBe(10);
  });
  it('восстанавливает лимит со временем', () => {
    const rl = new RateLimiter(10, 10, 0);
    for (let i = 0; i < 10; i++) rl.allow(0);
    expect(rl.allow(0)).toBe(false);
    expect(rl.allow(200)).toBe(true);
  });
});
