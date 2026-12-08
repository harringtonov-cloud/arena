import type { LaneId, TeamId, Vec2 } from '@legends/shared';
import { distance } from './vec';
import { pointAtDistance, projectOnPolyline } from './geometry';
import type { MatchSim } from './match';
import type { Unit } from './match-types';

const LANE_ORDER: LaneId[] = ['top', 'mid', 'bottom'];

/** Простой ИИ бота: учит умения, отступает при низком здоровье, бьёт ближайших врагов, использует способности, иначе идёт по своей линии. */
export function thinkBot(sim: MatchSim, h: Unit): void {
  // распределение очков умений: сначала ультимейт, затем по кругу 0,1,2
  while (h.skillPoints > 0) {
    const order = [3, ...[0, 1, 2].sort((a, b) => h.ranks[a as 0]! - h.ranks[b as 0]!)];
    if (!order.some((s) => sim.learn(h, s))) break;
  }
  if (sim.inShop(h)) { botShop(sim, h); h.shopping = false; }
  const hpr = h.hp / h.mhp;
  if (hpr < 0.25) h.retreat = true;
  else if (hpr > 0.85) h.retreat = false;
  const home = sim.map.spawns[h.team as TeamId][0]!;
  if (h.retreat) { h.attackTargetId = null; h.moveDir = null; h.moveTarget = { x: home.x, y: home.y }; return; }

  if (!h.shopping && h.gold >= 700 && h.items.length < 6 && !sim.nearestEnemy(h, 14)) h.shopping = true;
  if (h.shopping && !sim.nearestEnemy(h, 9)) { h.attackTargetId = null; h.moveDir = null; h.moveTarget = { x: home.x, y: home.y }; return; }

  const enemy = sim.nearestEnemy(h, 11, (e) => e.kind === 'hero') ?? sim.nearestEnemy(h, 10);
  if (enemy) {
    h.moveTarget = null; h.moveDir = null;
    for (const slot of [3, 2, 1, 0]) {
      if (!sim.canCast(h, slot)) continue;
      const a = sim.abilityOf(h, slot);
      const d = distance(h.pos, enemy.pos);
      const offensive = a.effects.some((e) => e.to === 'enemies');
      if (offensive) {
        if (a.shape === 'self' ? d <= a.radius + enemy.radius : d <= a.range) {
          if (sim.cast(h, slot, a.shape === 'unit' ? { targetId: enemy.id } : { target: { x: enemy.pos.x, y: enemy.pos.y } })) break;
        }
      } else if (hpr < 0.6 || a.effects.some((e) => e.type === 'speedBuff')) {
        if (sim.cast(h, slot, {})) break;
      }
    }
    h.attackTargetId = enemy.id;
    return;
  }
  h.attackTargetId = null;
  const lane = LANE_ORDER[(h.slotIndex ?? 0) % 3]!;
  const path = sim.map.lanes.find((l) => l.id === lane)!.path;
  const ordered = h.team === 0 ? path : [...path].reverse();
  const progress = projectOnPolyline(h.pos, ordered);
  // не лезем под башню без союзных миньонов рядом
  const tower = sim.units.filter((u) => u.kind === 'tower' && u.alive && u.team !== h.team && distance(u.pos, h.pos) < 17).sort((a, b) => distance(a.pos, h.pos) - distance(b.pos, h.pos))[0];
  if (tower) {
    const cover = sim.units.some((u) => u.kind === 'minion' && u.alive && u.team === h.team && distance(u.pos, tower.pos) < 12);
    if (!cover) { h.moveTarget = null; return; }
  }
  const next: Vec2 = pointAtDistance(ordered, progress + 10);
  h.moveTarget = next;
}

/** Покупает самые дорогие доступные предметы, которых ещё нет в инвентаре. */
function botShop(sim: MatchSim, h: Unit): void {
  for (let guard = 0; guard < 6; guard++) {
    const pick = sim.itemIds
      .filter((id) => !h.items.includes(id) && sim.buyPrice(h, id) <= h.gold)
      .sort((a, b) => (sim.itemDefs[b]!.cost - sim.itemDefs[a]!.cost))[0];
    if (!pick || !sim.buy(h, pick)) return;
  }
}
