import type { LaneId, PassiveMods, TeamId, Vec2 } from '@legends/shared';
import type { Circle } from './movement';

/** Что симуляции нужно от карты (структурно совместимо с MapDef из game-data). */
export interface MapLike {
  size: { width: number; height: number };
  lanes: { id: LaneId; path: Vec2[] }[];
  towers: { id: string; team: TeamId; lane: LaneId; tier: 1 | 2 | 3; pos: Vec2 }[];
  cores: [Vec2, Vec2];
  spawns: [Vec2[], Vec2[]];
  camps: { id: string; kind: 'small' | 'big'; pos: Vec2 }[];
  obstacles: Circle[];
}

export type UnitKind = 'hero' | 'minion' | 'tower' | 'core' | 'neutral';
export type Team = TeamId | 2; // 2 — нейтралы

export interface Unit {
  id: number; kind: UnitKind; team: Team; name: string;
  pos: Vec2; spawn: Vec2; facing: number; radius: number;
  hp: number; mhp: number; mana: number; mmana: number;
  attack: number; armor: number; mr: number; speed: number; range: number; aspd: number;
  alive: boolean; respawnAt: number;
  // намерения
  moveTarget: Vec2 | null; moveDir: Vec2 | null; attackTargetId: number | null; nextAttackAt: number;
  // статусы
  stunUntil: number; slowUntil: number; slowFactor: number; buffUntil: number; buffFactor: number; shield: number; shieldUntil: number;
  // награды за убийство
  bountyGold: number; bountyXp: number;
  // герой
  heroId?: string; owner?: number | null; slotIndex?: number;
  level: number; xp: number; gold: number; skillPoints: number;
  ranks: [number, number, number, number]; cds: [number, number, number, number];
  mods: PassiveMods; items: string[]; shopping: boolean; kills: number; deaths: number; retreat: boolean;
  // миньон
  lane?: LaneId; dist?: number;
  // башня
  towerId?: string; tier?: 1 | 2 | 3;
  // нейтрал
  campId?: string; aggroId?: number | null;
}

export type GameEvent =
  | { t: 'damage'; id: number; x: number; y: number; amount: number; dtype: string; kind: UnitKind }
  | { t: 'kill'; killer: string; victim: string; victimKind: UnitKind; team: Team }
  | { t: 'cast'; id: number; slot: number; x: number; y: number; aimX: number; aimY: number; shape: string; radius: number; range: number }
  | { t: 'levelup'; id: number; level: number }
  | { t: 'respawn'; id: number }
  | { t: 'end'; winner: TeamId };

export interface HeroSlot { heroId: string; team: TeamId; owner: number | null; name: string }
