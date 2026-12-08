import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import { MSG, type Snapshot, type StartInfo } from '@legends/networking';
import { startServer, type RunningServer } from './server';
import { serverStats } from './room';

let srv: RunningServer; let port: number;
beforeAll(async () => {
  for (let i = 0; i < 20; i++) { port = 21000 + Math.floor(Math.random() * 2000); try { srv = await startServer(port); return; } catch { /* порт занят */ } }
  throw new Error('не удалось запустить сервер');
});
afterAll(async () => { await srv?.close(); });

interface Conn { room: Room; start: StartInfo | null; snaps: Snapshot[] }
async function join(heroId: string, name: string): Promise<Conn> {
  const client = new Client(`ws://127.0.0.1:${port}`);
  const room = await client.joinOrCreate('match', { heroId, name });
  const c: Conn = { room, start: null, snaps: [] };
  room.onMessage(MSG.start, (m: StartInfo) => { c.start = m; });
  room.onMessage(MSG.snapshot, (m: Snapshot) => { c.snaps.push(m); if (c.snaps.length > 200) c.snaps.shift(); });
  room.onMessage(MSG.roster, () => {});
  return c;
}
const until = async (f: () => boolean, ms = 8000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('таймаут ожидания'); await new Promise((r) => setTimeout(r, 25)); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Последние известные данные по дельта-снимкам: ищем героя и юнита, шагая от новых снимков к старым. */
const lastHero = (c: Conn, owner: number) => { for (let i = c.snaps.length - 1; i >= 0; i--) { const h = c.snaps[i]!.heroes.find((x) => x.o === owner); if (h) return h; } return undefined; };
const lastUnit = (c: Conn, id: number) => { for (let i = c.snaps.length - 1; i >= 0; i--) { const t = c.snaps[i]!.units.find((u) => u[0] === id); if (t) return t; } return undefined; };
const myPos = (c: Conn) => { const h = lastHero(c, c.start!.owner)!; const t = lastUnit(c, h.id)!; return { x: t[3] / 10, y: t[4] / 10, hp: t[5], id: h.id }; };

describe('сетевая комната', () => {
  it('/health отвечает', async () => {
    const r = await fetch(`http://127.0.0.1:${port}/health`);
    expect(await r.json()).toEqual({ ok: true, service: 'game-server' });
  });

  it('вход: приходит start с 10 слотами, затем поток снимков ~15 Гц', async () => {
    const c = await join('gron', 'Тест1');
    await until(() => c.start !== null && c.snaps.length >= 10);
    expect(c.start!.slots).toHaveLength(10);
    expect(c.start!.slots.filter((s) => s.owner !== null)).toHaveLength(1);
    const a = c.snaps[0]!, b = c.snaps[c.snaps.length - 1]!;
    const hz = (c.snaps.length - 1) / (b.time - a.time);
    expect(hz).toBeGreaterThan(10); expect(hz).toBeLessThan(20);
    expect(c.start!.slots.find((s) => s.owner === c.start!.owner)!.heroId).toBe('gron');
    c.room.send(MSG.bye, {}); await c.room.leave();
  }, 15000);

  it('авторитетное движение: команда move двигает героя на сервере, ack растёт', async () => {
    const c = await join('orven', 'Тест2');
    await until(() => c.snaps.length >= 3);
    const p0 = myPos(c);
    c.room.send(MSG.command, { type: 'move', seq: 5, target: { x: 100, y: 100 } });
    await sleep(1500);
    const p1 = myPos(c);
    expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeGreaterThan(3);
    expect(c.snaps[c.snaps.length - 1]!.ack).toBe(5);
    c.room.send(MSG.bye, {}); await c.room.leave();
  }, 15000);

  it('некорректные команды отклоняются и не двигают героя', async () => {
    const c = await join('gron', 'Тест3');
    await until(() => c.snaps.length >= 3);
    const p0 = myPos(c); const inv0 = serverStats.invalid;
    for (const bad of [{ type: 'move', seq: 1, target: { x: 9999, y: 1 } }, { type: 'hack', seq: 2 }, 'мусор', null, { type: 'move', seq: 3, target: { x: NaN, y: 1 } }])
      c.room.send(MSG.command, bad);
    await sleep(600);
    expect(serverStats.invalid - inv0).toBeGreaterThanOrEqual(4);
    const p1 = myPos(c);
    expect(Math.hypot(p1.x - p0.x, p1.y - p0.y)).toBeLessThan(0.5);
    c.room.send(MSG.bye, {}); await c.room.leave();
  }, 15000);

  it('флуд команд упирается в лимит частоты, сервер остаётся живым', async () => {
    const c = await join('gron', 'Тест4');
    await until(() => c.snaps.length >= 3);
    const rl0 = serverStats.rateLimited;
    for (let i = 0; i < 400; i++) c.room.send(MSG.command, { type: 'move', seq: i, target: { x: 50 + (i % 40), y: 150 } });
    await sleep(800);
    expect(serverStats.rateLimited - rl0).toBeGreaterThan(100);
    const n = c.snaps.length; await sleep(500);
    expect(c.snaps.length).toBeGreaterThan(n);
    c.room.send(MSG.bye, {}); await c.room.leave();
  }, 15000);

  it('два игрока в одном матче на разных командах видят друг друга', async () => {
    const a = await join('gron', 'Игрок А'); const b = await join('kaira', 'Игрок Б');
    await until(() => a.snaps.length > 3 && b.snaps.length > 3 && a.start !== null && b.start !== null);
    expect(a.start!.owner).not.toBe(b.start!.owner);
    const owners = [...new Set(b.snaps.flatMap((x) => x.heroes).filter((h) => h.o >= 0).map((h) => h.o))].sort();
    expect(owners).toEqual([a.start!.owner, b.start!.owner].sort());
    const teams = [a, b].map((c) => c.start!.slots.find((x) => x.owner === c.start!.owner)!.team);
    expect(new Set(teams).size).toBe(2);
    a.room.send(MSG.bye, {}); b.room.send(MSG.bye, {}); await a.room.leave(); await b.room.leave();
  }, 15000);

  it('переподключение: после обрыва игрок возвращается на своего героя', async () => {
    const client = new Client(`ws://127.0.0.1:${port}`);
    const room = await client.joinOrCreate('match', { heroId: 'tala', name: 'Реконнект' });
    let owner = -1; room.onMessage(MSG.start, (m: StartInfo) => { owner = m.owner; });
    room.onMessage(MSG.snapshot, () => {}); room.onMessage(MSG.roster, () => {});
    await until(() => owner > 0);
    const token = room.reconnectionToken; const before = owner;
    const rc0 = serverStats.reconnects;
    await room.leave(false); // обрыв без осознанного выхода
    await sleep(300);
    const back = await client.reconnect(token);
    let owner2 = -1; back.onMessage(MSG.start, (m: StartInfo) => { owner2 = m.owner; });
    back.onMessage(MSG.snapshot, () => {}); back.onMessage(MSG.roster, () => {});
    await until(() => owner2 > 0);
    expect(owner2).toBe(before); expect(serverStats.reconnects).toBe(rc0 + 1);
    back.send(MSG.bye, {}); await back.leave();
  }, 20000);
});
