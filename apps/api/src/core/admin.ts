import type { Pool } from './db';
import { AppError } from './validation';
import { SocialService, type ReportRow } from './social';

export interface Overview { accounts: number; newToday: number; matches: number; matchesToday: number; openReports: number; banned: number; muted: number; admins: number }
export interface AuditRow { id: number; admin: string; action: string; target: string; details: string; createdAt: string }
export interface PlayerInfo { nickname: string; level: number; xp: number; banned: boolean; mutedUntil: string | null; isAdmin: boolean; createdAt: string; lastLogin: string | null; games: number; reportsAgainst: number; reportsBy: number }

/** Действия администратора. Каждое изменяющее действие пишется в журнал (кто, что, над кем). Роль хранится в БД, а не в токене. */
export class AdminService {
  constructor(private readonly pool: Pool, private readonly social: SocialService) {}

  /** Выдаёт роль перечисленным ником при запуске (первый администратор). Не снимает роль ни у кого. */
  async bootstrap(nicknames: string[]): Promise<number> {
    const list = nicknames.map((n) => n.trim()).filter(Boolean);
    if (!list.length) return 0;
    const r = await this.pool.query('update legends.accounts set is_admin = true where nickname = any($1::citext[]) and not is_admin', [list]);
    return r.rowCount ?? 0;
  }

  /** Проверка роли по БД на каждом запросе: снятая роль действует сразу, а не после истечения токена. */
  async require(accountId: string): Promise<{ id: string; nickname: string }> {
    const r = await this.pool.query<{ id: string; nickname: string; is_admin: boolean; banned: boolean }>('select id, nickname, is_admin, banned from legends.accounts where id = $1', [accountId]);
    const a = r.rows[0];
    if (!a || !a.is_admin || a.banned) throw new AppError(403, 'forbidden', 'Нет доступа');
    return { id: a.id, nickname: a.nickname };
  }

  private async audit(admin: { id: string; nickname: string }, action: string, target = '', details = ''): Promise<void> {
    await this.pool.query('insert into legends.admin_audit(admin_id, admin_nick, action, target, details) values ($1,$2,$3,$4,$5)', [admin.id, admin.nickname, action, target, details.slice(0, 300)]);
  }

  async overview(): Promise<Overview> {
    const r = await this.pool.query<Record<keyof Overview, string>>(`select
      (select count(*) from legends.accounts) accounts,
      (select count(*) from legends.accounts where created_at > now() - interval '24 hours') "newToday",
      (select count(*) from legends.matches) matches,
      (select count(*) from legends.matches where created_at > now() - interval '24 hours') "matchesToday",
      (select count(*) from legends.reports where status = 'open') "openReports",
      (select count(*) from legends.accounts where banned) banned,
      (select count(*) from legends.accounts where muted_until > now()) muted,
      (select count(*) from legends.accounts where is_admin) admins`);
    const x = r.rows[0]!;
    return { accounts: +x.accounts, newToday: +x.newToday, matches: +x.matches, matchesToday: +x.matchesToday, openReports: +x.openReports, banned: +x.banned, muted: +x.muted, admins: +x.admins };
  }

  async player(nickname: unknown): Promise<PlayerInfo> {
    if (typeof nickname !== 'string' || nickname.length > 32) throw new AppError(404, 'not_found', 'Игрок не найден');
    const r = await this.pool.query<{ id: string; nickname: string; xp: number; banned: boolean; muted_until: Date | null; is_admin: boolean; created_at: Date; last_login: Date | null }>('select id, nickname, xp, banned, muted_until, is_admin, created_at, last_login from legends.accounts where nickname = $1', [nickname.trim()]);
    const a = r.rows[0];
    if (!a) throw new AppError(404, 'not_found', 'Игрок не найден');
    const c = await this.pool.query<{ games: string; against: string; by: string }>('select (select count(*) from legends.match_players where account_id = $1) games, (select count(*) from legends.reports where target = $1) against, (select count(*) from legends.reports where reporter = $1) by', [a.id]);
    const level = 1 + Math.floor(Math.sqrt(a.xp / 100));
    return { nickname: a.nickname, level, xp: a.xp, banned: a.banned, mutedUntil: a.muted_until && a.muted_until.getTime() > Date.now() ? a.muted_until.toISOString() : null, isAdmin: a.is_admin, createdAt: a.created_at.toISOString(), lastLogin: a.last_login?.toISOString() ?? null, games: +c.rows[0]!.games, reportsAgainst: +c.rows[0]!.against, reportsBy: +c.rows[0]!.by };
  }

  reports(status: unknown, limit = 50): Promise<ReportRow[]> { return this.social.listReports(status, limit); }

  async resolveReport(admin: { id: string; nickname: string }, id: unknown, status: unknown): Promise<void> {
    await this.social.resolveReport(id, status);
    await this.audit(admin, `report_${String(status)}`, String(id));
  }

  async moderate(admin: { id: string; nickname: string }, nickname: unknown, action: unknown, minutes?: unknown, reason?: unknown): Promise<{ nickname: string; action: string }> {
    const p = await this.player(nickname);
    if (p.isAdmin) throw new AppError(403, 'protected', 'Нельзя применять наказания к администратору');
    const res = await this.social.moderate(nickname, action, minutes);
    await this.audit(admin, String(action), p.nickname, [minutes ? `${String(minutes)} мин` : '', typeof reason === 'string' ? reason : ''].filter(Boolean).join(' · '));
    return res;
  }

  async log(limit = 100): Promise<AuditRow[]> {
    const r = await this.pool.query<{ id: string; admin_nick: string; action: string; target: string; details: string; created_at: Date }>('select id, admin_nick, action, target, details, created_at from legends.admin_audit order by id desc limit $1', [Math.min(300, Math.max(1, Math.floor(limit) || 100))]);
    return r.rows.map((x) => ({ id: +x.id, admin: x.admin_nick, action: x.action, target: x.target, details: x.details, createdAt: x.created_at.toISOString() }));
  }
}
