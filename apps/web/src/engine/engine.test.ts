import { describe, it, expect } from 'vitest';
import { mapToWorld, worldToMap, clampToMap } from './coords';
import { QualityController, pickInitialQuality, QUALITY_PRESETS } from './quality';

describe('coords', () => {
  it('центр карты — начало мира, преобразование обратимо', () => {
    expect(mapToWorld({ x: 100, y: 100 })).toEqual({ x: 0, z: 0 });
    const w = mapToWorld({ x: 30, y: 170 });
    expect(worldToMap(w.x, w.z)).toEqual({ x: 30, y: 170 });
  });
  it('clampToMap ограничивает точку картой', () => {
    expect(clampToMap({ x: -5, y: 500 })).toEqual({ x: 0, y: 200 });
  });
});

describe('QualityController', () => {
  it('понижает уровень при низком FPS', () => {
    const q = new QualityController('high', 40, 10, 0);
    let res: string | null = null;
    for (let i = 0; i < 10; i++) res = q.sample(50) ?? res; // 20 FPS
    expect(res).toBe('medium');
  });
  it('не меняет уровень при хорошем FPS', () => {
    const q = new QualityController('high', 40, 10, 0);
    for (let i = 0; i < 50; i++) expect(q.sample(16)).toBeNull();
    expect(q.level).toBe('high');
  });
  it('не опускается ниже low и игнорирует мусорные значения', () => {
    const q = new QualityController('low', 40, 5, 0);
    for (let i = 0; i < 20; i++) expect(q.sample(100)).toBeNull();
    expect(q.sample(NaN)).toBeNull();
  });
  it('после понижения действует пауза', () => {
    const q = new QualityController('high', 40, 5, 20);
    for (let i = 0; i < 5; i++) q.sample(100);
    expect(q.level).toBe('medium');
    for (let i = 0; i < 20; i++) expect(q.sample(100)).toBeNull();
  });
});

describe('quality presets', () => {
  it('слабые телефоны стартуют с low, мощные ПК с high', () => {
    expect(pickInitialQuality({ mobile: true, cores: 4 })).toBe('low');
    expect(pickInitialQuality({ mobile: false, cores: 12 })).toBe('high');
  });
  it('лимиты растут вместе с уровнем', () => {
    expect(QUALITY_PRESETS.low.particleLimit).toBeLessThan(QUALITY_PRESETS.medium.particleLimit);
    expect(QUALITY_PRESETS.medium.particleLimit).toBeLessThan(QUALITY_PRESETS.high.particleLimit);
  });
});

import { screenToMapDir } from './coords';
import { joystickVector, keysToVector } from '../input';

describe('screenToMapDir', () => {
  it('вверх по экрану — к базе врага (x уменьшается, y растёт по диагонали)', () => {
    const d = screenToMapDir(0, 1);
    expect(d.x).toBeCloseTo(-Math.SQRT1_2); expect(d.y).toBeCloseTo(Math.SQRT1_2);
  });
  it('вправо по экрану', () => {
    const d = screenToMapDir(1, 0);
    expect(d.x).toBeCloseTo(Math.SQRT1_2); expect(d.y).toBeCloseTo(Math.SQRT1_2);
  });
  it('длина вектора сохраняется', () => {
    const d = screenToMapDir(0.6, 0.8);
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
  });
});

describe('input', () => {
  it('джойстик: мёртвая зона и ограничение длины', () => {
    expect(joystickVector(2, 2, 60)).toEqual({ x: 0, y: 0 });
    const v = joystickVector(0, -500, 60);
    expect(v.x).toBeCloseTo(0); expect(v.y).toBeCloseTo(1);
  });
  it('джойстик: палец вверх по экрану = y вверх', () => {
    expect(joystickVector(0, -30, 60).y).toBeGreaterThan(0);
    expect(joystickVector(30, 0, 60).x).toBeGreaterThan(0);
  });
  it('клавиши: диагональ нормализована, противоположные клавиши гасят друг друга, русская раскладка', () => {
    const d = keysToVector(new Set(['w', 'd']));
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
    expect(keysToVector(new Set(['a', 'd']))).toEqual({ x: 0, y: 0 });
    expect(keysToVector(new Set(['ц']))).toEqual({ x: 0, y: 1 });
  });
});
