import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { colors } from '@legends/ui';
import { HEROES } from '@legends/game-data';
import { useUi } from './store';
import { useState } from 'react';
import type { Connection } from './net';
import { Account } from './Account';
// Тяжёлые экраны грузятся по требованию: меню и вход открываются без загрузки 3D-движка (Babylon.js)
const Arena3D = lazy(() => import('./Arena3D').then((m) => ({ default: m.Arena3D })));
const Lobby = lazy(() => import('./Lobby').then((m) => ({ default: m.Lobby })));
const Social = lazy(() => import('./Social').then((m) => ({ default: m.Social })));
const Admin = lazy(() => import('./Admin').then((m) => ({ default: m.Admin })));
const Loading = () => <div style={{ minHeight: '100vh', background: colors.navy, color: colors.text, display: 'grid', placeItems: 'center', fontFamily: 'system-ui, sans-serif' }}>Загрузка…</div>;
import { getMe, hasSession } from './api';

const LS = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const LSset = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* нет хранилища */ } };
const defaultServer = () => new URLSearchParams(location.search).get('server') ?? LS('server', (import.meta.env.VITE_SERVER_URL as string | undefined) ?? 'ws://localhost:2567');

function OnlineGame() {
  const { go } = useUi();
  const [conn, setConn] = useState<Connection | null>(null);
  if (conn) return <Arena3D online={conn} />;
  return <Lobby url={defaultServer()} nick={LS('nick', 'Игрок')} onNeedLogin={() => go('account')} onStart={setConn} onBack={() => go('menu')} />;
}

function App() {
  const { screen } = useUi();
  return <Suspense fallback={<Loading />}><Screens key={screen} /></Suspense>;
}

function Screens() {
  const { screen, go, heroId, pickHero } = useUi();
  if (screen === 'arena3d') return <Arena3D />;
  if (screen === 'online') return <OnlineGame />;
  if (screen === 'account') return <Account />;
  if (screen === 'social') return <Social />;
  if (screen === 'admin') return <Admin />;
  const box = { minHeight: '100vh', background: `linear-gradient(160deg, ${colors.navy}, ${colors.graphite})`, color: colors.text, fontFamily: 'system-ui, sans-serif', padding: 24 } as const;
  const btn = { background: colors.gold, color: '#1a1405', border: 0, borderRadius: 14, padding: '12px 22px', fontWeight: 700, fontSize: 16 } as const;
  if (screen === 'heroes') {
    return (
      <div style={box}>
        <button style={btn} onClick={() => go('menu')}>← Назад</button>
        <h2 style={{ color: colors.gold }}>Герои</h2>
        {HEROES.map((h) => (
          <div key={h.id} style={{ padding: '8px 0', borderBottom: `1px solid ${colors.navyLight}` }}>
            <b>{h.name}</b> — {h.title} <span style={{ color: colors.cyan }}>({h.role})</span>{' '}
            <button style={{ ...btn, padding: '4px 10px', fontSize: 13, opacity: heroId === h.id ? 1 : 0.6 }} onClick={() => pickHero(h.id)}>{heroId === h.id ? '✓ Выбран' : 'Выбрать'}</button>
            <div style={{ color: colors.textMuted, fontSize: 12 }}>{h.passive.name}: {h.passive.description} · {h.abilities.map((a) => a.name).join(', ')}</div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div style={box}>
      <h1 style={{ color: colors.gold, marginTop: 40 }}>ARENA LEGENDS</h1>
      <p style={{ color: colors.textMuted }}>3D-арена 5 на 5: онлайн с аккаунтами, друзьями и чатом либо локально с ботами.</p>
      <button style={btn} onClick={() => go('arena3d')}>Играть (5 на 5 с ботами)</button>{' '}
      <button style={btn} onClick={() => go('online')}>Онлайн</button>{' '}
      <button style={btn} onClick={() => go('heroes')}>Герои</button>{' '}
      <button data-testid="menu-account" style={{ ...btn, background: colors.cyan }} onClick={() => go('account')}>{hasSession() ? 'Профиль' : 'Войти'}</button>
      <div style={{ marginTop: 20, color: colors.textMuted, fontSize: 13 }}>
        Ник: <input defaultValue={LS('nick', 'Игрок')} maxLength={14} onChange={(e) => LSset('nick', e.target.value)} style={{ width: 120 }} />{' '}
        Сервер: <input defaultValue={defaultServer()} onChange={(e) => LSset('server', e.target.value)} style={{ width: 220 }} />
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
