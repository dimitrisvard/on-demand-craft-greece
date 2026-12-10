// Signed object URLs (PHASE7_SPEC.md §4.10.3): HS256 tokens `{url, iat, exp}` signed with
// HMAC-SHA256(AUTH_JWT_SECRET, 'storage-url-v1'). jose and node:crypto are the independent oracles.

import { createHmac } from 'node:crypto';
import { decodeJwt, decodeProtectedHeader, jwtVerify, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { signObjectToken, verifyObjectToken } from '../../../src/storage/compat/signed-url';

// Built at run time (secret-shaped literals are never committed).
const SECRET = ['test', 'signing', 'value', String(Date.now() % 7)].join('-');
const OTHER_SECRET = SECRET + '-other';
const KEY = 'rfq-files/RFQ-01122026-1/part-1/drawing.pdf';
const NOW = 1_800_000_000;

function derivedKey(secret: string): Uint8Array {
  return new Uint8Array(createHmac('sha256', secret).update('storage-url-v1').digest());
}

function swapPart(token: string, index: number, value: string): string {
  const parts = token.split('.');
  parts[index] = value;
  return parts.join('.');
}

function b64url(value: unknown): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('signObjectToken', () => {
  it('is a HS256 JWT over {url, iat, exp} that the derived key verifies (jose oracle)', async () => {
    const token = await signObjectToken(SECRET, KEY, 60, NOW);
    expect(decodeProtectedHeader(token)).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(decodeJwt(token)).toEqual({ url: KEY, iat: NOW, exp: NOW + 60 });
    const { payload } = await jwtVerify(token, derivedKey(SECRET), { algorithms: ['HS256'], currentDate: new Date((NOW + 1) * 1000) });
    expect(payload.url).toBe(KEY);
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it('is not signed with the secret itself (separate from access tokens)', async () => {
    const token = await signObjectToken(SECRET, KEY, 60, NOW);
    await expect(jwtVerify(token, new TextEncoder().encode(SECRET), { currentDate: new Date(NOW * 1000) })).rejects.toThrow();
  });

  it('refuses an expiry outside 1 … 604,800 seconds', async () => {
    for (const bad of [0, -1, 604_801, 1.5, Number.NaN]) await expect(signObjectToken(SECRET, KEY, bad, NOW)).rejects.toThrow(RangeError);
    await expect(signObjectToken(SECRET, KEY, 1, NOW)).resolves.toBeTypeOf('string');
    await expect(signObjectToken(SECRET, KEY, 604_800, NOW)).resolves.toBeTypeOf('string');
  });

  it('refuses an empty secret', async () => {
    await expect(signObjectToken('', KEY, 60, NOW)).rejects.toThrow();
  });
});

describe('verifyObjectToken', () => {
  it('accepts the token for its key until exp', async () => {
    const token = await signObjectToken(SECRET, KEY, 60, NOW);
    expect(await verifyObjectToken(SECRET, token, KEY, NOW)).toBe('ok');
    expect(await verifyObjectToken(SECRET, token, KEY, NOW + 59)).toBe('ok');
  });

  it('reports expired at and after exp', async () => {
    const token = await signObjectToken(SECRET, KEY, 60, NOW);
    expect(await verifyObjectToken(SECRET, token, KEY, NOW + 60)).toBe('expired');
    expect(await verifyObjectToken(SECRET, token, KEY, NOW + 86_400)).toBe('expired');
  });

  it('refuses the token for another key, another path in the bucket and another bucket', async () => {
    const token = await signObjectToken(SECRET, KEY, 60, NOW);
    expect(await verifyObjectToken(SECRET, token, 'rfq-files/RFQ-01122026-1/part-1/other.pdf', NOW)).toBe('invalid');
    expect(await verifyObjectToken(SECRET, token, 'quote-files/RFQ-01122026-1/part-1/drawing.pdf', NOW)).toBe('invalid');
    expect(await verifyObjectToken(SECRET, token, `${KEY}x`, NOW)).toBe('invalid');
    // An expired token for another key is invalid, not expired.
    expect(await verifyObjectToken(SECRET, token, 'sitemaps/x.xml', NOW + 3600)).toBe('invalid');
  });

  it('refuses a token signed with another secret', async () => {
    const token = await signObjectToken(OTHER_SECRET, KEY, 60, NOW);
    expect(await verifyObjectToken(SECRET, token, KEY, NOW)).toBe('invalid');
  });

  it('refuses a payload changed to another key or a later expiry (signature no longer matches)', async () => {
    const token = await signObjectToken(SECRET, KEY, 60, NOW);
    expect(await verifyObjectToken(SECRET, swapPart(token, 1, b64url({ url: 'rfq-files/other.pdf', iat: NOW, exp: NOW + 60 })), 'rfq-files/other.pdf', NOW)).toBe('invalid');
    expect(await verifyObjectToken(SECRET, swapPart(token, 1, b64url({ url: KEY, iat: NOW, exp: NOW + 600_000 })), KEY, NOW + 100)).toBe('invalid');
  });

  it('refuses another algorithm, an access-token-style signature and malformed values', async () => {
    const token = await signObjectToken(SECRET, KEY, 60, NOW);
    expect(await verifyObjectToken(SECRET, swapPart(token, 0, b64url({ alg: 'none', typ: 'JWT' })), KEY, NOW)).toBe('invalid');
    expect(await verifyObjectToken(SECRET, swapPart(token, 2, ''), KEY, NOW)).toBe('invalid');
    const rawSecretToken = await new SignJWT({ url: KEY }).setProtectedHeader({ alg: 'HS256', typ: 'JWT' }).setIssuedAt(NOW).setExpirationTime(NOW + 60).sign(new TextEncoder().encode(SECRET));
    expect(await verifyObjectToken(SECRET, rawSecretToken, KEY, NOW)).toBe('invalid');
    for (const bad of ['', 'a', 'a.b', 'a.b.c.d', '!!.??.**', `${token}.`, token.replace(/\./g, '')]) {
      expect(await verifyObjectToken(SECRET, bad, KEY, NOW)).toBe('invalid');
    }
    expect(await verifyObjectToken('', token, KEY, NOW)).toBe('invalid');
  });

  it('accepts a token signed by an independent HS256 signer with the derived key and the same payload', async () => {
    const oracle = await new SignJWT({ url: KEY, iat: NOW, exp: NOW + 30 }).setProtectedHeader({ alg: 'HS256', typ: 'JWT' }).sign(derivedKey(SECRET));
    expect(await verifyObjectToken(SECRET, oracle, KEY, NOW)).toBe('ok');
  });
});
