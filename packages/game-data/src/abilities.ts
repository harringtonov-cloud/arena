import type { AbilityDef, AbilityEffect, CastShape, DamageType, PassiveDef } from '@legends/shared';

export interface HeroKit { passive: PassiveDef; abilities: [AbilityDef, AbilityDef, AbilityDef, AbilityDef] }

const dmg = (amount: number[], ratio: number, damageType: DamageType = 'physical'): AbilityEffect => ({ type: 'damage', to: 'enemies', amount, ratio, damageType });
const stun = (duration: number): AbilityEffect => ({ type: 'stun', to: 'enemies', duration });
const slow = (factor: number, duration: number): AbilityEffect => ({ type: 'slow', to: 'enemies', factor, duration });
const dash = (distance: number): AbilityEffect => ({ type: 'dash', to: 'self', distance });
const shield = (to: 'self' | 'allies', amount: number[], ratio: number, duration: number): AbilityEffect => ({ type: 'shield', to, amount, ratio, duration });
const heal = (to: 'self' | 'allies', amount: number[], ratio: number): AbilityEffect => ({ type: 'heal', to, amount, ratio });
const haste = (to: 'self' | 'allies', factor: number, duration: number): AbilityEffect => ({ type: 'speedBuff', to, factor, duration });

const ab = (
  id: string, name: string, description: string, shape: CastShape, range: number, radius: number,
  manaCost: number[], cooldown: number[], effects: AbilityEffect[],
): AbilityDef => ({ id, name, description, shape, range, radius, manaCost, cooldown, effects });

const CD = (a: number) => [a, a - 0.5, a - 1, a - 1.5];
const MP = (a: number) => [a, a + 5, a + 10, a + 15];
const ULT_CD = [60, 50, 40];

/** Наборы способностей. Числа — первый проход баланса (не выверены игровыми тестами). */
export const KITS: Record<string, HeroKit> = {
  gron: {
    passive: { id: 'gron-p', name: 'Каменная кожа', description: '+8 к броне и восстановление 4 ЗДР/с', mods: { armor: 8, regenHp: 4 } },
    abilities: [
      ab('gron-1', 'Удар щитом', 'Оглушает врагов перед собой.', 'line', 6, 1.6, MP(40), CD(9), [dmg([60, 100, 140, 180], 0.6), stun(0.7)]),
      ab('gron-2', 'Каменная стена', 'Щит и замедление врагов вокруг.', 'self', 0, 6, MP(50), CD(12), [shield('self', [150, 220, 290, 360], 0.5, 3), slow(0.4, 2)]),
      ab('gron-3', 'Рывок стража', 'Рывок вперёд с уроном.', 'point', 8, 3, MP(45), CD(10), [dash(8), dmg([70, 110, 150, 190], 0.6)]),
      ab('gron-4', 'Землетрясение', 'Урон и оглушение вокруг.', 'self', 0, 10, [100, 120, 140, 140], ULT_CD, [dmg([200, 300, 400], 0.8, 'magic'), stun(1.2)]),
    ],
  },
  renar: {
    passive: { id: 'renar-p', name: 'Кровь клинка', description: '8% похищения здоровья при атаках', mods: { lifesteal: 0.08 } },
    abilities: [
      ab('renar-1', 'Рассечение', 'Удар по линии перед героем.', 'line', 6, 1.8, MP(35), CD(7), [dmg([80, 120, 160, 200], 0.9)]),
      ab('renar-2', 'Боевой клич', 'Ускорение и щит.', 'self', 0, 0, MP(40), CD(11), [haste('self', 0.3, 3), shield('self', [100, 150, 200, 250], 0.4, 3)]),
      ab('renar-3', 'Выпад', 'Рывок с уроном.', 'point', 7, 2.5, MP(40), CD(9), [dash(7), dmg([70, 110, 150, 190], 0.8)]),
      ab('renar-4', 'Казнь', 'Мощный удар по одной цели.', 'unit', 7, 0, [90, 100, 110, 110], ULT_CD, [dmg([300, 450, 600], 1.5)]),
    ],
  },
  brax: {
    passive: { id: 'brax-p', name: 'Закалка', description: '+8% к здоровью', mods: { hpPct: 0.08 } },
    abilities: [
      ab('brax-1', 'Молот', 'Удар по области с замедлением.', 'point', 5, 3, MP(40), CD(8), [dmg([70, 110, 150, 190], 0.8), slow(0.35, 1.5)]),
      ab('brax-2', 'Кузнечный огонь', 'Огонь вокруг героя.', 'self', 0, 5, MP(45), CD(9), [dmg([60, 100, 140, 180], 0.6, 'magic')]),
      ab('brax-3', 'Рывок кузнеца', 'Рывок вперёд.', 'point', 8, 2.5, MP(35), CD(10), [dash(8), dmg([50, 90, 130, 170], 0.6)]),
      ab('brax-4', 'Крушитель', 'Сокрушительный удар по области.', 'point', 7, 5, [100, 110, 120, 120], ULT_CD, [dmg([250, 380, 520], 1.2), stun(1.3)]),
    ],
  },
  kaira: {
    passive: { id: 'kaira-p', name: 'Острые когти', description: '+10% к силе атаки', mods: { attackPct: 0.1 } },
    abilities: [
      ab('kaira-1', 'Теневой клинок', 'Бросок по линии.', 'line', 9, 1.4, MP(35), CD(6), [dmg([70, 110, 150, 190], 0.9)]),
      ab('kaira-2', 'Шаг тени', 'Мгновенный рывок.', 'point', 9, 0, MP(30), CD(9), [dash(9), haste('self', 0.25, 2)]),
      ab('kaira-3', 'Яд', 'Отравляет цель и замедляет.', 'unit', 8, 0, MP(40), CD(8), [dmg([60, 100, 140, 180], 0.7, 'magic'), slow(0.4, 2)]),
      ab('kaira-4', 'Казнь из тени', 'Огромный урон одной цели.', 'unit', 8, 0, [80, 90, 100, 100], ULT_CD, [dmg([350, 500, 700], 1.6)]),
    ],
  },
  zif: {
    passive: { id: 'zif-p', name: 'Лёгкий шаг', description: '+10% к скорости передвижения', mods: { moveSpeedPct: 0.1 } },
    abilities: [
      ab('zif-1', 'Вихрь клинков', 'Урон вокруг героя.', 'self', 0, 4, MP(35), CD(6), [dmg([60, 95, 130, 165], 0.8)]),
      ab('zif-2', 'Рывок', 'Быстрый бросок вперёд.', 'point', 8, 2, MP(30), CD(8), [dash(8), dmg([50, 80, 110, 140], 0.6)]),
      ab('zif-3', 'Подсечка', 'Замедляет врагов по линии.', 'line', 7, 1.6, MP(35), CD(8), [dmg([40, 70, 100, 130], 0.5), slow(0.5, 2)]),
      ab('zif-4', 'Буря клинков', 'Сильный урон вокруг.', 'self', 0, 7, [90, 100, 110, 110], ULT_CD, [dmg([260, 400, 540], 1.3)]),
    ],
  },
  eldris: {
    passive: { id: 'eldris-p', name: 'Хранитель пламени', description: 'Умения восстанавливаются на 10% быстрее', mods: { cooldownReduction: 0.1 } },
    abilities: [
      ab('eldris-1', 'Огненный шар', 'Шар огня по линии.', 'line', 10, 1.6, MP(50), CD(6), [dmg([90, 140, 190, 240], 1.4, 'magic')]),
      ab('eldris-2', 'Огненное кольцо', 'Область огня.', 'point', 9, 4, MP(60), CD(9), [dmg([80, 130, 180, 230], 1.2, 'magic'), slow(0.3, 1.5)]),
      ab('eldris-3', 'Огненный барьер', 'Щит героя.', 'self', 0, 0, MP(55), CD(12), [shield('self', [120, 180, 240, 300], 0.8, 3)]),
      ab('eldris-4', 'Метеор', 'Падающий метеор.', 'point', 11, 6, [120, 140, 160, 160], ULT_CD, [dmg([320, 480, 640], 2, 'magic'), stun(0.8)]),
    ],
  },
  saira: {
    passive: { id: 'saira-p', name: 'Холодный разум', description: '+4 к магическому сопротивлению и 10% ускорения умений', mods: { magicResist: 4, cooldownReduction: 0.1 } },
    abilities: [
      ab('saira-1', 'Ледяной шип', 'Шип по линии с замедлением.', 'line', 10, 1.5, MP(50), CD(6), [dmg([80, 130, 180, 230], 1.3, 'magic'), slow(0.35, 1.5)]),
      ab('saira-2', 'Заморозка', 'Область льда, кратко оглушает.', 'point', 9, 4, MP(60), CD(10), [dmg([70, 110, 150, 190], 1.0, 'magic'), stun(0.9)]),
      ab('saira-3', 'Ледяной доспех', 'Щит и замедление врагов рядом.', 'self', 0, 5, MP(55), CD(12), [shield('self', [120, 180, 240, 300], 0.7, 3), slow(0.3, 2)]),
      ab('saira-4', 'Снежная буря', 'Большая область урона и замедления.', 'point', 10, 8, [120, 140, 160, 160], ULT_CD, [dmg([280, 420, 560], 1.8, 'magic'), slow(0.5, 2.5)]),
    ],
  },
  orven: {
    passive: { id: 'orven-p', name: 'Быстрые руки', description: '+15% к скорости атаки', mods: { attackSpeedPct: 0.15 } },
    abilities: [
      ab('orven-1', 'Меткий выстрел', 'Дальний выстрел по линии.', 'line', 12, 1.2, MP(35), CD(6), [dmg([80, 125, 170, 215], 1.0)]),
      ab('orven-2', 'Перекат', 'Рывок и ускорение.', 'point', 6, 0, MP(30), CD(9), [dash(6), haste('self', 0.25, 2)]),
      ab('orven-3', 'Залп', 'Урон по области.', 'point', 10, 3, MP(40), CD(8), [dmg([60, 100, 140, 180], 0.8)]),
      ab('orven-4', 'Снайпер', 'Огромный урон по линии.', 'line', 16, 1.0, [90, 100, 110, 110], ULT_CD, [dmg([350, 520, 700], 1.8)]),
    ],
  },
  tala: {
    passive: { id: 'tala-p', name: 'Охотничий азарт', description: '+8% к силе атаки и 5% похищения здоровья', mods: { attackPct: 0.08, lifesteal: 0.05 } },
    abilities: [
      ab('tala-1', 'Стрела охотницы', 'Точный выстрел по цели.', 'unit', 11, 0, MP(35), CD(6), [dmg([85, 130, 175, 220], 1.0)]),
      ab('tala-2', 'Ловушка', 'Область замедления.', 'point', 9, 3, MP(40), CD(9), [dmg([50, 85, 120, 155], 0.6), slow(0.5, 2)]),
      ab('tala-3', 'Рывок лесов', 'Быстрый рывок.', 'point', 7, 0, MP(30), CD(9), [dash(7), haste('self', 0.2, 2)]),
      ab('tala-4', 'Град стрел', 'Много стрел по области.', 'point', 11, 7, [100, 110, 120, 120], ULT_CD, [dmg([260, 390, 520], 1.4), slow(0.3, 2)]),
    ],
  },
  mirela: {
    passive: { id: 'mirela-p', name: 'Свет рассвета', description: 'Восстановление 6 ЗДР/с', mods: { regenHp: 6 } },
    abilities: [
      ab('mirela-1', 'Луч света', 'Магический луч по линии.', 'line', 9, 1.4, MP(40), CD(6), [dmg([70, 110, 150, 190], 1.1, 'magic')]),
      ab('mirela-2', 'Исцеление', 'Лечит союзников рядом.', 'self', 0, 8, MP(60), CD(10), [heal('allies', [120, 180, 240, 300], 1.0)]),
      ab('mirela-3', 'Щит рассвета', 'Щит союзникам рядом.', 'self', 0, 8, MP(60), CD(12), [shield('allies', [100, 150, 200, 250], 0.8, 3)]),
      ab('mirela-4', 'Рассвет', 'Мощное лечение и ускорение союзников.', 'self', 0, 12, [120, 140, 160, 160], ULT_CD, [heal('allies', [300, 450, 600], 1.5), haste('allies', 0.25, 3)]),
    ],
  },
};
