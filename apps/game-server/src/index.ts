import { createHealthServer } from './health';

/** Фаза 1: сервер поднимает только /health. Комнаты Colyseus появятся в фазе 5. */
const port = Number(process.env.PORT ?? 2567);
createHealthServer('game-server').listen(port, () => console.log(`game-server: http://localhost:${port}/health`));
