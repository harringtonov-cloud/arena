import type { HeroRole } from './types';

export interface HeroStats {
  hp: number; mana: number; attack: number; armor: number; magicResist: number;
  moveSpeed: number; // условные единицы; симуляция умножает на MOVE_SCALE
  attackRange: number; attackSpeed: number; // атак в секунду
}
export interface HeroGrowth { hp: number; mana: number; attack: number; armor: number; magicResist: number }

export type DamageType = 'physical' | 'magic' | 'true';
/** self — круг вокруг героя; point — круг в точке; line — полоса от героя; unit — одна цель. */
export type CastShape = 'self' | 'point' | 'line' | 'unit';
export type EffectTarget = 'enemies' | 'allies' | 'self';

export interface AbilityEffect {
  type: 'damage' | 'heal' | 'shield' | 'slow' | 'stun' | 'speedBuff' | 'dash';
  to: EffectTarget;
  /** Значение по рангу способности (индекс = ранг-1; если ранг больше длины — последнее). */
  amount?: number[];
  /** Добавка к значению: ratio * атака героя. */
  ratio?: number;
  damageType?: DamageType;
  duration?: number; // сек
  factor?: number; // 0..1 (замедление, ускорение)
  distance?: number; // для dash
}
export interface AbilityDef {
  id: string; name: string; description: string;
  shape: CastShape; range: number; radius: number;
  manaCost: number[]; cooldown: number[]; // по рангу
  effects: AbilityEffect[];
}
export interface PassiveMods {
  hpPct?: number; attackPct?: number; armor?: number; magicResist?: number; moveSpeedPct?: number;
  lifesteal?: number; regenHp?: number; attackSpeedPct?: number; cooldownReduction?: number;
}
export interface PassiveDef { id: string; name: string; description: string; mods: PassiveMods }

/** Предмет. mods — процентные и прочие бонусы (как у пассивки), flat — прибавка к характеристикам. from — составляющие (при покупке засчитываются). */
export interface ItemDef {
  id: string; name: string; description: string; cost: number;
  mods?: PassiveMods; flat?: { hp?: number; mana?: number; attack?: number };
  from?: string[];
}
export const MAX_ITEMS = 6;
export const SELL_RATIO = 0.7;
export const SHOP_RADIUS = 14;

/** Полное боевое описание героя. Способности: [0..2] — обычные (макс. ранг 4), [3] — ультимейт (макс. ранг 3). */
export interface HeroCombatDef {
  id: string; name: string; title: string; role: HeroRole;
  stats: HeroStats; growth: HeroGrowth;
  passive: PassiveDef;
  abilities: [AbilityDef, AbilityDef, AbilityDef, AbilityDef];
}
