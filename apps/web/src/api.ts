/** Клиент REST API аккаунтов. Токены хранятся в localStorage (только на этом устройстве); access обновляется по refresh автоматически. */
export interface Stats { games: number; wins: number; kills: number; deaths: number; heroes: { heroId: string; games: number; wins: number }[] }
export interface Profile { id: string; nickname: string; avatar: string; xp: number; level: number; nextLevelXp: number; createdAt: string; stats: Stats }
export interface HistoryItem { matchId: string; startedAt: string; durationS: number; heroId: string; team: number; won: boolean; kills: number; deaths: number; gold: number; level: number; xpGain: number }
interface Tokens { accessToken: string; refreshToken: string; expiresIn: number }
interface Session { access: string; refresh: string; exp: number }

export class ApiError extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message); } }

const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* нет хранилища */ } };

export const apiUrl = (): string =>
  (new URLSearchParams(location.search).get('api') ?? read('api') ?? (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000').replace(/\/+$/, '');

const loadSession = (): Session | null => { try { return JSON.parse(read('session') ?? 'null') as Session | null; } catch { return null; } };
const saveSession = (t: Tokens | null) => write('session', t ? JSON.stringify({ access: t.accessToken, refresh: t.refreshToken, exp: Date.now() + t.expiresIn * 1000 } satisfies Session) : null);
export const hasSession = (): boolean => loadSession() !== null;

async function raw(method: string, path: string, body?: unknown, token?: string): Promise<unknown> {
  let r: Response;
  try {
    r = await fetch(apiUrl() + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new ApiError(0, 'network', 'Сервер недоступен. Бесплатный хостинг просыпается до минуты — попробуйте ещё раз.'); }
  const text = await r.text();
  const json = text ? (JSON.parse(text) as { error?: { code: string; message: string } }) : null;
  if (!r.ok) throw new ApiError(r.status, json?.error?.code ?? 'error', json?.error?.message ?? `Ошибка ${r.status}`);
  return json;
}

let refreshing: Promise<string | null> | null = null;
/** Действующий access-токен (обновляет, если скоро истечёт). null — не вошли. */
export async function getAccessToken(): Promise<string | null> {
  const s = loadSession();
  if (!s) return null;
  if (s.exp - Date.now() > 30_000) return s.access;
  refreshing ??= (async () => {
    try {
      const r = (await raw('POST', '/auth/refresh', { refreshToken: s.refresh })) as { tokens: Tokens };
      saveSession(r.tokens); return r.tokens.accessToken;
    } catch (e) { if (e instanceof ApiError && e.status >= 400 && e.status < 500) saveSession(null); return null; }
    finally { refreshing = null; }
  })();
  return refreshing;
}

async function authed(method: string, path: string, body?: unknown): Promise<unknown> {
  const t = await getAccessToken();
  if (!t) throw new ApiError(401, 'unauthorized', 'Нужно войти');
  return raw(method, path, body, t);
}

export async function register(nickname: string, password: string): Promise<Profile> {
  const r = (await raw('POST', '/auth/register', { nickname, password })) as { tokens: Tokens; profile: Profile };
  saveSession(r.tokens); return r.profile;
}
export async function login(nickname: string, password: string): Promise<Profile> {
  const r = (await raw('POST', '/auth/login', { nickname, password })) as { tokens: Tokens; profile: Profile };
  saveSession(r.tokens); return r.profile;
}
export async function logout(): Promise<void> {
  const s = loadSession(); saveSession(null);
  if (s) await raw('POST', '/auth/logout', { refreshToken: s.refresh }).catch(() => {});
}
export const getMe = () => authed('GET', '/me') as Promise<Profile>;
export const updateMe = (patch: { nickname?: string; avatar?: string }) => authed('PATCH', '/me', patch) as Promise<Profile>;
export const getHistory = () => authed('GET', '/me/matches?limit=20') as Promise<HistoryItem[]>;

// ---------- социальное (Фаза 9)
export interface PlayerRef { nickname: string; avatar: string; level: number }
export interface FriendsView { friends: PlayerRef[]; incoming: PlayerRef[]; outgoing: PlayerRef[] }
export const REPORT_REASONS: { id: string; label: string }[] = [
  { id: 'abuse', label: 'Оскорбления' }, { id: 'cheating', label: 'Читы' }, { id: 'afk', label: 'Не играет (AFK)' }, { id: 'spam', label: 'Спам' }, { id: 'other', label: 'Другое' },
];
export const getFriends = () => authed('GET', '/friends') as Promise<FriendsView>;
export const requestFriend = (nickname: string) => authed('POST', '/friends/request', { nickname }) as Promise<{ status: 'requested' | 'accepted' }>;
export const acceptFriend = (nickname: string) => authed('POST', '/friends/accept', { nickname });
export const removeFriend = (nickname: string) => authed('POST', '/friends/remove', { nickname });
export const getBlocks = () => authed('GET', '/blocks') as Promise<PlayerRef[]>;
export const blockPlayer = (nickname: string) => authed('POST', '/blocks', { nickname });
export const unblockPlayer = (nickname: string) => authed('POST', '/blocks/remove', { nickname });
export const reportPlayer = (nickname: string, reason: string, details: string) => authed('POST', '/reports', { nickname, reason, details });

// ---------- админ-панель (Фаза 10); сервер проверяет роль на каждый запрос
export interface Overview { accounts: number; newToday: number; matches: number; matchesToday: number; openReports: number; banned: number; muted: number; admins: number }
export interface ReportRow { id: string; reporter: string; target: string; reason: string; details: string; matchId: string | null; status: string; createdAt: string }
export interface AuditRow { id: number; admin: string; action: string; target: string; details: string; createdAt: string }
export interface PlayerInfo { nickname: string; level: number; xp: number; banned: boolean; mutedUntil: string | null; isAdmin: boolean; createdAt: string; lastLogin: string | null; games: number; reportsAgainst: number; reportsBy: number }
export const adminMe = () => authed('GET', '/admin/me') as Promise<{ nickname: string }>;
export const adminOverview = () => authed('GET', '/admin/overview') as Promise<Overview>;
export const adminReports = (status = 'open') => authed('GET', `/admin/reports?status=${status}`) as Promise<ReportRow[]>;
export const adminResolve = (id: string, status: 'resolved' | 'dismissed') => authed('POST', '/admin/reports/resolve', { id, status });
export const adminPlayer = (nickname: string) => authed('GET', `/admin/player?nickname=${encodeURIComponent(nickname)}`) as Promise<PlayerInfo>;
export const adminModerate = (nickname: string, action: string, minutes?: number, reason?: string) => authed('POST', '/admin/moderate', { nickname, action, minutes, reason });
export const adminLog = () => authed('GET', '/admin/log?limit=50') as Promise<AuditRow[]>;
