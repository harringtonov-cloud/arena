import { useState } from 'react';
import { colors } from '@legends/ui';
import { ITEM_LIST, ITEMS } from '@legends/game-data';
import { SELL_RATIO } from '@legends/shared';
import type { GameView, MeView } from './engine/view';

/** Магазин и инвентарь. Покупка и продажа возможны только у своей базы (проверяет сервер). */
export function Shop({ m, view }: { m: MeView; view: () => GameView | null }) {
  const [open, setOpen] = useState(false);
  const stop = (e: React.PointerEvent) => e.stopPropagation();
  const btn = { border: 0, borderRadius: 10, padding: '6px 10px', fontWeight: 700, touchAction: 'none' } as const;
  return (
    <>
      <button data-testid="shop-open" onPointerDown={(e) => { stop(e); setOpen(!open); }}
        style={{ ...btn, position: 'absolute', left: '50%', bottom: 118, transform: 'translateX(-50%)', background: m.canShop ? colors.gold : colors.navyLight, color: m.canShop ? '#1a1405' : colors.text }}>
        🛒 Магазин · 🪙 {Math.floor(m.gold)}
      </button>
      {open && (
        <div data-testid="shop" onPointerDown={stop} style={{ position: 'absolute', inset: '8% 6%', background: '#0e1220f2', border: `1px solid ${colors.navyLight}`, borderRadius: 14, padding: 10, color: colors.text, font: '13px system-ui', overflowY: 'auto', touchAction: 'pan-y' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <b style={{ color: colors.gold }}>Магазин · 🪙 {Math.floor(m.gold)}</b>
            <button style={{ ...btn, background: colors.navyLight, color: colors.text }} onPointerDown={(e) => { stop(e); setOpen(false); }}>✕</button>
          </div>
          {!m.canShop && <div style={{ color: colors.danger, margin: '6px 0' }}>Покупать можно только у своей базы.</div>}
          <div style={{ margin: '8px 0 4px', color: colors.textMuted }}>Инвентарь (нажмите, чтобы продать за {Math.round(SELL_RATIO * 100)}%)</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {Array.from({ length: 6 }, (_, i) => {
              const id = m.items[i], it = id ? ITEMS[id] : undefined;
              return <button key={i} data-testid={`inv-${i}`} disabled={!it || !m.canShop} onPointerDown={(e) => { stop(e); view()?.command({ type: 'sell', seq: 0, slot: i }); }}
                style={{ ...btn, width: 92, height: 44, fontSize: 11, background: it ? colors.navyLight : '#1a1d26', color: colors.text }}>{it?.name ?? '—'}</button>;
            })}
          </div>
          <div style={{ margin: '10px 0 4px', color: colors.textMuted }}>Предметы</div>
          {ITEM_LIST.map((it) => {
            const price = m.prices[it.id] ?? it.cost, can = m.canShop && m.gold >= price && m.items.length <= 6;
            return (
              <div key={it.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderBottom: `1px solid ${colors.navyLight}` }}>
                <div style={{ flex: 1 }}>
                  <b>{it.name}</b> <span style={{ color: colors.textMuted }}>{it.description}</span>
                  {it.from && <div style={{ fontSize: 11, color: colors.textMuted }}>из: {it.from.map((f) => ITEMS[f]?.name).join(' + ')}</div>}
                </div>
                <button data-testid={`buy-${it.id}`} disabled={!can} onPointerDown={(e) => { stop(e); view()?.command({ type: 'buy', seq: 0, itemId: it.id }); }}
                  style={{ ...btn, background: can ? colors.gold : '#333', color: can ? '#1a1405' : '#888', minWidth: 70 }}>🪙 {price}</button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
