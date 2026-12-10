// POST /auth/v1/token?grant_type=password (§4.9.3, §4.9.4, F7-30).

import bcrypt from 'bcryptjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyAccessToken } from '../../../../shared/src/auth/session-token';
import { resetDummyHash } from '../../../src/data-plane/auth/passwords';
import { resetRateLimitLog } from '../../../src/data-plane/auth/rate-limit';
import { beforeNextBatch, bearer, FakeLimiter, fragmentOf, harness, ISSUER, jwtPayload, seedUser, sessionRow, signIn, T0, TEST_SECRET } from './harness';

afterEach(() => {
  vi.restoreAllMocks();
  resetDummyHash();
  resetRateLimitLog();
});

const INVALID = JSON.stringify({ code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials', message: 'Invalid login credentials' });

describe('password grant', () => {
  it('answers the session JSON with a verified access token and a stored, hashed refresh token', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass', cost: 10, meta: { first_name: 'Ada' } });
    const response = await h.call('POST', 'token?grant_type=password', { body: { email: ' Person@Example.TEST ', password: 'secret-pass', gotrue_meta_security: {} } });
    expect(response.status).toBe(200);
    expect(response.headers.get('x-supabase-api-version')).toBe('2024-01-01');
    const body = await response.json() as Record<string, any>;
    expect(Object.keys(body)).toEqual(['access_token', 'token_type', 'expires_in', 'expires_at', 'refresh_token', 'user']);
    expect(body.token_type).toBe('bearer');
    expect(body.expires_in).toBe(3600);
    expect(body.expires_at).toBe(Math.floor(T0 / 1000) + 3600);
    expect(body.user).toMatchObject({
      id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email, phone: '', is_anonymous: false,
      app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { first_name: 'Ada' },
      last_sign_in_at: '2026-12-06T10:00:00+00:00',
    });
    expect(body.user.identities).toHaveLength(1);
    const check = await verifyAccessToken(body.access_token, { secret: TEST_SECRET, issuer: ISSUER, nowSec: Math.floor(T0 / 1000) });
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    expect(check.claims.sub).toBe(user.id);
    const session = sessionRow(h, check.claims.sessionId);
    expect(session).toMatchObject({ user_id: user.id, amr: 'password', aal: 'aal1', revoked_at: null, not_after: '2027-01-05T10:00:00+00:00' });
    const tokens = h.driver.rows<{ id: string; token_sha256: string }>('SELECT id, token_sha256 FROM auth_refresh_tokens WHERE session_id = ?', check.claims.sessionId);
    expect(tokens).toHaveLength(1);
    expect(body.refresh_token.startsWith(`${tokens[0]!.id}.`)).toBe(true);
    expect(JSON.stringify(h.driver.rows('SELECT * FROM auth_refresh_tokens'))).not.toContain(body.refresh_token);
  });

  it('rehashes a lower-cost $2a$ hash to cost 10 and keeps a cost-10 hash', async () => {
    const h = harness();
    const low = await seedUser(h, { email: 'low@example.test', password: 'legacy-pass', cost: 6, prefix: '2a' });
    const high = await seedUser(h, { email: 'high@example.test', password: 'current-pass', cost: 10, prefix: '2a' });
    const before = h.driver.rows<{ encrypted_password: string }>('SELECT encrypted_password FROM auth_users WHERE id = ?', high.id)[0]!.encrypted_password;
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: low.email, password: low.password } })).status).toBe(200);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: high.email, password: high.password } })).status).toBe(200);
    const lowHash = h.driver.rows<{ encrypted_password: string }>('SELECT encrypted_password FROM auth_users WHERE id = ?', low.id)[0]!.encrypted_password;
    expect(lowHash.startsWith('$2b$10$')).toBe(true);
    expect(await bcrypt.compare('legacy-pass', lowHash)).toBe(true);
    expect(h.driver.rows<{ encrypted_password: string }>('SELECT encrypted_password FROM auth_users WHERE id = ?', high.id)[0]!.encrypted_password).toBe(before);
    // The rehashed account still signs in.
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: low.email, password: low.password } })).status).toBe(200);
  });

  it('wrong password and unknown e-mail give the identical answer, each after one bcrypt compare', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass', cost: 10 });
    const compare = vi.spyOn(bcrypt, 'compare');
    const wrong = await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'not-it' } });
    expect(compare).toHaveBeenCalledTimes(1);
    expect(compare.mock.calls[0]?.[1]).toMatch(/^\$2b\$10\$/);
    compare.mockClear();
    const unknown = await h.call('POST', 'token?grant_type=password', { body: { email: 'nobody@example.test', password: 'not-it' } });
    expect(compare).toHaveBeenCalledTimes(1);
    const dummy = compare.mock.calls[0]?.[1] as string;
    expect(dummy).toMatch(/^\$2b\$10\$/);
    expect(dummy).not.toBe(h.driver.rows<{ encrypted_password: string }>('SELECT encrypted_password FROM auth_users')[0]!.encrypted_password);
    for (const response of [wrong, unknown]) {
      expect(response.status).toBe(400);
      expect(await response.text()).toBe(INVALID);
    }
    expect(h.driver.rows('SELECT * FROM auth_sessions')).toHaveLength(0);
  });

  it('a deleted user does not sign in', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'gone@example.test', password: 'secret-pass' });
    h.driver.exec("UPDATE auth_users SET deleted_at = '2026-11-01T00:00:00+00:00' WHERE id = ?", user.id);
    const response = await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: user.password } });
    expect(response.status).toBe(400);
    expect(await response.text()).toBe(INVALID);
  });

  it('empty fields answer 400 validation_failed "missing email or phone"', async () => {
    const h = harness();
    for (const body of [{}, { email: 'a@example.test' }, { password: 'secret-pass' }, { email: '', password: '' }]) {
      const response = await h.call('POST', 'token?grant_type=password', { body });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ code: 'validation_failed', error_code: 'validation_failed', msg: 'missing email or phone', message: 'missing email or phone' });
    }
  });
});

describe('password grant: the session requires the hash the password was checked against', () => {
  function counts(h: ReturnType<typeof harness>): Record<string, number> {
    return {
      sessions: h.driver.rows('SELECT * FROM auth_sessions').length,
      refreshTokens: h.driver.rows('SELECT * FROM auth_refresh_tokens').length,
    };
  }

  it('a password change committed after the check and before the batch leaves no session (400 invalid_credentials)', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'first-pass' });
    const owner = await signIn(h, user.email, user.password);
    h.clock.ms += 1_000;
    const before = counts(h);
    const signInBefore = h.driver.rows<{ last_sign_in_at: string }>('SELECT last_sign_in_at FROM auth_users WHERE id = ?', user.id)[0]!.last_sign_in_at;
    beforeNextBatch(h, async () => {
      expect((await h.call('PUT', 'user', { headers: bearer(owner.access_token), body: { password: 'second-pass' } })).status).toBe(200);
    });
    const grant = await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'first-pass' } });
    expect(grant.status).toBe(400);
    expect(await grant.text()).toBe(INVALID);
    expect(counts(h)).toEqual(before);
    expect(h.driver.rows<{ last_sign_in_at: string }>('SELECT last_sign_in_at FROM auth_users WHERE id = ?', user.id)[0]!.last_sign_in_at).toBe(signInBefore);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'second-pass' } })).status).toBe(200);
  });

  it('opening the sign-up link after the check and before the batch leaves only the link session', async () => {
    const h = harness();
    h.driver.exec("INSERT INTO customers (id, email, company_name, status) VALUES (?, 'holder@example.test', 'Earlier Ltd', 'lead')", crypto.randomUUID());
    expect((await h.call('POST', 'signup', { body: { email: 'holder@example.test', password: 'registrant-pass' } })).status).toBe(200);
    await h.ctx.settle();
    const link = /https:\/\/\S+\/auth\/v1\/verify\?token=[A-Za-z0-9_-]+&type=link/.exec(h.mailer.sent.at(-1)!.text)![0];
    let linkSession = '';
    beforeNextBatch(h, async () => {
      const opened = await h.call('GET', `verify${new URL(link).search}`);
      expect(opened.status).toBe(303);
      linkSession = jwtPayload(fragmentOf(opened.headers.get('location')!).get('access_token')!).session_id as string;
    });
    const grant = await h.call('POST', 'token?grant_type=password', { body: { email: 'holder@example.test', password: 'registrant-pass' } });
    expect(grant.status).toBe(400);
    expect(await grant.text()).toBe(INVALID);
    expect(h.driver.rows('SELECT id FROM auth_sessions WHERE revoked_at IS NULL')).toEqual([{ id: linkSession }]);
    expect(h.driver.rows('SELECT session_id FROM auth_refresh_tokens WHERE revoked_at IS NULL')).toEqual([{ session_id: linkSession }]);
  });

  it('a rehash that no longer applies (the hash changed meanwhile) leaves no session and keeps the new hash', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'low@example.test', password: 'legacy-pass', cost: 6, prefix: '2a' });
    const changed = await bcrypt.hash('changed-pass', 4);
    beforeNextBatch(h, async () => {
      h.driver.exec('UPDATE auth_users SET encrypted_password = ? WHERE id = ?', changed, user.id);
    });
    const grant = await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: user.password } });
    expect(grant.status).toBe(400);
    expect(h.driver.rows('SELECT * FROM auth_sessions')).toHaveLength(0);
    expect(h.driver.rows('SELECT * FROM auth_refresh_tokens')).toHaveLength(0);
    expect(h.driver.rows('SELECT encrypted_password FROM auth_users WHERE id = ?', user.id)).toEqual([{ encrypted_password: changed }]);
  });

  it('a user deleted after the check and before the batch gets no session, and its stored hash is not replaced', async () => {
    for (const cost of [10, 6]) {
      const h = harness();
      const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass', cost });
      const hashBefore = h.driver.rows<{ encrypted_password: string }>('SELECT encrypted_password FROM auth_users WHERE id = ?', user.id)[0]!.encrypted_password;
      beforeNextBatch(h, async () => {
        h.driver.exec("UPDATE auth_users SET deleted_at = '2026-12-06T10:00:00+00:00' WHERE id = ?", user.id);
      });
      const grant = await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: user.password } });
      expect(grant.status, `cost ${cost}`).toBe(400);
      expect(await grant.text()).toBe(INVALID);
      expect(h.driver.rows('SELECT * FROM auth_sessions')).toHaveLength(0);
      expect(h.driver.rows('SELECT * FROM auth_refresh_tokens')).toHaveLength(0);
      expect(h.driver.rows('SELECT encrypted_password FROM auth_users WHERE id = ?', user.id), `cost ${cost}`).toEqual([{ encrypted_password: hashBefore }]);
    }
  });
});

describe('password grant rate limits (§4.9.4)', () => {
  it('uses ip:<ip> and pw:<email>:<ip> keys and answers 429 over_request_rate_limit', async () => {
    const ipLimiter = new FakeLimiter(30);
    const emailLimiter = new FakeLimiter(2);
    const h = harness({ env: { AUTH_RATE_LIMIT_IP: ipLimiter as unknown as RateLimit, AUTH_RATE_LIMIT_EMAIL: emailLimiter as unknown as RateLimit } });
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const from = (ip: string) => ({ 'cf-connecting-ip': ip });
    for (let i = 0; i < 2; i++) {
      expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'wrong' }, headers: from('192.0.2.1') })).status).toBe(400);
    }
    const limited = await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: user.password }, headers: from('192.0.2.1') });
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ code: 'over_request_rate_limit', error_code: 'over_request_rate_limit', msg: 'Request rate limit reached', message: 'Request rate limit reached' });
    // Failures from one IP never limit the same address from another IP.
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: user.password }, headers: from('198.51.100.7') })).status).toBe(200);
    expect(ipLimiter.keys).toEqual(['ip:192.0.2.1', 'ip:192.0.2.1', 'ip:192.0.2.1', 'ip:198.51.100.7']);
    expect(emailLimiter.keys).toEqual(['pw:person@example.test:192.0.2.1', 'pw:person@example.test:192.0.2.1', 'pw:person@example.test:192.0.2.1', 'pw:person@example.test:198.51.100.7']);
  });

  it('the IP limit applies across addresses', async () => {
    const ipLimiter = new FakeLimiter(1);
    const h = harness({ env: { AUTH_RATE_LIMIT_IP: ipLimiter as unknown as RateLimit } });
    const headers = { 'cf-connecting-ip': '203.0.113.9' };
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: 'a@example.test', password: 'secret-pass' }, headers })).status).toBe(400);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: 'b@example.test', password: 'secret-pass' }, headers })).status).toBe(429);
  });

  it('a bound limiter that fails refuses with 503 unexpected_failure (password grant, sign-up, recover) and writes nothing', async () => {
    const failing = { async limit(): Promise<{ success: boolean }> { throw new Error('limiter down'); } };
    const unavailable = { code: 'unexpected_failure', error_code: 'unexpected_failure', msg: 'Temporary failure, please retry', message: 'Temporary failure, please retry' };
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const env of [
      { AUTH_RATE_LIMIT_IP: failing as unknown as RateLimit },
      { AUTH_RATE_LIMIT_EMAIL: failing as unknown as RateLimit },
    ]) {
      const h = harness({ env });
      const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
      const headers = { 'cf-connecting-ip': '192.0.2.61' };
      const grant = await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: user.password }, headers });
      expect(grant.status).toBe(503);
      expect(await grant.json()).toEqual(unavailable);
      expect(h.driver.rows('SELECT * FROM auth_sessions')).toHaveLength(0);
      const recover = await h.call('POST', 'recover', { body: { email: user.email }, headers });
      expect(recover.status).toBe(503);
      expect(h.ctx.pending).toHaveLength(0);
      if ('AUTH_RATE_LIMIT_IP' in env) {
        expect((await h.call('POST', 'signup', { body: { email: 'new@example.test', password: 'secret-pass' }, headers })).status).toBe(503);
        expect(h.driver.rows('SELECT * FROM auth_users')).toHaveLength(1);
      }
    }
    const lines = [...log.mock.calls, ...error.mock.calls].map((c) => String(c[0]));
    expect(lines).toContain('[microns-ops] auth rate limit failed binding=AUTH_RATE_LIMIT_IP');
    expect(lines).toContain('[microns-ops] auth rate limit failed binding=AUTH_RATE_LIMIT_EMAIL');
    expect(lines.join('\n')).not.toMatch(/192\.0\.2\.61|person@example/);
  });

  it('a missing binding allows the call and logs once, without the key', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    for (let i = 0; i < 3; i++) {
      expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: user.password }, headers: { 'cf-connecting-ip': '192.0.2.44' } })).status).toBe(200);
    }
    const lines = log.mock.calls.map((c) => String(c[0]));
    expect(lines.filter((l) => l.includes('auth rate limit not bound'))).toEqual([
      '[microns-ops] auth rate limit not bound binding=AUTH_RATE_LIMIT_IP',
      '[microns-ops] auth rate limit not bound binding=AUTH_RATE_LIMIT_EMAIL',
    ]);
    expect(lines.join('\n')).not.toMatch(/192\.0\.2\.44|person@example/);
  });
});
