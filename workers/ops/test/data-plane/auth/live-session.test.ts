// Routes that change state for the caller's session (PUT /user, POST /logout) read that session in D1, not in the
// per-isolate session cache, and their batch applies only while the session is still live when it runs
// (§4.9.3, §4.9.6, SEC-8). Two session checkers over one D1 stand for two isolates of the ops Worker.

import { describe, expect, it } from 'vitest';
import { beforeNextBatch, bearer, harness, jwtPayload, otherIsolate, seedUser, signIn, type Harness } from './harness';

const SESSION_NOT_FOUND = { code: 'session_not_found', error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist', message: 'Session from session_id claim in JWT does not exist' };

function storedHash(h: Harness, userId: string): string {
  return h.driver.rows<{ encrypted_password: string }>('SELECT encrypted_password FROM auth_users WHERE id = ?', userId)[0]!.encrypted_password;
}

function liveSessions(h: Harness): string[] {
  return h.driver.rows<{ id: string }>('SELECT id FROM auth_sessions WHERE revoked_at IS NULL ORDER BY id').map((r) => r.id);
}

/**
 * A user with two sessions: `kept` and `ended`. Isolate Y has seen `ended` as active; isolate X then ends it with a
 * password change made from `kept`, so `ended` is revoked in D1 while Y's cache still holds it as active.
 */
async function endedInOtherIsolate(h: Harness) {
  const user = await seedUser(h, { email: 'person@example.test', password: 'first-pass' });
  const kept = await signIn(h, user.email, user.password);
  const ended = await signIn(h, user.email, user.password);
  const isolateY = otherIsolate(h);
  expect((await isolateY('GET', 'user', { headers: bearer(ended.access_token) })).status).toBe(200);
  expect((await h.call('PUT', 'user', { headers: bearer(kept.access_token), body: { password: 'second-pass' } })).status).toBe(200);
  const endedId = jwtPayload(ended.access_token).session_id as string;
  expect(h.driver.rows<{ revoked_at: string | null }>('SELECT revoked_at FROM auth_sessions WHERE id = ?', endedId)[0]!.revoked_at).not.toBeNull();
  h.clock.ms += 5_000;
  return { user, kept, ended, isolateY };
}

describe('state-changing routes check the caller\'s session in D1', () => {
  it('PUT /user {password} with a session revoked in D1 answers 403 in an isolate that cached it as active, and changes nothing', async () => {
    const h = harness();
    const { user, kept, ended, isolateY } = await endedInOtherIsolate(h);
    const hashBefore = storedHash(h, user.id);
    const liveBefore = liveSessions(h);
    const put = await isolateY('PUT', 'user', { headers: bearer(ended.access_token), body: { password: 'third-pass' } });
    expect(put.status).toBe(403);
    expect(await put.json()).toEqual(SESSION_NOT_FOUND);
    expect(storedHash(h, user.id)).toBe(hashBefore);
    expect(liveSessions(h)).toEqual(liveBefore);
    // The account's own password and session still work.
    expect((await h.call('GET', 'user', { headers: bearer(kept.access_token) })).status).toBe(200);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'second-pass' } })).status).toBe(200);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'third-pass' } })).status).toBe(400);
    // The refusal also drops the session from that isolate's cache, so its read-only routes refuse it at once.
    expect((await isolateY('GET', 'user', { headers: bearer(ended.access_token) })).status).toBe(403);
  });

  it('PUT /user {data} with a session revoked in D1 answers 403 and leaves the metadata unchanged', async () => {
    const h = harness();
    const { user, ended, isolateY } = await endedInOtherIsolate(h);
    const metaBefore = h.driver.rows<{ raw_user_meta_data: string }>('SELECT raw_user_meta_data FROM auth_users WHERE id = ?', user.id)[0]!.raw_user_meta_data;
    const put = await isolateY('PUT', 'user', { headers: bearer(ended.access_token), body: { data: { company_name: 'Changed' } } });
    expect(put.status).toBe(403);
    expect(h.driver.rows<{ raw_user_meta_data: string }>('SELECT raw_user_meta_data FROM auth_users WHERE id = ?', user.id)[0]!.raw_user_meta_data).toBe(metaBefore);
  });

  it('logout (any scope) with a session revoked in D1 answers 403 and revokes nothing', async () => {
    for (const scope of ['global', 'others', 'local']) {
      const h = harness();
      const { kept, ended, isolateY } = await endedInOtherIsolate(h);
      const liveBefore = liveSessions(h);
      const response = await isolateY('POST', `logout?scope=${scope}`, { headers: bearer(ended.access_token) });
      expect(response.status, scope).toBe(403);
      expect(await response.json()).toEqual(SESSION_NOT_FOUND);
      expect(liveSessions(h), scope).toEqual(liveBefore);
      expect((await h.call('POST', 'token?grant_type=refresh_token', { body: { refresh_token: kept.refresh_token } })).status, scope).toBe(200);
    }
  });

  it('the write applies only while the session is still live when the batch runs (raw and driver-wrapped failures)', async () => {
    for (const wrapErrors of [false, true]) {
      const h = harness();
      h.driver.wrapErrors = wrapErrors;
      const user = await seedUser(h, { email: 'person@example.test', password: 'first-pass' });
      const caller = await signIn(h, user.email, user.password);
      const other = await signIn(h, user.email, user.password);
      const callerId = jwtPayload(caller.access_token).session_id as string;
      const hashBefore = storedHash(h, user.id);
      // The caller's session ends after the route read it and before its batch runs.
      beforeNextBatch(h, async () => {
        h.driver.exec('UPDATE auth_sessions SET revoked_at = ? WHERE id = ?', '2026-12-06T10:00:00+00:00', callerId);
      });
      const put = await h.call('PUT', 'user', { headers: bearer(caller.access_token), body: { password: 'second-pass', data: { company_name: 'Changed' } } });
      expect(put.status, `wrapErrors=${wrapErrors}`).toBe(403);
      expect(await put.json()).toEqual(SESSION_NOT_FOUND);
      expect(storedHash(h, user.id)).toBe(hashBefore);
      expect(h.driver.rows('SELECT raw_user_meta_data FROM auth_users WHERE id = ?', user.id)).toEqual([{ raw_user_meta_data: '{}' }]);
      expect(liveSessions(h)).toEqual([jwtPayload(other.access_token).session_id]);
      expect(h.driver.rows('SELECT * FROM _policy_guard')).toHaveLength(0);
      // The route's own isolate now refuses the session at once.
      expect((await h.call('GET', 'user', { headers: bearer(caller.access_token) })).status).toBe(403);

      // logout: the same rule.
      const second = await signIn(h, user.email, user.password);
      const secondId = jwtPayload(second.access_token).session_id as string;
      beforeNextBatch(h, async () => {
        h.driver.exec('UPDATE auth_sessions SET revoked_at = ? WHERE id = ?', '2026-12-06T10:00:00+00:00', secondId);
      });
      // Only the session the hook ended is gone; the others stay live.
      const expected = liveSessions(h).filter((id) => id !== secondId);
      const logout = await h.call('POST', 'logout?scope=global', { headers: bearer(second.access_token) });
      expect(logout.status, `wrapErrors=${wrapErrors}`).toBe(403);
      expect(liveSessions(h)).toEqual(expected);
      expect(expected).toContain(jwtPayload(other.access_token).session_id);
    }
  });

  it('a live session still changes its password and logs out; other failures of the batch stay 503', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'first-pass' });
    const session = await signIn(h, user.email, user.password);
    const isolateY = otherIsolate(h);
    expect((await isolateY('PUT', 'user', { headers: bearer(session.access_token), body: { password: 'second-pass' } })).status).toBe(200);
    expect(h.driver.rows('SELECT * FROM _policy_guard')).toHaveLength(0);
    // A D1 failure on the session read or on the batch is a temporary failure, not a refusal.
    h.driver.failNext = 1;
    const readFails = await isolateY('PUT', 'user', { headers: bearer(session.access_token), body: { data: { a: 1 } } });
    expect(readFails.status).toBe(503);
    beforeNextBatch(h, async () => {
      h.driver.failNext = 1;
    });
    const batchFails = await isolateY('PUT', 'user', { headers: bearer(session.access_token), body: { data: { a: 1 } } });
    expect(batchFails.status).toBe(503);
    expect((await isolateY('POST', 'logout?scope=local', { headers: bearer(session.access_token) })).status).toBe(204);
    expect(liveSessions(h)).toEqual([]);
  });
});
