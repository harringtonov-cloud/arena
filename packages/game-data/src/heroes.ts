import type { HeroCombatDef, HeroGrowth, HeroRole, HeroStats } from '@legends/shared';
import { KITS } from './abilities';

export type { HeroStats };
export type HeroDef = HeroCombatDef;

interface HeroBase { id: string; name: string; role: HeroRole; title: string; stats: HeroStats }

/** Рост характеристик за уровень по роли. */
export const GROWTH: Record<HeroRole, HeroGrowth> = {
  tank: { hp: 260, mana: 25, attack: 5, armor: 3.5, magicResist: 2.5 },
  fighter: { hp: 200, mana: 22, attack: 6, armor: 3, magicResist: 2 },
  assassin: { hp: 150, mana: 20, attack: 7, armor: 2, magicResist: 1.5 },
  mage: { hp: 140, mana: 40, attack: 5, armor: 1.5, magicResist: 2 },
  marksman: { hp: 130, mana: 22, attack: 7, armor: 1.5, magicResist: 1.5 },
  support: { hp: 170, mana: 40, attack: 4, armor: 2, magicResist: 2.5 },
};

const BASES: readonly HeroBase[] = [
  { id: 'gron', name: 'Грон', role: 'tank', title: 'Каменный страж', stats: { hp: 3200, mana: 300, attack: 70, armor: 40, magicResist: 30, moveSpeed: 3.0, attackRange: 2, attackSpeed: 0.8 } },
  { id: 'renar', name: 'Ренар', role: 'fighter', title: 'Клинок рубежа', stats: { hp: 2600, mana: 350, attack: 95, armor: 28, magicResist: 22, moveSpeed: 3.3, attackRange: 2, attackSpeed: 1.0 } },
  { id: 'brax', name: 'Бракс', role: 'fighter', title: 'Кузнец войны', stats: { hp: 2800, mana: 300, attack: 90, armor: 32, magicResist: 24, moveSpeed: 3.2, attackRange: 2, attackSpeed: 0.95 } },
  { id: 'kaira', name: 'Кайра', role: 'assassin', title: 'Тень ущелья', stats: { hp: 1900, mana: 320, attack: 110, armor: 18, magicResist: 16, moveSpeed: 3.7, attackRange: 2, attackSpeed: 1.1 } },
  { id: 'zif', name: 'Зиф', role: 'assassin', title: 'Вихрь клинков', stats: { hp: 1850, mana: 300, attack: 105, armor: 17, magicResist: 15, moveSpeed: 3.8, attackRange: 2, attackSpeed: 1.2 } },
  { id: 'eldris', name: 'Эльдрис', role: 'mage', title: 'Хранитель пламени', stats: { hp: 1800, mana: 600, attack: 55, armor: 14, magicResist: 22, moveSpeed: 3.1, attackRange: 7, attackSpeed: 0.8 } },
  { id: 'saira', name: 'Сайра', role: 'mage', title: 'Ледяная вещунья', stats: { hp: 1750, mana: 620, attack: 52, armor: 13, magicResist: 24, moveSpeed: 3.1, attackRange: 7, attackSpeed: 0.8 } },
  { id: 'orven', name: 'Орвен', role: 'marksman', title: 'Меткий стрелок', stats: { hp: 1700, mana: 280, attack: 100, armor: 15, magicResist: 14, moveSpeed: 3.2, attackRange: 8, attackSpeed: 1.2 } },
  { id: 'tala', name: 'Тала', role: 'marksman', title: 'Охотница лесов', stats: { hp: 1650, mana: 280, attack: 98, armor: 14, magicResist: 14, moveSpeed: 3.3, attackRange: 7.5, attackSpeed: 1.25 } },
  { id: 'mirela', name: 'Мирела', role: 'support', title: 'Свет рассвета', stats: { hp: 2000, mana: 650, attack: 50, armor: 18, magicResist: 26, moveSpeed: 3.2, attackRange: 6, attackSpeed: 0.8 } },
];

/** 10 оригинальных героев: базовые характеристики + рост + пассивка + 3 способности + ультимейт (abilities.ts). */
export const HEROES: readonly HeroDef[] = BASES.map((b) => {
  const kit = KITS[b.id];
  if (!kit) throw new Error(`нет набора способностей для героя ${b.id}`);
  return { ...b, growth: GROWTH[b.role], passive: kit.passive, abilities: kit.abilities };
});

export const heroById = (id: string): HeroDef | undefined => HEROES.find((h) => h.id === id);
