import { Client, type Room } from '@colyseus/sdk';
import { MSG, RECONNECT_SECONDS, type Snapshot, type StartInfo } from '@legends/networking';
import type { ClientCommand } from '@legends/shared';
import type { OnlineLink } from './engine/view';

export interface Connection extends OnlineLink { leave(): Promise<void> }

/** Подключается к игровому серверу (Colyseus), ждёт стартовое сообщение и возвращает канал для view. Сам обрывает связь — переподключается. */
export async function connectOnline(url: string, heroId: string, name: string): Promise<Connection> {
  const client = new Client(url);
  let room: Room = await client.joinOrCreate('match', { heroId, name });
  let start: StartInfo | null = null;
  let queue: Snapshot[] = [];
  let status: 'ok' | 'reconnecting' | 'lost' = 'ok';
  let closed = false;

  const bind = (r: Room) => {
    r.onMessage(MSG.start, (m: StartInfo) => { start = m; });
    r.onMessage(MSG.snapshot, (m: Snapshot) => { queue.push(m); if (queue.length > 60) queue = queue.slice(-30); });
    r.onMessage(MSG.roster, () => {});
    r.onLeave(() => { if (!closed) void recover(r.reconnectionToken); });
  };
  const recover = async (token: string) => {
    status = 'reconnecting';
    const until = Date.now() + RECONNECT_SECONDS * 1000;
    while (!closed && Date.now() < until) {
      try { room = await client.reconnect(token); bind(room); status = 'ok'; return; } catch { await new Promise((r) => setTimeout(r, 1500)); }
    }
    if (!closed) status = 'lost';
  };
  bind(room);

  const t0 = Date.now();
  while (!start) { if (Date.now() - t0 > 8000) throw new Error('сервер не прислал данные матча'); await new Promise((r) => setTimeout(r, 25)); }
  const info: StartInfo = start;
  return {
    slots: info.slots, owner: info.owner,
    drain: () => { const q = queue; queue = []; return q; },
    send: (cmd: ClientCommand) => { if (status === 'ok') room.send(MSG.command, cmd); },
    status: () => status,
    close: () => { closed = true; try { room.send(MSG.bye, {}); void room.leave(); } catch { /* уже закрыто */ } },
    leave: async () => { closed = true; try { room.send(MSG.bye, {}); await room.leave(); } catch { /* уже закрыто */ } },
  };
}
