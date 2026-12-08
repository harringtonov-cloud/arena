import { describe, it, expect } from 'vitest';
import { MatchSim, xpToNext, respawnDelay, DT, type HeroSlot, type Unit } from '@legends/game-core';
import { GAME_MAP, HEROES, ITEMS } from './index';

const defs = Object.fromEntries(HEROES.map((h) => [h.id, h]));
const ids = HEROES.map((h) => h.id);
const full = (): HeroSlot[] => ids.map((id, i) => ({ heroId: id, team: (i < 5 ? 0 : 1) as 0 | 1, owner: i === 0 ? 0 : null, name: `H${i}` }));
const duel = (a: string, b: string) => new MatchSim(GAME_MAP, defs, [
  { heroId: a, team: 0, owner: 0, name: 'A' }, { heroId: b, team: 1, owner: 1, name: 'B' },
]);
const run = (s: MatchSim, sec: number) => { for (let i = 0; i < sec / DT; i++) s.step(); };
const hero = (s: MatchSim, owner: number) => s.heroOf(owner)!;
const put = (u: Unit, x: number, y: number) => { u.pos = { x, y }; };

describe('создание матча', () => {
  it('10 героев, 18 башен, 2 ядра, 8 нейтралов; герои стоят на точках появления', () => {
    const s = new MatchSim(GAME_MAP, defs, full());
    expect(s.heroes()).toHaveLength(10);
    expect(s.units.filter((u) => u.kind === 'tower')).toHaveLength(18);
    expect(s.units.filter((u) => u.kind === 'core')).toHaveLength(2);
    expect(s.units.filter((u) => u.kind === 'neutral')).toHaveLength(8);
    const h = hero(s, 0);
    expect(h.pos).toEqual(GAME_MAP.spawns[0][0]);
    expect(h.hp).toBe(h.mhp);
  });
});

describe('уровни и умения', () => {
  it('опыт повышает уровень, даёт очко умений и увеличивает характеристики', () => {
    const s = duel('gron', 'orven'); const h = hero(s, 0);
    const mhp = h.mhp;
    s.addXp(h, xpToNext(1));
    expect(h.level).toBe(2); expect(h.skillPoints).toBe(2); expect(h.mhp).toBeGreaterThan(mhp);
  });
  it('максимальный уровень 15', () => {
    const s = duel('gron', 'orven'); const h = hero(s, 0);
    s.addXp(h, 1_000_000);
    expect(h.level).toBe(15);
  });
  it('ультимейт нельзя выучить до 4 уровня, обычное умение — можно', () => {
    const s = duel('gron', 'orven'); const h = hero(s, 0);
    expect(s.learn(h, 3)).toBe(false);
    expect(s.learn(h, 0)).toBe(true);
    expect(h.ranks[0]).toBe(1); expect(h.skillPoints).toBe(0);
    expect(s.learn(h, 1)).toBe(false); // нет очков
  });
  it('нельзя поднять умение выше ранга, допустимого уровнем', () => {
    const s = duel('gron', 'orven'); const h = hero(s, 0);
    s.learn(h, 0); h.skillPoints = 5;
    expect(s.learn(h, 0)).toBe(false); // ранг 2 доступен с 3 уровня
    h.level = 3;
    expect(s.learn(h, 0)).toBe(true);
  });
});

describe('урон', () => {
  it('броня 100 вдвое снижает физический урон, истинный урон не снижается', () => {
    const s = duel('gron', 'orven'); const a = hero(s, 0), b = hero(s, 1);
    b.armor = 100; b.hp = b.mhp = 1000;
    s.dealDamage(a, b, 100, 'physical');
    expect(b.hp).toBeCloseTo(950);
    s.dealDamage(a, b, 100, 'true');
    expect(b.hp).toBeCloseTo(850);
  });
  it('щит поглощает урон', () => {
    const s = duel('gron', 'orven'); const a = hero(s, 0), b = hero(s, 1);
    b.armor = 0; b.shield = 60; b.shieldUntil = 999; b.hp = b.mhp;
    s.dealDamage(a, b, 100, 'physical');
    expect(b.hp).toBeCloseTo(b.mhp - 40);
  });
});

describe('способности', () => {
  it('невыученное умение не применяется', () => {
    const s = duel('eldris', 'gron');
    expect(s.cast(hero(s, 0), 0, { target: { x: 30, y: 180 } })).toBe(false);
  });
  it('линейное умение бьёт врага на линии, тратит ману, уходит на перезарядку', () => {
    const s = duel('eldris', 'gron'); const a = hero(s, 0), b = hero(s, 1);
    s.learn(a, 0); put(a, 100, 100); put(b, 106, 100); b.mr = 0;
    const mana = a.mana, hp = b.hp;
    expect(s.cast(a, 0, { target: { x: 110, y: 100 } })).toBe(true);
    expect(b.hp).toBeLessThan(hp);
    expect(a.mana).toBeLessThan(mana);
    expect(s.cast(a, 0, { target: { x: 110, y: 100 } })).toBe(false); // перезарядка
    run(s, 8);
    expect(s.cooldownOf(a, 0)).toBe(0);
  });
  it('цель за пределами линии не получает урон', () => {
    const s = duel('eldris', 'gron'); const a = hero(s, 0), b = hero(s, 1);
    s.learn(a, 0); put(a, 100, 100); put(b, 106, 110);
    const hp = b.hp;
    s.cast(a, 0, { target: { x: 110, y: 100 } });
    expect(b.hp).toBe(hp);
  });
  it('оглушение останавливает движение', () => {
    const s = duel('gron', 'orven'); const a = hero(s, 0), b = hero(s, 1);
    s.learn(a, 0); put(a, 100, 100); put(b, 104, 100);
    expect(s.cast(a, 0, { target: { x: 110, y: 100 } })).toBe(true);
    expect(s.stunned(b)).toBe(true);
    s.applyCommand(1, { type: 'move', seq: 1, target: { x: 150, y: 100 } });
    const x = b.pos.x; run(s, 0.3);
    expect(b.pos.x).toBe(x);
    run(s, 1);
    s.applyCommand(1, { type: 'move', seq: 2, target: { x: 150, y: 100 } });
    run(s, 0.5);
    expect(b.pos.x).toBeGreaterThan(x);
  });
  it('рывок смещает героя вперёд', () => {
    const s = duel('kaira', 'gron'); const a = hero(s, 0);
    s.learn(a, 1); put(a, 100, 100);
    expect(s.cast(a, 1, { target: { x: 130, y: 100 } })).toBe(true);
    expect(a.pos.x).toBeGreaterThan(105);
  });
  it('лечение Мирелы лечит союзника рядом', () => {
    const s = new MatchSim(GAME_MAP, defs, [
      { heroId: 'mirela', team: 0, owner: 0, name: 'M' }, { heroId: 'gron', team: 0, owner: 1, name: 'G' }, { heroId: 'orven', team: 1, owner: 2, name: 'O' },
    ]);
    const m = hero(s, 0), g = hero(s, 1);
    s.learn(m, 1); put(m, 100, 100); put(g, 104, 100); g.hp = 100;
    expect(s.cast(m, 1, {})).toBe(true);
    expect(g.hp).toBeGreaterThan(200);
  });
  it('autoAim выбирает ближайшего врага', () => {
    const s = duel('orven', 'gron'); const a = hero(s, 0), b = hero(s, 1);
    put(a, 100, 100); put(b, 108, 100);
    expect(s.autoAim(a, 0).target).toEqual({ x: 108, y: 100 });
  });
});

describe('убийства, золото, возрождение', () => {
  it('убийство героя: 300 золота, счётчики, возрождение на базе с полным здоровьем', () => {
    const s = duel('orven', 'gron'); const a = hero(s, 0), b = hero(s, 1);
    put(b, 100, 100); s.dealDamage(a, b, 1e6, 'true');
    expect(b.alive).toBe(false); expect(a.gold).toBe(300); expect(a.kills).toBe(1); expect(b.deaths).toBe(1);
    run(s, respawnDelay(1) - 0.2); expect(b.alive).toBe(false);
    run(s, 0.5);
    expect(b.alive).toBe(true); expect(b.hp).toBe(b.mhp); expect(b.pos).toEqual(GAME_MAP.spawns[1][0]);
  });
  it('убийство миньона даёт золото и опыт', () => {
    const s = duel('orven', 'gron'); const a = hero(s, 0);
    s.step(); // первая волна
    const m = s.units.find((u) => u.kind === 'minion' && u.team === 1)!;
    put(a, m.pos.x, m.pos.y); s.dealDamage(a, m, 1e6, 'true');
    expect(a.gold).toBe(20); expect(a.xp).toBeGreaterThan(0);
  });
  it('нейтрал: получает агро, после смерти возрождается через 60 с', () => {
    const s = duel('orven', 'gron'); const a = hero(s, 0);
    const n = s.units.find((u) => u.kind === 'neutral')!;
    s.dealDamage(a, n, 10, 'true'); expect(n.aggroId).toBe(a.id);
    s.dealDamage(a, n, 1e6, 'true'); expect(n.alive).toBe(false);
    run(s, 61); expect(n.alive).toBe(true); expect(n.hp).toBe(n.mhp);
  });
});

describe('башни и ядро', () => {
  const tower = (s: MatchSim, team: number, lane: string, tier: number) => s.units.find((u) => u.kind === 'tower' && u.team === team && u.lane === lane && u.tier === tier)!;
  it('внутренняя башня неуязвима, пока не разрушена внешняя', () => {
    const s = duel('orven', 'gron');
    const t2 = tower(s, 1, 'mid', 2), t1 = tower(s, 1, 'mid', 1);
    expect(s.attackable(t1)).toBe(true); expect(s.attackable(t2)).toBe(false);
    const hp = t2.hp; s.dealDamage(hero(s, 0), t2, 500, 'true'); expect(t2.hp).toBe(hp);
    s.dealDamage(hero(s, 0), t1, 1e6, 'true');
    expect(s.attackable(t2)).toBe(true);
  });
  it('ядро уязвимо только после падения внутренней башни; разрушение ядра завершает матч', () => {
    const s = duel('orven', 'gron'); const a = hero(s, 0);
    const core = s.units.find((u) => u.kind === 'core' && u.team === 1)!;
    expect(s.attackable(core)).toBe(false);
    const t3 = tower(s, 1, 'mid', 3);
    s.dealDamage(a, tower(s, 1, 'mid', 1), 1e6, 'true'); s.dealDamage(a, tower(s, 1, 'mid', 2), 1e6, 'true'); s.dealDamage(a, t3, 1e6, 'true');
    expect(s.attackable(core)).toBe(true);
    s.dealDamage(a, core, 1e6, 'true');
    expect(s.winner).toBe(0);
    const before = s.tickCount; s.step(); expect(s.tickCount).toBe(before);
    expect(s.drainEvents().some((e) => e.t === 'end')).toBe(true);
  });
  it('башня стреляет по вражескому миньону в радиусе', () => {
    const s = duel('orven', 'gron');
    s.step();
    const t = tower(s, 1, 'mid', 1);
    const m = s.units.find((u) => u.kind === 'minion' && u.team === 0)!;
    put(m, t.pos.x - 5, t.pos.y); const hp = m.hp;
    run(s, 2);
    expect(m.hp).toBeLessThan(hp);
  });
});

describe('команды', () => {
  it('move ведёт героя, attack по союзнику отклоняется, stop останавливает', () => {
    const s = duel('orven', 'gron'); const a = hero(s, 0);
    const x0 = a.pos.x;
    expect(s.applyCommand(0, { type: 'move', seq: 1, target: { x: 60, y: 150 } })).toBe(true);
    run(s, 1); expect(a.pos.x).toBeGreaterThan(x0);
    expect(s.applyCommand(0, { type: 'attack', seq: 2, targetId: a.id })).toBe(false);
    s.applyCommand(0, { type: 'stop', seq: 3 });
    const p = { ...a.pos }; run(s, 0.5); expect(a.pos).toEqual(p);
  });
  it('автоатака: герой подходит к врагу и бьёт', () => {
    const s = duel('orven', 'gron'); const a = hero(s, 0), b = hero(s, 1);
    put(a, 100, 100); put(b, 112, 100); b.armor = 0;
    const hp = b.hp;
    expect(s.applyCommand(0, { type: 'attack', seq: 1, targetId: b.id })).toBe(true);
    run(s, 3);
    expect(b.hp).toBeLessThan(hp);
  });
  it('мёртвый герой не принимает команды', () => {
    const s = duel('orven', 'gron'); const a = hero(s, 0);
    s.dealDamage(null, a, 1e6, 'true');
    expect(s.applyCommand(0, { type: 'move', seq: 1, target: { x: 60, y: 150 } })).toBe(false);
  });
});

describe('полный матч 5 на 5 с ботами', { timeout: 60_000 }, () => {
  const play = () => { const s = new MatchSim(GAME_MAP, defs, full()); run(s, 300); return s; };
  it('стабилен 5 минут: нет NaN, все внутри карты, здоровье в пределах', () => {
    const s = play();
    for (const u of s.units) {
      expect(Number.isFinite(u.pos.x) && Number.isFinite(u.pos.y)).toBe(true);
      expect(u.pos.x).toBeGreaterThanOrEqual(-1); expect(u.pos.x).toBeLessThanOrEqual(201);
      expect(u.hp).toBeLessThanOrEqual(u.mhp + 1e-6);
      if (u.alive) expect(u.hp).toBeGreaterThan(0);
    }
  });
  it('матч живой: бои происходят, опыт и золото начисляются', () => {
    const s = play();
    const ev = s.drainEvents();
    expect(ev.some((e) => e.t === 'kill' && e.victimKind === 'minion')).toBe(true);
    expect(Math.max(...s.heroes().map((h) => h.level))).toBeGreaterThan(1);
    expect(s.heroes().reduce((a, h) => a + h.gold, 0)).toBeGreaterThan(0);
  });
  it('детерминирован: два прогона дают одинаковое состояние', () => {
    const snap = (s: MatchSim) => JSON.stringify(s.units.map((u) => [u.id, Math.round(u.pos.x * 1e3), Math.round(u.pos.y * 1e3), Math.round(u.hp), u.level, u.gold]));
    expect(snap(play())).toBe(snap(play()));
  });
});

describe('предметы (Фаза 8)', () => {
  const mk = () => {
    const sim = new MatchSim(GAME_MAP, defs, [{ heroId: Object.keys(defs)[0]!, team: 0, owner: 0, name: 'T' }], ITEMS);
    return { sim, h: sim.heroOf(0)! };
  };
  it('покупка у базы списывает золото и усиливает героя', () => {
    const { sim, h } = mk(); const atk = h.attack; h.gold = 500;
    expect(sim.applyCommand(0, { type: 'buy', seq: 1, itemId: 'iron_blade' })).toBe(true);
    expect(h.gold).toBe(150); expect(h.attack).toBeCloseTo(atk + 18);
  });
  it('нельзя без золота, неизвестный предмет и вдали от базы', () => {
    const { sim, h } = mk();
    expect(sim.buy(h, 'iron_blade')).toBe(false);
    h.gold = 5000; expect(sim.buy(h, 'нет_такого')).toBe(false);
    h.pos = { x: 100, y: 100 }; expect(sim.buy(h, 'iron_blade')).toBe(false);
  });
  it('составной предмет засчитывает части, продажа возвращает 70%', () => {
    const { sim, h } = mk(); h.gold = 2000;
    sim.buy(h, 'iron_blade');
    expect(sim.buyPrice(h, 'blood_fang')).toBe(550);
    expect(sim.buy(h, 'blood_fang')).toBe(true);
    expect(h.items).toEqual(['blood_fang']); expect(h.mods.lifesteal).toBeCloseTo(0.1);
    const g = h.gold; sim.sell(h, 0); expect(h.gold).toBe(g + 630); expect(h.items).toEqual([]);
  });
  it('инвентарь ограничен шестью', () => {
    const { sim, h } = mk(); h.gold = 99999;
    for (const id of ['iron_blade', 'swift_boots', 'heart_stone', 'blue_vial', 'scale_vest', 'wind_cloak']) expect(sim.buy(h, id)).toBe(true);
    expect(sim.buy(h, 'moss_ring')).toBe(false);
  });
});
