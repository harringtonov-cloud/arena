import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client, type Room } from '@colyseus/sdk';
import { matchMaker } from 'colyseus';
import { signAccessToken } from '@legends/auth';
import { MSG, type StartInfo } from '@legends/networking';
import { startServer, type RunningServer } from './server';
import { LOBBY_MSG, type MatchedInfo } from './lobby';
import { cleanChat, parseBlocklist } from './chat';
import { ModerationClient } from './moderation';

const SECRET = 'g'.repeat(40), KEY = 'internal-key-1234567890';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 10000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('таймаут ожидания'); await sleep(25); } };

describe('очистка чата', () => {
  it('убирает ссылки, управляющие символы, лишние пробелы, режет длину и маскирует запрещённые слова', () => {
    expect(cleanChat('  привет\u0000   всем  ')).toBe('привет всем');
    expect(cleanChat('заходи на https://evil.example/x сейчас')).toBe('заходи на *** сейчас');
    expect(cleanChat('ты Плохо играешь', ['плохо'])).toBe('ты ***** играешь');
    expect(cleanChat('a'.repeat(500))).toHaveLength(120);
    expect(cleanChat('   ')).toBeNull(); expect(cleanChat(42)).toBeNull();
    expect(parseBlocklist('аа, бббб ,ввв')).toEqual(['бббб', 'ввв']);
  });
});

describe('кэш модерации', () => {
  it('кэширует ответ API и держится за последнее значение при сбое', async () => {
    let calls = 0, fail = false;
    const f = (async () => { calls++; if (fail) throw new Error('down'); return new Response(JSON.stringify({ mutedUntil: null, banned: false, blockedBy: ['x'] })); }) as unknown as typeof fetch;
    const mc = new ModerationClient({ apiUrl: 'http://x', internalKey: KEY }, 1000, f);
    expect((await mc.status('a', 0)).blockedBy).toEqual(['x']);
    await mc.status('a', 500); expect(calls).toBe(1);
    fail = true;
    expect((await mc.status('a', 2000)).blockedBy).toEqual(['x']);
    expect(mc.isMuted({ mutedUntil: new Date(Date.now() + 60000).toISOString(), banned: false, blockedBy: [] })).toBe(true);
  });
});

describe('пати и чат на сервере', () => {
  let srv: RunningServer; let port: number; let apiClose: () => Promise<unknown>;
  const status = new Map<string, { mutedUntil: string | null; banned: boolean; blockedBy: string[] }>();
  beforeAll(async () => {
    const api = createServer((req, res) => {
      const m = /\/internal\/social\/(.+)$/.exec(req.url ?? '');
      if (m && req.headers['x-internal-key'] === KEY) { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(status.get(decodeURIComponent(m[1]!)) ?? { mutedUntil: null, banned: false, blockedBy: [] })); return; }
      res.writeHead(200).end('{"recorded":true}');
    });
    await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
    apiClose = () => new Promise((r) => api.close(r));
    const apiUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
    for (let i = 0; i < 20; i++) {
      port = 27000 + Math.floor(Math.random() * 2000);
      try { srv = await startServer(port, { queueWaitMs: 400 }, { jwtSecret: SECRET, report: { apiUrl, internalKey: KEY }, allowGuests: true }); return; } catch { /* порт занят */ }
    }
    throw new Error('не удалось запустить сервер');
  });
  afterAll(async () => { await srv?.close(); await apiClose?.(); });

  const url = () => `ws://127.0.0.1:${port}`;
  it('пати: создать, войти по коду, лишний не влезает, неверный код', async () => {
    const a = await new Client(url()).joinOrCreate('lobby'), b = await new Client(url()).joinOrCreate('lobby');
    const sa: { code?: string; size?: number; error?: string }[] = [], sb: { code?: string; size?: number; error?: string }[] = [];
    a.onMessage(LOBBY_MSG.partyState, (m) => sa.push(m)); b.onMessage(LOBBY_MSG.partyState, (m) => sb.push(m));
    a.send(LOBBY_MSG.party, { op: 'create' });
    await until(() => sa.length > 0);
    const code = sa[0]!.code!; expect(code).toMatch(/^[A-Z0-9]{4}$/); expect(sa[0]!.size).toBe(1);
    b.send(LOBBY_MSG.party, { op: 'join', code: 'ZZZZ' }); await until(() => sb.length > 0); expect(sb[0]!.error).toBe('no_party');
    b.send(LOBBY_MSG.party, { op: 'join', code: code.toLowerCase() });
    await until(() => sb.some((x) => x.size === 2)); await until(() => sa.some((x) => x.size === 2));
    b.send(LOBBY_MSG.party, { op: 'leave' }); await until(() => sa.some((x) => x.size === 1 && sa.length > 1));
    await a.leave(); await b.leave();
  });

  it('участники пати попадают в одну команду; чат: команда видит, соперник нет; мут и блокировка работают', async () => {
    const mk = async (nick: string) => ({ nick, id: randomUUID(), token: '' });
    const users = await Promise.all(['Аа1', 'Бб2', 'Вв3', 'Гг4'].map(mk));
    for (const u of users) u.token = await signAccessToken(SECRET, { sub: u.id, nick: u.nick });
    const lobbies = await Promise.all(users.map(() => new Client(url()).joinOrCreate('lobby')));
    const matched: (MatchedInfo | undefined)[] = users.map(() => undefined);
    const pcode: { code?: string }[] = users.map(() => ({}));
    lobbies.forEach((l, i) => { l.onMessage(LOBBY_MSG.matched, (m: MatchedInfo) => { matched[i] = m; }); l.onMessage(LOBBY_MSG.partyState, (m: { code?: string }) => { if (m.code) pcode[i]!.code = m.code; }); });
    // пользователи 0 и 1 — пати; 2 и 3 — одиночки
    lobbies[0]!.send(LOBBY_MSG.party, { op: 'create' }); await until(() => !!pcode[0]!.code);
    lobbies[1]!.send(LOBBY_MSG.party, { op: 'join', code: pcode[0]!.code }); await until(() => !!pcode[1]!.code);
    users.forEach((u, i) => lobbies[i]!.send(LOBBY_MSG.queue, { heroId: '', name: u.nick, token: u.token, ...(i < 2 ? { party: pcode[0]!.code } : {}) }));
    await until(() => matched.every(Boolean));
    expect(matched[0]!.team).toBe(matched[1]!.team);
    expect(new Set(matched.map((m) => m!.matchId)).size).toBe(1);

    // Игрок 2 блокирует игрока 0, игрок 3 в муте (статус задан до входа: сервер прогревает кэш при входе): он не должен видеть его сообщений
    status.set(users[0]!.id, { mutedUntil: null, banned: false, blockedBy: [users[2]!.id] });
    status.set(users[3]!.id, { mutedUntil: new Date(Date.now() + 600000).toISOString(), banned: false, blockedBy: [] });
    const sameTeam = (i: number, j: number) => matched[i]!.team === matched[j]!.team;
    const rooms: Room[] = []; const chats: { from: string; text: string; system?: boolean }[][] = users.map(() => []);
    for (let i = 0; i < users.length; i++) {
      const r = await new Client(url()).joinById(matched[i]!.matchId, { ticket: matched[i]!.ticket });
      r.onMessage(MSG.start, (_: StartInfo) => {}); r.onMessage(MSG.snapshot, () => {}); r.onMessage(MSG.roster, () => {});
      r.onMessage(MSG.chat, (m: { from: string; text: string; system?: boolean }) => chats[i]!.push(m));
      rooms.push(r);
    }
    await sleep(300);
    rooms[0]!.send(MSG.chat, { text: 'всем привет', scope: 'all' });
    await until(() => chats[1]!.length > 0);
    await sleep(300);
    expect(chats[0]!.some((m) => m.text === 'всем привет')).toBe(true); // свои сообщения видны
    expect(chats[1]!.some((m) => m.text === 'всем привет')).toBe(true); // напарник по пати
    expect(chats[2]!.some((m) => m.text === 'всем привет')).toBe(false); // заблокировал отправителя
    // команда: сообщение игрока 1 с областью team не должно дойти до другой команды
    rooms[1]!.send(MSG.chat, { text: 'только свои', scope: 'team' });
    await sleep(600);
    expect(chats[0]!.some((m) => m.text === 'только свои')).toBe(true);
    for (const j of [2, 3]) if (!sameTeam(1, j)) expect(chats[j]!.some((m) => m.text === 'только свои')).toBe(false);
    // мут: игрок 3 получает системное сообщение и его текст никому не уходит
    rooms[3]!.send(MSG.chat, { text: 'мутный текст', scope: 'all' });
    await until(() => chats[3]!.some((m) => m.system));
    await sleep(300);
    expect(chats.some((c, i) => i !== 3 && c.some((m) => m.text === 'мутный текст'))).toBe(false);
    for (const r of rooms) void r.leave(); for (const l of lobbies) void l.leave();
  });
});
