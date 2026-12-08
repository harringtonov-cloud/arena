import { describe, it, expect } from 'vitest';
import { MatchSim, DT, type HeroSlot } from '@legends/game-core';
import { GAME_MAP, HEROES, ITEMS } from './index';

const defs = Object.fromEntries(HEROES.map((h) => [h.id, h]));
const slots: HeroSlot[] = HEROES.map((h, i) => ({ heroId: h.id, team: (i < 5 ? 0 : 1) as 0 | 1, owner: null, name: h.name }));

describe('производительность симуляции (бюджет тика 33 мс при 30 Гц)', { timeout: 120_000 }, () => {
  it('матч 10 ботов: средний и наихудший тик укладываются в бюджет с запасом', () => {
    const sim = new MatchSim(GAME_MAP, defs, slots, ITEMS);
    const times: number[] = [];
    for (let i = 0; i < (8 * 60) / DT; i++) { const t0 = performance.now(); sim.step(); times.push(performance.now() - t0); }
    times.sort((a, b) => a - b);
    const avg = times.reduce((a, b) => a + b, 0) / times.length, p99 = times[Math.floor(times.length * 0.99)]!, max = times[times.length - 1]!;
    console.log(`[тик] 8 минут матча: среднее ${avg.toFixed(3)} мс, p99 ${p99.toFixed(3)} мс, максимум ${max.toFixed(2)} мс (юнитов в конце: ${sim.units.length})`);
    expect(avg).toBeLessThan(5); // запас в 6+ раз от бюджета: одна комната занимает малую часть ядра
    expect(p99).toBeLessThan(15);
  });
});
