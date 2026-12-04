import { describe, it, expect } from 'vitest';
import { HERO_ROLES } from '@legends/shared';
import { HEROES, heroById } from './index';

describe('HEROES', () => {
  it('ровно 10 героев с уникальными id и именами', () => {
    expect(HEROES).toHaveLength(10);
    expect(new Set(HEROES.map((h) => h.id)).size).toBe(10);
    expect(new Set(HEROES.map((h) => h.name)).size).toBe(10);
  });
  it('покрыты все 6 ролей', () => {
    for (const r of HERO_ROLES) expect(HEROES.some((h) => h.role === r)).toBe(true);
  });
  it('все характеристики положительны', () => {
    for (const h of HEROES) for (const v of Object.values(h.stats)) expect(v).toBeGreaterThan(0);
  });
  it('heroById находит героя', () => {
    expect(heroById('gron')?.role).toBe('tank');
    expect(heroById('nope')).toBeUndefined();
  });
});
