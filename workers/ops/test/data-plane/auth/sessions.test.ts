// Refresh rotation and reuse, logout, GET and PUT /user, and session revocation (§4.9.2, §4.9.3, §4.9.6).

import { describe, expect, it, vi } from 'vitest';
import { bearer, harness, jwtPayload, seedUser, sessionRow, signIn, type Harness } from './harness';

async function refresh(h: Harness, token: string): Promise<Response> {
  return h.call('POST', 'token?grant_type=refresh_token', { body: { refresh_token: token } });
}

const NOT_FOUND = { code: 'refresh_token_not_found', error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found', message: 'Invalid Refresh Token: Refresh Token Not Found' };
const ALREADY_USED = { code: 'refresh_token_already_used', error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used', message: 'Invalid Refresh Token: Already Used' };

describe('refresh_token grant (F7-15)', () => {
  it('rotates: the presented token is revoked, a child issued, refreshed_at set, the session kept', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const first = await signIn(h, user.email, user.password);
    const sessionId = jwtPayload(first.access_token).session_id as string;
    h.clock.ms += 60_000;
    const response = await refresh(h, first.refresh_token);
    expect(response.status).toBe(200);
    const second = await response.json() as Record<string, any>;
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect(second.user.id).toBe(user.id);
    expect(jwtPayload(second.access_token).session_id).toBe(sessionId);
    expect(jwtPayload(second.access_token).amr).toEqual([{ method: 'password', timestamp: jwtPayload(first.access_token).iat }]);
    const parentId = first.refresh_token.split('.')[0];
    const rows = h.driver.rows<{ id: string; parent_id: string | null; revoked_at: string | null }>('SELECT id, parent_id, revoked_at FROM auth_refresh_tokens ORDER BY created_at');
    expect(rows).toEqual([
      { id: parentId, parent_id: null, revoked_at: '2026-12-06T10:01:00+00:00' },
      { id: second.refresh_token.split('.')[0], parent_id: parentId, revoked_at: null },
    ]);
    expect(sessionRow(h, sessionId)).toMatchObject({ refreshed_at: '2026-12-06T10:01:00+00:00', revoked_at: null });
  });

  it('reuse within 10 s returns the same child; after 10 s the session is revoked', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const first = await signIn(h, user.email, user.password);
    const second = await (await refresh(h, first.refresh_token)).json() as Record<string, any>;
    h.clock.ms += 10_000;
    const again = await refresh(h, first.refresh_token);
    expect(again.status).toBe(200);
    const againBody = await again.json() as Record<string, any>;
    expect(againBody.refresh_token).toBe(second.refresh_token);
    expect(h.driver.rows('SELECT * FROM auth_refresh_tokens')).toHaveLength(2);

    h.clock.ms += 1;
    const late = await refresh(h, first.refresh_token);
    expect(late.status).toBe(400);
    expect(await late.json()).toEqual(ALREADY_USED);
    const sessionId = jwtPayload(first.access_token).session_id as string;
    expect(sessionRow(h, sessionId)?.revoked_at).not.toBeNull();
    // The child is now refused too, and the access token of the session is refused by /user at once (invalidate).
    expect(await (await refresh(h, second.refresh_token)).json()).toEqual(NOT_FOUND);
    const user403 = await h.call('GET', 'user', { headers: bearer(second.access_token) });
    expect(user403.status).toBe(403);
    expect((await user403.json() as Record<string, unknown>).code).toBe('session_not_found');
  });

  it('reuse within the grace after the child was itself rotated revokes the session', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const first = await signIn(h, user.email, user.password);
    const second = await (await refresh(h, first.refresh_token)).json() as Record<string, any>;
    expect((await refresh(h, second.refresh_token)).status).toBe(200);
    const reuse = await refresh(h, first.refresh_token);
    expect(await reuse.json()).toEqual(ALREADY_USED);
  });

  it('two concurrent refreshes of one token rotate once and give both callers the same child', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const first = await signIn(h, user.email, user.password);
    const [a, b] = await Promise.all([refresh(h, first.refresh_token), refresh(h, first.refresh_token)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const [ab, bb] = await Promise.all([a.json(), b.json()]) as Array<Record<string, any>>;
    expect(ab!.refresh_token).toBe(bb!.refresh_token);
    expect(h.driver.rows('SELECT * FROM auth_refresh_tokens')).toHaveLength(2);
  });

  it('unknown, malformed, forged and expired-session tokens answer refresh_token_not_found', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const first = await signIn(h, user.email, user.password);
    const [id] = first.refresh_token.split('.');
    for (const token of [undefined, '', 'not-a-token', `${id}.${'A'.repeat(43)}`, `${'B'.repeat(22)}.${first.refresh_token.split('.')[1]}`]) {
      const response = await refresh(h, token as string);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(NOT_FOUND);
    }
    h.clock.ms += 30 * 24 * 3600 * 1000;
    expect(await (await refresh(h, first.refresh_token)).json()).toEqual(NOT_FOUND);
  });

  it('a refresh token of a session without not_after answers refresh_token_not_found', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const first = await signIn(h, user.email, user.password);
    h.driver.exec('UPDATE auth_sessions SET not_after = NULL WHERE id = ?', jwtPayload(first.access_token).session_id as string);
    const response = await refresh(h, first.refresh_token);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(NOT_FOUND);
    expect(h.driver.rows('SELECT * FROM auth_refresh_tokens')).toHaveLength(1);
  });
});

describe('/user', () => {
  it('GET answers the user; bad, expired and revoked tokens answer bad_jwt and session_not_found', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const session = await signIn(h, user.email, user.password);
    const ok = await h.call('GET', 'user', { headers: bearer(session.access_token) });
    expect(ok.status).toBe(200);
    expect((await ok.json() as Record<string, unknown>).id).toBe(user.id);

    const malformed = await h.call('GET', 'user', { headers: bearer('microns-public-anon-key') });
    expect(malformed.status).toBe(401);
    expect(await malformed.json()).toEqual({ code: 'bad_jwt', error_code: 'bad_jwt', msg: 'invalid JWT: unable to parse or verify signature, token is malformed', message: 'invalid JWT: unable to parse or verify signature, token is malformed' });
    const [head, payload] = session.access_token.split('.');
    const forged = await h.call('GET', 'user', { headers: bearer(`${head}.${payload}.${'A'.repeat(43)}`) });
    expect(forged.status).toBe(401);

    h.clock.ms += 3600 * 1000;
    const expired = await h.call('GET', 'user', { headers: bearer(session.access_token) });
    expect(expired.status).toBe(401);
    expect((await expired.json() as Record<string, unknown>).message).toBe('invalid JWT: unable to parse or verify signature, token has invalid claims: token is expired');
  });

  it('PUT {data} merges the metadata (null removes a key)', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass', meta: { first_name: 'Ada', company_name: 'Old' } });
    const session = await signIn(h, user.email, user.password);
    const response = await h.call('PUT', 'user', { headers: bearer(session.access_token), body: { data: { last_name: 'Lovelace', company_name: null }, code_challenge: null, code_challenge_method: null } });
    expect(response.status).toBe(200);
    expect((await response.json() as Record<string, any>).user_metadata).toEqual({ first_name: 'Ada', last_name: 'Lovelace' });
  });

  it('PUT {password}: other sessions, their refresh tokens and unused one-time tokens are revoked in one batch', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const mine = await signIn(h, user.email, user.password);
    const other = await signIn(h, user.email, user.password);
    // The other session is known to this isolate's checker before the change.
    expect((await h.call('GET', 'user', { headers: bearer(other.access_token) })).status).toBe(200);
    h.driver.exec(
      "INSERT INTO auth_one_time_tokens (id, user_id, token_type, token_sha256, created_at, expires_at) VALUES (?, ?, 'recovery', ?, ?, ?)",
      crypto.randomUUID(), user.id, 'f'.repeat(64), '2026-12-06T09:59:00+00:00', '2026-12-06T10:59:00+00:00',
    );

    const batch = vi.spyOn(h.driver, 'batch');
    const response = await h.call('PUT', 'user', { headers: bearer(mine.access_token), body: { password: 'new-secret-pass' } });
    expect(response.status).toBe(200);
    expect(batch).toHaveBeenCalledTimes(1);
    const writes = batch.mock.calls[0]![0].map((s) => s.sql.split(/ SET | SELECT /)[0]);
    // The batch applies only while the caller's session is live: a guard first, its cleanup last.
    expect(writes).toEqual([
      'INSERT INTO _policy_guard (ok)', 'UPDATE auth_users', 'UPDATE auth_sessions', 'UPDATE auth_refresh_tokens', 'UPDATE auth_one_time_tokens',
      'UPDATE auth_sessions', // a finished recovery becomes kind 'otp' (roadmap WP 2.1); no effect on this session
      'DELETE FROM _policy_guard',
    ]);

    expect((await h.call('GET', 'user', { headers: bearer(mine.access_token) })).status).toBe(200);
    expect((await h.call('GET', 'user', { headers: bearer(other.access_token) })).status).toBe(403);
    expect(await (await refresh(h, other.refresh_token)).json()).toEqual(NOT_FOUND);
    expect((await refresh(h, mine.refresh_token)).status).toBe(200);
    expect(h.driver.rows("SELECT * FROM auth_one_time_tokens WHERE used_at IS NULL")).toHaveLength(0);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'new-secret-pass' } })).status).toBe(200);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: user.password } })).status).toBe(400);
  });

  it('PUT {password} refuses the same password, a weak one and a too long one', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const session = await signIn(h, user.email, user.password);
    const same = await h.call('PUT', 'user', { headers: bearer(session.access_token), body: { password: 'secret-pass' } });
    expect(same.status).toBe(422);
    expect(await same.json()).toEqual({ code: 'same_password', error_code: 'same_password', msg: 'New password should be different from the old password.', message: 'New password should be different from the old password.' });
    const weak = await h.call('PUT', 'user', { headers: bearer(session.access_token), body: { password: '123' } });
    expect(weak.status).toBe(422);
    expect(await weak.json()).toEqual({ code: 'weak_password', error_code: 'weak_password', msg: 'Password should be at least 6 characters.', message: 'Password should be at least 6 characters.', weak_password: { reasons: ['length'] } });
    const long = await h.call('PUT', 'user', { headers: bearer(session.access_token), body: { password: 'x'.repeat(73) } });
    expect(long.status).toBe(422);
    expect((await long.json() as Record<string, unknown>).message).toBe('Password cannot be longer than 72 characters');
  });

  it('PUT refuses an e-mail address change', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const session = await signIn(h, user.email, user.password);
    const response = await h.call('PUT', 'user', { headers: bearer(session.access_token), body: { email: 'other@example.test' } });
    expect(response.status).toBe(422);
    expect(h.driver.rows<{ email: string }>('SELECT email FROM auth_users WHERE id = ?', user.id)[0]!.email).toBe(user.email);
  });
});

describe('/logout', () => {
  it('global revokes every session and refresh token of the user, answers 204 and refuses the old token at once', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const a = await signIn(h, user.email, user.password);
    const b = await signIn(h, user.email, user.password);
    expect((await h.call('GET', 'user', { headers: bearer(a.access_token) })).status).toBe(200);
    const response = await h.call('POST', 'logout?scope=global', { headers: bearer(a.access_token) });
    expect(response.status).toBe(204);
    expect(response.headers.get('x-supabase-api-version')).toBe('2024-01-01');
    expect(await response.text()).toBe('');
    expect(h.driver.rows('SELECT * FROM auth_sessions WHERE revoked_at IS NULL')).toHaveLength(0);
    expect(h.driver.rows('SELECT * FROM auth_refresh_tokens WHERE revoked_at IS NULL')).toHaveLength(0);
    expect((await h.call('GET', 'user', { headers: bearer(a.access_token) })).status).toBe(403);
    expect((await refresh(h, b.refresh_token)).status).toBe(400);
  });

  it('local revokes this session only; others keeps this one', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const a = await signIn(h, user.email, user.password);
    const b = await signIn(h, user.email, user.password);
    const c = await signIn(h, user.email, user.password);
    expect((await h.call('POST', 'logout?scope=local', { headers: bearer(a.access_token) })).status).toBe(204);
    expect((await h.call('GET', 'user', { headers: bearer(a.access_token) })).status).toBe(403);
    expect((await h.call('GET', 'user', { headers: bearer(b.access_token) })).status).toBe(200);
    expect((await h.call('POST', 'logout?scope=others', { headers: bearer(b.access_token) })).status).toBe(204);
    expect((await h.call('GET', 'user', { headers: bearer(b.access_token) })).status).toBe(200);
    expect((await h.call('GET', 'user', { headers: bearer(c.access_token) })).status).toBe(403);
    expect((await refresh(h, b.refresh_token)).status).toBe(200);
  });

  it('without a valid token answers 401; an unknown scope 400', async () => {
    const h = harness();
    expect((await h.call('POST', 'logout', { headers: bearer('microns-public-anon-key') })).status).toBe(401);
    expect((await h.call('POST', 'logout?scope=everything', { headers: bearer('x') })).status).toBe(400);
  });
});
