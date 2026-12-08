import type { Pool } from './db';
import { AppError } from './validation';
import { accountLevel } from './progress';

export const REPORT_REASONS = ['cheating', 'abuse', 'afk', 'spam', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export interface PlayerRef { nickname: string; avatar: string; level: number }
export interface FriendsView { friends: PlayerRef[]; incoming: PlayerRef[]; outgoing: PlayerRef[] }
export interface ReportRow { id: string; reporter: string; target: string; reason: string; details: string; matchId: string | null; status: string; createdAt: string }
export const MAX_FRIENDS = 100, MAX_BLOCKS = 200, MAX_REPORTS_PER_HOUR = 10;

const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const ref = (r: { nickname: string; avatar: string; xp: number }): PlayerRef => ({ nickname: r.nickname, avatar: r.avatar, level: accountLevel(r.xp) });

/** Друзья, блокировки, жалобы и действия модерации. Все проверки — на сервере. */
export class SocialService {
  constructor(private readonly pool: Pool) {}

  private async find(nickname: unknown): Promise<{ id: string; nickname: string }> {
    if (typeof nickname !== 'string' || nickname.length > 32) throw new AppError(404, 'not_found', 'Игрок не найден');
    const r = await this.pool.query<{ id: string; nickname: string }>('select id, nickname from legends.accounts where nickname = $1', [nickname.trim()]);
    if (!r.rows[0]) throw new AppError(404, 'not_found', 'Игрок не найден');
    return r.rows[0];
  }
  private async isBlockedEitherWay(a: string, b: string): Promise<boolean> {
    const r = await this.pool.query('select 1 from legends.blocks where (blocker = $1 and blocked = $2) or (blocker = $2 and blocked = $1) limit 1', [a, b]);
    return (r.rowCount ?? 0) > 0;
  }

  async friends(me: string): Promise<FriendsView> {
    const q = (sql: string) => this.pool.query<{ nickname: string; avatar: string; xp: number }>(sql, [me]);
    const cols = 'a.nickname, a.avatar, a.xp';
    const [f, i, o] = await Promise.all([
      q(`select ${cols} from legends.friendships f join legends.accounts a on a.id = case when f.requester = $1 then f.addressee else f.requester end where f.status = 'accepted' and $1 in (f.requester, f.addressee) order by a.nickname`),
      q(`select ${cols} from legends.friendships f join legends.accounts a on a.id = f.requester where f.addressee = $1 and f.status = 'pending' order by f.created_at`),
      q(`select ${cols} from legends.friendships f join legends.accounts a on a.id = f.addressee where f.requester = $1 and f.status = 'pending' order by f.created_at`),
    ]);
    return { friends: f.rows.map(ref), incoming: i.rows.map(ref), outgoing: o.rows.map(ref) };
  }

  async requestFriend(me: string, nickname: unknown): Promise<{ status: 'requested' | 'accepted' }> {
    const t = await this.find(nickname);
    if (t.id === me) throw new AppError(400, 'self', 'Нельзя добавить самого себя');
    if (await this.isBlockedEitherWay(me, t.id)) throw new AppError(403, 'blocked', 'Невозможно отправить запрос этому игроку');
    const ex = await this.pool.query<{ requester: string; status: string }>('select requester, status from legends.friendships where (requester = $1 and addressee = $2) or (requester = $2 and addressee = $1)', [me, t.id]);
    const row = ex.rows[0];
    if (row?.status === 'accepted') throw new AppError(409, 'already_friends', 'Вы уже друзья');
    if (row && row.requester === me) throw new AppError(409, 'already_requested', 'Запрос уже отправлен');
    const cnt = await this.pool.query<{ n: string }>("select count(*) n from legends.friendships where status = 'accepted' and $1 in (requester, addressee)", [me]);
    if (+cnt.rows[0]!.n >= MAX_FRIENDS) throw new AppError(409, 'friend_limit', 'Список друзей заполнен');
    if (row) { await this.pool.query("update legends.friendships set status = 'accepted' where requester = $1 and addressee = $2", [t.id, me]); return { status: 'accepted' }; } // встречный запрос
    await this.pool.query('insert into legends.friendships(requester, addressee) values ($1,$2)', [me, t.id]);
    return { status: 'requested' };
  }

  async acceptFriend(me: string, nickname: unknown): Promise<void> {
    const t = await this.find(nickname);
    if (await this.isBlockedEitherWay(me, t.id)) throw new AppError(403, 'blocked', 'Невозможно принять запрос');
    const r = await this.pool.query("update legends.friendships set status = 'accepted' where requester = $1 and addressee = $2 and status = 'pending'", [t.id, me]);
    if (!r.rowCount) throw new AppError(404, 'no_request', 'Такого запроса нет');
  }

  /** Отклонить запрос, отменить свой запрос или удалить из друзей. */
  async removeFriend(me: string, nickname: unknown): Promise<void> {
    const t = await this.find(nickname);
    await this.pool.query('delete from legends.friendships where (requester = $1 and addressee = $2) or (requester = $2 and addressee = $1)', [me, t.id]);
  }

  async blocks(me: string): Promise<PlayerRef[]> {
    const r = await this.pool.query<{ nickname: string; avatar: string; xp: number }>('select a.nickname, a.avatar, a.xp from legends.blocks b join legends.accounts a on a.id = b.blocked where b.blocker = $1 order by a.nickname', [me]);
    return r.rows.map(ref);
  }
  async block(me: string, nickname: unknown): Promise<void> {
    const t = await this.find(nickname);
    if (t.id === me) throw new AppError(400, 'self', 'Нельзя заблокировать себя');
    const cnt = await this.pool.query<{ n: string }>('select count(*) n from legends.blocks where blocker = $1', [me]);
    if (+cnt.rows[0]!.n >= MAX_BLOCKS) throw new AppError(409, 'block_limit', 'Список блокировок заполнен');
    await this.pool.query('insert into legends.blocks(blocker, blocked) values ($1,$2) on conflict do nothing', [me, t.id]);
    await this.pool.query('delete from legends.friendships where (requester = $1 and addressee = $2) or (requester = $2 and addressee = $1)', [me, t.id]);
  }
  async unblock(me: string, nickname: unknown): Promise<void> {
    const t = await this.find(nickname);
    await this.pool.query('delete from legends.blocks where blocker = $1 and blocked = $2', [me, t.id]);
  }

  async report(me: string, nickname: unknown, reason: unknown, details: unknown, matchId?: unknown): Promise<{ id: string }> {
    const t = await this.find(nickname);
    if (t.id === me) throw new AppError(400, 'self', 'Нельзя пожаловаться на себя');
    if (typeof reason !== 'string' || !(REPORT_REASONS as readonly string[]).includes(reason)) throw new AppError(400, 'bad_reason', 'Укажите причину жалобы');
    const text = typeof details === 'string' ? details.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
    if (text.length > 300) throw new AppError(400, 'bad_details', 'Описание: не более 300 символов');
    const mid = matchId === undefined || matchId === null ? null : isUuid(matchId) ? matchId : (() => { throw new AppError(400, 'bad_match', 'Некорректный матч'); })();
    const recent = await this.pool.query<{ n: string }>("select count(*) n from legends.reports where reporter = $1 and created_at > now() - interval '1 hour'", [me]);
    if (+recent.rows[0]!.n >= MAX_REPORTS_PER_HOUR) throw new AppError(429, 'too_many', 'Слишком много жалоб, попробуйте позже');
    const dup = await this.pool.query("select 1 from legends.reports where reporter = $1 and target = $2 and reason = $3 and status = 'open' and created_at > now() - interval '24 hours' limit 1", [me, t.id, reason]);
    if (dup.rowCount) throw new AppError(409, 'duplicate', 'Вы уже отправляли такую жалобу');
    const r = await this.pool.query<{ id: string }>('insert into legends.reports(reporter, target, reason, details, match_id) values ($1,$2,$3,$4,$5) returning id', [me, t.id, reason, text, mid]);
    return { id: r.rows[0]!.id };
  }

  // ---------- для игрового сервера и модерации (внутренние эндпоинты)
  /** Статус для чата: до какого времени игрок в муте и кто его заблокировал (им его сообщения не показываем). */
  async gameStatus(accountId: string): Promise<{ mutedUntil: string | null; banned: boolean; blockedBy: string[] }> {
    if (!isUuid(accountId)) throw new AppError(400, 'bad_id', 'Некорректный id');
    const a = await this.pool.query<{ muted_until: Date | null; banned: boolean }>('select muted_until, banned from legends.accounts where id = $1', [accountId]);
    if (!a.rows[0]) throw new AppError(404, 'not_found', 'Игрок не найден');
    const b = await this.pool.query<{ blocker: string }>('select blocker from legends.blocks where blocked = $1', [accountId]);
    const m = a.rows[0].muted_until;
    return { mutedUntil: m && m.getTime() > Date.now() ? m.toISOString() : null, banned: a.rows[0].banned, blockedBy: b.rows.map((x) => x.blocker) };
  }

  async moderate(nickname: unknown, action: unknown, minutes?: unknown): Promise<{ nickname: string; action: string }> {
    const t = await this.find(nickname);
    switch (action) {
      case 'mute': {
        const m = typeof minutes === 'number' && Number.isInteger(minutes) && minutes >= 1 && minutes <= 43200 ? minutes : null;
        if (m === null) throw new AppError(400, 'bad_minutes', 'Минуты: целое от 1 до 43200');
        await this.pool.query("update legends.accounts set muted_until = now() + ($2 || ' minutes')::interval where id = $1", [t.id, String(m)]); break;
      }
      case 'unmute': await this.pool.query('update legends.accounts set muted_until = null where id = $1', [t.id]); break;
      case 'ban':
        await this.pool.query('update legends.accounts set banned = true where id = $1', [t.id]);
        await this.pool.query('update legends.refresh_tokens set revoked_at = now() where account_id = $1 and revoked_at is null', [t.id]); break;
      case 'unban': await this.pool.query('update legends.accounts set banned = false where id = $1', [t.id]); break;
      default: throw new AppError(400, 'bad_action', 'Неизвестное действие');
    }
    return { nickname: t.nickname, action };
  }

  async listReports(status: unknown = 'open', limit = 50): Promise<ReportRow[]> {
    const st = typeof status === 'string' && ['open', 'resolved', 'dismissed'].includes(status) ? status : 'open';
    const r = await this.pool.query<{ id: string; reporter: string; target: string; reason: string; details: string; match_id: string | null; status: string; created_at: Date }>(
      'select r.id, a.nickname reporter, b.nickname target, r.reason, r.details, r.match_id, r.status, r.created_at from legends.reports r join legends.accounts a on a.id = r.reporter join legends.accounts b on b.id = r.target where r.status = $1 order by r.created_at desc limit $2', [st, Math.min(200, Math.max(1, Math.floor(limit) || 50))]);
    return r.rows.map((x) => ({ id: x.id, reporter: x.reporter, target: x.target, reason: x.reason, details: x.details, matchId: x.match_id, status: x.status, createdAt: x.created_at.toISOString() }));
  }

  async resolveReport(id: unknown, status: unknown): Promise<void> {
    if (!isUuid(id) || (status !== 'resolved' && status !== 'dismissed')) throw new AppError(400, 'bad_request', 'Некорректные данные');
    const r = await this.pool.query("update legends.reports set status = $2, resolved_at = now() where id = $1 and status = 'open'", [id, status]);
    if (!r.rowCount) throw new AppError(404, 'not_found', 'Открытой жалобы нет');
  }
}
