import pg from 'pg';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export type Pool = pg.Pool;

export function createPool(url: string): Pool {
  // Supabase и большинство облачных Postgres требуют TLS; локальный — нет.
  const local = /@(localhost|127\.0\.0\.1)/.test(url);
  return new pg.Pool({ connectionString: url, max: 8, ssl: local ? undefined : { rejectUnauthorized: false } });
}

/** Применяет database/migrations/*.sql по порядку один раз; безопасно при параллельном запуске (advisory lock). */
export async function migrate(pool: Pool, dir = fileURLToPath(new URL('../../../../database/migrations', import.meta.url))): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('select pg_advisory_lock(727001)');
    await client.query('create table if not exists public.legends_migrations (name text primary key, applied_at timestamptz not null default now())');
    const done = new Set((await client.query<{ name: string }>('select name from public.legends_migrations')).rows.map((r) => r.name));
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await client.query('begin');
      try {
        await client.query(readFileSync(join(dir, f), 'utf8'));
        await client.query('insert into public.legends_migrations(name) values ($1)', [f]);
        await client.query('commit');
        applied.push(f);
      } catch (e) { await client.query('rollback'); throw e; }
    }
  } finally {
    await client.query('select pg_advisory_unlock(727001)').catch(() => {});
    client.release();
  }
  return applied;
}
