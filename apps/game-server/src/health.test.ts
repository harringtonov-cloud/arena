import { describe, it, expect } from 'vitest';
import type { AddressInfo } from 'node:net';
import { createHealthServer } from './health';

describe('health', () => {
  it('отвечает ok на /health и 404 на остальное', async () => {
    const s = createHealthServer('test');
    await new Promise<void>((r) => s.listen(0, r));
    const port = (s.address() as AddressInfo).port;
    const ok = await fetch(`http://127.0.0.1:${port}/health`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, service: 'test' });
    expect((await fetch(`http://127.0.0.1:${port}/nope`)).status).toBe(404);
    await new Promise((r) => s.close(r));
  });
});
