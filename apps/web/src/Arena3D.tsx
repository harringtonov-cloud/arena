import { useEffect, useRef, useState } from 'react';
import { colors } from '@legends/ui';
import { heroById } from '@legends/game-data';
import { createGameView, type GameView } from './engine/view';
import { pickInitialQuality, type QualityLevel } from './engine/quality';
import { useUi } from './store';

declare global { interface Window { __legends?: GameView } }

/** Демо 3D-сцены (Фаза 2): клик/тап по земле двигает героя локально. Сеть и бой — следующие фазы. */
export function Arena3D() {
  const { heroId, go } = useUi();
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<GameView | null>(null);
  const [quality, setQuality] = useState<QualityLevel>(() =>
    pickInitialQuality({ mobile: /Android|iPhone|iPad/i.test(navigator.userAgent), cores: navigator.hardwareConcurrency || 4, memoryGb: (navigator as { deviceMemory?: number }).deviceMemory }));
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const hero = heroById(heroId);
    if (!canvas.current || !hero) return;
    try {
      const v = createGameView({ canvas: canvas.current, role: hero.role, moveSpeed: hero.stats.moveSpeed * 4, quality, onQuality: setQuality });
      view.current = v; window.__legends = v;
      return () => { v.dispose(); view.current = null; };
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    // качество меняется отдельным вызовом setQuality, пересоздавать сцену не нужно
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heroId]);

  const tap = (e: React.PointerEvent) => {
    const p = view.current?.pickGround(e.clientX, e.clientY);
    if (p) { view.current?.setHeroTarget(p); view.current?.burst(p); }
  };
  const btn = { background: colors.gold, color: '#1a1405', border: 0, borderRadius: 12, padding: '8px 14px', fontWeight: 700 } as const;
  return (
    <div style={{ position: 'fixed', inset: 0, background: colors.navy, touchAction: 'none' }}>
      <canvas ref={canvas} onPointerDown={tap} style={{ width: '100%', height: '100%', display: 'block', outline: 'none' }} />
      <div style={{ position: 'absolute', top: 8, left: 8, display: 'flex', gap: 8, alignItems: 'center', color: colors.text, font: '14px system-ui' }}>
        <button style={btn} onClick={() => go('menu')}>← Меню</button>
        <select value={quality} onChange={(e) => { const q = e.target.value as QualityLevel; setQuality(q); view.current?.setQuality(q); }}>
          <option value="low">Низкое</option><option value="medium">Среднее</option><option value="high">Высокое</option>
        </select>
        <span style={{ color: colors.textMuted }}>Тап по земле — идти</span>
      </div>
      {err && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: colors.danger, padding: 24 }}>3D недоступно: {err}</div>}
    </div>
  );
}
