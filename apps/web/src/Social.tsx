import { useEffect, useState } from 'react';
import { colors } from '@legends/ui';
import { acceptFriend, blockPlayer, getBlocks, getFriends, removeFriend, reportPlayer, requestFriend, unblockPlayer, REPORT_REASONS, type FriendsView, type PlayerRef } from './api';
import { avatarEmoji } from './Account';
import { useUi } from './store';

/** Друзья, блокировки и жалобы. Все правила (лимиты, блокировка в обе стороны, дубли жалоб) проверяет сервер. */
export function Social() {
  const { go } = useUi();
  const [f, setF] = useState<FriendsView>({ friends: [], incoming: [], outgoing: [] });
  const [blocks, setBlocks] = useState<PlayerRef[]>([]);
  const [nick, setNick] = useState('');
  const [reason, setReason] = useState('abuse'); const [details, setDetails] = useState('');
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');

  const load = async () => { try { const [a, b] = await Promise.all([getFriends(), getBlocks()]); setF(a); setBlocks(b); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } };
  useEffect(() => { void load(); }, []);
  const act = async (what: () => Promise<unknown>, ok: string) => {
    setErr(''); setMsg('');
    try { await what(); setMsg(ok); await load(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };

  const box = { minHeight: '100vh', background: `linear-gradient(160deg, ${colors.navy}, ${colors.graphite})`, color: colors.text, fontFamily: 'system-ui, sans-serif', padding: 16 } as const;
  const btn = { background: colors.gold, color: '#1a1405', border: 0, borderRadius: 10, padding: '6px 12px', fontWeight: 700, fontSize: 14 } as const;
  const ghost = { ...btn, background: colors.navyLight, color: colors.text } as const;
  const input = { padding: 8, borderRadius: 10, border: `1px solid ${colors.navyLight}`, background: colors.navy, color: colors.text, fontSize: 16, boxSizing: 'border-box' } as const;
  const row = (p: PlayerRef, actions: React.ReactNode) => (
    <div key={p.nickname} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: `1px solid ${colors.navyLight}` }}>
      <span style={{ fontSize: 22 }}>{avatarEmoji(p.avatar)}</span><span style={{ flex: 1 }}><b>{p.nickname}</b> <span style={{ color: colors.textMuted, fontSize: 12 }}>ур. {p.level}</span></span>{actions}
    </div>
  );
  const h3 = { color: colors.gold, margin: '14px 0 4px' } as const;
  return (
    <div style={box}>
      <button style={ghost} data-testid="social-back" onClick={() => go('account')}>←</button>
      <h2 style={{ color: colors.gold }}>Друзья</h2>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <input data-testid="social-nick" style={{ ...input, width: 180 }} placeholder="Ник игрока" value={nick} maxLength={16} autoCapitalize="off" onChange={(e) => setNick(e.target.value)} />
        <button style={btn} data-testid="social-add" onClick={() => act(() => requestFriend(nick), 'Готово')}>Добавить</button>
        <button style={ghost} onClick={() => act(() => blockPlayer(nick), 'Игрок заблокирован')}>Блок</button>
      </div>
      {msg && <div data-testid="social-msg" style={{ color: colors.cyan, margin: '6px 0' }}>{msg}</div>}
      {err && <div data-testid="social-error" style={{ color: colors.danger, margin: '6px 0' }}>{err}</div>}
      {f.incoming.length > 0 && <h3 style={h3}>Запросы в друзья</h3>}
      {f.incoming.map((p) => row(p, <><button style={btn} onClick={() => act(() => acceptFriend(p.nickname), 'Принято')}>Принять</button><button style={ghost} onClick={() => act(() => removeFriend(p.nickname), 'Отклонено')}>✕</button></>))}
      <h3 style={h3}>Друзья ({f.friends.length})</h3>
      {f.friends.length === 0 && <div style={{ color: colors.textMuted }}>Пока никого. Добавьте игрока по нику.</div>}
      {f.friends.map((p) => row(p, <button style={ghost} onClick={() => act(() => removeFriend(p.nickname), 'Удалён из друзей')}>Удалить</button>))}
      {f.outgoing.length > 0 && <h3 style={h3}>Отправленные запросы</h3>}
      {f.outgoing.map((p) => row(p, <button style={ghost} onClick={() => act(() => removeFriend(p.nickname), 'Запрос отменён')}>Отменить</button>))}
      <h3 style={h3}>Чёрный список ({blocks.length})</h3>
      {blocks.map((p) => row(p, <button style={ghost} onClick={() => act(() => unblockPlayer(p.nickname), 'Разблокирован')}>Разблокировать</button>))}
      <h3 style={h3}>Пожаловаться на игрока</h3>
      <div style={{ color: colors.textMuted, fontSize: 12, marginBottom: 4 }}>Ник берётся из поля выше. Жалобы рассматривает модератор.</div>
      <select style={input} value={reason} onChange={(e) => setReason(e.target.value)}>{REPORT_REASONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>{' '}
      <input style={{ ...input, width: 'min(260px, 60vw)' }} placeholder="Что произошло (до 300 символов)" maxLength={300} value={details} onChange={(e) => setDetails(e.target.value)} />{' '}
      <button style={btn} data-testid="social-report" onClick={() => act(() => reportPlayer(nick, reason, details), 'Жалоба отправлена')}>Отправить</button>
    </div>
  );
}
