import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { MatchRoom } from './room';

export interface RunningServer { gameServer: Server; port: number; close(): Promise<void> }

/** Запускает игровой сервер: комната `match` и /health на том же порту. */
export async function startServer(port: number): Promise<RunningServer> {
  const gameServer = new Server({
    transport: new WebSocketTransport(),
    gracefullyShutdown: false,
    express: (app) => { app.get('/health', (_req: unknown, res: { json: (b: unknown) => unknown }) => { res.json({ ok: true, service: 'game-server' }); }); },
  });
  gameServer.define('match', MatchRoom);
  await gameServer.listen(port);
  return { gameServer, port, close: () => gameServer.gracefullyShutdown(false) };
}
