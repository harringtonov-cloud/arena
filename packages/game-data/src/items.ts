import type { ItemDef } from '@legends/shared';

/** Каталог предметов (оригинальные). Составные предметы дешевле, если нужные части уже куплены. */
const LIST: ItemDef[] = [
  { id: 'iron_blade', name: 'Железный клинок', description: '+18 атаки', cost: 350, flat: { attack: 18 } },
  { id: 'swift_boots', name: 'Лёгкие сапоги', description: '+12% скорости', cost: 300, mods: { moveSpeedPct: 0.12 } },
  { id: 'heart_stone', name: 'Каменное сердце', description: '+250 здоровья', cost: 300, flat: { hp: 250 } },
  { id: 'blue_vial', name: 'Синий флакон', description: '+200 маны', cost: 250, flat: { mana: 200 } },
  { id: 'scale_vest', name: 'Чешуйчатый жилет', description: '+14 брони', cost: 300, mods: { armor: 14 } },
  { id: 'wind_cloak', name: 'Плащ ветра', description: '+14 сопротивления магии', cost: 300, mods: { magicResist: 14 } },
  { id: 'quick_gloves', name: 'Быстрые перчатки', description: '+20% скорости атаки', cost: 350, mods: { attackSpeedPct: 0.2 } },
  { id: 'moss_ring', name: 'Мшистое кольцо', description: '+3 здоровья в секунду', cost: 250, mods: { regenHp: 3 } },
  { id: 'rune_charm', name: 'Рунный амулет', description: '8% быстрее перезарядка', cost: 400, mods: { cooldownReduction: 0.08 } },
  { id: 'blood_fang', name: 'Кровавый клык', description: '+30 атаки, 10% вампиризм', cost: 900, flat: { attack: 30 }, mods: { lifesteal: 0.1 }, from: ['iron_blade'] },
  { id: 'storm_edge', name: 'Лезвие бури', description: '+25 атаки, +30% скорости атаки', cost: 1000, flat: { attack: 25 }, mods: { attackSpeedPct: 0.3 }, from: ['iron_blade', 'quick_gloves'] },
  { id: 'titan_core', name: 'Ядро титана', description: '+600 здоровья, +20 брони', cost: 1100, flat: { hp: 600 }, mods: { armor: 20 }, from: ['heart_stone', 'scale_vest'] },
  { id: 'spirit_veil', name: 'Покров духа', description: '+400 здоровья, +25 сопротивления магии', cost: 1000, flat: { hp: 400 }, mods: { magicResist: 25 }, from: ['heart_stone', 'wind_cloak'] },
  { id: 'sage_crown', name: 'Корона мудреца', description: '+400 маны, 15% быстрее перезарядка', cost: 1000, flat: { mana: 400 }, mods: { cooldownReduction: 0.15 }, from: ['blue_vial', 'rune_charm'] },
  { id: 'gale_treads', name: 'Сапоги шторма', description: '+22% скорости, +8 брони', cost: 800, mods: { moveSpeedPct: 0.22, armor: 8 }, from: ['swift_boots', 'scale_vest'] },
  { id: 'war_banner', name: 'Знамя войны', description: '+45 атаки, +400 здоровья', cost: 1500, flat: { attack: 45, hp: 400 }, from: ['blood_fang', 'heart_stone'] },
];
export const ITEMS: Readonly<Record<string, ItemDef>> = Object.fromEntries(LIST.map((i) => [i.id, i]));
export const ITEM_LIST: readonly ItemDef[] = LIST;
