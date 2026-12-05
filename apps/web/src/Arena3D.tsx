import { useEffect, useRef, useState } from 'react';
import { colors } from '@legends/ui';
import { heroById } from '@legends/game-data';
import type { Vec2 } from '@legends/shared';
import { createGameView, type GameView, type OnlineLink, type ViewStats } from './engine/view';
import { pickInitialQuality, type QualityLevel } from './engine/quality';
import { screenToMapDir } from './engine/coords';
import { keysToVector } from './input';
import { useUi } from './store';
import { Minimap } from './Minimap';
import { Joystick } from './Joystick';
import { Hud } from './Hud';

declare global { interface Window { __legends?: GameView } }

/** Матч 5 на 5 с ботами (локально, Фаза 4). Сетевая игра — с Фазы 5. */
export function Arena3D({ online }: { online?: OnlineLink } = {}) {
  const { heroId, go } = useUi();
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<GameView | null>(null);
  const [run, setRun] = useState(0);
  const [stats, setStats] = useState<ViewStats | null>(null);
  const [quality, setQuality] = useState<QualityLevel>(() =>
    pickInitialQuality({ mobile: /Android|iPhone|iPad/i.test(navigator.userAgent), cores: navigator.hardwareConcurrency || 4, memoryGb: (navigator as { deviceMemory?: number }).deviceMemory }));
  const [err, setErr] = useState<string | null>(null);
  const aim = useRef<Vec2 | undefined>(undefined);
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  useEffect(() => {
    if (!canvas.current || !heroById(heroId)) return;
    try {
      const v = createGameView({ canvas: canvas.current, heroId, quality, onQuality: setQuality, online });
      view.current = v; window.__legends = v;
      const t = setInterval(() => setStats(v.stats()), 100);
      return () => { clearInterval(t); v.dispose(); view.current = null; };
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    // качество меняется отдельным вызовом setQuality, пересоздавать сцену не нужно
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heroId, run]);

  // Клавиатура: WASD/стрелки — движение; 1-4 — умения (прицел в сторону курсора); Shift+1-4 — прокачка.
  const joy = useRef({ x: 0, y: 0 });
  const keys = useRef(new Set<string>());
  const applyDir = () => {
    const k = keysToVector(keys.current);
    const sv = Math.hypot(k.x, k.y) > 0 ? k : joy.current;
    const d = screenToMapDir(sv.x, sv.y);
    view.current?.command({ type: 'moveDir', seq: 0, x: d.x, y: d.y });
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const k = e.key;
      if (e.shiftKey && '!@#$'.includes(k) && k.length === 1) { view.current?.command({ type: 'learn', seq: 0, slot: '!@#$'.indexOf(k) as 0 | 1 | 2 | 3 }); return; }
      if (k >= '1' && k <= '4') { if (!e.repeat) view.current?.cast(Number(k) - 1, aim.current); return; }
      keys.current.add(k.toLowerCase()); applyDir();
    };
    const up = (e: KeyboardEvent) => { keys.current.delete(e.key.toLowerCase()); applyDir(); };
    const blur = () => { keys.current.clear(); applyDir(); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, []);

  const tap = (e: React.PointerEvent) => {
    const v = view.current; if (!v) return;
    const enemy = v.pickEnemy(e.clientX, e.clientY);
    if (enemy !== null) { v.command({ type: 'attack', seq: 0, targetId: enemy }); return; }
    const p = v.pickGround(e.clientX, e.clientY);
    if (p) v.command({ type: 'move', seq: 0, target: p });
  };
  const hover = (e: React.PointerEvent) => { if (!touch) aim.current = view.current?.pickGround(e.clientX, e.clientY) ?? undefined; };
  const btn = { background: colors.gold, color: '#1a1405', border: 0, borderRadius: 12, padding: '6px 12px', fontWeight: 700 } as const;

  return (
    <div style={{ position: 'fixed', inset: 0, background: colors.navy, touchAction: 'none', userSelect: 'none' }}>
      <canvas ref={canvas} onPointerDown={tap} onPointerMove={hover} onContextMenu={(e) => e.preventDefault()} style={{ width: '100%', height: '100%', display: 'block', outline: 'none' }} />
      <div style={{ position: 'absolute', top: 8, left: 8, display: 'flex', gap: 8, alignItems: 'center', color: colors.text, font: '14px system-ui' }}>
        <button style={btn} onClick={() => go('menu')}>←</button>
        <select value={quality} onChange={(e) => { const q = e.target.value as QualityLevel; setQuality(q); view.current?.setQuality(q); }}>
          <option value="low">Низкое</option><option value="medium">Среднее</option><option value="high">Высокое</option>
        </select>
        <span style={{ color: colors.textMuted }}>{touch ? 'Джойстик · тап по врагу — атака' : 'WASD · клик · 1-4 умения · Shift+1-4 прокачка'}</span>
      </div>
      {stats && <Hud s={stats} view={() => view.current} onCast={(i) => view.current?.cast(i, undefined)} onRestart={() => (online ? go('menu') : setRun((r) => r + 1))} onMenu={() => go('menu')} />}
      {touch && <Joystick onChange={(v) => { joy.current = v; applyDir(); }} />}
      <Minimap view={() => view.current} onTap={(p) => view.current?.command({ type: 'move', seq: 0, target: p })} />
      {stats && stats.net !== 'ok' && stats.net !== 'local' && (
        <div style={{ position: 'absolute', top: 44, left: '50%', transform: 'translateX(-50%)', background: '#000b', color: colors.text, padding: '6px 12px', borderRadius: 10, font: '14px system-ui' }}>
          {stats.net === 'reconnecting' ? 'Связь потеряна, переподключение…' : 'Соединение потеряно'}
        </div>
      )}
      {err && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: colors.danger, padding: 24 }}>3D недоступно: {err}</div>}
    </div>
  );
}
