import { useEffect, useRef } from 'react';
import { GAME_MAP } from '@legends/game-data';
import { colors } from '@legends/ui';
import type { Vec2 } from '@legends/shared';
import type { GameView } from './engine/view';

const SIZE = 150;
const K = SIZE / GAME_MAP.size.width;
const TEAM = ['#3b82f6', '#ef4444'];

/** Миникарта: 2D-канвас, перерисовка 10 раз в секунду (экономит батарею). Тап — идти в точку. */
export function Minimap({ view, onTap }: { view: () => GameView | null; onTap: (p: Vec2) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const draw = () => {
      const v = view(); if (!v) return;
      const s = v.stats();
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.fillStyle = '#10241b'; ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.strokeStyle = '#5a5a66'; ctx.lineWidth = GAME_MAP.laneWidth * K * 0.7; ctx.lineJoin = 'round';
      for (const l of GAME_MAP.lanes) { ctx.beginPath(); l.path.forEach((p, i) => (i ? ctx.lineTo(p.x * K, p.y * K) : ctx.moveTo(p.x * K, p.y * K))); ctx.stroke(); }
      for (const t of GAME_MAP.towers) { ctx.fillStyle = TEAM[t.team]!; ctx.fillRect(t.pos.x * K - 2, t.pos.y * K - 2, 4, 4); }
      for (const t of [0, 1] as const) { const c = GAME_MAP.cores[t]; ctx.fillStyle = TEAM[t]!; ctx.fillRect(c.x * K - 5, c.y * K - 5, 10, 10); }
      for (const m of s.minions) { ctx.fillStyle = TEAM[m.team]!; ctx.fillRect(m.x * K - 1, m.y * K - 1, 2, 2); }
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.fillStyle = colors.gold;
      ctx.beginPath(); ctx.arc(s.hero.x * K, s.hero.y * K, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    };
    draw();
    const id = setInterval(draw, 100);
    return () => clearInterval(id);
  }, [view]);
  const tap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    onTap({ x: ((e.clientX - r.left) / r.width) * GAME_MAP.size.width, y: ((e.clientY - r.top) / r.height) * GAME_MAP.size.height });
  };
  return <canvas ref={ref} data-testid="minimap" width={SIZE} height={SIZE} onPointerDown={tap}
    style={{ position: 'absolute', right: 8, bottom: 8, width: SIZE, height: SIZE, border: `2px solid ${colors.gold}`, borderRadius: 8, opacity: 0.92 }} />;
}
