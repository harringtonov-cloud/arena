import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { colors } from '@legends/ui';
import { HEROES } from '@legends/game-data';
import { useUi } from './store';
import { Arena3D } from './Arena3D';

function App() {
  const { screen, go, heroId, pickHero } = useUi();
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
      <p style={{ color: colors.textMuted }}>Фаза 4: бой, герои, способности (локально с ботами). Сеть — фаза 5.</p>
      <button style={btn} onClick={() => go('arena3d')}>Играть (5 на 5 с ботами)</button>{' '}
      <button style={btn} onClick={() => go('heroes')}>Герои</button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
