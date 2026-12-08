import type { TeamId } from '@legends/shared';

export interface QueueEntry { id: string; name: string; heroId: string; since: number; accountId?: string; party?: string }
export interface PlannedPlayer { id: string; name: string; heroId: string; team: TeamId; accountId?: string }
export interface QueueConfig { queueWaitMs: number; minPlayers: number; heroIds: readonly string[]; matchSize: number }
export const DEFAULT_QUEUE: Omit<QueueConfig, 'heroIds'> = { queueWaitMs: 20000, minPlayers: 1, matchSize: 10 };

/**
 * Решает, пора ли собирать матч. Полный матч (10 игроков) — сразу; иначе ждём queueWaitMs от самого раннего игрока,
 * затем берём всех (минимум minPlayers), остальные места займут боты. Команды чередуются (баланс ±1); повтор героя в команде заменяется.
 */
export function tryFormMatch(entries: readonly QueueEntry[], now: number, cfg: QueueConfig): { players: PlannedPlayer[] } | null {
  if (entries.length === 0) return null;
  const sorted = [...entries].sort((a, b) => a.since - b.since || a.id.localeCompare(b.id));
  const full = sorted.length >= cfg.matchSize;
  const waited = now - sorted[0]!.since >= cfg.queueWaitMs;
  if (!full && !(waited && sorted.length >= cfg.minPlayers)) return null;
  // группы: игроки одной пати идут вместе (в одной команде); одиночки — группы по одному
  const groups: QueueEntry[][] = [];
  const byParty = new Map<string, QueueEntry[]>();
  for (const e of sorted) {
    if (!e.party) { groups.push([e]); continue; }
    let g = byParty.get(e.party);
    if (!g) { g = []; byParty.set(e.party, g); groups.push(g); }
    g.push(e);
  }
  const cap = Math.floor(cfg.matchSize / 2);
  const teams: Record<TeamId, QueueEntry[]> = { 0: [], 1: [] };
  let taken = 0;
  const bySize = groups.map((g, i) => ({ g, i })).sort((x, y) => y.g.length - x.g.length || x.i - y.i);
  for (const { g } of bySize) {
    if (taken + g.length > cfg.matchSize) continue;
    const order: TeamId[] = teams[0].length <= teams[1].length ? [0, 1] : [1, 0];
    const t = order.find((k) => teams[k].length + g.length <= cap);
    if (t === undefined) continue; // не помещается ни в одну команду — остаётся в очереди
    teams[t].push(...g); taken += g.length;
  }
  const teamOf = new Map<string, TeamId>();
  for (const t of [0, 1] as TeamId[]) for (const e of teams[t]) teamOf.set(e.id, t);
  const used: Record<TeamId, Set<string>> = { 0: new Set(), 1: new Set() };
  const players: PlannedPlayer[] = [];
  for (const e of sorted) { // порядок — по времени входа в очередь
    const team = teamOf.get(e.id);
    if (team === undefined) continue;
    let hero = e.heroId;
    if (!cfg.heroIds.includes(hero) || used[team].has(hero)) hero = cfg.heroIds.find((h) => !used[team].has(h)) ?? cfg.heroIds[0]!;
    used[team].add(hero);
    players.push({ id: e.id, name: e.name, heroId: hero, team, ...(e.accountId ? { accountId: e.accountId } : {}) });
  }
  if (players.length === 0) return null;
  return { players };
}

export function queueStatus(entries: readonly QueueEntry[], now: number, cfg: Pick<QueueConfig, 'queueWaitMs' | 'matchSize'>): { queued: number; waitLeftMs: number } {
  if (entries.length === 0) return { queued: 0, waitLeftMs: cfg.queueWaitMs };
  const oldest = Math.min(...entries.map((e) => e.since));
  return { queued: entries.length, waitLeftMs: Math.max(0, cfg.queueWaitMs - (now - oldest)) };
}
