import { describe, it, expect } from 'vitest';
import { signAccessToken, verifyAccessToken } from './index';

const S = 'x'.repeat(40);
describe('access-токены', () => {
  it('подпись и проверка', async () => {
    const t = await signAccessToken(S, { sub: 'u1', nick: 'Аня' });
    expect(await verifyAccessToken(S, t)).toEqual({ sub: 'u1', nick: 'Аня' });
  });
  it('просроченный, чужой секрет и подделка отклоняются', async () => {
    const old = await signAccessToken(S, { sub: 'u1', nick: 'a' }, -10);
    expect(await verifyAccessToken(S, old)).toBeNull();
    const t = await signAccessToken(S, { sub: 'u1', nick: 'a' });
    expect(await verifyAccessToken('y'.repeat(40), t)).toBeNull();
    const [h, p, s] = t.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ sub: 'admin', nick: 'a', iss: 'arena-legends', aud: 'arena-legends-game', exp: 9999999999 })).toString('base64url');
    expect(await verifyAccessToken(S, `${h}.${forgedPayload}.${s}`)).toBeNull();
  });
  it('alg none отвергается', async () => {
    const hdr = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const pl = Buffer.from(JSON.stringify({ sub: 'admin', nick: 'x', iss: 'arena-legends', aud: 'arena-legends-game', exp: 9999999999 })).toString('base64url');
    expect(await verifyAccessToken(S, `${hdr}.${pl}.`)).toBeNull();
  });
  it('мусор и короткий секрет', async () => {
    expect(await verifyAccessToken(S, 'мусор')).toBeNull();
    await expect(signAccessToken('коротко', { sub: 'a', nick: 'b' })).rejects.toThrow();
  });
});
