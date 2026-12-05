import type { Client } from 'colyseus';
import type { HeroSlot } from '@legends/game-core';
import { HEROES } from '@legends/game-data';
import type { TeamId } from '@legends/shared';
import { MatchRoom, cleanName } from './room';
import type { PlannedPlayer } from './queue';

export interface GameOptions { players: (PlannedPlayer & { ticket: string })[] }
const CLAIM_SECONDS = 25;

/** Матч из лобби: места закреплены за игроками по билетам; кто не пришёл за 25 с — заменяется ботом. */
export class GameRoom extends MatchRoom {
  // Пока никто законно не вошёл, комната не закрывается (иначе подделка билета опустошила бы её). Закрытие по таймеру ниже.
  override autoDispose = false;
  private tickets = new Map<string, { owner: number; claimed: boolean }>();

  protected override makeSlots(options?: unknown): HeroSlot[] {
    const players = (options as GameOptions | undefined)?.players ?? [];
    const slots: HeroSlot[] = [];
    let owner = 1;
    for (const team of [0, 1] as TeamId[]) {
      const mine = players.filter((p) => p.team === team).slice(0, 5);
      const used = new Set(mine.map((p) => p.heroId));
      for (const p of mine) { slots.push({ heroId: p.heroId, team, owner, name: cleanName(p.name) || 'Игрок' }); this.tickets.set(p.ticket, { owner, claimed: false }); owner++; }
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
}
