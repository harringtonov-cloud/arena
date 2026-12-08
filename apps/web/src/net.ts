import { Client, type Room } from '@colyseus/sdk';
import { MSG, RECONNECT_SECONDS, type Snapshot, type StartInfo } from '@legends/networking';
import type { ClientCommand } from '@legends/shared';
import type { ChatLine, OnlineLink } from './engine/view';

export interface Connection extends OnlineLink { leave(): Promise<void> }

/** Входит в матч по билету из лобби, ждёт стартовое сообщение и возвращает канал для view. При обрыве переподключается. */
export async function joinGame(client: Client, matchId: string, ticket: string): Promise<Connection> {
  let room: Room = await client.joinById(matchId, { ticket });
  let start: StartInfo | null = null;
  let queue: Snapshot[] = [];
  let status: 'ok' | 'reconnecting' | 'lost' = 'ok';
  let closed = false;
  const chatLog: ChatLine[] = [];

  const bind = (r: Room) => {
    r.onMessage(MSG.start, (m: StartInfo) => { start = m; });
    r.onMessage(MSG.snapshot, (m: Snapshot) => { queue.push(m); if (queue.length > 60) queue = queue.slice(-30); });
    r.onMessage(MSG.roster, () => {});
    r.onMessage(MSG.chat, (m: ChatLine) => { chatLog.push(m); if (chatLog.length > 50) chatLog.shift(); });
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
    chat: { log: () => chatLog, send: (text, scope) => { if (status === 'ok') room.send(MSG.chat, { text, scope }); } },
    close: () => { closed = true; try { room.send(MSG.bye, {}); void room.leave(); } catch { /* уже закрыто */ } },
    leave: async () => { closed = true; try { room.send(MSG.bye, {}); await room.leave(); } catch { /* уже закрыто */ } },
  };
}
