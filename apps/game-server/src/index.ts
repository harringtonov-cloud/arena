import { startServer } from './server';

const port = Number(process.env.PORT ?? 2567);
startServer(port).then(() => console.log(`game-server: ws://localhost:${port}  health: http://localhost:${port}/health`)).catch((e) => { console.error(e); process.exit(1); });
