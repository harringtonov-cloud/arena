import type { TeamId } from '@legends/shared';

export interface QueueEntry { id: string; name: string; heroId: string; since: number; accountId?: string }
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
  const take = sorted.slice(0, cfg.matchSize);
  const used: Record<TeamId, Set<string>> = { 0: new Set(), 1: new Set() };
  const players: PlannedPlayer[] = take.map((e, i) => {
    const team = (i % 2) as TeamId;
    let hero = e.heroId;
    if (!cfg.heroIds.includes(hero) || used[team].has(hero)) hero = cfg.heroIds.find((h) => !used[team].has(h)) ?? cfg.heroIds[0]!;
    used[team].add(hero);
    return { id: e.id, name: e.name, heroId: hero, team, ...(e.accountId ? { accountId: e.accountId } : {}) };
  });
  return { players };
}

export function queueStatus(entries: readonly QueueEntry[], now: number, cfg: Pick<QueueConfig, 'queueWaitMs' | 'matchSize'>): { queued: number; waitLeftMs: number } {
  if (entries.length === 0) return { queued: 0, waitLeftMs: cfg.queueWaitMs };
  const oldest = Math.min(...entries.map((e) => e.since));
  return { queued: entries.length, waitLeftMs: Math.max(0, cfg.queueWaitMs - (now - oldest)) };
}
