import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { MatchRoom } from './room';
import { GameRoom } from './game';
import { LobbyRoom } from './lobby';
import type { QueueConfig } from './queue';

export interface RunningServer { gameServer: Server; port: number; close(): Promise<void> }

/** Запускает игровой сервер: комната `match` и /health на том же порту. */
export async function startServer(port: number, queue: Partial<Omit<QueueConfig, 'heroIds'>> = {}): Promise<RunningServer> {
  const gameServer = new Server({
    transport: new WebSocketTransport(),
    gracefullyShutdown: false,
    express: (app) => { app.get('/health', (_req: unknown, res: { json: (b: unknown) => unknown }) => { res.json({ ok: true, service: 'game-server' }); }); },
  });
  gameServer.define('match', MatchRoom); // свободная песочница (разработка, тесты)
  gameServer.define('game', GameRoom); // матч из лобби, вход по билету
  gameServer.define('lobby', LobbyRoom, queue);
  await gameServer.listen(port);
  return { gameServer, port, close: () => gameServer.gracefullyShutdown(false) };
}
