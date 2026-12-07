export class AppError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

export const AVATARS = Array.from({ length: 12 }, (_, i) => `a${i + 1}`);
const WEAK = new Set(['password', '12345678', '123456789', 'qwertyui', '11111111', 'password1', 'qwerty123', 'iloveyou']);

export function validateNickname(v: unknown): string {
  if (typeof v !== 'string') throw new AppError(400, 'bad_nickname', 'Ник обязателен');
  const n = v.trim();
  if (!/^[\p{L}\p{N}_-]{3,16}$/u.test(n)) throw new AppError(400, 'bad_nickname', 'Ник: 3–16 символов — буквы, цифры, _ и -');
  return n;
}
export function validatePassword(v: unknown, nickname?: string): string {
  if (typeof v !== 'string' || v.length < 8 || v.length > 128) throw new AppError(400, 'bad_password', 'Пароль: от 8 до 128 символов');
  if (WEAK.has(v.toLowerCase()) || (nickname && v.toLowerCase() === nickname.toLowerCase())) throw new AppError(400, 'weak_password', 'Слишком простой пароль');
  return v;
}
export function validateAvatar(v: unknown): string {
  if (typeof v !== 'string' || !AVATARS.includes(v)) throw new AppError(400, 'bad_avatar', 'Нет такого аватара');
  return v;
}
