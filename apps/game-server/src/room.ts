import { Room, type Client } from 'colyseus';
import { FixedStepLoop, MatchSim, RateLimiter, type HeroSlot, type Unit } from '@legends/game-core';
import { GAME_MAP, HEROES, ITEMS } from '@legends/game-data';
import { MAX_COMMANDS_PER_SECOND, TICK_RATE, parseClientCommand, type TeamId } from '@legends/shared';
import { cleanChat, parseBlocklist } from './chat';
import { MSG, PROTOCOL_VERSION, RECONNECT_SECONDS, SNAPSHOT_HZ, DeltaState, encodeSnapshot, type RosterEntry, type StartInfo } from '@legends/networking';

export const DEFS = Object.fromEntries(HEROES.map((h) => [h.id, h]));
const MAX_INVALID = 40;
const BLOCKLIST = parseBlocklist(process.env.CHAT_BLOCKLIST);

/** Счётчики для тестов и мониторинга. */
export const serverStats = { accepted: 0, rateLimited: 0, invalid: 0, kicked: 0, joins: 0, leaves: 0, reconnects: 0 };

interface Player { delta: DeltaState; owner: number; limiter: RateLimiter; chat: RateLimiter; invalid: number; ack: number; bye: boolean }
export interface ChatMessage { from: string; team: TeamId; scope: 'team' | 'all'; text: string; system?: boolean }
export const cleanName = (n: unknown): string => String(typeof n === 'string' ? n : '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 14);

/**
 * Комната матча 5 на 5. Сервер авторитетен: клиент шлёт только команды, всё считает MatchSim.
 * Свободные места занимают боты. Лобби и подбор игроков — Фаза 6.
 */
export class MatchRoom extends Room {
  override maxClients = 10;
  protected sim!: MatchSim;
  protected get matchSim(): MatchSim { return this.sim; }
  protected players = new Map<string, Player>();
  protected nextOwner = 1;
  private loop!: FixedStepLoop;
  private pendingEvents: ReturnType<MatchSim['drainEvents']> = [];
  private endedAt: number | null = null;
  /** Вызывается один раз при завершении матча (победитель определён). */
  protected onMatchEnd(): void {}

  /** Можно ли игроку писать в чат (мут)? Переопределяется в комнате с аккаунтами. */
  protected async mayChat(_owner: number): Promise<boolean> { return true; }
  /** Увидит ли слушатель сообщение отправителя (блокировки)? */
  protected canHear(_listener: number, _sender: number): boolean { return true; }

  private async onChat(client: Client, raw: unknown): Promise<void> {
    const p = this.players.get(client.sessionId);
    if (!p || !p.chat.allow(Date.now())) return;
    const m = raw as { text?: unknown; scope?: unknown } | null;
    const text = cleanChat(m?.text, BLOCKLIST);
    const hero = this.sim.heroOf(p.owner);
    if (!text || !hero) return;
    if (!(await this.mayChat(p.owner))) { client.send(MSG.chat, { from: '', team: hero.team as TeamId, scope: 'all', text: 'Вы не можете писать в чат (мут).', system: true } satisfies ChatMessage); return; }
    const scope = m?.scope === 'all' ? 'all' : 'team';
    const msg: ChatMessage = { from: hero.name, team: hero.team as TeamId, scope, text };
    for (const c of this.clients) {
      const q = this.players.get(c.sessionId);
      if (!q) continue;
      if (scope === 'team' && this.sim.heroOf(q.owner)?.team !== hero.team) continue;
      if (q.owner !== p.owner && !this.canHear(q.owner, p.owner)) continue;
      c.send(MSG.chat, msg);
    }
  }

  /** Расстановка героев. По умолчанию все 10 — боты (свободная комната `match`). */
  protected makeSlots(_options?: unknown): HeroSlot[] {
    return HEROES.map((h, i) => ({ heroId: h.id, team: (i < 5 ? 0 : 1) as TeamId, owner: null as number | null, name: h.name }));
  }

  override onCreate(options?: unknown): void {
    this.sim = new MatchSim(GAME_MAP, DEFS, this.makeSlots(options), ITEMS);
    this.loop = new FixedStepLoop(TICK_RATE, () => this.tick(), 5);
    this.setSimulationInterval(() => this.loop.update(performance.now()), 1000 / TICK_RATE);
    this.onMessage(MSG.command, (client, raw) => this.onCommand(client, raw));
    this.onMessage(MSG.chat, (client, raw) => { void this.onChat(client, raw); });
    this.onMessage(MSG.bye, (client) => { const p = this.players.get(client.sessionId); if (p) p.bye = true; });
  }

  private tick(): void {
    this.sim.step();
    this.pendingEvents.push(...this.sim.drainEvents());
    const every = Math.round(TICK_RATE / SNAPSHOT_HZ);
    if (this.sim.tickCount % every !== 0 && this.sim.winner === null) return;
    const events = this.pendingEvents; this.pendingEvents = [];
    for (const client of this.clients) {
      const p = this.players.get(client.sessionId);
      client.send(MSG.snapshot, encodeSnapshot(this.sim, p?.ack ?? 0, events, p?.delta));
    }
    if (this.sim.winner !== null) {
      if (this.endedAt === null) { this.endedAt = Date.now(); this.onMatchEnd(); }
      else if (Date.now() - this.endedAt > 15000) void this.disconnect();
    }
  }

  private pickSlot(team: TeamId, wanted: string | undefined): Unit | undefined {
    const free = this.sim.heroes().filter((h) => h.team === team && (h.owner === null || h.owner === undefined));
    return free.find((h) => h.heroId === wanted) ?? free[0];
  }

  private roster(): RosterEntry[] {
    return this.sim.heroes().map((h) => ({ id: h.id, heroId: h.heroId!, team: h.team as TeamId, owner: h.owner ?? -1, name: h.name }));
  }

  override onJoin(client: Client, options?: { heroId?: string; name?: string }): void {
    const humans = (t: TeamId) => this.sim.heroes().filter((h) => h.team === t && h.owner != null).length;
    const team: TeamId = humans(0) <= humans(1) ? 0 : 1;
    const hero = this.pickSlot(team, options?.heroId) ?? this.pickSlot(team === 0 ? 1 : 0, options?.heroId);
    if (!hero) { client.leave(4002, 'нет свободных мест'); return; }
    const owner = this.nextOwner++;
    hero.owner = owner;
    hero.moveDir = null; hero.moveTarget = null; hero.attackTargetId = null; hero.retreat = false; // сбрасываем намерения бота
    const name = cleanName(options?.name);
    if (name) hero.name = name;
    this.bind(client, owner);
  }

  /** Привязывает клиента к герою-владельцу: лимитер, стартовое сообщение, состав. */
  protected bind(client: Client, owner: number): void {
    this.players.set(client.sessionId, { delta: new DeltaState(), owner, limiter: new RateLimiter(MAX_COMMANDS_PER_SECOND, MAX_COMMANDS_PER_SECOND * 2, Date.now()), chat: new RateLimiter(0.7, 3, Date.now()), invalid: 0, ack: 0, bye: false });
    serverStats.joins++;
    const info: StartInfo = {
      protocol: PROTOCOL_VERSION, owner,
      slots: this.sim.heroes().map((h) => ({ heroId: h.heroId!, team: h.team as TeamId, owner: h.owner ?? null, name: h.name })),
    };
    client.send(MSG.start, info);
    this.broadcast(MSG.roster, this.roster());
  }

  private onCommand(client: Client, raw: unknown): void {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    if (!p.limiter.allow(Date.now())) { serverStats.rateLimited++; return; }
    const cmd = parseClientCommand(raw);
    if (!cmd) {
      serverStats.invalid++;
      if (++p.invalid > MAX_INVALID) { serverStats.kicked++; client.leave(4001, 'слишком много некорректных команд'); }
      return;
    }
    serverStats.accepted++;
    p.ack = cmd.seq;
    this.sim.applyCommand(p.owner, cmd);
  }

  protected release(owner: number): void {
    const h = this.sim.heroOf(owner);
    if (h) { h.owner = null; h.moveDir = null; h.moveTarget = null; h.attackTargetId = null; }
    this.broadcast(MSG.roster, this.roster());
  }

  override async onLeave(client: Client, code?: number): Promise<void> {
    const p = this.players.get(client.sessionId);
    if (!p) return;
    serverStats.leaves++;
    const h = this.sim.heroOf(p.owner);
    if (h) { h.moveDir = null; h.moveTarget = null; } // пока игрок отключён, герой стоит
    if (code === 4000 || code === 1000) p.bye = true; // осознанный выход клиента
    if (!p.bye) {
      try {
        const back = await this.allowReconnection(client, RECONNECT_SECONDS);
        this.players.delete(client.sessionId);
        p.delta.reset(); // после переподключения первый снимок — полный
        this.players.set(back.sessionId, p);
        serverStats.reconnects++;
        back.send(MSG.start, { protocol: PROTOCOL_VERSION, owner: p.owner, slots: this.sim.heroes().map((x) => ({ heroId: x.heroId!, team: x.team as TeamId, owner: x.owner ?? null, name: x.name })) } satisfies StartInfo);
        return;
      } catch { /* время ожидания истекло */ }
    }
    this.players.delete(client.sessionId);
    this.release(p.owner);
  }
}
