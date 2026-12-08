import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client, type Room } from '@colyseus/sdk';
import { matchMaker } from 'colyseus';
import { signAccessToken } from '@legends/auth';
import type { MatchSim } from '@legends/game-core';
import { MSG, type StartInfo } from '@legends/networking';
import { startServer, type RunningServer } from './server';
import { LOBBY_MSG, type MatchedInfo } from './lobby';
import type { MatchReport } from './report';

const SECRET = 'g'.repeat(40), KEY = 'internal-key-1234567890';
let srv: RunningServer; let port: number;
const reports: { key?: string; body: MatchReport }[] = [];
let apiClose: () => Promise<unknown>;

beforeAll(async () => {
  const api = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => { if (req.method !== 'POST') { res.writeHead(404).end(); return; } reports.push({ key: req.headers['x-internal-key'] as string, body: JSON.parse(raw) }); res.writeHead(200).end('{"recorded":true}'); });
  });
  await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
  apiClose = () => new Promise((r) => api.close(r));
  const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  for (let i = 0; i < 20; i++) {
    port = 25000 + Math.floor(Math.random() * 2000);
    try { srv = await startServer(port, { queueWaitMs: 500 }, { jwtSecret: SECRET, report: { apiUrl, internalKey: KEY }, allowGuests: false }); return; } catch { /* порт занят */ }
  }
  throw new Error('не удалось запустить сервер');
});
afterAll(async () => { await srv?.close(); await apiClose?.(); });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 10000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('таймаут ожидания'); await sleep(25); } };

describe('аккаунты в лобби и отправка результата', () => {
  it('гость отклонён, неверный токен отклонён', async () => {
    const lobby = await new Client(`ws://127.0.0.1:${port}`).joinOrCreate('lobby');
    const msgs: { error?: string }[] = []; lobby.onMessage(LOBBY_MSG.status, (m: { error?: string }) => msgs.push(m)); lobby.onMessage(LOBBY_MSG.matched, () => msgs.push({ error: 'matched!' }));
    lobby.send(LOBBY_MSG.queue, { heroId: 'gron', name: 'Гость' });
    lobby.send(LOBBY_MSG.queue, { heroId: 'gron', token: 'a.b.c' });
    await until(() => msgs.length >= 2);
    expect(msgs.map((m) => m.error)).toEqual(['login_required', 'bad_token']);
    await sleep(1200); expect(msgs.some((m) => m.error === 'matched!')).toBe(false);
    await lobby.leave();
  }, 15000);

  it('игрок с токеном: ник из аккаунта; по окончании матча результат уходит в API с ключом', async () => {
    const accountId = randomUUID();
    const token = await signAccessToken(SECRET, { sub: accountId, nick: 'Аккаунт1' });
    const client = new Client(`ws://127.0.0.1:${port}`);
    const lobby = await client.joinOrCreate('lobby');
    let matched: MatchedInfo | null = null; lobby.onMessage(LOBBY_MSG.matched, (m: MatchedInfo) => { matched = m; }); lobby.onMessage(LOBBY_MSG.status, () => {});
    lobby.send(LOBBY_MSG.queue, { heroId: 'orven', name: 'Подмена', token });
    await until(() => matched !== null);
    const game: Room = await client.joinById(matched!.matchId, { ticket: matched!.ticket });
    let start: StartInfo | null = null; game.onMessage(MSG.start, (m: StartInfo) => { start = m; }); game.onMessage(MSG.snapshot, () => {}); game.onMessage(MSG.roster, () => {});
    await until(() => start !== null);
    expect(start!.slots.find((s) => s.owner === start!.owner)!.name).toBe('Аккаунт1'); // имя берётся из токена, а не из сообщения

    // принудительно завершаем матч: сносим башни команды 1 и ядро
    const room = matchMaker.getLocalRoomById(matched!.matchId) as unknown as { matchSim: MatchSim };
    const sim = room.matchSim;
    for (const u of sim.units.filter((x) => x.kind === 'tower' && x.team === 1).sort((a, b) => (a.tier! - b.tier!))) sim.dealDamage(null, u, 1e9, 'true');
    sim.dealDamage(null, sim.units.find((x) => x.kind === 'core' && x.team === 1)!, 1e9, 'true');
    await until(() => reports.length > 0, 8000);
    const r = reports[0]!;
    expect(r.key).toBe(KEY);
    expect(r.body.winner).toBe(0);
    expect(r.body.players).toHaveLength(1);
    expect(r.body.players[0]).toMatchObject({ accountId, heroId: 'orven', team: expect.any(Number) });
    expect(r.body.matchId).toMatch(/^[0-9a-f-]{36}$/);
    game.send(MSG.bye, {}); await game.leave(); await lobby.leave();
  }, 30000);
});
