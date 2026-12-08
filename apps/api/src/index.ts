import { createApi } from './http/app';
import { createPool, migrate } from './core/db';

const need = (k: string): string => { const v = process.env[k]; if (!v) { console.error(`Не задана переменная окружения ${k}`); process.exit(1); } return v; };

const pool = createPool(need('DATABASE_URL'));
const applied = await migrate(pool);
if (applied.length) console.log('миграции применены:', applied.join(', '));
const app = await createApi({ jwtSecret: need('JWT_SECRET'), internalKey: need('INTERNAL_KEY'), corsOrigin: process.env.CORS_ORIGIN ?? '*', adminNicknames: (process.env.ADMIN_NICKNAMES ?? '').split(',') }, pool);
const port = Number(process.env.PORT ?? 3000);
await app.listen(port, '0.0.0.0');
console.log(`api: http://localhost:${port}/health`);
