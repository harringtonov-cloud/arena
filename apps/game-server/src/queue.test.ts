import { describe, it, expect } from 'vitest';
import { tryFormMatch, queueStatus, type QueueEntry } from './queue';

const HEROES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
const cfg = { queueWaitMs: 1000, minPlayers: 1, matchSize: 10, heroIds: HEROES };
const entry = (i: number, hero = HEROES[i % 10]!, since = i): QueueEntry => ({ id: `p${i}`, name: `P${i}`, heroId: hero, since });

describe('подбор матча', () => {
  it('пока не прошло время и игроков мало — матч не собирается', () => {
    expect(tryFormMatch([entry(0, 'a', 0)], 500, cfg)).toBeNull();
    expect(tryFormMatch([], 99999, cfg)).toBeNull();
  });
  it('по истечении ожидания собирается матч, остальные места — боты', () => {
    const m = tryFormMatch([entry(0, 'a', 0), entry(1, 'b', 10)], 1000, cfg)!;
    expect(m.players).toHaveLength(2);
    expect(m.players.map((p) => p.team)).toEqual([0, 1]);
  });
  it('minPlayers не даёт собрать матч раньше', () => {
    expect(tryFormMatch([entry(0, 'a', 0)], 5000, { ...cfg, minPlayers: 2 })).toBeNull();
  });
  it('10 игроков — матч сразу, 5 на 5', () => {
    const m = tryFormMatch(Array.from({ length: 10 }, (_, i) => entry(i)), 0, cfg)!;
    expect(m.players.filter((p) => p.team === 0)).toHaveLength(5);
    expect(m.players.filter((p) => p.team === 1)).toHaveLength(5);
  });
  it('больше 10 в очереди: берутся самые ранние, остальные ждут', () => {
    const m = tryFormMatch(Array.from({ length: 13 }, (_, i) => entry(i)), 0, cfg)!;
    expect(m.players.map((p) => p.id).sort()).toEqual(Array.from({ length: 10 }, (_, i) => `p${i}`).sort());
  });
  it('повтор героя в одной команде заменяется, в разных командах разрешён', () => {
    const m = tryFormMatch([entry(0, 'a', 0), entry(1, 'a', 1), entry(2, 'a', 2), entry(3, 'a', 3)], 0, { ...cfg, queueWaitMs: 0 })!;
    for (const t of [0, 1]) {
      const heroes = m.players.filter((p) => p.team === t).map((p) => p.heroId);
      expect(new Set(heroes).size).toBe(heroes.length);
    }
    expect(m.players[0]!.heroId).toBe('a'); expect(m.players[1]!.heroId).toBe('a');
  });
  it('неизвестный герой заменяется допустимым', () => {
    const m = tryFormMatch([entry(0, 'нет-такого', 0)], 5000, cfg)!;
    expect(HEROES).toContain(m.players[0]!.heroId);
  });
  it('статус очереди: сколько в очереди и сколько ждать', () => {
    expect(queueStatus([entry(0, 'a', 0), entry(1, 'b', 300)], 400, cfg)).toEqual({ queued: 2, waitLeftMs: 600 });
    expect(queueStatus([], 0, cfg).queued).toBe(0);
  });
});
