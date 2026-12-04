import { useRef, useState } from 'react';
import { colors } from '@legends/ui';
import { joystickVector } from './input';

const R = 55;
/** Виртуальный джойстик для телефона. onChange получает экранный вектор (x вправо, y вверх, длина 0..1). */
export function Joystick({ onChange }: { onChange: (v: { x: number; y: number }) => void }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const active = useRef<number | null>(null);
  const move = (e: React.PointerEvent) => {
    if (active.current !== e.pointerId || !base.current) return;
    const r = base.current.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy) || 1, k = Math.min(1, R / len);
    setKnob({ x: dx * k, y: dy * k });
    onChange(joystickVector(dx, dy, R));
  };
  const end = (e: React.PointerEvent) => {
    if (active.current !== e.pointerId) return;
    active.current = null; setKnob({ x: 0, y: 0 }); onChange({ x: 0, y: 0 });
  };
  return (
    <div ref={base} data-testid="joystick" style={{ position: 'absolute', left: 24, bottom: 24, width: R * 2, height: R * 2, borderRadius: '50%', background: 'rgba(11,18,38,.55)', border: `2px solid ${colors.cyan}`, touchAction: 'none' }}
      onPointerDown={(e) => { e.stopPropagation(); active.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <div style={{ position: 'absolute', left: R - 22 + knob.x, top: R - 22 + knob.y, width: 44, height: 44, borderRadius: '50%', background: colors.gold, opacity: 0.9 }} />
    </div>
  );
}
