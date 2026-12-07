import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { signAccessToken, ACCESS_TTL_SECONDS } from '@legends/auth';
import type { Pool } from './db';
import { hashPassword, verifyPassword } from './password';
import { AppError, validateAvatar, validateNickname, validatePassword } from './validation';
import { accountLevel, matchXp, xpForLevel } from './progress';

export interface Tokens { accessToken: string; refreshToken: string; expiresIn: number }
export interface Stats { games: number; wins: number; kills: number; deaths: number; heroes: { heroId: string; games: number; wins: number }[] }
export interface Profile { id: string; nickname: string; avatar: string; xp: number; level: number; nextLevelXp: number; createdAt: string; stats: Stats }
export interface MatchResult {
  matchId: string; startedAt: string; durationS: number; winner: 0 | 1;
  players: { accountId: string; heroId: string; team: 0 | 1; kills: number; deaths: number; gold: number; level: number }[];
}
export interface HistoryItem { matchId: string; startedAt: string; durationS: number; heroId: string; team: number; won: boolean; kills: number; deaths: number; gold: number; level: number; xpGain: number }

const REFRESH_DAYS = 30;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const int = (v: unknown, min: number, max: number): number => { if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new AppError(400, 'bad_match', 'Некорректные данные матча'); return v; };

export class AccountsService {
  private dummyHash: Promise<string>;
  constructor(private readonly pool: Pool, private readonly jwtSecret: string) {
    this.dummyHash = hashPassword('нет-такого-аккаунта');
  }

  private async issue(accountId: string, nick: string, family: string = randomUUID()): Promise<Tokens> {
    const raw = randomBytes(32).toString('base64url');
    await this.pool.query('insert into legends.refresh_tokens(account_id, token_hash, family, expires_at) values ($1,$2,$3, now() + ($4 || \' days\')::interval)', [accountId, sha(raw), family, String(REFRESH_DAYS)]);
    return { accessToken: await signAccessToken(this.jwtSecret, { sub: accountId, nick }), refreshToken: raw, expiresIn: ACCESS_TTL_SECONDS };
  }

  async register(nickname: unknown, password: unknown): Promise<{ tokens: Tokens; profile: Profile }> {
    const nick = validateNickname(nickname);
    const pw = validatePassword(password, nick);
    const hash = await hashPassword(pw);
    let id: string;
    try {
      const r = await this.pool.query<{ id: string }>('insert into legends.accounts(nickname, password_hash) values ($1,$2) returning id', [nick, hash]);
      id = r.rows[0]!.id;
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new AppError(409, 'nickname_taken', 'Этот ник уже занят');
      throw e;
    }
    return { tokens: await this.issue(id, nick), profile: await this.profile(id) };
  }

  async login(nickname: unknown, password: unknown): Promise<{ tokens: Tokens; profile: Profile }> {
    const bad = new AppError(401, 'bad_credentials', 'Неверный ник или пароль');
    if (typeof nickname !== 'string' || typeof password !== 'string' || password.length > 128) throw bad;
    const r = await this.pool.query<{ id: string; nickname: string; password_hash: string; banned: boolean }>('select id, nickname, password_hash, banned from legends.accounts where nickname = $1', [nickname.trim()]);
    const acc = r.rows[0];
    const ok = await verifyPassword(password, acc ? acc.password_hash : await this.dummyHash); // одинаковое время для несуществующего ника
    if (!acc || !ok) throw bad;
    if (acc.banned) throw new AppError(403, 'banned', 'Аккаунт заблокирован');
    await this.pool.query('update legends.accounts set last_login = now() where id = $1', [acc.id]);
    return { tokens: await this.issue(acc.id, acc.nickname), profile: await this.profile(acc.id) };
  }

  /** Ротация refresh-токена. Повторное предъявление уже использованного токена = кража: вся «семья» токенов отзывается. */
  async refresh(raw: unknown): Promise<Tokens> {
    if (typeof raw !== 'string' || raw.length < 20 || raw.length > 200) throw new AppError(401, 'bad_refresh', 'Сессия недействительна');
    const c = await this.pool.connect();
    try {
      await c.query('begin');
      const r = await c.query<{ id: string; account_id: string; family: string; expires_at: Date; revoked_at: Date | null }>('select id, account_id, family, expires_at, revoked_at from legends.refresh_tokens where token_hash = $1 for update', [sha(raw)]);
      const t = r.rows[0];
      if (!t) { await c.query('rollback'); throw new AppError(401, 'bad_refresh', 'Сессия недействительна'); }
      if (t.revoked_at) { await c.query('update legends.refresh_tokens set revoked_at = now() where family = $1 and revoked_at is null', [t.family]); await c.query('commit'); throw new AppError(401, 'refresh_reuse', 'Сессия недействительна'); }
      if (t.expires_at.getTime() < Date.now()) { await c.query('rollback'); throw new AppError(401, 'bad_refresh', 'Сессия истекла'); }
      const a = await c.query<{ nickname: string; banned: boolean }>('select nickname, banned from legends.accounts where id = $1', [t.account_id]);
      if (!a.rows[0] || a.rows[0].banned) { await c.query('rollback'); throw new AppError(403, 'banned', 'Аккаунт недоступен'); }
      await c.query('update legends.refresh_tokens set revoked_at = now() where id = $1', [t.id]);
      await c.query('commit');
      return await this.issue(t.account_id, a.rows[0].nickname, t.family);
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  }

  async logout(raw: unknown): Promise<void> {
    if (typeof raw !== 'string') return;
    await this.pool.query('update legends.refresh_tokens set revoked_at = now() where revoked_at is null and family = (select family from legends.refresh_tokens where token_hash = $1)', [sha(raw)]);
  }

  async stats(accountId: string): Promise<Stats> {
    const t = await this.pool.query<{ games: string; wins: string; kills: string; deaths: string }>('select count(*) games, count(*) filter (where won) wins, coalesce(sum(kills),0) kills, coalesce(sum(deaths),0) deaths from legends.match_players where account_id = $1', [accountId]);
    const h = await this.pool.query<{ hero_id: string; games: string; wins: string }>('select hero_id, count(*) games, count(*) filter (where won) wins from legends.match_players where account_id = $1 group by hero_id order by count(*) desc, hero_id limit 10', [accountId]);
    const x = t.rows[0]!;
    return { games: +x.games, wins: +x.wins, kills: +x.kills, deaths: +x.deaths, heroes: h.rows.map((r) => ({ heroId: r.hero_id, games: +r.games, wins: +r.wins })) };
  }

  async profile(accountId: string): Promise<Profile> {
    const r = await this.pool.query<{ id: string; nickname: string; avatar: string; xp: number; created_at: Date }>('select id, nickname, avatar, xp, created_at from legends.accounts where id = $1', [accountId]);
    const a = r.rows[0];
    if (!a) throw new AppError(404, 'not_found', 'Аккаунт не найден');
    const level = accountLevel(a.xp);
    return { id: a.id, nickname: a.nickname, avatar: a.avatar, xp: a.xp, level, nextLevelXp: xpForLevel(level + 1), createdAt: a.created_at.toISOString(), stats: await this.stats(a.id) };
  }

  /** Публичный профиль по нику: без id и служебных данных. */
  async publicProfile(nickname: string): Promise<Omit<Profile, 'id' | 'createdAt'>> {
    const r = await this.pool.query<{ id: string }>('select id from legends.accounts where nickname = $1', [String(nickname).trim()]);
    if (!r.rows[0]) throw new AppError(404, 'not_found', 'Игрок не найден');
    const { id: _id, createdAt: _c, ...pub } = await this.profile(r.rows[0].id);
    return pub;
  }

  async updateProfile(accountId: string, patch: { nickname?: unknown; avatar?: unknown }): Promise<Profile> {
    if (patch.nickname !== undefined) {
      const n = validateNickname(patch.nickname);
      try { await this.pool.query('update legends.accounts set nickname = $2 where id = $1', [accountId, n]); }
      catch (e) { if ((e as { code?: string }).code === '23505') throw new AppError(409, 'nickname_taken', 'Этот ник уже занят'); throw e; }
    }
    if (patch.avatar !== undefined) await this.pool.query('update legends.accounts set avatar = $2 where id = $1', [accountId, validateAvatar(patch.avatar)]);
    return this.profile(accountId);
  }

  async history(accountId: string, limit = 20): Promise<HistoryItem[]> {
    const n = Math.min(50, Math.max(1, Math.floor(limit) || 20));
    const r = await this.pool.query<{ match_id: string; started_at: Date; duration_s: number; hero_id: string; team: number; won: boolean; kills: number; deaths: number; gold: number; level: number; xp_gain: number }>(
      'select p.match_id, m.started_at, m.duration_s, p.hero_id, p.team, p.won, p.kills, p.deaths, p.gold, p.level, p.xp_gain from legends.match_players p join legends.matches m on m.id = p.match_id where p.account_id = $1 order by m.started_at desc limit $2', [accountId, n]);
    return r.rows.map((x) => ({ matchId: x.match_id, startedAt: x.started_at.toISOString(), durationS: x.duration_s, heroId: x.hero_id, team: x.team, won: x.won, kills: x.kills, deaths: x.deaths, gold: x.gold, level: x.level, xpGain: x.xp_gain }));
  }

  /** Запись результата матча от игрового сервера. Идемпотентно по matchId: повторная отправка ничего не меняет. */
  async recordMatch(m: MatchResult): Promise<{ recorded: boolean }> {
    if (!m || !isUuid(m.matchId) || !Array.isArray(m.players) || m.players.length > 10) throw new AppError(400, 'bad_match', 'Некорректные данные матча');
    const started = new Date(m.startedAt);
    if (Number.isNaN(started.getTime())) throw new AppError(400, 'bad_match', 'Некорректные данные матча');
    const duration = int(m.durationS, 0, 6 * 3600), winner = int(m.winner, 0, 1);
    const players = m.players.map((p) => {
      if (!isUuid(p.accountId) || typeof p.heroId !== 'string' || p.heroId.length > 32) throw new AppError(400, 'bad_match', 'Некорректные данные матча');
      return { accountId: p.accountId, heroId: p.heroId, team: int(p.team, 0, 1), kills: int(p.kills, 0, 500), deaths: int(p.deaths, 0, 500), gold: int(p.gold, 0, 1_000_000), level: int(p.level, 1, 15) };
    });
    if (new Set(players.map((p) => p.accountId)).size !== players.length) throw new AppError(400, 'bad_match', 'Повтор игрока');
    const c = await this.pool.connect();
    try {
      await c.query('begin');
      const ins = await c.query('insert into legends.matches(id, started_at, duration_s, winner) values ($1,$2,$3,$4) on conflict (id) do nothing', [m.matchId, started, duration, winner]);
      if (ins.rowCount === 0) { await c.query('rollback'); return { recorded: false }; }
      for (const p of players) {
        const won = p.team === winner, gain = matchXp(won, p.kills);
        const r = await c.query('insert into legends.match_players(match_id, account_id, hero_id, team, kills, deaths, gold, level, won, xp_gain) select $1,$2,$3,$4,$5,$6,$7,$8,$9,$10 where exists (select 1 from legends.accounts where id = $2)', [m.matchId, p.accountId, p.heroId, p.team, p.kills, p.deaths, p.gold, p.level, won, gain]);
        if (r.rowCount) await c.query('update legends.accounts set xp = xp + $2 where id = $1', [p.accountId, gain]);
      }
      await c.query('commit');
      return { recorded: true };
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  }
}
