import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword } from './password';
import { validateNickname, validatePassword, validateAvatar, AppError } from './validation';
import { accountLevel, xpForLevel, matchXp } from './progress';

describe('пароли (scrypt)', () => {
  it('хэш проверяется, соль уникальна, чужой пароль не подходит', async () => {
    const h1 = await hashPassword('Секретный-пароль-1'), h2 = await hashPassword('Секретный-пароль-1');
    expect(h1).not.toBe(h2); expect(h1.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('Секретный-пароль-1', h1)).toBe(true);
    expect(await verifyPassword('Секретный-пароль-2', h1)).toBe(false);
  });
  it('повреждённый хэш не пропускает и не падает', async () => {
    for (const bad of ['', 'x', 'scrypt$1$2', 'bcrypt$a$b$c$d$e', 'scrypt$0$8$1$AA==$AA==', 'scrypt$999999999$8$1$AA==$AA=='])
      expect(await verifyPassword('x', bad)).toBe(false);
  });
});

describe('валидация', () => {
  const code = (f: () => unknown) => { try { f(); return 'ok'; } catch (e) { return e instanceof AppError ? e.code : 'other'; } };
  it('ник', () => {
    expect(validateNickname('  Аня_1 ')).toBe('Аня_1');
    for (const bad of ['ab', 'a'.repeat(17), 'a b', 'a<b>c', '', 5, null]) expect(code(() => validateNickname(bad))).toBe('bad_nickname');
  });
  it('пароль', () => {
    expect(code(() => validatePassword('коротко'))).toBe('bad_password');
    expect(code(() => validatePassword('password'))).toBe('weak_password'); expect(code(() => validatePassword('Хорошо-и-длинно'))).toBe('ok');
    expect(code(() => validatePassword('12345678'))).toBe('weak_password');
    expect(code(() => validatePassword('Hunter-Hunter', 'hunter-hunter'))).toBe('weak_password');
    expect(code(() => validatePassword('x'.repeat(129)))).toBe('bad_password');
  });
  it('аватар', () => { expect(validateAvatar('a3')).toBe('a3'); expect(code(() => validateAvatar('hack'))).toBe('bad_avatar'); });
});

describe('прогресс', () => {
  it('уровни растут от опыта и обратимы', () => {
    expect(accountLevel(0)).toBe(1); expect(accountLevel(99)).toBe(1); expect(accountLevel(100)).toBe(2); expect(accountLevel(400)).toBe(3);
    for (let l = 1; l < 20; l++) expect(accountLevel(xpForLevel(l))).toBe(l);
  });
  it('опыт за матч', () => {
    expect(matchXp(true, 0)).toBe(60); expect(matchXp(false, 0)).toBe(25); expect(matchXp(true, 100)).toBe(100); expect(matchXp(false, -5)).toBe(25);
  });
});
