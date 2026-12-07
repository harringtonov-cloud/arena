import { SignJWT, jwtVerify } from 'jose';

export interface AccessClaims { sub: string; nick: string }
const ISSUER = 'arena-legends', AUDIENCE = 'arena-legends-game';
export const ACCESS_TTL_SECONDS = 15 * 60;

const key = (secret: string): Uint8Array => {
  if (secret.length < 32) throw new Error('JWT_SECRET должен быть не короче 32 символов');
  return new TextEncoder().encode(secret);
};

/** Короткоживущий access-токен (HS256). Используется и API, и игровым сервером. */
export async function signAccessToken(secret: string, claims: AccessClaims, ttlSeconds = ACCESS_TTL_SECONDS): Promise<string> {
  return new SignJWT({ nick: claims.nick })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(claims.sub).setIssuer(ISSUER).setAudience(AUDIENCE)
    .setIssuedAt().setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds).sign(key(secret));
}

/** Возвращает claims или null (подпись, срок, издатель, алгоритм — всё проверяется; `alg: none` отвергается). */
export async function verifyAccessToken(secret: string, token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), { issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string' || typeof payload.nick !== 'string') return null;
    return { sub: payload.sub, nick: payload.nick };
  } catch { return null; }
}
