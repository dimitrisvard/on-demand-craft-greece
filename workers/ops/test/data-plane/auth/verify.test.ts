// GET /auth/v1/verify writes only from a token that is live when its batch runs (§4.9.3, F7-11, DV7-31): the
// session is created from an unused, unexpired token row of the requested type, the consumption follows for the
// user of that session, and every other statement depends on that session. A token that is not live (whatever
// set its used_at, in the same instant or not) answers the error redirect and writes nothing.

import { describe, expect, it } from 'vitest';
import { bearer, harness, jwtPayload, seedUser, signIn, type Harness } from './harness';

const EXPIRED = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired';

function seedCustomer(h: Harness, email: string): string {
  const id = crypto.randomUUID();
  h.driver.exec("INSERT INTO customers (id, email, company_name, status, user_id) VALUES (?, ?, 'Earlier Ltd', 'lead', NULL)", id, email);
  return id;
}

function mailedLink(h: Harness, type: 'link' | 'recovery'): URL {
  const mail = h.mailer.sent.at(-1);
  if (!mail) throw new Error('no mail sent');
  const match = new RegExp(`https?://\\S+/auth/v1/verify\\?token=[A-Za-z0-9_-]+&type=${type}`).exec(mail.text);
  if (!match) throw new Error('no link in the mail');
  return new URL(match[0]);
}

async function open(h: Harness, link: URL, type?: string): Promise<Response> {
  const search = type === undefined ? link.search : `?token=${link.searchParams.get('token')}&type=${type}`;
  return h.call('GET', `verify${search}`, { origin: link.origin });
}

interface Snapshot { customers: unknown[]; sessions: unknown[]; refreshTokens: unknown[]; users: unknown[] }

function snapshot(h: Harness): Snapshot {
  return {
    customers: h.driver.rows('SELECT id, user_id, updated_at FROM customers ORDER BY id'),
    sessions: h.driver.rows('SELECT id, amr, revoked_at FROM auth_sessions ORDER BY id'),
    refreshTokens: h.driver.rows('SELECT id, revoked_at FROM auth_refresh_tokens ORDER BY id'),
    users: h.driver.rows('SELECT id, encrypted_password, last_sign_in_at, updated_at FROM auth_users ORDER BY id'),
  };
}

/** A registrant with a session whose address is the address of an unlinked customer row (a link token was mailed). */
async function registrantWithLink(h: Harness) {
  const customerId = seedCustomer(h, 'holder@example.test');
  const signup = await h.call('POST', 'signup', { body: { email: 'holder@example.test', password: 'registrant-pass' } });
  expect(signup.status).toBe(200);
  const session = await signup.json() as Record<string, any>;
  await h.ctx.settle();
  return { customerId, session, link: mailedLink(h, 'link') };
}

describe('verify writes only from a token that is live when the batch runs', () => {
  it('a link token voided by a password change in the same instant answers otp_expired and links, revokes and creates nothing', async () => {
    const h = harness();
    const { customerId, session, link } = await registrantWithLink(h);
    // The account's own password change voids the unused link token at this very instant (same clock reading).
    expect((await h.call('PUT', 'user', { headers: bearer(session.access_token), body: { password: 'chosen-pass' } })).status).toBe(200);
    const before = snapshot(h);
    const opened = await open(h, link);
    expect(opened.status).toBe(303);
    expect(opened.headers.get('location')).toBe(`https://www.micronshub.eu/reset-password${EXPIRED}`);
    expect(snapshot(h)).toEqual(before);
    expect(h.driver.rows('SELECT user_id FROM customers WHERE id = ?', customerId)).toEqual([{ user_id: null }]);
    expect((await h.call('GET', 'user', { headers: bearer(session.access_token) })).status).toBe(200);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: 'holder@example.test', password: 'chosen-pass' } })).status).toBe(200);
  });

  it('a recovery token used in the same instant, presented again as type=link, answers otp_expired and links nothing', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'holder@example.test', password: 'first-pass' });
    const customerId = seedCustomer(h, user.email);
    expect((await h.call('POST', `recover?redirect_to=${encodeURIComponent('https://www.micronshub.eu/reset-password')}`, { body: { email: user.email } })).status).toBe(200);
    await h.ctx.settle();
    const link = mailedLink(h, 'recovery');
    const recovered = await open(h, link);
    expect(recovered.headers.get('location')).toContain('#access_token=');
    const recoveryAccess = new URLSearchParams(recovered.headers.get('location')!.split('#')[1]).get('access_token')!;
    const before = snapshot(h);
    const asLink = await open(h, link, 'link');
    expect(asLink.headers.get('location')).toBe(`https://www.micronshub.eu/reset-password${EXPIRED}`);
    expect(snapshot(h)).toEqual(before);
    expect(h.driver.rows('SELECT user_id FROM customers WHERE id = ?', customerId)).toEqual([{ user_id: null }]);
    expect((await h.call('GET', 'user', { headers: bearer(recoveryAccess) })).status).toBe(200);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'first-pass' } })).status).toBe(200);
  });

  it('an expired link token voided in the same instant answers otp_expired and writes nothing', async () => {
    const h = harness();
    const { customerId, link } = await registrantWithLink(h);
    h.clock.ms += 24 * 3600 * 1000 + 1_000;
    const later = await signIn(h, 'holder@example.test', 'registrant-pass');
    expect((await h.call('PUT', 'user', { headers: bearer(later.access_token), body: { password: 'chosen-pass' } })).status).toBe(200);
    const before = snapshot(h);
    const opened = await open(h, link);
    expect(opened.headers.get('location')).toBe(`https://www.micronshub.eu/reset-password${EXPIRED}`);
    expect(snapshot(h)).toEqual(before);
    expect(h.driver.rows('SELECT user_id FROM customers WHERE id = ?', customerId)).toEqual([{ user_id: null }]);
    expect((await h.call('GET', 'user', { headers: bearer(later.access_token) })).status).toBe(200);
  });

  it('a live link token still links the row, ends the earlier sessions and signs the opener in', async () => {
    const h = harness();
    const { customerId, session, link } = await registrantWithLink(h);
    const opened = await open(h, link);
    const location = opened.headers.get('location')!;
    expect(location.startsWith('https://www.micronshub.eu/reset-password#access_token=')).toBe(true);
    const access = new URLSearchParams(location.split('#')[1]).get('access_token')!;
    const userId = jwtPayload(access).sub as string;
    expect(h.driver.rows('SELECT user_id FROM customers WHERE id = ?', customerId)).toEqual([{ user_id: userId }]);
    expect(h.driver.rows('SELECT id FROM auth_sessions WHERE revoked_at IS NULL')).toEqual([{ id: jwtPayload(access).session_id }]);
    expect(h.driver.rows<{ used_at: string | null }>("SELECT used_at FROM auth_one_time_tokens WHERE token_type = 'link'")[0]!.used_at).toBe('2026-12-06T10:00:00+00:00');
    expect((await h.call('GET', 'user', { headers: bearer(session.access_token) })).status).toBe(403);
  });
});
