import type { GameEvent, MatchSim, Unit, UnitKind } from '@legends/game-core';
import type { LaneId, TeamId } from '@legends/shared';

const KIND: UnitKind[] = ['hero', 'minion', 'tower', 'core', 'neutral'];
const LANE: LaneId[] = ['top', 'mid', 'bottom'];

/** [id, вид, команда, x*10, y*10, здоровье, макс.здоровье, жив, линия] — компактный кортеж вместо объекта. */
export type UnitTuple = [number, number, number, number, number, number, number, 0 | 1, number];
export interface HeroExtra {
  id: number; o: number; // o — владелец (-1: бот)
  lv: number; xp: number; g: number; mp: number; mmp: number; sh: number; sp: number;
  it: number[]; rk: number[]; cd: number[]; k: number; d: number; rs: number; st: number; // cd/rs/st в десятых долях секунды
}
export interface Snapshot {
  tick: number; time: number; ack: number; winner: -1 | 0 | 1;
  units: UnitTuple[]; heroes: HeroExtra[]; events: GameEvent[];
}
export interface RosterEntry { id: number; heroId: string; team: TeamId; owner: number; name: string }
export interface StartInfo { protocol: number; owner: number; slots: { heroId: string; team: TeamId; owner: number | null; name: string }[] }

const r1 = (v: number) => Math.round(v * 10);
const MAX_EVENTS = 40;

/** Собирает снимок состояния. Урон по не-героям в события не попадает (экономия трафика). */
export function encodeSnapshot(sim: MatchSim, ack: number, events: GameEvent[]): Snapshot {
  const units: UnitTuple[] = [];
  const heroes: HeroExtra[] = [];
  const ids = sim.itemIds;
  for (const u of sim.units) {
    units.push([u.id, KIND.indexOf(u.kind), u.team, r1(u.pos.x), r1(u.pos.y), Math.round(u.hp), Math.round(u.mhp), u.alive ? 1 : 0, u.lane ? LANE.indexOf(u.lane) : -1]);
    if (u.kind === 'hero') {
      heroes.push({
        id: u.id, o: u.owner ?? -1, lv: u.level, xp: Math.round(u.xp), g: Math.round(u.gold), mp: Math.round(u.mana), mmp: Math.round(u.mmana), sh: Math.round(u.shield), sp: u.skillPoints,
        it: u.items.map((id) => ids.indexOf(id)),
        rk: [...u.ranks], cd: u.cds.map((c) => Math.max(0, r1(c - sim.time))), k: u.kills, d: u.deaths,
        rs: u.alive ? 0 : Math.max(0, r1(u.respawnAt - sim.time)), st: Math.max(0, r1(u.stunUntil - sim.time)),
      });
    }
  }
  const ev = events.filter((e) => e.t !== 'damage' || e.kind === 'hero').slice(-MAX_EVENTS);
  return { tick: sim.tickCount, time: sim.time, ack, winner: sim.winner === null ? -1 : sim.winner, units, heroes, events: ev };
}

/** Применяет снимок к клиентскому «зеркалу». Позиции здесь НЕ трогаем: их ведут интерполяция (чужие) и предсказание (свой герой). */
export function applySnapshot(sim: MatchSim, snap: Snapshot): void {
  sim.time = snap.time; sim.tickCount = snap.tick;
  sim.winner = snap.winner < 0 ? null : (snap.winner as TeamId);
  const keep = new Set<number>();
  for (const t of snap.units) {
    const [id, kind, team, x, y, hp, mhp, alive] = t;
    keep.add(id);
    let u: Unit | undefined = sim.get(id);
    if (!u) {
      if (KIND[kind] !== 'minion') continue;
      u = sim.adoptMinion(id, team as TeamId, LANE[t[8]] ?? 'mid', x / 10, y / 10);
    }
    u.team = team as Unit['team']; u.hp = hp; u.mhp = mhp; u.alive = alive === 1;
  }
  sim.pruneMinions(keep);
  for (const h of snap.heroes) {
    const u = sim.get(h.id);
    if (!u) continue;
    const levelChanged = u.level !== h.lv;
    const ids = sim.itemIds;
    const items = h.it.map((i) => ids[i]).filter((x): x is string => !!x);
    const itemsChanged = items.join() !== u.items.join();
    u.items = items;
    u.owner = h.o < 0 ? null : h.o;
    u.level = h.lv; u.xp = h.xp; u.gold = h.g; u.mana = h.mp; u.mmana = h.mmp; u.shield = h.sh; u.shieldUntil = sim.time + (h.sh > 0 ? 1 : 0); u.skillPoints = h.sp;
    u.ranks = [h.rk[0] ?? 0, h.rk[1] ?? 0, h.rk[2] ?? 0, h.rk[3] ?? 0];
    u.cds = [0, 1, 2, 3].map((i) => sim.time + (h.cd[i] ?? 0) / 10) as Unit['cds'];
    u.kills = h.k; u.deaths = h.d; u.respawnAt = u.alive ? 0 : sim.time + h.rs / 10; u.stunUntil = sim.time + h.st / 10;
    if (levelChanged || itemsChanged) { const hp = u.hp, mana = u.mana; sim.refreshHero(u); u.hp = hp; u.mana = mana; }
  }
  for (const e of snap.events) sim.events.push(e);
}

export const tuplePos = (t: UnitTuple) => ({ x: t[3] / 10, y: t[4] / 10 });
