import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { verifyAccessToken } from '@legends/auth';
import { createPool, migrate, type Pool } from './db';
import { AccountsService } from './accounts';
import { AppError } from './validation';

const URL = process.env.TEST_DATABASE_URL;
const SECRET = 's'.repeat(40);
const uniq = () => 'T' + randomUUID().replace(/-/g, '').slice(0, 10);
const code = async (p: Promise<unknown>) => { try { await p; return 'ok'; } catch (e) { return e instanceof AppError ? e.code : 'other:' + String(e); } };

describe.skipIf(!URL)('аккаунты (реальный PostgreSQL)', { timeout: 30_000 }, () => {
  let pool: Pool; let svc: AccountsService;
  beforeAll(async () => { pool = createPool(URL!); await migrate(pool); svc = new AccountsService(pool, SECRET); });
  afterAll(async () => { await pool?.end(); });

  it('миграции идемпотентны', async () => { expect(await migrate(pool)).toEqual([]); });

  it('регистрация: профиль, токены, пароль не хранится открытым', async () => {
    const nick = uniq();
    const { tokens, profile } = await svc.register(nick, 'Надёжный-пароль-1');
    expect(profile.nickname).toBe(nick); expect(profile.level).toBe(1); expect(profile.stats.games).toBe(0);
    expect((await verifyAccessToken(SECRET, tokens.accessToken))?.sub).toBe(profile.id);
    const row = await pool.query('select password_hash from legends.accounts where id = $1', [profile.id]);
    expect(row.rows[0].password_hash).toMatch(/^scrypt\$/); expect(row.rows[0].password_hash).not.toContain('Надёжный');
    const rt = await pool.query('select token_hash from legends.refresh_tokens where account_id = $1', [profile.id]);
    expect(rt.rows[0].token_hash).not.toBe(tokens.refreshToken); // в базе только хэш
  });

  it('ник уникален без учёта регистра; плохие данные отклоняются', async () => {
    const nick = uniq();
    await svc.register(nick, 'Надёжный-пароль-1');
    expect(await code(svc.register(nick.toUpperCase(), 'Надёжный-пароль-1'))).toBe('nickname_taken');
    expect(await code(svc.register('a', 'Надёжный-пароль-1'))).toBe('bad_nickname');
    expect(await code(svc.register(uniq(), '123'))).toBe('bad_password');
  });

  it('вход: верный пароль, неверный пароль и несуществующий ник дают одну ошибку', async () => {
    const nick = uniq(); await svc.register(nick, 'Надёжный-пароль-1');
    expect((await svc.login(nick, 'Надёжный-пароль-1')).profile.nickname).toBe(nick);
    expect((await svc.login(nick.toLowerCase(), 'Надёжный-пароль-1')).profile.nickname).toBe(nick);
    expect(await code(svc.login(nick, 'не-тот-пароль'))).toBe('bad_credentials');
    expect(await code(svc.login(uniq(), 'Надёжный-пароль-1'))).toBe('bad_credentials');
    expect(await code(svc.login({}, 'x'))).toBe('bad_credentials');
  });

  it('заблокированный аккаунт не входит и не обновляет сессию', async () => {
    const nick = uniq(); const { tokens, profile } = await svc.register(nick, 'Надёжный-пароль-1');
    await pool.query('update legends.accounts set banned = true where id = $1', [profile.id]);
    expect(await code(svc.login(nick, 'Надёжный-пароль-1'))).toBe('banned');
    expect(await code(svc.refresh(tokens.refreshToken))).toBe('banned');
  });

  it('refresh: ротация; повторное использование старого токена отзывает всю цепочку', async () => {
    const { tokens } = await svc.register(uniq(), 'Надёжный-пароль-1');
    const t2 = await svc.refresh(tokens.refreshToken);
    expect(t2.refreshToken).not.toBe(tokens.refreshToken);
    expect(await code(svc.refresh(tokens.refreshToken))).toBe('refresh_reuse'); // украденный старый токен
    expect(await code(svc.refresh(t2.refreshToken))).toBe('refresh_reuse'); // новый тоже отозван
  });
  it('refresh: мусор и истёкший токен', async () => {
    expect(await code(svc.refresh('мусор'))).toBe('bad_refresh');
    expect(await code(svc.refresh(undefined))).toBe('bad_refresh');
    const { tokens, profile } = await svc.register(uniq(), 'Надёжный-пароль-1');
    await pool.query("update legends.refresh_tokens set expires_at = now() - interval '1 day' where account_id = $1", [profile.id]);
    expect(await code(svc.refresh(tokens.refreshToken))).toBe('bad_refresh');
  });
  it('logout отзывает сессию', async () => {
    const { tokens } = await svc.register(uniq(), 'Надёжный-пароль-1');
    await svc.logout(tokens.refreshToken);
    expect(await code(svc.refresh(tokens.refreshToken))).toBe('refresh_reuse');
  });

  it('профиль: смена ника и аватара, конфликт ников', async () => {
    const a = await svc.register(uniq(), 'Надёжный-пароль-1'), b = await svc.register(uniq(), 'Надёжный-пароль-1');
    const n2 = uniq();
    const p = await svc.updateProfile(a.profile.id, { nickname: n2, avatar: 'a7' });
    expect(p.nickname).toBe(n2); expect(p.avatar).toBe('a7');
    expect(await code(svc.updateProfile(b.profile.id, { nickname: n2 }))).toBe('nickname_taken');
    expect(await code(svc.updateProfile(a.profile.id, { avatar: 'evil' }))).toBe('bad_avatar');
    const pub = await svc.publicProfile(n2);
    expect(pub.nickname).toBe(n2); expect('id' in pub).toBe(false);
    expect(await code(svc.publicProfile(uniq()))).toBe('not_found');
  });

  it('результат матча: статистика, опыт, история; повторная отправка идемпотентна', async () => {
    const a = await svc.register(uniq(), 'Надёжный-пароль-1'), b = await svc.register(uniq(), 'Надёжный-пароль-1');
    const matchId = randomUUID();
    const res = { matchId, startedAt: new Date().toISOString(), durationS: 900, winner: 0 as const, players: [
      { accountId: a.profile.id, heroId: 'gron', team: 0 as const, kills: 5, deaths: 2, gold: 4000, level: 10 },
      { accountId: b.profile.id, heroId: 'kaira', team: 1 as const, kills: 3, deaths: 5, gold: 3000, level: 9 },
      { accountId: randomUUID(), heroId: 'orven', team: 1 as const, kills: 0, deaths: 0, gold: 0, level: 1 }, // неизвестный аккаунт игнорируется
    ] };
    expect(await svc.recordMatch(res)).toEqual({ recorded: true });
    expect(await svc.recordMatch(res)).toEqual({ recorded: false });
    const pa = await svc.profile(a.profile.id), pb = await svc.profile(b.profile.id);
    expect(pa.stats).toMatchObject({ games: 1, wins: 1, kills: 5, deaths: 2 }); expect(pa.xp).toBe(70);
    expect(pb.stats).toMatchObject({ games: 1, wins: 0 }); expect(pb.xp).toBe(31);
    const h = await svc.history(a.profile.id);
    expect(h).toHaveLength(1); expect(h[0]).toMatchObject({ matchId, heroId: 'gron', won: true, xpGain: 70, kills: 5 });
    expect(pa.stats.heroes[0]).toEqual({ heroId: 'gron', games: 1, wins: 1 });
  });
  it('некорректный результат матча отклоняется', async () => {
    const base = { matchId: randomUUID(), startedAt: new Date().toISOString(), durationS: 10, winner: 0 as const, players: [] };
    expect(await code(svc.recordMatch({ ...base, matchId: 'x' }))).toBe('bad_match');
    expect(await code(svc.recordMatch({ ...base, winner: 2 as 0 }))).toBe('bad_match');
    expect(await code(svc.recordMatch({ ...base, startedAt: 'вчера' }))).toBe('bad_match');
    expect(await code(svc.recordMatch({ ...base, players: [{ accountId: randomUUID(), heroId: 'a', team: 0, kills: -1, deaths: 0, gold: 0, level: 1 }] }))).toBe('bad_match');
  });
});
