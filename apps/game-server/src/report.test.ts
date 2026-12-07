import { describe, it, expect } from 'vitest';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { postResult, newMatchId, type MatchReport } from './report';

const report = (): MatchReport => ({ matchId: newMatchId(), startedAt: new Date().toISOString(), durationS: 600, winner: 0, players: [] });

async function stub(handler: (req: { key: string | undefined; body: unknown }) => number) {
  const calls: { key: string | undefined; body: unknown }[] = [];
  const srv = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
      const c = { key: req.headers['x-internal-key'] as string | undefined, body: JSON.parse(raw) }; calls.push(c);
      res.writeHead(handler(c)).end('{}');
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, calls, close: () => new Promise((r) => srv.close(r)) };
}

describe('отправка результата матча', () => {
  it('успех: ключ передан, данные дошли', async () => {
    const s = await stub(() => 200);
    const r = report();
    expect(await postResult({ apiUrl: s.url, internalKey: 'k'.repeat(20) }, r, { delayMs: 1 })).toBe(true);
    expect(s.calls[0]!.key).toBe('k'.repeat(20)); expect((s.calls[0]!.body as MatchReport).matchId).toBe(r.matchId);
    await s.close();
  });
  it('временные ошибки 5xx повторяются до успеха', async () => {
    let n = 0; const s = await stub(() => (++n < 3 ? 503 : 200));
    expect(await postResult({ apiUrl: s.url, internalKey: 'k'.repeat(20) }, report(), { delayMs: 1 })).toBe(true);
    expect(s.calls).toHaveLength(3); await s.close();
  });
  it('отказ 4xx не повторяется', async () => {
    const s = await stub(() => 403);
    expect(await postResult({ apiUrl: s.url, internalKey: 'x'.repeat(20) }, report(), { delayMs: 1 })).toBe(false);
    expect(s.calls).toHaveLength(1); await s.close();
  });
  it('недоступный сервер: ограниченное число попыток, без исключения', async () => {
    expect(await postResult({ apiUrl: 'http://127.0.0.1:1', internalKey: 'k'.repeat(20) }, report(), { attempts: 2, delayMs: 1 })).toBe(false);
  });
});
