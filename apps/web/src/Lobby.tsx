import { useEffect, useRef, useState } from 'react';
import { Client, type Room } from '@colyseus/sdk';
import { colors } from '@legends/ui';
import { HEROES } from '@legends/game-data';
import { useUi } from './store';
import { joinGame, type Connection } from './net';
import { getAccessToken } from './api';

const ROLE_RU: Record<string, string> = { tank: 'Танк', fighter: 'Боец', assassin: 'Убийца', mage: 'Маг', marksman: 'Стрелок', support: 'Поддержка' };
interface Matched { matchId: string; ticket: string; team: 0 | 1; heroId: string }
type Phase = 'connecting' | 'idle' | 'queued' | 'joining' | 'error';

/** Лобби: выбор героя, очередь на матч 5 на 5, автоматический вход в матч. */
export function Lobby({ url, nick, onStart, onBack, onNeedLogin }: { url: string; nick: string; onStart: (c: Connection) => void; onBack: () => void; onNeedLogin: () => void }) {
  const { heroId, pickHero } = useUi();
  const [phase, setPhase] = useState<Phase>('connecting');
  const [err, setErr] = useState('');
  const [status, setStatus] = useState<{ queued: number; waitLeftMs: number } | null>(null);
  const [party, setParty] = useState<{ code: string | null; size: number }>({ code: null, size: 0 });
  const [partyErr, setPartyErr] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const lobby = useRef<Room | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const client = new Client(url);
    let room: Room | null = null;
    client.joinOrCreate('lobby').then((r) => {
      room = r;
      if (!alive.current) { void r.leave(); return; }
      lobby.current = r;
      r.onMessage('lobby', (s: { queued: number; waitLeftMs: number; error?: string }) => {
        if (s.error === 'login_required') { setErr('На этом сервере нужен аккаунт. Войдите в профиль.'); setPhase('error'); return; }
        if (s.error === 'bad_token') { setErr('Сессия устарела. Войдите заново.'); setPhase('error'); return; }
        setStatus(s);
      });
      r.onMessage('partyState', (s: { code?: string | null; size?: number; error?: string }) => {
        if (s.error) { setPartyErr(s.error === 'party_full' ? 'Группа заполнена' : 'Группа не найдена'); return; }
        setPartyErr(''); setParty({ code: s.code ?? null, size: s.size ?? 0 });
      });
      r.onMessage('matched', (m: Matched) => {
        setPhase('joining');
        joinGame(client, m.matchId, m.ticket)
          .then((conn) => { if (alive.current) onStart(conn); else void conn.leave(); })
          .catch((e) => { setErr(e instanceof Error ? e.message : String(e)); setPhase('error'); });
      });
      r.onLeave(() => { if (alive.current && phase !== 'joining') { setErr('Соединение с лобби потеряно'); setPhase('error'); } });
      setPhase('idle');
    }).catch((e) => { setErr(e instanceof Error ? e.message : String(e)); setPhase('error'); });
    return () => { alive.current = false; try { void room?.leave(); } catch { /* закрыто */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const box = { minHeight: '100vh', background: `linear-gradient(160deg, ${colors.navy}, ${colors.graphite})`, color: colors.text, fontFamily: 'system-ui, sans-serif', padding: 16 } as const;
  const btn = { background: colors.gold, color: '#1a1405', border: 0, borderRadius: 14, padding: '12px 22px', fontWeight: 700, fontSize: 16 } as const;
  const queue = async () => { const token = await getAccessToken(); lobby.current?.send('queue', { heroId, name: nick, ...(token ? { token } : {}), ...(party.code ? { party: party.code } : {}) }); setPhase('queued'); };
  const cancel = () => { lobby.current?.send('cancel', {}); setPhase('idle'); setStatus(null); };

  if (phase === 'error') return <div style={box}><p style={{ color: colors.danger }}>Ошибка: {err}</p><p style={{ color: colors.textMuted }}>Бесплатный сервер просыпается до минуты — попробуйте ещё раз.</p><button style={btn} onClick={onBack}>← Меню</button> <button style={{ ...btn, background: colors.cyan }} onClick={onNeedLogin}>Профиль</button></div>;
  return (
    <div style={box}>
      <button style={{ ...btn, padding: '6px 12px' }} onClick={onBack} disabled={phase === 'joining'}>←</button>
      <h2 style={{ color: colors.gold, margin: '12px 0 4px' }}>Матч 5 на 5</h2>
      <div style={{ color: colors.textMuted, fontSize: 13, marginBottom: 10 }}>Выберите героя. Недостающих игроков заменят боты.</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(130px,1fr))', gap: 8, marginBottom: 14 }}>
        {HEROES.map((h) => (
          <button key={h.id} data-testid={`hero-${h.id}`} disabled={phase !== 'idle'} onClick={() => pickHero(h.id)}
            style={{ textAlign: 'left', padding: 8, borderRadius: 12, border: `2px solid ${heroId === h.id ? colors.gold : colors.navyLight}`, background: colors.navy, color: colors.text, opacity: phase === 'idle' || heroId === h.id ? 1 : 0.5 }}>
            <b>{h.name}</b><div style={{ fontSize: 12, color: colors.cyan }}>{ROLE_RU[h.role]}</div><div style={{ fontSize: 11, color: colors.textMuted }}>{h.title}</div>
          </button>
        ))}
      </div>
      {phase === 'idle' && (
        <div style={{ margin: '0 0 12px', padding: 8, borderRadius: 12, background: '#0006' }}>
          <div style={{ fontSize: 13, color: colors.textMuted }}>Играть с друзьями: группа до 5 человек попадёт в одну команду (все должны нажать «Найти матч»).</div>
          {party.code ? (
            <div style={{ marginTop: 6 }}><b data-testid="party-code" style={{ color: colors.gold, letterSpacing: 2 }}>{party.code}</b> · в группе {party.size}/5{' '}
              <button style={{ ...btn, padding: '4px 10px', fontSize: 13, background: colors.navyLight, color: colors.text }} onClick={() => lobby.current?.send('party', { op: 'leave' })}>Выйти</button></div>
          ) : (
            <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button data-testid="party-create" style={{ ...btn, padding: '6px 12px', fontSize: 14 }} onClick={() => lobby.current?.send('party', { op: 'create' })}>Создать группу</button>
              <input data-testid="party-input" value={joinCode} maxLength={4} placeholder="Код" autoCapitalize="characters" onChange={(e) => setJoinCode(e.target.value.toUpperCase())} style={{ width: 70, borderRadius: 10, border: 0, padding: 6, fontSize: 16 }} />
              <button style={{ ...btn, padding: '6px 12px', fontSize: 14, background: colors.cyan }} onClick={() => lobby.current?.send('party', { op: 'join', code: joinCode })}>Войти</button>
            </div>
          )}
          {partyErr && <div style={{ color: colors.danger, fontSize: 13 }}>{partyErr}</div>}
        </div>
      )}
      {phase === 'connecting' && <div>Подключение к лобби…</div>}
      {phase === 'idle' && <button data-testid="queue-btn" style={btn} onClick={queue}>Найти матч</button>}
      {phase === 'queued' && (
        <div>
          <div data-testid="queue-status">В очереди: {status?.queued ?? 1} · старт через {Math.ceil((status?.waitLeftMs ?? 0) / 1000)} с</div>
          <button style={{ ...btn, marginTop: 8, background: colors.navyLight, color: colors.text }} onClick={cancel}>Отмена</button>
        </div>
      )}
      {phase === 'joining' && <div>Матч найден, вход…</div>}
    </div>
  );
}
