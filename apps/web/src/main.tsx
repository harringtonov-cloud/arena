import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { colors } from '@legends/ui';
import { HEROES } from '@legends/game-data';
import { useUi } from './store';
import { Arena3D } from './Arena3D';

function App() {
  const { screen, go } = useUi();
  if (screen === 'arena3d') return <Arena3D />;
  const box = { minHeight: '100vh', background: `linear-gradient(160deg, ${colors.navy}, ${colors.graphite})`, color: colors.text, fontFamily: 'system-ui, sans-serif', padding: 24 } as const;
  const btn = { background: colors.gold, color: '#1a1405', border: 0, borderRadius: 14, padding: '12px 22px', fontWeight: 700, fontSize: 16 } as const;
  if (screen === 'heroes') {
    return (
      <div style={box}>
        <button style={btn} onClick={() => go('menu')}>← Назад</button>
        <h2 style={{ color: colors.gold }}>Герои</h2>
        {HEROES.map((h) => (
          <div key={h.id} style={{ padding: '8px 0', borderBottom: `1px solid ${colors.navyLight}` }}>
            <b>{h.name}</b> — {h.title} <span style={{ color: colors.cyan }}>({h.role})</span>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div style={box}>
      <h1 style={{ color: colors.gold, marginTop: 40 }}>ARENA LEGENDS</h1>
      <p style={{ color: colors.textMuted }}>Фаза 3: карта, управление, миникарта (демо без сети). Бой — фаза 4.</p>
      <button style={btn} onClick={() => go('arena3d')}>3D-демо</button>{' '}
      <button style={btn} onClick={() => go('heroes')}>Герои</button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
