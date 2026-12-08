import { useState } from 'react';
import { colors } from '@legends/ui';
import type { GameView } from './engine/view';

/** Чат матча (онлайн): последние сообщения, ввод, выбор «команде / всем». Фильтрацию, мут и блокировки делает сервер. */
export function Chat({ view }: { view: () => GameView | null }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [scope, setScope] = useState<'team' | 'all'>('team');
  const chat = view()?.chat;
  if (!chat) return null;
  const send = () => { const t = text.trim(); if (t) chat.send(t, scope); setText(''); };
  const stop = (e: React.PointerEvent) => e.stopPropagation();
  const lines = chat.log().slice(-6);
  return (
    <div onPointerDown={stop} style={{ position: 'absolute', left: '50%', top: 8, transform: 'translateX(-50%)', width: 'min(300px, 46vw)', color: colors.text, font: '12px system-ui', textShadow: '0 1px 2px #000' }}>
      <div data-testid="chat-log" style={{ pointerEvents: 'none' }}>
        {lines.map((l, i) => <div key={i} style={{ color: l.system ? colors.danger : l.scope === 'all' ? colors.text : colors.cyan }}>{l.system ? l.text : <><b>{l.scope === 'all' ? '[все] ' : ''}{l.from}:</b> {l.text}</>}</div>)}
      </div>
      {open ? (
        <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
          <button onPointerDown={(e) => { stop(e); setScope(scope === 'team' ? 'all' : 'team'); }} style={{ border: 0, borderRadius: 8, background: colors.navyLight, color: colors.text, padding: '4px 6px' }}>{scope === 'team' ? 'Команде' : 'Всем'}</button>
          <input data-testid="chat-input" value={text} maxLength={120} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') send(); }} style={{ flex: 1, minWidth: 0, borderRadius: 8, border: 0, padding: 4, fontSize: 14 }} />
          <button data-testid="chat-send" onPointerDown={(e) => { stop(e); send(); }} style={{ border: 0, borderRadius: 8, background: colors.gold, color: '#1a1405', padding: '4px 8px', fontWeight: 700 }}>➤</button>
          <button onPointerDown={(e) => { stop(e); setOpen(false); }} style={{ border: 0, borderRadius: 8, background: colors.navyLight, color: colors.text, padding: '4px 6px' }}>✕</button>
        </div>
      ) : (
        <button data-testid="chat-open" onPointerDown={(e) => { stop(e); setOpen(true); }} style={{ border: 0, borderRadius: 8, background: '#0009', color: colors.text, padding: '3px 8px', marginTop: 4 }}>💬</button>
      )}
    </div>
  );
}
