import { startServer } from './server';

const port = Number(process.env.PORT ?? 2567);
startServer(port, { queueWaitMs: Number(process.env.QUEUE_WAIT_MS ?? 20000) }, {
  jwtSecret: process.env.JWT_SECRET,
  report: process.env.API_URL && process.env.INTERNAL_KEY ? { apiUrl: process.env.API_URL, internalKey: process.env.INTERNAL_KEY } : undefined,
  allowGuests: process.env.ALLOW_GUESTS !== '0',
}).then(() => console.log(`game-server: ws://localhost:${port}  health: http://localhost:${port}/health`)).catch((e) => { console.error(e); process.exit(1); });
