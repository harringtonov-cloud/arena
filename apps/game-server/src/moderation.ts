import type { ReportConfig } from './report';

export interface SocialStatus { mutedUntil: string | null; banned: boolean; blockedBy: string[] }
const DEFAULT: SocialStatus = { mutedUntil: null, banned: false, blockedBy: [] };

/** Кэш статуса игрока из API (мут и кто его заблокировал). При недоступности API остаётся последнее известное значение. */
export class ModerationClient {
  private cache = new Map<string, { at: number; v: SocialStatus }>();
  constructor(private readonly cfg: ReportConfig, private readonly ttlMs = 60_000, private readonly fetchImpl: typeof fetch = fetch) {}

  /** Последнее известное значение без сети (для фильтрации получателей). */
  peek(accountId: string): SocialStatus { return this.cache.get(accountId)?.v ?? DEFAULT; }

  async status(accountId: string, now = Date.now()): Promise<SocialStatus> {
    const hit = this.cache.get(accountId);
    if (hit && now - hit.at < this.ttlMs) return hit.v;
    try {
      const r = await this.fetchImpl(`${this.cfg.apiUrl.replace(/\/+$/, '')}/internal/social/${encodeURIComponent(accountId)}`, { headers: { 'x-internal-key': this.cfg.internalKey } });
      if (r.ok) {
        const j = (await r.json()) as Partial<SocialStatus>;
        if (Array.isArray(j.blockedBy)) { const v: SocialStatus = { mutedUntil: typeof j.mutedUntil === 'string' ? j.mutedUntil : null, banned: j.banned === true, blockedBy: j.blockedBy.filter((x): x is string => typeof x === 'string') }; this.cache.set(accountId, { at: now, v }); return v; }
      }
    } catch { /* API спит или недоступен */ }
    if (hit) this.cache.set(accountId, { at: now - this.ttlMs + 5000, v: hit.v }); // повторим через 5 с
    return hit?.v ?? DEFAULT;
  }
  isMuted(s: SocialStatus, now = Date.now()): boolean { return !!s.mutedUntil && Date.parse(s.mutedUntil) > now; }
}
