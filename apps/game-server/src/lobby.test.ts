import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import { MSG, type Snapshot, type StartInfo, type RosterEntry } from '@legends/networking';
import { startServer, type RunningServer } from './server';
import { LOBBY_MSG, type MatchedInfo } from './lobby';

let srv: RunningServer; let port: number;
beforeAll(async () => {
  for (let i = 0; i < 20; i++) { port = 23000 + Math.floor(Math.random() * 2000); try { srv = await startServer(port, { queueWaitMs: 700 }); return; } catch { /* порт занят */ } }
  throw new Error('не удалось запустить сервер');
});
afterAll(async () => { await srv?.close(); });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 10000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('таймаут ожидания'); await sleep(25); } };

interface Player { client: Client; lobby: Room; matched: MatchedInfo | null; game: Room | null; start: StartInfo | null; snaps: Snapshot[]; roster: RosterEntry[] }
async function enter(name: string, heroId: string): Promise<Player> {
  const client = new Client(`ws://127.0.0.1:${port}`);
  const lobby = await client.joinOrCreate('lobby');
  const p: Player = { client, lobby, matched: null, game: null, start: null, snaps: [], roster: [] };
  lobby.onMessage(LOBBY_MSG.matched, (m: MatchedInfo) => { p.matched = m; });
  lobby.onMessage(LOBBY_MSG.status, () => {});
  lobby.send(LOBBY_MSG.queue, { heroId, name });
  return p;
}
async function toGame(p: Player, ticket?: string): Promise<void> {
  const room = await p.client.joinById(p.matched!.matchId, { ticket: ticket ?? p.matched!.ticket });
  p.game = room;
  room.onMessage(MSG.start, (m: StartInfo) => { p.start = m; });
  room.onMessage(MSG.snapshot, (m: Snapshot) => { p.snaps.push(m); if (p.snaps.length > 100) p.snaps.shift(); });
  room.onMessage(MSG.roster, (m: RosterEntry[]) => { p.roster = m; });
}

describe('лобби и подбор', () => {
  it('два игрока в очереди попадают в один матч на разные команды с выбранными героями', async () => {
    const a = await enter('Аня', 'gron'); const b = await enter('Борис', 'kaira');
    await until(() => a.matched !== null && b.matched !== null);
    expect(a.matched!.matchId).toBe(b.matched!.matchId);
    expect(a.matched!.ticket).not.toBe(b.matched!.ticket);
    expect(new Set([a.matched!.team, b.matched!.team]).size).toBe(2);
    expect(a.matched!.heroId).toBe('gron'); expect(b.matched!.heroId).toBe('kaira');
    await toGame(a); await toGame(b);
    await until(() => a.start !== null && b.start !== null && a.snaps.length > 3);
    expect(a.start!.slots).toHaveLength(10);
    expect(a.start!.slots.filter((s) => s.team === 0)).toHaveLength(5);
    expect(a.start!.slots.filter((s) => s.team === 1)).toHaveLength(5);
    expect(a.start!.slots.filter((s) => s.owner !== null)).toHaveLength(2);
    const mine = a.start!.slots.find((s) => s.owner === a.start!.owner)!;
    expect(mine.heroId).toBe('gron'); expect(mine.name).toBe('Аня');
    // героев в команде нет повторов
    for (const t of [0, 1]) { const hs = a.start!.slots.filter((s) => s.team === t).map((s) => s.heroId); expect(new Set(hs).size).toBe(5); }

    // уход одного игрока: его герой достаётся боту, второй видит это в составе
    b.game!.send(MSG.bye, {}); await b.game!.leave();
    await until(() => a.roster.filter((r) => r.owner >= 0).length === 1);
    expect(a.roster.find((r) => r.name === 'Борис')?.owner).toBe(-1);
    a.game!.send(MSG.bye, {}); await a.game!.leave(); await a.lobby.leave(); await b.lobby.leave();
  }, 30000);

  it('чужой/подделанный билет не пускает в матч', async () => {
    const a = await enter('Вика', 'orven');
    await until(() => a.matched !== null);
    let left = false;
    const client = new Client(`ws://127.0.0.1:${port}`);
    const room = await client.joinById(a.matched!.matchId, { ticket: 'подделка' });
    room.onLeave(() => { left = true; });
    await until(() => left, 5000);
    expect(left).toBe(true);
    await toGame(a); await until(() => a.start !== null);
    // повторное использование билета тоже запрещено
    let left2 = false;
    const room2 = await new Client(`ws://127.0.0.1:${port}`).joinById(a.matched!.matchId, { ticket: a.matched!.ticket });
    room2.onLeave(() => { left2 = true; });
    await until(() => left2, 5000);
    a.game!.send(MSG.bye, {}); await a.game!.leave(); await a.lobby.leave();
  }, 30000);

  it('отмена очереди: игрок не получает матч', async () => {
    const a = await enter('Гена', 'mirela');
    a.lobby.send(LOBBY_MSG.cancel, {});
    await sleep(1800);
    expect(a.matched).toBeNull();
    await a.lobby.leave();
  }, 15000);
});
