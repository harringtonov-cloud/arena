import { startServer } from './server';

const port = Number(process.env.PORT ?? 2567);
startServer(port, { queueWaitMs: Number(process.env.QUEUE_WAIT_MS ?? 20000) }).then(() => console.log(`game-server: ws://localhost:${port}  health: http://localhost:${port}/health`)).catch((e) => { console.error(e); process.exit(1); });
