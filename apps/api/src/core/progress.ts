/** Уровень аккаунта по опыту: 1 + floor(sqrt(xp / 100)). */
export const accountLevel = (xp: number): number => 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 100));
export const xpForLevel = (level: number): number => (level - 1) ** 2 * 100;
/** Опыт аккаунта за матч: победа 60, поражение 25, плюс 2 за убийство (не больше 40). */
export const matchXp = (won: boolean, kills: number): number => (won ? 60 : 25) + Math.min(40, Math.max(0, kills) * 2);
