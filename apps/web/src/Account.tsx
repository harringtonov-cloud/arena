import { useEffect, useState } from 'react';
import { colors } from '@legends/ui';
import { HEROES } from '@legends/game-data';
import { adminMe, ApiError, getHistory, getMe, hasSession, login, logout, register, updateMe, type HistoryItem, type Profile } from './api';
import { useUi } from './store';

export const AVATARS = ['🦁', '🐺', '🦅', '🐉', '🦊', '🐻', '🦉', '🐯', '🦈', '🐍', '🦂', '🔥'];
export const avatarEmoji = (id: string): string => AVATARS[Number(id.slice(1)) - 1] ?? '🙂';
const heroName = (id: string) => HEROES.find((h) => h.id === id)?.name ?? id;

/** Вход, регистрация, профиль, статистика и история матчей. */
export function Account() {
  const { go } = useUi();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [nick, setNick] = useState(''); const [pass, setPass] = useState('');
  const [newNick, setNewNick] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);

  const load = async () => {
    adminMe().then(() => setIsAdmin(true)).catch(() => setIsAdmin(false)); // роль проверяет сервер; кнопка лишь удобство
    try { const p = await getMe(); setProfile(p); setNewNick(p.nickname); setHistory(await getHistory()); }
    catch (e) { if (!(e instanceof ApiError) || e.status !== 401) setErr(e instanceof Error ? e.message : String(e)); setProfile(null); }
  };
  useEffect(() => { if (hasSession()) void load(); }, []);

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await f(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const box = { minHeight: '100vh', background: `linear-gradient(160deg, ${colors.navy}, ${colors.graphite})`, color: colors.text, fontFamily: 'system-ui, sans-serif', padding: 16 } as const;
  const btn = { background: colors.gold, color: '#1a1405', border: 0, borderRadius: 12, padding: '10px 18px', fontWeight: 700, fontSize: 15 } as const;
  const input = { display: 'block', width: '100%', maxWidth: 320, margin: '8px 0', padding: 10, borderRadius: 10, border: `1px solid ${colors.navyLight}`, background: colors.navy, color: colors.text, fontSize: 16, boxSizing: 'border-box' } as const;

  if (!profile) {
    return (
      <div style={box}>
        <button style={{ ...btn, padding: '6px 12px' }} data-testid="acc-back" onClick={() => go('menu')}>←</button>
        <h2 style={{ color: colors.gold }}>Аккаунт</h2>
        <input data-testid="acc-nick" style={input} placeholder="Ник (3–16 символов)" value={nick} maxLength={16} autoCapitalize="off" onChange={(e) => setNick(e.target.value)} />
        <input data-testid="acc-pass" style={input} type="password" placeholder="Пароль (от 8 символов)" value={pass} onChange={(e) => setPass(e.target.value)} />
        {err && <div data-testid="acc-error" style={{ color: colors.danger, margin: '6px 0' }}>{err}</div>}
        <button data-testid="acc-login" disabled={busy} style={btn} onClick={() => run(async () => { const p = await login(nick, pass); adminMe().then(() => setIsAdmin(true)).catch(() => setIsAdmin(false)); setProfile(p); setNewNick(p.nickname); setHistory(await getHistory()); })}>Войти</button>{' '}
        <button data-testid="acc-register" disabled={busy} style={{ ...btn, background: colors.cyan }} onClick={() => run(async () => { const p = await register(nick, pass); setProfile(p); setNewNick(p.nickname); setHistory([]); })}>Регистрация</button>
        <p style={{ color: colors.textMuted, fontSize: 13 }}>Аккаунт нужен, чтобы сохранять статистику и историю матчей. Играть можно и без него, если сервер разрешает гостей.</p>
      </div>
    );
  }
  const p = profile, s = p.stats;
  const prev = ((p.level - 1) ** 2) * 100, frac = Math.min(1, (p.xp - prev) / Math.max(1, p.nextLevelXp - prev));
  return (
    <div style={box}>
      <button style={{ ...btn, padding: '6px 12px' }} data-testid="acc-back" onClick={() => go('menu')}>←</button>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '12px 0' }}>
        <div style={{ fontSize: 44 }}>{avatarEmoji(p.avatar)}</div>
        <div>
          <div data-testid="acc-profile-nick" style={{ fontSize: 22, fontWeight: 700, color: colors.gold }}>{p.nickname}</div>
          <div style={{ color: colors.textMuted }}>Уровень {p.level} · {p.xp} / {p.nextLevelXp} опыта</div>
          <div style={{ background: '#0008', borderRadius: 6, height: 6, width: 200, marginTop: 4 }}><div style={{ width: `${frac * 100}%`, height: '100%', background: colors.cyan, borderRadius: 6 }} /></div>
        </div>
      </div>
      <div data-testid="acc-stats">Матчей: {s.games} · Побед: {s.wins}{s.games ? ` (${Math.round((s.wins / s.games) * 100)}%)` : ''} · Убийств: {s.kills} · Смертей: {s.deaths}</div>
      <div style={{ margin: '12px 0 4px', color: colors.textMuted, fontSize: 13 }}>Аватар</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {AVATARS.map((e, i) => <button key={i} disabled={busy} onClick={() => run(async () => setProfile(await updateMe({ avatar: `a${i + 1}` })))} style={{ fontSize: 22, padding: 4, borderRadius: 10, border: `2px solid ${p.avatar === `a${i + 1}` ? colors.gold : 'transparent'}`, background: colors.navyLight }}>{e}</button>)}
      </div>
      <div style={{ margin: '12px 0 4px', color: colors.textMuted, fontSize: 13 }}>Сменить ник</div>
      <input style={{ ...input, display: 'inline-block', width: 180 }} value={newNick} maxLength={16} onChange={(e) => setNewNick(e.target.value)} />{' '}
      <button style={{ ...btn, padding: '8px 12px' }} disabled={busy || newNick === p.nickname} onClick={() => run(async () => setProfile(await updateMe({ nickname: newNick })))}>Сохранить</button>
      {err && <div style={{ color: colors.danger, margin: '6px 0' }}>{err}</div>}
      {s.heroes.length > 0 && <div style={{ marginTop: 12, color: colors.textMuted, fontSize: 13 }}>Любимые герои: {s.heroes.slice(0, 3).map((h) => `${heroName(h.heroId)} (${h.wins}/${h.games})`).join(', ')}</div>}
      <h3 style={{ color: colors.gold, marginBottom: 4 }}>История матчей</h3>
      {history.length === 0 && <div style={{ color: colors.textMuted }}>Пока нет сыгранных матчей онлайн.</div>}
      {history.map((m) => (
        <div key={m.matchId} style={{ padding: '6px 0', borderBottom: `1px solid ${colors.navyLight}`, fontSize: 14 }}>
          <b style={{ color: m.won ? colors.gold : colors.danger }}>{m.won ? 'Победа' : 'Поражение'}</b> · {heroName(m.heroId)} · ⚔ {m.kills} / ☠ {m.deaths} · {Math.round(m.durationS / 60)} мин · +{m.xpGain} опыта
        </div>
      ))}
      {isAdmin && <button data-testid="acc-admin" style={{ ...btn, marginTop: 16, marginRight: 8, background: colors.danger, color: '#fff' }} onClick={() => go('admin')}>Админ-панель</button>}
      <button data-testid="acc-social" style={{ ...btn, marginTop: 16, marginRight: 8, background: colors.cyan }} onClick={() => go('social')}>Друзья и жалобы</button>
      <button data-testid="acc-logout" style={{ ...btn, marginTop: 16, background: colors.navyLight, color: colors.text }} onClick={() => run(async () => { await logout(); setProfile(null); setPass(''); })}>Выйти</button>
    </div>
  );
}
