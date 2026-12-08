import { colors } from '@legends/ui';
import { Shop } from './Shop';
import { Chat } from './Chat';
import type { GameView, ViewStats } from './engine/view';

const bar = (frac: number, color: string, h = 10) => (
  <div style={{ background: '#0008', borderRadius: 6, height: h, overflow: 'hidden' }}>
    <div style={{ width: `${Math.max(0, Math.min(1, frac)) * 100}%`, height: '100%', background: color }} />
  </div>
);
const KEYS = ['1', '2', '3', '4'];

/** HUD: здоровье/мана, уровень, золото, 4 умения с перезарядкой и кнопкой «+» для прокачки, лента убийств, экран конца матча. */
export function Hud({ s, view, onCast, onRestart, onMenu }: { s: ViewStats; view: () => GameView | null; onCast: (slot: number) => void; onRestart: () => void; onMenu: () => void }) {
  const m = s.me;
  const mm = Math.floor(s.time / 60), ss = Math.floor(s.time % 60).toString().padStart(2, '0');
  return (
    <>
      <div style={{ position: 'absolute', top: 8, right: 8, color: colors.text, font: '13px system-ui', textAlign: 'right', pointerEvents: 'none', textShadow: '0 1px 2px #000' }}>
        <div>⏱ {mm}:{ss} · 🏰 {s.towersDown[1]}/9 : {s.towersDown[0]}/9</div>
        <div>⚔ {m.kills} / ☠ {m.deaths} · 🪙 {Math.floor(m.gold)}</div>
        {s.feed.map((f, i) => <div key={i} style={{ color: colors.textMuted }}>{f}</div>)}
      </div>

      <Shop m={m} view={view} />
      <Chat view={view} />

      <div style={{ position: 'absolute', left: '50%', bottom: 8, transform: 'translateX(-50%)', width: 'min(360px, 56vw)', color: colors.text, font: '12px system-ui', textShadow: '0 1px 2px #000' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>{m.heroName} · ур. {m.level}</span>
          <span>{Math.ceil(m.hp)} / {Math.ceil(m.mhp)}{m.shield > 0 ? ` (+${Math.ceil(m.shield)})` : ''}</span>
        </div>
        {bar(m.hp / m.mhp, '#4ade80', 12)}
        <div style={{ height: 3 }} />
        {bar(m.mana / m.mmana, colors.cyan, 7)}
        <div style={{ height: 3 }} />
        {bar(m.xp / m.xpNext, colors.gold, 4)}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 8 }}>
          {m.abilities.map((a, i) => {
            const pct = a.cd > 0 ? Math.min(1, a.cd / Math.max(0.1, a.cdTotal)) : 0;
            return (
              <div key={i} style={{ position: 'relative' }}>
                <button data-testid={`skill-${i}`} onPointerDown={(e) => { e.stopPropagation(); onCast(i); }} disabled={a.rank === 0 || !m.alive}
                  style={{ width: 54, height: 54, borderRadius: i === 3 ? 27 : 12, border: `2px solid ${a.ready ? colors.gold : '#555'}`, background: a.ready ? colors.navyLight : '#1a1d26', color: colors.text, fontWeight: 700, position: 'relative', overflow: 'hidden', touchAction: 'none' }}>
                  <div style={{ fontSize: 10, opacity: 0.8 }}>{KEYS[i]}</div>
                  <div style={{ fontSize: 11 }}>{a.name.split(' ')[0]}</div>
                  {pct > 0 && <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${pct * 100}%`, background: '#000a' }} />}
                  {pct > 0 && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 15 }}>{Math.ceil(a.cd)}</div>}
                </button>
                {a.canLearn && (
                  <button data-testid={`learn-${i}`} onPointerDown={(e) => { e.stopPropagation(); view()?.command({ type: 'learn', seq: 0, slot: i as 0 | 1 | 2 | 3 }); }}
                    style={{ position: 'absolute', top: -14, right: -8, width: 26, height: 26, borderRadius: 13, border: 0, background: colors.gold, color: '#1a1405', fontWeight: 800, touchAction: 'none' }}>+</button>
                )}
                <div style={{ textAlign: 'center', fontSize: 10, color: colors.textMuted }}>{'●'.repeat(a.rank)}{'○'.repeat(a.maxRank - a.rank)}</div>
              </div>
            );
          })}
        </div>
      </div>

      {!m.alive && s.winner === null && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', color: colors.text, font: '700 22px system-ui', textShadow: '0 2px 6px #000', background: '#0006' }}>
          Вы побеждены · возрождение через {Math.ceil(m.respawnIn)} с
        </div>
      )}
      {s.winner !== null && (
        <div data-testid="end" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: '#000a', color: colors.text, font: '700 28px system-ui', textAlign: 'center' }}>
          <div>
            <div style={{ color: s.winner === 0 ? colors.gold : colors.danger }}>{s.winner === 0 ? 'ПОБЕДА' : 'ПОРАЖЕНИЕ'}</div>
            <div style={{ font: '14px system-ui', margin: '8px 0 16px' }}>{mm}:{ss} · ⚔ {m.kills} / ☠ {m.deaths}</div>
            <button onClick={onRestart} style={{ background: colors.gold, border: 0, borderRadius: 12, padding: '10px 18px', fontWeight: 700, marginRight: 8 }}>Заново</button>
            <button onClick={onMenu} style={{ background: colors.navyLight, color: colors.text, border: 0, borderRadius: 12, padding: '10px 18px', fontWeight: 700 }}>Меню</button>
          </div>
        </div>
      )}
    </>
  );
}
