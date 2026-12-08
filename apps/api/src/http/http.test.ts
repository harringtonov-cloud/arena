import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { createPool, migrate, type Pool } from '../core/db';
import { createApi } from './app';

const URL = process.env.TEST_DATABASE_URL;
const KEY = 'internal-key-1234567890';
const uniq = () => 'H' + randomUUID().replace(/-/g, '').slice(0, 10);

describe.skipIf(!URL)('HTTP API (Nest + PostgreSQL)', { timeout: 30_000 }, () => {
  let app: INestApplication; let pool: Pool; let base: string;
  beforeAll(async () => {
    pool = createPool(URL!); await migrate(pool);
    app = await createApi({ jwtSecret: 'j'.repeat(40), internalKey: KEY, corsOrigin: '*', registerPerMinute: 1000 }, pool);
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1').replace('localhost', '127.0.0.1');
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, json: text ? JSON.parse(text) : null };
  };
  const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

  it('health', async () => { expect((await call('GET', '/health')).json).toEqual({ ok: true, service: 'api' }); });

  it('полный путь: регистрация → профиль → правка → вход → refresh → выход', async () => {
    const nick = uniq();
    const reg = await call('POST', '/auth/register', { nickname: nick, password: 'Надёжный-пароль-1' });
    expect(reg.status).toBe(201);
    const { tokens } = reg.json;
    const me = await call('GET', '/me', undefined, bearer(tokens.accessToken));
    expect(me.status).toBe(200); expect(me.json.nickname).toBe(nick); expect(me.json).not.toHaveProperty('password_hash');
    const patched = await call('PATCH', '/me', { avatar: 'a5' }, bearer(tokens.accessToken));
    expect(patched.json.avatar).toBe('a5');
    const login = await call('POST', '/auth/login', { nickname: nick, password: 'Надёжный-пароль-1' });
    expect(login.status).toBe(200);
    const ref = await call('POST', '/auth/refresh', { refreshToken: login.json.tokens.refreshToken });
    expect(ref.status).toBe(200); expect(ref.json.tokens.refreshToken).not.toBe(login.json.tokens.refreshToken);
    expect((await call('POST', '/auth/logout', { refreshToken: ref.json.tokens.refreshToken })).status).toBe(204);
    expect((await call('POST', '/auth/refresh', { refreshToken: ref.json.tokens.refreshToken })).status).toBe(401);
  });

  it('ошибки: неверные данные 400, занятый ник 409, неверный пароль 401, без токена 401, подделка токена 401', async () => {
    const nick = uniq();
    expect((await call('POST', '/auth/register', { nickname: 'a', password: 'Надёжный-пароль-1' })).status).toBe(400);
    expect((await call('POST', '/auth/register', {})).status).toBe(400);
    await call('POST', '/auth/register', { nickname: nick, password: 'Надёжный-пароль-1' });
    const dup = await call('POST', '/auth/register', { nickname: nick, password: 'Надёжный-пароль-1' });
    expect(dup.status).toBe(409); expect(dup.json.error.code).toBe('nickname_taken');
    expect((await call('POST', '/auth/login', { nickname: nick, password: 'неверный-пароль' })).status).toBe(401);
    expect((await call('GET', '/me')).status).toBe(401);
    expect((await call('GET', '/me', undefined, bearer('a.b.c'))).status).toBe(401);
    expect((await call('GET', '/unknown')).status).toBe(404);
  });

  it('публичный профиль не раскрывает id', async () => {
    const nick = uniq(); await call('POST', '/auth/register', { nickname: nick, password: 'Надёжный-пароль-1' });
    const p = await call('GET', `/players/${nick}`);
    expect(p.status).toBe(200); expect(p.json.nickname).toBe(nick); expect(p.json).not.toHaveProperty('id');
    expect((await call('GET', `/players/${uniq()}`)).status).toBe(404);
  });

  it('массовая регистрация с одного адреса упирается в лимит (429)', async () => {
    const strict = await createApi({ jwtSecret: 'j'.repeat(40), internalKey: KEY, corsOrigin: '*', registerPerMinute: 3 }, pool);
    await strict.listen(0, '127.0.0.1');
    const url = (await strict.getUrl()).replace('[::1]', '127.0.0.1').replace('localhost', '127.0.0.1');
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      const r = await fetch(url + '/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nickname: uniq(), password: 'Надёжный-пароль-1' }) });
      codes.push(r.status);
    }
    await strict.close();
    expect(codes.slice(0, 3)).toEqual([201, 201, 201]); expect(codes.slice(3).every((c) => c === 429)).toBe(true);
  });

  it('перебор пароля упирается в лимит (429)', async () => {
    const nick = uniq(); await call('POST', '/auth/register', { nickname: nick, password: 'Надёжный-пароль-1' });
    const codes: number[] = [];
    for (let i = 0; i < 13; i++) codes.push((await call('POST', '/auth/login', { nickname: nick, password: 'не-тот-' + i })).status);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes.slice(10).every((c) => c === 429)).toBe(true);
  });

  it('внутренний эндпоинт результата матча: нужен ключ, запись видна в истории', async () => {
    const reg = await call('POST', '/auth/register', { nickname: uniq(), password: 'Надёжный-пароль-1' });
    const id = reg.json.profile.id; const tok = reg.json.tokens.accessToken;
    const body = { matchId: randomUUID(), startedAt: new Date().toISOString(), durationS: 600, winner: 1, players: [{ accountId: id, heroId: 'mirela', team: 1, kills: 1, deaths: 2, gold: 2500, level: 8 }] };
    expect((await call('POST', '/internal/matches', body)).status).toBe(403);
    expect((await call('POST', '/internal/matches', body, { 'x-internal-key': 'wrong-key-1234567890' })).status).toBe(403);
    const ok = await call('POST', '/internal/matches', body, { 'x-internal-key': KEY });
    expect(ok.json).toEqual({ recorded: true });
    const hist = await call('GET', '/me/matches', undefined, bearer(tok));
    expect(hist.json).toHaveLength(1); expect(hist.json[0]).toMatchObject({ heroId: 'mirela', won: true });
    expect((await call('GET', '/me', undefined, bearer(tok))).json.stats.wins).toBe(1);
  });

  const mkUser = async () => { const nick = uniq(); const r = await call('POST', '/auth/register', { nickname: nick, password: 'Надёжный-пароль-1' }); return { nick, id: r.json.profile.id as string, h: bearer(r.json.tokens.accessToken) }; };

  it('друзья: запрос, встречный запрос принимает автоматически, список, удаление', async () => {
    const a = await mkUser(), b = await mkUser(), c = await mkUser();
    expect((await call('POST', '/friends/request', { nickname: a.nick }, a.h)).json.error.code).toBe('self');
    expect((await call('POST', '/friends/request', { nickname: b.nick }, a.h)).json).toEqual({ status: 'requested' });
    expect((await call('POST', '/friends/request', { nickname: b.nick }, a.h)).json.error.code).toBe('already_requested');
    expect((await call('GET', '/friends', undefined, b.h)).json.incoming.map((x: { nickname: string }) => x.nickname)).toEqual([a.nick]);
    expect((await call('POST', '/friends/accept', { nickname: a.nick }, b.h)).status).toBe(204);
    expect((await call('GET', '/friends', undefined, a.h)).json.friends.map((x: { nickname: string }) => x.nickname)).toEqual([b.nick]);
    expect((await call('POST', '/friends/request', { nickname: b.nick }, a.h)).json.error.code).toBe('already_friends');
    expect((await call('POST', '/friends/accept', { nickname: c.nick }, a.h)).json.error.code).toBe('no_request');
    await call('POST', '/friends/request', { nickname: a.nick }, c.h);
    expect((await call('POST', '/friends/request', { nickname: c.nick }, a.h)).json).toEqual({ status: 'accepted' });
    await call('POST', '/friends/remove', { nickname: a.nick }, b.h);
    expect((await call('GET', '/friends', undefined, a.h)).json.friends.map((x: { nickname: string }) => x.nickname)).toEqual([c.nick]);
    expect((await call('GET', '/friends')).status).toBe(401);
    expect((await call('POST', '/friends/request', { nickname: uniq() }, a.h)).status).toBe(404);
  });

  it('блокировка разрывает дружбу и запрещает запросы в обе стороны; видна игровому серверу', async () => {
    const a = await mkUser(), b = await mkUser();
    await call('POST', '/friends/request', { nickname: b.nick }, a.h); await call('POST', '/friends/accept', { nickname: a.nick }, b.h);
    expect((await call('POST', '/blocks', { nickname: b.nick }, a.h)).status).toBe(204);
    expect((await call('GET', '/friends', undefined, a.h)).json.friends).toEqual([]);
    expect((await call('POST', '/friends/request', { nickname: a.nick }, b.h)).json.error.code).toBe('blocked');
    expect((await call('GET', '/blocks', undefined, a.h)).json.map((x: { nickname: string }) => x.nickname)).toEqual([b.nick]);
    expect((await call('GET', `/internal/social/${b.id}`)).status).toBe(403);
    expect((await call('GET', `/internal/social/${b.id}`, undefined, { 'x-internal-key': KEY })).json.blockedBy).toEqual([a.id]);
    await call('POST', '/blocks/remove', { nickname: b.nick }, a.h);
    expect((await call('GET', `/internal/social/${b.id}`, undefined, { 'x-internal-key': KEY })).json.blockedBy).toEqual([]);
  });

  it('жалобы: проверка причины, дубль, свой ник; модерация через внутренний ключ (мут, бан, разбор)', async () => {
    const a = await mkUser(), b = await mkUser();
    expect((await call('POST', '/reports', { nickname: b.nick, reason: 'выдумка' }, a.h)).json.error.code).toBe('bad_reason');
    expect((await call('POST', '/reports', { nickname: a.nick, reason: 'abuse' }, a.h)).json.error.code).toBe('self');
    const r = await call('POST', '/reports', { nickname: b.nick, reason: 'abuse', details: 'оскорбления в чате' }, a.h);
    expect(r.status).toBe(201);
    expect((await call('POST', '/reports', { nickname: b.nick, reason: 'abuse' }, a.h)).json.error.code).toBe('duplicate');
    const k = { 'x-internal-key': KEY };
    expect((await call('GET', '/internal/reports')).status).toBe(403);
    expect((await call('GET', '/internal/reports', undefined, k)).json.some((x: { id: string; target: string }) => x.id === r.json.id && x.target === b.nick)).toBe(true);
    expect((await call('POST', '/internal/moderation', { nickname: b.nick, action: 'mute', minutes: 30 }, k)).status).toBe(200);
    expect((await call('GET', `/internal/social/${b.id}`, undefined, k)).json.mutedUntil).not.toBeNull();
    expect((await call('POST', '/internal/moderation', { nickname: b.nick, action: 'mute', minutes: 0 }, k)).json.error.code).toBe('bad_minutes');
    await call('POST', '/internal/moderation', { nickname: b.nick, action: 'unmute' }, k);
    expect((await call('GET', `/internal/social/${b.id}`, undefined, k)).json.mutedUntil).toBeNull();
    expect((await call('POST', '/internal/reports/resolve', { id: r.json.id, status: 'resolved' }, k)).status).toBe(204);
    expect((await call('POST', '/internal/reports/resolve', { id: r.json.id, status: 'resolved' }, k)).status).toBe(404);
    await call('POST', '/internal/moderation', { nickname: b.nick, action: 'ban' }, k);
    expect((await call('POST', '/auth/login', { nickname: b.nick, password: 'Надёжный-пароль-1' })).json.error.code).toBe('banned');
  });

  it('админ-панель: только для админов (роль из БД), обзор, игрок, наказания с журналом, защита админов', async () => {
    const adm = await mkUser(), user = await mkUser(), victim = await mkUser();
    for (const p of ['/admin/me', '/admin/overview', '/admin/reports', '/admin/log']) expect((await call('GET', p, undefined, user.h)).status).toBe(403);
    expect((await call('GET', '/admin/me')).status).toBe(401);
    await pool.query('update legends.accounts set is_admin = true where id = $1', [adm.id]);
    expect((await call('GET', '/admin/me', undefined, adm.h)).json).toEqual({ nickname: adm.nick });
    const ov = (await call('GET', '/admin/overview', undefined, adm.h)).json;
    expect(ov.accounts).toBeGreaterThanOrEqual(3); expect(ov.admins).toBeGreaterThanOrEqual(1);
    expect((await call('GET', `/admin/player?nickname=${victim.nick}`, undefined, adm.h)).json).toMatchObject({ nickname: victim.nick, banned: false, isAdmin: false });
    expect((await call('GET', `/admin/player?nickname=${uniq()}`, undefined, adm.h)).status).toBe(404);
    await call('POST', '/reports', { nickname: victim.nick, reason: 'abuse' }, user.h);
    const open = (await call('GET', '/admin/reports', undefined, adm.h)).json;
    const rep = open.find((x: { target: string }) => x.target === victim.nick);
    expect(rep).toBeTruthy();
    expect((await call('POST', '/admin/moderate', { nickname: victim.nick, action: 'mute', minutes: 15, reason: 'оскорбления' }, adm.h)).status).toBe(200);
    expect((await call('GET', `/admin/player?nickname=${victim.nick}`, undefined, adm.h)).json.mutedUntil).not.toBeNull();
    expect((await call('POST', '/admin/moderate', { nickname: victim.nick, action: 'взрыв' }, adm.h)).json.error.code).toBe('bad_action');
    expect((await call('POST', '/admin/reports/resolve', { id: rep.id, status: 'resolved' }, adm.h)).status).toBe(204);
    expect((await call('POST', '/admin/moderate', { nickname: adm.nick, action: 'ban' }, adm.h)).json.error.code).toBe('protected');
    expect((await call('POST', '/admin/moderate', { nickname: victim.nick, action: 'mute', minutes: 5 }, user.h)).status).toBe(403);
    const log = (await call('GET', '/admin/log', undefined, adm.h)).json;
    expect(log.slice(0, 2).map((x: { action: string }) => x.action)).toEqual(['report_resolved', 'mute']);
    expect(log[1]).toMatchObject({ admin: adm.nick, target: victim.nick, details: '15 мин · оскорбления' });
    await pool.query('update legends.accounts set is_admin = false where id = $1', [adm.id]);
    expect((await call('GET', '/admin/overview', undefined, adm.h)).status).toBe(403); // роль снята — доступ пропал сразу
  });

  it('первый администратор назначается по списку ников при запуске', async () => {
    const u = await mkUser();
    const app2 = await createApi({ jwtSecret: 'j'.repeat(40), internalKey: KEY, corsOrigin: '*', adminNicknames: [u.nick, uniq()] }, pool);
    await app2.close();
    expect((await call('GET', '/admin/me', undefined, u.h)).status).toBe(200);
  });
});
