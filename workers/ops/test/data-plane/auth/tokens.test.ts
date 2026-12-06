import { describe, expect, it } from 'vitest';
import { signAccessToken, verifyAccessToken } from '../../../../shared/src/auth/session-token';
import {
  canonicalNow,
  isOneTimeTokenShape,
  newOneTimeToken,
  newRefreshToken,
  parseRefreshToken,
  refreshTokenFor,
  sha256Hex,
  timingSafeEqualText,
} from '../../../src/data-plane/auth/tokens';
import { ISSUER, jwtHeader, jwtPayload, TEST_SECRET } from './harness';

const UID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const SID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const B64URL = /^[A-Za-z0-9_-]+$/;

describe('access tokens (§4.9.2)', () => {
  it('carry the GoTrue claim set, HS256 without kid, base64url without padding', async () => {
    const iat = 1_765_000_000;
    const { token, exp } = await signAccessToken({
      sub: UID, email: 'person@example.test', sessionId: SID,
      appMetadata: { provider: 'email', providers: ['email'] }, userMetadata: { first_name: 'Ada' },
      amr: { method: 'password', timestamp: iat - 5 }, iat,
    }, { secret: TEST_SECRET, issuer: ISSUER });
    expect(exp).toBe(iat + 3600);
    const parts = token.split('.');
    expect(parts).toHaveLength(3);
    for (const part of parts) expect(part).toMatch(B64URL);
    expect(token).not.toContain('=');
    expect(jwtHeader(token)).toEqual({ alg: 'HS256', typ: 'JWT' });
    const payload = jwtPayload(token);
    expect(Object.keys(payload)).toEqual(['iss', 'sub', 'aud', 'exp', 'iat', 'email', 'phone', 'app_metadata', 'user_metadata', 'role', 'aal', 'amr', 'session_id', 'is_anonymous']);
    expect(payload).toEqual({
      iss: ISSUER, sub: UID, aud: 'authenticated', exp: iat + 3600, iat, email: 'person@example.test', phone: '',
      app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { first_name: 'Ada' },
      role: 'authenticated', aal: 'aal1', amr: [{ method: 'password', timestamp: iat - 5 }], session_id: SID, is_anonymous: false,
    });
  });

  it('verify with the issuer, audience and expiry; no leeway', async () => {
    const iat = 1_765_000_000;
    const { token } = await signAccessToken({
      sub: UID, email: 'person@example.test', sessionId: SID, appMetadata: {}, userMetadata: {}, amr: { method: 'password', timestamp: iat }, iat,
    }, { secret: TEST_SECRET, issuer: ISSUER });
    const ok = await verifyAccessToken(token, { secret: TEST_SECRET, issuer: ISSUER, nowSec: iat + 3599 });
    expect(ok).toEqual({ ok: true, claims: { sub: UID, email: 'person@example.test', sessionId: SID, exp: iat + 3600, iat } });
    expect(await verifyAccessToken(token, { secret: TEST_SECRET, issuer: ISSUER, nowSec: iat + 3600 })).toEqual({ ok: false, reason: 'expired' });
    expect(await verifyAccessToken(token, { secret: `${TEST_SECRET}-other`, issuer: ISSUER, nowSec: iat })).toEqual({ ok: false, reason: 'signature' });
    expect(await verifyAccessToken(token, { secret: TEST_SECRET, issuer: 'https://other.example/auth/v1', nowSec: iat })).toEqual({ ok: false, reason: 'claims' });
  });
});

describe('refresh tokens (F7-15)', () => {
  it('are <id>.<mac>, 16-byte id and HMAC-SHA256 mac, both base64url; D1 gets the SHA-256 only', async () => {
    const t = await newRefreshToken(TEST_SECRET);
    expect(t.token).toMatch(/^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
    expect(t.token.startsWith(`${t.id}.`)).toBe(true);
    expect(t.sha256).toBe(await sha256Hex(t.token));
    expect(t.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(await refreshTokenFor(TEST_SECRET, t.id)).toBe(t.token);
  });

  it('parse only with a matching MAC', async () => {
    const t = await newRefreshToken(TEST_SECRET);
    expect(await parseRefreshToken(TEST_SECRET, t.token)).toEqual({ id: t.id, sha256: t.sha256 });
    expect(await parseRefreshToken(`${TEST_SECRET}-rotated`, t.token)).toBeNull();
    const tampered = `${t.token.slice(0, -1)}${t.token.endsWith('A') ? 'B' : 'A'}`;
    expect(await parseRefreshToken(TEST_SECRET, tampered)).toBeNull();
    for (const bad of [undefined, null, 42, '', 'abc', `${t.id}`, `${t.id}.${t.id}`]) expect(await parseRefreshToken(TEST_SECRET, bad)).toBeNull();
  });
});

describe('one-time tokens and helpers', () => {
  it('one-time tokens are 32 random bytes in base64url with their SHA-256', async () => {
    const a = await newOneTimeToken();
    const b = await newOneTimeToken();
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.token).not.toBe(b.token);
    expect(a.sha256).toBe(await sha256Hex(a.token));
    expect(isOneTimeTokenShape(a.token)).toBe(true);
    expect(isOneTimeTokenShape(`${a.token}x`)).toBe(false);
    expect(isOneTimeTokenShape(null)).toBe(false);
  });

  it('canonical timestamps trim trailing zeros (F7-9)', () => {
    expect(canonicalNow(new Date('2026-12-06T10:00:00.000Z'))).toBe('2026-12-06T10:00:00+00:00');
    expect(canonicalNow(new Date('2026-12-06T10:00:00.120Z'))).toBe('2026-12-06T10:00:00.12+00:00');
    expect(canonicalNow(new Date('2026-12-06T10:00:00.007Z'))).toBe('2026-12-06T10:00:00.007+00:00');
  });

  it('compares strings in constant time', () => {
    expect(timingSafeEqualText('abc', 'abc')).toBe(true);
    expect(timingSafeEqualText('abc', 'abd')).toBe(false);
    expect(timingSafeEqualText('abc', 'abcd')).toBe(false);
  });
});
