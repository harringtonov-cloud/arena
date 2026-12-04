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
  it('все характеристики и рост положительны', () => {
    for (const h of HEROES) {
      for (const v of Object.values(h.stats)) expect(v).toBeGreaterThan(0);
      for (const v of Object.values(h.growth)) expect(v).toBeGreaterThan(0);
    }
  });
  it('heroById находит героя', () => {
    expect(heroById('gron')?.role).toBe('tank');
    expect(heroById('nope')).toBeUndefined();
  });
  it('у каждого героя пассивка, 3 способности и ультимейт с корректными таблицами рангов', () => {
    for (const h of HEROES) {
      expect(h.passive.name.length).toBeGreaterThan(0);
      expect(h.abilities).toHaveLength(4);
      h.abilities.forEach((a, i) => {
        const ranks = i === 3 ? 3 : 4;
        expect(a.manaCost.length).toBeGreaterThanOrEqual(ranks);
        expect(a.cooldown.length).toBeGreaterThanOrEqual(ranks);
        expect(a.effects.length).toBeGreaterThan(0);
        expect(a.cooldown.every((c) => c > 0)).toBe(true);
        for (const e of a.effects) if (e.type === 'damage' || e.type === 'heal' || e.type === 'shield') expect((e.amount?.length ?? 0) >= ranks).toBe(true);
        if (a.shape === 'unit' || a.shape === 'point' || a.shape === 'line') expect(a.range).toBeGreaterThan(0);
      });
      expect(h.abilities[3].cooldown[0]).toBeGreaterThanOrEqual(40);
    }
  });
  it('id способностей уникальны', () => {
    const ids = HEROES.flatMap((h) => h.abilities.map((a) => a.id));
    expect(new Set(ids).size).toBe(40);
  });
});
