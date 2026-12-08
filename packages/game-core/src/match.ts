import {
  TICK_RATE, type AbilityDef, type AbilityEffect, type ClientCommand, type DamageType, type HeroCombatDef, type ItemDef, type LaneId, type PassiveMods, MAX_ITEMS, SELL_RATIO, SHOP_RADIUS, type TeamId, type Vec2,
} from '@legends/shared';
import { distance, moveTowards } from './vec';
import { distToSegment, pointAtDistance, polylineLength } from './geometry';
import { stepMovement, type MoveWorld } from './movement';
import type { GameEvent, HeroSlot, MapLike, Team, Unit } from './match-types';
import { thinkBot } from './ai';

export const DT = 1 / TICK_RATE;
export const MOVE_SCALE = 1.6; // условная скорость героя -> единиц карты в секунду
export const MAX_LEVEL = 15;
export const WAVE_EVERY = 30;
export const xpToNext = (level: number): number => 120 + 80 * (level - 1);
export const respawnDelay = (level: number): number => Math.min(30, 5 + level * 1.5);

const LANES: LaneId[] = ['top', 'mid', 'bottom'];
const sameVec = (a: Vec2, b: Vec2) => ({ x: a.x, y: a.y });

export class MatchSim {
  time = 0;
  tickCount = 0;
  winner: TeamId | null = null;
  units: Unit[] = [];
  events: GameEvent[] = [];
  readonly world: MoveWorld;
  private nextId = 1;
  private waveTimer = 0;
  private byId = new Map<number, Unit>();
  private paths: Record<TeamId, Record<LaneId, Vec2[]>>;
  private pathLen: Record<LaneId, number>;

  constructor(readonly map: MapLike, readonly defs: Readonly<Record<string, HeroCombatDef>>, slots: readonly HeroSlot[], readonly itemDefs: Readonly<Record<string, ItemDef>> = {}) {
    this.world = { obstacles: map.obstacles, width: map.size.width, height: map.size.height };
    const lane = (id: LaneId) => map.lanes.find((l) => l.id === id)!.path;
    const rev = (p: Vec2[]) => [...p].reverse();
    this.paths = {
      0: { top: lane('top'), mid: lane('mid'), bottom: lane('bottom') },
      1: { top: rev(lane('top')), mid: rev(lane('mid')), bottom: rev(lane('bottom')) },
    };
    this.pathLen = { top: polylineLength(lane('top')), mid: polylineLength(lane('mid')), bottom: polylineLength(lane('bottom')) };

    for (const t of map.towers) this.addUnit(this.makeTower(t));
    for (const team of [0, 1] as const) this.addUnit(this.makeCore(team));
    for (const c of map.camps) this.addUnit(this.makeNeutral(c));
    const perTeam = [0, 0];
    for (const s of slots) { this.addUnit(this.makeHero(s, perTeam[s.team]!++)); }
  }

  // ---------- создание юнитов
  private base(kind: Unit['kind'], team: Team, name: string, pos: Vec2): Unit {
    return {
      id: this.nextId++, kind, team, name, pos: sameVec(pos, pos), spawn: sameVec(pos, pos), facing: 0, radius: 0.8,
      hp: 1, mhp: 1, mana: 0, mmana: 0, attack: 0, armor: 0, mr: 0, speed: 0, range: 1, aspd: 1, alive: true, respawnAt: 0,
      moveTarget: null, moveDir: null, attackTargetId: null, nextAttackAt: 0,
      stunUntil: 0, slowUntil: 0, slowFactor: 0, buffUntil: 0, buffFactor: 0, shield: 0, shieldUntil: 0,
      bountyGold: 0, bountyXp: 0, level: 1, xp: 0, gold: 0, skillPoints: 0, ranks: [0, 0, 0, 0], cds: [0, 0, 0, 0],
      mods: {}, items: [], shopping: false, kills: 0, deaths: 0, retreat: false,
    };
  }
  private addUnit(u: Unit): Unit { this.units.push(u); this.byId.set(u.id, u); return u; }

  private makeTower(t: MapLike['towers'][number]): Unit {
    const u = this.base('tower', t.team, `Башня ${t.tier}`, t.pos);
    Object.assign(u, { radius: 1.5, mhp: 2600 + t.tier * 200, hp: 2600 + t.tier * 200, attack: 100 + t.tier * 20, armor: 30, mr: 30, range: 10, aspd: 0.9, towerId: t.id, tier: t.tier, lane: t.lane, bountyGold: 150, bountyXp: 100 });
    return u;
  }
  private makeCore(team: TeamId): Unit {
    const u = this.base('core', team, 'Ядро', this.map.cores[team]);
    Object.assign(u, { radius: 4, mhp: 5000, hp: 5000, armor: 40, mr: 40, range: 0 });
    return u;
  }
  private makeNeutral(c: MapLike['camps'][number]): Unit {
    const big = c.kind === 'big';
    const u = this.base('neutral', 2, big ? 'Хранитель' : 'Лесной зверь', c.pos);
    Object.assign(u, { radius: big ? 2 : 1.2, mhp: big ? 1500 : 600, hp: big ? 1500 : 600, attack: big ? 70 : 40, armor: 15, mr: 15, speed: 4, range: 3, aspd: 0.8, campId: c.id, aggroId: null, bountyGold: big ? 120 : 60, bountyXp: big ? 160 : 80 });
    return u;
  }
  private makeMinion(team: TeamId, lane: LaneId, dist: number): Unit {
    const u = this.base('minion', team, 'Миньон', pointAtDistance(this.paths[team][lane], dist));
    Object.assign(u, { radius: 0.6, mhp: 450, hp: 450, attack: 28, armor: 10, mr: 0, speed: 3.5, range: 2.5, aspd: 0.9, lane, dist, bountyGold: 20, bountyXp: 30 });
    return u;
  }
  private makeHero(s: HeroSlot, index: number): Unit {
    const def = this.defs[s.heroId];
    if (!def) throw new Error(`неизвестный герой ${s.heroId}`);
    const spawn = this.map.spawns[s.team][index % this.map.spawns[s.team].length]!;
    const u = this.base('hero', s.team, s.name, spawn);
    Object.assign(u, { heroId: s.heroId, owner: s.owner, slotIndex: index, radius: 0.8, skillPoints: 1, facing: s.team === 0 ? -Math.PI / 4 : (3 * Math.PI) / 4 });
    this.recompute(u, true);
    return u;
  }

  /** Пересчёт характеристик героя по уровню и пассивке. При повышении уровня добавляет прирост к текущим ЗДР/мане. */
  private recompute(h: Unit, fill = false): void {
    const def = this.defs[h.heroId!]!, L = h.level - 1;
    const m: PassiveMods = { ...def.passive.mods };
    let fHp = 0, fMana = 0, fAtk = 0;
    for (const id of h.items) {
      const it = this.itemDefs[id];
      if (!it) continue;
      for (const [k, v] of Object.entries(it.mods ?? {})) (m as Record<string, number>)[k] = ((m as Record<string, number>)[k] ?? 0) + (v as number);
      fHp += it.flat?.hp ?? 0; fMana += it.flat?.mana ?? 0; fAtk += it.flat?.attack ?? 0;
    }
    h.mods = m;
    const mhp = (def.stats.hp + def.growth.hp * L + fHp) * (1 + (m.hpPct ?? 0));
    const mmana = def.stats.mana + def.growth.mana * L + fMana;
    const dh = mhp - h.mhp, dm = mmana - h.mmana;
    h.mhp = mhp; h.mmana = mmana;
    h.hp = fill ? mhp : Math.min(mhp, h.hp + Math.max(0, dh));
    h.mana = fill ? mmana : Math.min(mmana, h.mana + Math.max(0, dm));
    h.attack = (def.stats.attack + def.growth.attack * L + fAtk) * (1 + (m.attackPct ?? 0));
    h.armor = def.stats.armor + def.growth.armor * L + (m.armor ?? 0);
    h.mr = def.stats.magicResist + def.growth.magicResist * L + (m.magicResist ?? 0);
    h.speed = def.stats.moveSpeed * MOVE_SCALE * (1 + (m.moveSpeedPct ?? 0));
    h.range = def.stats.attackRange;
    h.aspd = def.stats.attackSpeed * (1 + (m.attackSpeedPct ?? 0));
  }

  // ---------- синхронизация (клиентское «зеркало» матча, Фаза 5)
  /** Создаёт миньона с id, присланным сервером (клиентское зеркало). */
  adoptMinion(id: number, team: TeamId, lane: LaneId, x: number, y: number): Unit {
    const u = this.makeMinion(team, lane, 0);
    this.nextId--; u.id = id; u.pos = { x, y };
    return this.addUnit(u);
  }
  /** Убирает миньонов, которых нет в списке (их уже нет на сервере). */
  pruneMinions(keep: ReadonlySet<number>): void {
    for (const u of this.units) if (u.kind === 'minion' && !keep.has(u.id)) this.byId.delete(u.id);
    this.units = this.units.filter((u) => u.kind !== 'minion' || keep.has(u.id));
  }
  /** Список id предметов в стабильном порядке (для компактных снимков). */
  get itemIds(): string[] { return Object.keys(this.itemDefs).sort(); }
  /** Герой у своей базы (можно покупать)? Мёртвый герой тоже может. */
  inShop(h: Unit): boolean {
    if (!h.alive) return true;
    return this.map.spawns[h.team as TeamId].some((s) => distance(s, h.pos) <= SHOP_RADIUS) || distance(this.map.cores[h.team as TeamId], h.pos) <= SHOP_RADIUS;
  }
  /** Цена покупки с учётом уже имеющихся составляющих. */
  buyPrice(h: Unit, id: string): number {
    const it = this.itemDefs[id];
    if (!it) return Infinity;
    const own = [...h.items];
    let price = it.cost;
    for (const c of it.from ?? []) { const i = own.indexOf(c); if (i >= 0) { own.splice(i, 1); price -= this.itemDefs[c]?.cost ?? 0; } }
    return Math.max(0, price);
  }
  buy(h: Unit, id: string): boolean {
    const it = this.itemDefs[id];
    if (!it || !this.inShop(h)) return false;
    const price = this.buyPrice(h, id);
    if (h.gold < price) return false;
    const next = [...h.items];
    for (const c of it.from ?? []) { const i = next.indexOf(c); if (i >= 0) next.splice(i, 1); }
    if (next.length >= MAX_ITEMS) return false;
    next.push(id);
    h.gold -= price; h.items = next;
    this.recompute(h);
    return true;
  }
  sell(h: Unit, slot: number): boolean {
    const id = h.items[slot];
    if (id === undefined || !this.inShop(h)) return false;
    h.gold += Math.floor((this.itemDefs[id]?.cost ?? 0) * SELL_RATIO);
    h.items = h.items.filter((_, i) => i !== slot);
    this.recompute(h);
    return true;
  }
  /** Пересчитать характеристики героя после смены уровня. */
  refreshHero(h: Unit): void { this.recompute(h); }

  // ---------- доступ
  get(id: number): Unit | undefined { return this.byId.get(id); }
  heroes(): Unit[] { return this.units.filter((u) => u.kind === 'hero'); }
  heroOf(owner: number): Unit | undefined { return this.units.find((u) => u.kind === 'hero' && u.owner === owner); }
  drainEvents(): GameEvent[] { const e = this.events; this.events = []; return e; }

  isEnemy(a: Unit, b: Unit): boolean { return a.team !== b.team; }
  /** Можно ли сейчас бить цель (защита башен и ядра). */
  attackable(u: Unit): boolean {
    if (!u.alive) return false;
    if (u.kind === 'tower') {
      if (u.tier === 1) return true;
      const outer = this.units.find((t) => t.kind === 'tower' && t.team === u.team && t.lane === u.lane && t.tier === (u.tier! - 1) as 1 | 2);
      return !!outer && !outer.alive;
    }
    if (u.kind === 'core') return this.units.some((t) => t.kind === 'tower' && t.team === u.team && t.tier === 3 && !t.alive);
    return true;
  }
  effSpeed(u: Unit): number {
    return u.speed * (this.time < u.buffUntil ? 1 + u.buffFactor : 1) * (this.time < u.slowUntil ? 1 - u.slowFactor : 1);
  }
  stunned(u: Unit): boolean { return this.time < u.stunUntil; }

  nearestEnemy(u: Unit, range: number, pick?: (e: Unit) => boolean): Unit | null {
    let best: Unit | null = null, bd = Infinity;
    for (const e of this.units) {
      if (!e.alive || e.team === u.team || e.team === 2 && u.kind !== 'hero' || !this.attackable(e)) continue;
      if (pick && !pick(e)) continue;
      const d = distance(u.pos, e.pos) - e.radius;
      if (d <= range && d < bd) { best = e; bd = d; }
    }
    return best;
  }

  // ---------- команды игрока (сервер вызывает после проверки parseClientCommand и лимитера)
  applyCommand(owner: number, cmd: ClientCommand, aim?: { target?: Vec2; targetId?: number }): boolean {
    const h = this.heroOf(owner);
    if (!h || this.winner !== null) return false;
    if (cmd.type === 'buy') return this.buy(h, cmd.itemId);
    if (cmd.type === 'sell') return this.sell(h, cmd.slot);
    if (!h.alive) return false;
    switch (cmd.type) {
      case 'move': h.moveTarget = sameVec(cmd.target, cmd.target); h.moveDir = null; h.attackTargetId = null; return true;
      case 'moveDir': h.moveDir = { x: cmd.x, y: cmd.y }; if (cmd.x !== 0 || cmd.y !== 0) { h.moveTarget = null; h.attackTargetId = null; } return true;
      case 'stop': h.moveTarget = null; h.moveDir = null; h.attackTargetId = null; return true;
      case 'attack': {
        const t = this.byId.get(cmd.targetId);
        if (!t || !t.alive || !this.isEnemy(h, t) || !this.attackable(t)) return false;
        h.attackTargetId = t.id; h.moveTarget = null; h.moveDir = null; return true;
      }
      case 'learn': return this.learn(h, cmd.slot);
      case 'cast': return this.cast(h, cmd.slot, { target: cmd.target ?? aim?.target, targetId: cmd.targetId ?? aim?.targetId });
    }
  }

  maxRank(slot: number): number { return slot === 3 ? 3 : 4; }
  canLearn(h: Unit, slot: number): boolean {
    if (h.skillPoints <= 0) return false;
    const next = h.ranks[slot as 0]! + 1;
    if (next > this.maxRank(slot)) return false;
    return slot === 3 ? h.level >= next * 4 : h.level >= next * 2 - 1;
  }
  learn(h: Unit, slot: number): boolean {
    if (!this.canLearn(h, slot)) return false;
    h.ranks[slot as 0]!++; h.skillPoints--; return true;
  }

  // ---------- способности
  abilityOf(h: Unit, slot: number): AbilityDef { return this.defs[h.heroId!]!.abilities[slot as 0]!; }
  private byRank(arr: number[] | undefined, rank: number): number { if (!arr || arr.length === 0) return 0; return arr[Math.min(rank, arr.length) - 1] ?? 0; }
  private effValue(e: AbilityEffect, rank: number, h: Unit): number { return this.byRank(e.amount, rank) + (e.ratio ?? 0) * h.attack; }
  cooldownOf(h: Unit, slot: number): number { return Math.max(0, h.cds[slot as 0]! - this.time); }
  canCast(h: Unit, slot: number): boolean {
    const a = this.abilityOf(h, slot), rank = h.ranks[slot as 0]!;
    return h.alive && rank > 0 && !this.stunned(h) && this.time >= h.cds[slot as 0]! && h.mana >= this.byRank(a.manaCost, rank);
  }

  /** Подбирает цель умения для телефона: ближайший враг в радиусе действия, иначе направление взгляда. */
  autoAim(h: Unit, slot: number): { target?: Vec2; targetId?: number } {
    const a = this.abilityOf(h, slot);
    if (a.shape === 'self') return {};
    const e = this.nearestEnemy(h, a.range, (x) => x.kind === 'hero') ?? this.nearestEnemy(h, a.range);
    if (a.shape === 'unit') return e ? { targetId: e.id } : {};
    if (e) return { target: sameVec(e.pos, e.pos) };
    return { target: { x: h.pos.x + Math.cos(h.facing) * a.range, y: h.pos.y + Math.sin(h.facing) * a.range } };
  }

  cast(h: Unit, slot: number, aim: { target?: Vec2; targetId?: number }): boolean {
    if (!this.canCast(h, slot)) return false;
    const a = this.abilityOf(h, slot), rank = h.ranks[slot as 0]!;
    const hasEnemyFx = a.effects.some((e) => e.to === 'enemies');
    let unitTarget: Unit | null = null;
    let dir: Vec2 = { x: Math.cos(h.facing), y: Math.sin(h.facing) };
    let center: Vec2 = h.pos;

    if (a.shape === 'unit') {
      unitTarget = aim.targetId !== undefined ? this.byId.get(aim.targetId) ?? null : null;
      if (!unitTarget || !unitTarget.alive || distance(h.pos, unitTarget.pos) > a.range + unitTarget.radius + 0.01) return false;
      if (hasEnemyFx && (!this.isEnemy(h, unitTarget) || !this.attackable(unitTarget))) return false;
      dir = this.dirTo(h.pos, unitTarget.pos, dir);
    } else if (a.shape === 'point' || a.shape === 'line') {
      const t = aim.target;
      if (t) dir = this.dirTo(h.pos, t, dir);
      if (a.shape === 'point') {
        const d = t ? Math.min(distance(h.pos, t), a.range) : a.range;
        center = { x: h.pos.x + dir.x * d, y: h.pos.y + dir.y * d };
      }
    }
    h.facing = Math.atan2(dir.y, dir.x);
    const start = sameVec(h.pos, h.pos);

    // 1) рывок
    for (const e of a.effects) if (e.type === 'dash') {
      const dist = e.distance ?? 0;
      h.pos = stepMovement(h.pos, { target: { x: h.pos.x + dir.x * dist, y: h.pos.y + dir.y * dist } }, dist, 1, h.radius, this.world);
      if (a.shape === 'point') center = sameVec(h.pos, h.pos);
    }
    // 2) остальные эффекты
    for (const e of a.effects) {
      if (e.type === 'dash') continue;
      for (const t of this.collectTargets(h, a, e, center, dir, start, unitTarget)) this.applyEffect(h, t, e, rank);
    }
    h.mana -= this.byRank(a.manaCost, rank);
    h.cds[slot as 0] = this.time + this.byRank(a.cooldown, rank) * (1 - (h.mods.cooldownReduction ?? 0));
    this.events.push({ t: 'cast', id: h.id, slot, x: start.x, y: start.y, aimX: center.x, aimY: center.y, shape: a.shape, radius: a.radius, range: a.range });
    return true;
  }

  private dirTo(from: Vec2, to: Vec2, fallback: Vec2): Vec2 {
    const d = distance(from, to);
    return d < 1e-6 ? fallback : { x: (to.x - from.x) / d, y: (to.y - from.y) / d };
  }

  private collectTargets(h: Unit, a: AbilityDef, e: AbilityEffect, center: Vec2, dir: Vec2, start: Vec2, unitTarget: Unit | null): Unit[] {
    if (e.to === 'self') return [h];
    const wantEnemy = e.to === 'enemies';
    const ok = (u: Unit) => u.alive && (wantEnemy ? this.isEnemy(h, u) && this.attackable(u) : u.team === h.team && u.kind === 'hero');
    if (a.shape === 'unit') return unitTarget && ok(unitTarget) ? [unitTarget] : [];
    const out: Unit[] = [];
    for (const u of this.units) {
      if (!ok(u)) continue;
      if (a.shape === 'line') {
        const end = { x: start.x + dir.x * a.range, y: start.y + dir.y * a.range };
        if (distToSegment(u.pos, start, end) <= a.radius + u.radius) out.push(u);
      } else if (distance(u.pos, center) <= a.radius + u.radius) out.push(u);
    }
    return out;
  }

  private applyEffect(h: Unit, t: Unit, e: AbilityEffect, rank: number): void {
    const v = this.effValue(e, rank, h);
    switch (e.type) {
      case 'damage': this.dealDamage(h, t, v, e.damageType ?? 'physical'); break;
      case 'heal': t.hp = Math.min(t.mhp, t.hp + v); break;
      case 'shield': t.shield += v; t.shieldUntil = this.time + (e.duration ?? 3); break;
      case 'slow': t.slowFactor = Math.max(this.time < t.slowUntil ? t.slowFactor : 0, e.factor ?? 0); t.slowUntil = Math.max(t.slowUntil, this.time + (e.duration ?? 1)); break;
      case 'stun': if (t.kind === 'hero' || t.kind === 'minion' || t.kind === 'neutral') t.stunUntil = Math.max(t.stunUntil, this.time + (e.duration ?? 0.5)); break;
      case 'speedBuff': t.buffFactor = e.factor ?? 0.2; t.buffUntil = this.time + (e.duration ?? 2); break;
      case 'dash': break;
    }
  }

  // ---------- урон и смерть
  dealDamage(src: Unit | null, dst: Unit, amount: number, type: DamageType, isAuto = false): void {
    if (!dst.alive || this.winner !== null || !this.attackable(dst)) return;
    const res = type === 'physical' ? dst.armor : type === 'magic' ? dst.mr : 0;
    let dmg = type === 'true' ? amount : (amount * 100) / (100 + Math.max(0, res));
    if (this.time >= dst.shieldUntil) dst.shield = 0;
    if (dst.shield > 0) { const abs = Math.min(dst.shield, dmg); dst.shield -= abs; dmg -= abs; }
    dst.hp -= dmg;
    this.events.push({ t: 'damage', id: dst.id, x: dst.pos.x, y: dst.pos.y, amount: Math.round(dmg), dtype: type, kind: dst.kind });
    if (src && src.kind === 'hero' && isAuto && (src.mods.lifesteal ?? 0) > 0) src.hp = Math.min(src.mhp, src.hp + dmg * (src.mods.lifesteal ?? 0));
    if (dst.kind === 'neutral' && src) dst.aggroId = src.id;
    if (dst.hp <= 0) this.kill(dst, src);
  }

  private kill(dst: Unit, killer: Unit | null): void {
    dst.alive = false; dst.hp = 0; dst.attackTargetId = null; dst.moveTarget = null; dst.moveDir = null;
    if (killer && killer.kind === 'hero' && killer.team !== dst.team) { killer.gold += dst.kind === 'hero' ? 300 : dst.bountyGold; if (dst.kind === 'hero') killer.kills++; }
    // опыт делится между вражескими героями рядом
    if (dst.bountyXp > 0 || dst.kind === 'hero') {
      const xp = dst.kind === 'hero' ? 80 + dst.level * 20 : dst.bountyXp;
      const near = this.units.filter((u) => u.kind === 'hero' && u.alive && u.team !== dst.team && (u === killer || distance(u.pos, dst.pos) <= 30));
      for (const u of near) this.addXp(u, xp / near.length);
    }
    if (dst.kind === 'hero') { dst.deaths++; dst.respawnAt = this.time + respawnDelay(dst.level); }
    if (dst.kind === 'neutral') dst.respawnAt = this.time + 60;
    this.events.push({ t: 'kill', killer: killer?.name ?? '—', victim: dst.name, victimKind: dst.kind, team: dst.team });
    if (dst.kind === 'core' && this.winner === null) {
      this.winner = (dst.team === 0 ? 1 : 0) as TeamId;
      this.events.push({ t: 'end', winner: this.winner });
    }
  }

  addXp(h: Unit, xp: number): void {
    h.xp += xp;
    while (h.level < MAX_LEVEL && h.xp >= xpToNext(h.level)) {
      h.xp -= xpToNext(h.level); h.level++; h.skillPoints++;
      this.recompute(h);
      this.events.push({ t: 'levelup', id: h.id, level: h.level });
    }
    if (h.level >= MAX_LEVEL) h.xp = 0;
  }

  // ---------- шаг симуляции
  step(): void {
    if (this.winner !== null) return;
    this.tickCount++; this.time = this.tickCount * DT;
    if ((this.waveTimer -= DT) <= 0) { this.spawnWave(); this.waveTimer += WAVE_EVERY; }
    for (const u of this.units) {
      if (!u.alive) {
        if ((u.kind === 'hero' || u.kind === 'neutral') && this.time >= u.respawnAt && u.respawnAt > 0) this.respawn(u);
        continue;
      }
      switch (u.kind) {
        case 'hero': if (u.owner === null || u.owner === undefined) { if ((this.tickCount + u.id) % 6 === 0) thinkBot(this, u); } this.stepHero(u); break;
        case 'minion': this.stepMinion(u); break;
        case 'tower': this.stepTower(u); break;
        case 'neutral': this.stepNeutral(u); break;
        case 'core': break;
      }
    }
    this.units = this.units.filter((u) => u.alive || u.kind !== 'minion');
    for (const id of [...this.byId.keys()]) { const u = this.byId.get(id)!; if (!u.alive && u.kind === 'minion') this.byId.delete(id); }
  }

  private spawnWave(): void {
    for (const team of [0, 1] as const) for (const lane of LANES) for (let i = 0; i < 3; i++) this.addUnit(this.makeMinion(team, lane, i * 2.5));
  }

  private respawn(u: Unit): void {
    u.alive = true; u.hp = u.mhp; u.mana = u.mmana; u.shield = 0; u.stunUntil = u.slowUntil = u.buffUntil = 0; u.respawnAt = 0;
    u.pos = sameVec(u.spawn, u.spawn); u.aggroId = null; u.retreat = false;
    this.events.push({ t: 'respawn', id: u.id });
  }

  private tryAttack(u: Unit, t: Unit, isHero = false): void {
    if (this.time < u.nextAttackAt) return;
    u.nextAttackAt = this.time + 1 / u.aspd;
    u.facing = Math.atan2(t.pos.y - u.pos.y, t.pos.x - u.pos.x);
    this.dealDamage(u, t, u.attack, 'physical', isHero);
  }

  private stepHero(h: Unit): void {
    // восстановление
    const base = this.map.cores[h.team as 0];
    const inBase = distance(h.pos, base) < 18;
    const regen = (h.mhp * 0.005 + (h.mods.regenHp ?? 0)) * DT;
    h.hp = Math.min(h.mhp, h.hp + regen + (inBase ? h.mhp * 0.08 * DT : 0));
    h.mana = Math.min(h.mmana, h.mana + (h.mmana * 0.008 + (inBase ? h.mmana * 0.08 : 0)) * DT);
    if (this.time >= h.shieldUntil) h.shield = 0;
    if (this.stunned(h)) return;

    let target: Vec2 | null = null, dir: Vec2 | null = null;
    if (h.attackTargetId !== null) {
      const t = this.byId.get(h.attackTargetId);
      if (!t || !t.alive || !this.attackable(t)) h.attackTargetId = null;
      else {
        const reach = h.range + t.radius;
        if (distance(h.pos, t.pos) > reach) target = t.pos; else this.tryAttack(h, t, true);
      }
    }
    if (h.attackTargetId === null) { dir = h.moveDir; target = h.moveTarget; }
    if (!dir && !target) return;
    const speed = this.effSpeed(h);
    const next = stepMovement(h.pos, { dir, target }, speed, DT, h.radius, this.world);
    if (Math.hypot(next.x - h.pos.x, next.y - h.pos.y) > 1e-4) h.facing = Math.atan2(next.y - h.pos.y, next.x - h.pos.x);
    h.pos = next;
    if (h.moveTarget && distance(h.pos, h.moveTarget) < 0.1) h.moveTarget = null;
  }

  private stepMinion(m: Unit): void {
    if (this.time >= m.shieldUntil) m.shield = 0;
    if (this.stunned(m)) return;
    const target =
      this.nearestEnemy(m, m.range, (e) => e.kind === 'minion') ?? this.nearestEnemy(m, m.range, (e) => e.kind === 'hero') ?? this.nearestEnemy(m, m.range);
    if (target) { this.tryAttack(m, target); return; }
    const path = this.paths[m.team as TeamId][m.lane!];
    const len = this.pathLen[m.lane!];
    const sp = this.effSpeed(m) * DT;
    if (m.dist! < len) { m.dist = m.dist! + sp; m.pos = pointAtDistance(path, m.dist); }
    else m.pos = moveTowards(m.pos, this.map.cores[m.team === 0 ? 1 : 0], sp);
  }

  private stepTower(t: Unit): void {
    const target = this.nearestEnemy(t, t.range, (e) => e.kind === 'minion') ?? this.nearestEnemy(t, t.range, (e) => e.kind === 'hero');
    if (target) this.tryAttack(t, target);
  }

  private stepNeutral(n: Unit): void {
    if (this.stunned(n)) return;
    const target = n.aggroId != null ? this.byId.get(n.aggroId) : undefined;
    if (target && target.alive && distance(n.pos, n.spawn) < 18) {
      if (distance(n.pos, target.pos) > n.range + target.radius) n.pos = moveTowards(n.pos, target.pos, n.speed * DT);
      else this.tryAttack(n, target);
    } else {
      n.aggroId = null;
      if (distance(n.pos, n.spawn) > 0.1) { n.pos = moveTowards(n.pos, n.spawn, n.speed * DT); n.hp = Math.min(n.mhp, n.hp + n.mhp * 0.2 * DT); }
    }
  }
}
