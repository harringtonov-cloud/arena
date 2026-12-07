import type { Client } from 'colyseus';
import type { HeroSlot } from '@legends/game-core';
import { HEROES } from '@legends/game-data';
import type { TeamId } from '@legends/shared';
import { MatchRoom, cleanName } from './room';
import type { PlannedPlayer } from './queue';
import { gameServerConfig } from './config';
import { newMatchId, postResult, type MatchReport } from './report';

export interface GameOptions { players: (PlannedPlayer & { ticket: string })[]; matchId?: string }
const CLAIM_SECONDS = 25;

/** Матч из лобби: места закреплены за игроками по билетам; кто не пришёл за 25 с — заменяется ботом. */
export class GameRoom extends MatchRoom {
  // Пока никто законно не вошёл, комната не закрывается (иначе подделка билета опустошила бы её). Закрытие по таймеру ниже.
  override autoDispose = false;
  private tickets = new Map<string, { owner: number; claimed: boolean }>();
  private accountOf = new Map<number, string>(); // owner -> id аккаунта (только для вошедших с токеном)
  private matchId = newMatchId();
  private startedAt = new Date();

  protected override makeSlots(options?: unknown): HeroSlot[] {
    const opt = options as GameOptions | undefined;
    if (opt?.matchId) this.matchId = opt.matchId;
    const players = opt?.players ?? [];
    const slots: HeroSlot[] = [];
    let owner = 1;
    for (const team of [0, 1] as TeamId[]) {
      const mine = players.filter((p) => p.team === team).slice(0, 5);
      const used = new Set(mine.map((p) => p.heroId));
      for (const p of mine) { slots.push({ heroId: p.heroId, team, owner, name: cleanName(p.name) || 'Игрок' }); this.tickets.set(p.ticket, { owner, claimed: false }); if (p.accountId) this.accountOf.set(owner, p.accountId); owner++; }
      for (const h of HEROES) {
        if (slots.filter((s) => s.team === team).length >= 5) break;
        if (!used.has(h.id)) { slots.push({ heroId: h.id, team, owner: null, name: h.name }); used.add(h.id); }
      }
    }
    this.nextOwner = owner;
    return slots;
  }

  override onCreate(options?: unknown): void {
    super.onCreate(options);
    this.clock.setTimeout(() => {
      for (const t of this.tickets.values()) if (!t.claimed) this.release(t.owner);
      if (![...this.tickets.values()].some((t) => t.claimed)) void this.disconnect(); // никто не пришёл
    }, CLAIM_SECONDS * 1000);
  }

  override onJoin(client: Client, options?: { heroId?: string; name?: string; ticket?: string }): void {
    const t = options?.ticket ? this.tickets.get(options.ticket) : undefined;
    if (!t || t.claimed) { client.leave(4003, 'недействительный билет'); return; }
    t.claimed = true;
    this.autoDispose = true;
    this.bind(client, t.owner);
  }

  /** Результат матча уходит в API, если он настроен; у игроков-гостей нет аккаунта — их статистика не пишется. */
  protected override onMatchEnd(): void {
    const cfg = gameServerConfig.report;
    const sim = this.matchSim;
    if (!cfg || sim.winner === null) return;
    const players = sim.heroes().filter((h) => h.owner != null && this.accountOf.has(h.owner)).map((h) => ({
      accountId: this.accountOf.get(h.owner!)!, heroId: h.heroId!, team: h.team as 0 | 1, kills: h.kills, deaths: h.deaths, gold: Math.round(h.gold), level: h.level,
    }));
    const report: MatchReport = { matchId: this.matchId, startedAt: this.startedAt.toISOString(), durationS: Math.round(sim.time), winner: sim.winner, players };
    if (players.length === 0) return;
    void postResult(cfg, report).then((ok) => { if (!ok) console.error('не удалось отправить результат матча', this.matchId); });
  }
}
