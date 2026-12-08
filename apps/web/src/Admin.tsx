import { useEffect, useState } from 'react';
import { colors } from '@legends/ui';
import { adminLog, adminModerate, adminOverview, adminPlayer, adminReports, adminResolve, type AuditRow, type Overview, type PlayerInfo, type ReportRow } from './api';
import { useUi } from './store';

const REASON: Record<string, string> = { abuse: 'Оскорбления', cheating: 'Читы', afk: 'AFK', spam: 'Спам', other: 'Другое' };
const ACTION: Record<string, string> = { mute: 'мут', unmute: 'снят мут', ban: 'бан', unban: 'разбан', report_resolved: 'жалоба решена', report_dismissed: 'жалоба отклонена' };
const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Админ-панель: обзор, жалобы, поиск игрока, наказания, журнал. Доступ проверяет сервер (роль в БД), экран лишь скрыт от остальных. */
export function Admin() {
  const { go } = useUi();
  const [ov, setOv] = useState<Overview | null>(null);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [log, setLog] = useState<AuditRow[]>([]);
  const [nick, setNick] = useState(''); const [player, setPlayer] = useState<PlayerInfo | null>(null);
  const [minutes, setMinutes] = useState(60); const [why, setWhy] = useState('');
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');

  const load = async () => {
    try { const [a, b, c] = await Promise.all([adminOverview(), adminReports('open'), adminLog()]); setOv(a); setReports(b); setLog(c); setErr(''); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  useEffect(() => { void load(); }, []);
  const find = async (n = nick) => { setMsg(''); try { setPlayer(await adminPlayer(n)); setNick(n); setErr(''); } catch (e) { setPlayer(null); setErr(e instanceof Error ? e.message : String(e)); } };
  const act = async (f: () => Promise<unknown>, ok: string, refreshPlayer?: string) => {
    setErr(''); setMsg('');
    try { await f(); setMsg(ok); await load(); if (refreshPlayer) await find(refreshPlayer); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };

  const box = { minHeight: '100vh', background: `linear-gradient(160deg, ${colors.navy}, ${colors.graphite})`, color: colors.text, fontFamily: 'system-ui, sans-serif', padding: 16 } as const;
  const btn = { background: colors.gold, color: '#1a1405', border: 0, borderRadius: 10, padding: '6px 12px', fontWeight: 700, fontSize: 14 } as const;
  const ghost = { ...btn, background: colors.navyLight, color: colors.text } as const;
  const danger = { ...btn, background: colors.danger, color: '#fff' } as const;
  const input = { padding: 8, borderRadius: 10, border: `1px solid ${colors.navyLight}`, background: colors.navy, color: colors.text, fontSize: 16, boxSizing: 'border-box' } as const;
  const h3 = { color: colors.gold, margin: '16px 0 6px' } as const;
  const card = (label: string, v: number) => <div key={label} style={{ background: '#0006', borderRadius: 10, padding: '8px 12px', minWidth: 90 }}><div style={{ fontSize: 20, fontWeight: 700 }}>{v}</div><div style={{ fontSize: 11, color: colors.textMuted }}>{label}</div></div>;

  if (err && !ov) return <div style={box}><button style={ghost} onClick={() => go('account')}>←</button><p data-testid="admin-error" style={{ color: colors.danger }}>{err}</p></div>;
  return (
    <div style={box}>
      <button style={ghost} data-testid="admin-back" onClick={() => go('account')}>←</button>
      <h2 style={{ color: colors.gold }}>Админ-панель</h2>
      {ov && <div data-testid="admin-overview" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {card('игроков', ov.accounts)}{card('новых за сутки', ov.newToday)}{card('матчей', ov.matches)}{card('матчей за сутки', ov.matchesToday)}{card('жалоб открыто', ov.openReports)}{card('в бане', ov.banned)}{card('в муте', ov.muted)}
      </div>}
      {msg && <div style={{ color: colors.cyan, margin: '8px 0' }}>{msg}</div>}
      {err && <div style={{ color: colors.danger, margin: '8px 0' }}>{err}</div>}

      <h3 style={h3}>Игрок</h3>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <input data-testid="admin-nick" style={{ ...input, width: 180 }} placeholder="Ник" value={nick} maxLength={16} autoCapitalize="off" onChange={(e) => setNick(e.target.value)} />
        <button style={btn} data-testid="admin-find" onClick={() => find()}>Найти</button>
      </div>
      {player && (
        <div data-testid="admin-player" style={{ marginTop: 8, background: '#0006', borderRadius: 10, padding: 10, fontSize: 14 }}>
          <b>{player.nickname}</b> · ур. {player.level} · матчей {player.games}{player.isAdmin ? ' · администратор' : ''}
          <div style={{ color: colors.textMuted, fontSize: 12 }}>регистрация {when(player.createdAt)} · вход {player.lastLogin ? when(player.lastLogin) : '—'} · жалоб на него {player.reportsAgainst}, от него {player.reportsBy}</div>
          <div style={{ margin: '4px 0', color: player.banned ? colors.danger : colors.text }}>{player.banned ? '⛔ заблокирован' : player.mutedUntil ? `🔇 мут до ${when(player.mutedUntil)}` : '✅ без ограничений'}</div>
          {!player.isAdmin && <>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <select style={input} value={minutes} onChange={(e) => setMinutes(+e.target.value)}>{[15, 60, 240, 1440, 10080].map((m) => <option key={m} value={m}>{m >= 1440 ? `${m / 1440} сут` : m >= 60 ? `${m / 60} ч` : `${m} мин`}</option>)}</select>
              <input style={{ ...input, width: 'min(220px, 60vw)' }} placeholder="Причина (в журнал)" maxLength={100} value={why} onChange={(e) => setWhy(e.target.value)} />
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              <button style={btn} onClick={() => act(() => adminModerate(player.nickname, 'mute', minutes, why), 'Мут выдан', player.nickname)}>Мут</button>
              <button style={ghost} onClick={() => act(() => adminModerate(player.nickname, 'unmute', undefined, why), 'Мут снят', player.nickname)}>Снять мут</button>
              <button style={danger} data-testid="admin-ban" onClick={() => { if (confirm(`Заблокировать ${player.nickname}?`)) void act(() => adminModerate(player.nickname, 'ban', undefined, why), 'Игрок заблокирован', player.nickname); }}>Бан</button>
              <button style={ghost} onClick={() => act(() => adminModerate(player.nickname, 'unban', undefined, why), 'Бан снят', player.nickname)}>Разбан</button>
            </div>
          </>}
        </div>
      )}

      <h3 style={h3}>Жалобы ({reports.length})</h3>
      {reports.length === 0 && <div style={{ color: colors.textMuted }}>Открытых жалоб нет.</div>}
      {reports.map((r) => (
        <div key={r.id} style={{ padding: '6px 0', borderBottom: `1px solid ${colors.navyLight}`, fontSize: 14 }}>
          <b>{r.target}</b> ← {r.reporter} · {REASON[r.reason] ?? r.reason} · <span style={{ color: colors.textMuted }}>{when(r.createdAt)}</span>
          {r.details && <div style={{ color: colors.textMuted, fontSize: 13 }}>«{r.details}»</div>}
          <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
            <button style={ghost} onClick={() => find(r.target)}>Игрок</button>
            <button style={btn} onClick={() => act(() => adminResolve(r.id, 'resolved'), 'Жалоба решена')}>Решена</button>
            <button style={ghost} onClick={() => act(() => adminResolve(r.id, 'dismissed'), 'Жалоба отклонена')}>Отклонить</button>
          </div>
        </div>
      ))}

      <h3 style={h3}>Журнал действий</h3>
      {log.length === 0 && <div style={{ color: colors.textMuted }}>Пока пусто.</div>}
      {log.map((l) => <div key={l.id} style={{ fontSize: 13, padding: '3px 0', color: colors.textMuted }}>{when(l.createdAt)} · <b style={{ color: colors.text }}>{l.admin}</b> · {ACTION[l.action] ?? l.action}{l.target ? ` · ${l.target}` : ''}{l.details ? ` (${l.details})` : ''}</div>)}
    </div>
  );
}
