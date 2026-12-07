import { Room, matchMaker, type Client } from 'colyseus';
import { randomBytes } from 'node:crypto';
import { HEROES } from '@legends/game-data';
import { DEFAULT_QUEUE, queueStatus, tryFormMatch, type QueueConfig, type QueueEntry } from './queue';
import { cleanName } from './room';
import { verifyAccessToken } from '@legends/auth';
import { gameServerConfig } from './config';
import type { GameOptions } from './game';

export const LOBBY_MSG = { queue: 'queue', cancel: 'cancel', status: 'lobby', matched: 'matched' } as const;
export interface MatchedInfo { matchId: string; ticket: string; team: 0 | 1; heroId: string }
export const lobbyStats = { matches: 0, queued: 0 };

/** Лобби: очередь на матч. Когда пора, создаёт комнату `game` и раздаёт игрокам билеты. */
export class LobbyRoom extends Room {
  override maxClients = 500;
  private queue = new Map<string, QueueEntry>();
  private cfg: QueueConfig = { ...DEFAULT_QUEUE, heroIds: HEROES.map((h) => h.id) };
  private forming = false;

  override onCreate(options?: Partial<Omit<QueueConfig, 'heroIds'>>): void {
    this.cfg = { ...this.cfg, ...options };
    this.onMessage(LOBBY_MSG.queue, async (client, m: { heroId?: unknown; name?: unknown; token?: unknown }) => {
      let accountId: string | undefined; let nick = cleanName(m?.name);
      if (typeof m?.token === 'string' && m.token && gameServerConfig.jwtSecret) {
        const claims = await verifyAccessToken(gameServerConfig.jwtSecret, m.token);
        if (!claims) { client.send(LOBBY_MSG.status, { error: 'bad_token', queued: 0, waitLeftMs: 0 }); return; }
        accountId = claims.sub; nick = claims.nick;
      } else if (!gameServerConfig.allowGuests) { client.send(LOBBY_MSG.status, { error: 'login_required', queued: 0, waitLeftMs: 0 }); return; }
      const heroId = typeof m?.heroId === 'string' ? m.heroId : '';
      if (!this.queue.has(client.sessionId)) lobbyStats.queued++;
      const prev = this.queue.get(client.sessionId);
      this.queue.set(client.sessionId, { id: client.sessionId, name: nick || 'Игрок', heroId, since: prev?.since ?? Date.now(), ...(accountId ? { accountId } : {}) });
    });
    this.onMessage(LOBBY_MSG.cancel, (client) => { this.queue.delete(client.sessionId); });
    this.setSimulationInterval(() => void this.step(), 250);
    this.clock.setInterval(() => this.sendStatus(), 1000);
  }

  override onLeave(client: Client): void { this.queue.delete(client.sessionId); }

  private sendStatus(): void {
    const s = queueStatus([...this.queue.values()], Date.now(), this.cfg);
    for (const c of this.clients) if (this.queue.has(c.sessionId)) c.send(LOBBY_MSG.status, s);
  }

  private async step(): Promise<void> {
    if (this.forming) return;
    const plan = tryFormMatch([...this.queue.values()], Date.now(), this.cfg);
    if (!plan) return;
    this.forming = true;
    try {
      const players = plan.players.map((p) => ({ ...p, ticket: randomBytes(16).toString('hex') }));
      const opts: GameOptions = { players };
      const room = await matchMaker.createRoom('game', opts);
      lobbyStats.matches++;
      for (const p of players) {
        this.queue.delete(p.id);
        const c = this.clients.find((x) => x.sessionId === p.id);
        c?.send(LOBBY_MSG.matched, { matchId: room.roomId, ticket: p.ticket, team: p.team, heroId: p.heroId } satisfies MatchedInfo);
      }
    } finally { this.forming = false; }
  }
}
