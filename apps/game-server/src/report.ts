import { randomUUID } from 'node:crypto';

export interface ReportConfig { apiUrl: string; internalKey: string }
export interface PlayerResult { accountId: string; heroId: string; team: 0 | 1; kills: number; deaths: number; gold: number; level: number }
export interface MatchReport { matchId: string; startedAt: string; durationS: number; winner: 0 | 1; players: PlayerResult[] }

export const newMatchId = (): string => randomUUID();

/** Отправляет результат матча API с повторами (сервер API на бесплатном хостинге может просыпаться). true — принято. */
export async function postResult(cfg: ReportConfig, report: MatchReport, opts: { attempts?: number; delayMs?: number; fetchImpl?: typeof fetch } = {}): Promise<boolean> {
  const { attempts = 4, delayMs = 3000, fetchImpl = fetch } = opts;
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetchImpl(`${cfg.apiUrl.replace(/\/+$/, '')}/internal/matches`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-key': cfg.internalKey }, body: JSON.stringify(report) });
      if (r.ok) return true;
      if (r.status >= 400 && r.status < 500) return false; // повтор бессмыслен: данные отклонены
    } catch { /* сеть/сервер недоступен — повторим */ }
    if (i < attempts - 1) await new Promise((res) => setTimeout(res, delayMs * (i + 1)));
  }
  return false;
}
