// POST /auth/v1/signup with hook S1 and the `link` token of S1 (b) (§4.8 rows 1-3, §4.9.3, F7-11).

import { describe, expect, it, vi } from 'vitest';
import { bearer, fragmentOf, harness, jwtPayload, seedUser, signIn, type Harness } from './harness';

async function signUp(h: Harness, email: string, data?: Record<string, unknown>, origin?: string): Promise<Response> {
  return h.call('POST', 'signup', {
    origin,
    body: { email, password: 'secret-pass', data: data ?? {}, gotrue_meta_security: {}, code_challenge: null, code_challenge_method: null },
  });
}

function customers(h: Harness): Array<Record<string, unknown>> {
  return h.driver.rows('SELECT id, user_id, email, first_name, last_name, contact_name, company_name, status FROM customers ORDER BY created_at, email');
}

function seedCustomer(h: Harness, email: string, userId: string | null = null): string {
  const id = crypto.randomUUID();
  h.driver.exec("INSERT INTO customers (id, email, company_name, status, user_id) VALUES (?, ?, 'Earlier Ltd', 'lead', ?)", id, email, userId);
  return id;
}

function linkFrom(h: Harness): string {
  const mail = h.mailer.sent.at(-1);
  if (!mail) throw new Error('no mail sent');
  const match = /https?:\/\/\S+\/auth\/v1\/verify\?token=[A-Za-z0-9_-]+&type=link/.exec(mail.text);
  if (!match) throw new Error('no link in the mail');
  return match[0];
}

async function openLink(h: Harness, link: string): Promise<Response> {
  const url = new URL(link);
  return h.call('GET', `verify${url.search}`, { origin: url.origin });
}

describe('sign-up', () => {
  it('answers a session for an auto-confirmed user and writes the customer role and a customer row (S1 c)', async () => {
    const h = harness();
    const response = await signUp(h, ' New.Person@Example.TEST ', { first_name: ' Ada ', last_name: 'Lovelace', company_name: '' });
    expect(response.status).toBe(200);
    expect(response.headers.get('x-supabase-api-version')).toBe('2024-01-01');
    const body = await response.json() as Record<string, any>;
    expect(body.user).toMatchObject({
      email: 'new.person@example.test', email_confirmed_at: '2026-12-06T10:00:00+00:00', confirmed_at: '2026-12-06T10:00:00+00:00',
      user_metadata: { first_name: ' Ada ', last_name: 'Lovelace', company_name: '' },
    });
    expect(body.access_token).toBeTruthy();
    expect(body.refresh_token).toBeTruthy();
    const userId = body.user.id as string;
    expect(h.driver.rows('SELECT role FROM user_roles WHERE user_id = ?', userId)).toEqual([{ role: 'customer' }]);
    expect(customers(h)).toEqual([{
      id: expect.any(String), user_id: userId, email: 'new.person@example.test', first_name: 'Ada', last_name: 'Lovelace',
      contact_name: 'Ada Lovelace', company_name: 'Ada Lovelace', status: 'active',
    }]);
    const stored = h.driver.rows<{ encrypted_password: string }>('SELECT encrypted_password FROM auth_users WHERE id = ?', userId)[0]!;
    expect(stored.encrypted_password.startsWith('$2b$10$')).toBe(true);
    await h.ctx.settle();
    expect(h.mailer.sent).toHaveLength(0);
    // The new account signs in.
    expect((await signIn(h, 'new.person@example.test', 'secret-pass')).user.id).toBe(userId);
  });

  it('company_name falls back to the metadata company, then the name, then the e-mail; contact_name NULL without names', async () => {
    const h = harness();
    await signUp(h, 'a@example.test', { company_name: '  Acme GmbH ' });
    await signUp(h, 'b@example.test', {});
    const rows = customers(h);
    expect(rows.find((r) => r.email === 'a@example.test')).toMatchObject({ company_name: 'Acme GmbH', contact_name: null, first_name: null });
    expect(rows.find((r) => r.email === 'b@example.test')).toMatchObject({ company_name: 'b@example.test', contact_name: null });
  });

  it('S1 (a): a production_partners address gets no customer row and no link', async () => {
    const h = harness();
    h.driver.exec("INSERT INTO production_partners (id, company_name, contact_name, email) VALUES (?, 'Partner Co', 'P', 'Partner@Example.test')", crypto.randomUUID());
    seedCustomer(h, 'partner@example.test');
    const response = await signUp(h, 'partner@example.test');
    expect(response.status).toBe(200);
    expect(customers(h).filter((r) => r.user_id !== null)).toHaveLength(0);
    expect(h.driver.rows('SELECT * FROM auth_one_time_tokens')).toHaveLength(0);
    await h.ctx.settle();
    expect(h.mailer.sent).toHaveLength(0);
  });

  it('S1: an address typed into the supplier enquiry form (WP 9.5) signs up like any other', async () => {
    const h = harness();
    h.driver.exec("INSERT INTO production_partners (id, company_name, contact_name, email, active, status) VALUES (?, 'A', 'P', 'new.person@example.test', 0, 'applicant'), (?, 'B', 'P', 'earlier@example.test', 0, 'applicant')", crypto.randomUUID(), crypto.randomUUID());
    seedCustomer(h, 'earlier@example.test');
    await signUp(h, 'new.person@example.test');
    await signUp(h, 'earlier@example.test');
    expect(customers(h).filter((r) => r.email === 'new.person@example.test' && r.user_id !== null)).toHaveLength(1);
    expect(h.driver.rows('SELECT token_type FROM auth_one_time_tokens')).toEqual([{ token_type: 'link' }]);
  });

  it('S1 (b): an unlinked customer row is not linked at sign-up; the link mail links it and opens the set-password page', async () => {
    const h = harness();
    const customerId = seedCustomer(h, 'Earlier@Example.test');
    const response = await signUp(h, 'earlier@example.test');
    // Taken the moment the answer exists: the mail is sent after it, in waitUntil.
    const sentAtAnswer = h.mailer.sent.length;
    expect(h.ctx.pending).toHaveLength(1);
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, any>;
    const userId = body.user.id as string;
    expect(customers(h)).toEqual([expect.objectContaining({ id: customerId, user_id: null })]);
    const tokens = h.driver.rows<Record<string, unknown>>('SELECT token_type, token_sha256, redirect_to, created_at, expires_at, used_at, user_id FROM auth_one_time_tokens');
    expect(tokens).toEqual([{
      token_type: 'link', token_sha256: expect.stringMatching(/^[0-9a-f]{64}$/), redirect_to: 'https://www.micronshub.eu/reset-password',
      created_at: '2026-12-06T10:00:00+00:00', expires_at: '2026-12-07T10:00:00+00:00', used_at: null, user_id: userId,
    }]);

    expect(sentAtAnswer).toBe(0);
    await h.ctx.settle();
    expect(h.mailer.sent).toHaveLength(1);
    const mail = h.mailer.sent[0]!;
    expect(mail).toMatchObject({ from: 'Microns Hub <info@micronshub.eu>', to: ['earlier@example.test'], subject: 'Confirm your e-mail address to see your earlier requests' });
    expect(mail.text).toContain('You will then choose the password of the account.');
    const link = linkFrom(h);
    expect(link.startsWith('https://www.micronshub.eu/auth/v1/verify?token=')).toBe(true);
    expect(JSON.stringify(h.driver.rows('SELECT * FROM auth_one_time_tokens'))).not.toContain(new URL(link).searchParams.get('token')!);

    h.clock.ms += 3600 * 1000;
    const opened = await openLink(h, link);
    expect(opened.status).toBe(303);
    const location = opened.headers.get('location')!;
    expect(location.startsWith('https://www.micronshub.eu/reset-password#access_token=')).toBe(true);
    const fragment = fragmentOf(location);
    expect([...fragment.keys()]).toEqual(['access_token', 'expires_at', 'expires_in', 'refresh_token', 'token_type', 'type']);
    expect(fragment.get('type')).toBe('recovery');
    expect(fragment.get('token_type')).toBe('bearer');
    expect(fragment.get('expires_in')).toBe('3600');
    expect(jwtPayload(fragment.get('access_token')!)).toMatchObject({ sub: userId, amr: [{ method: 'otp' }] });
    expect(customers(h)).toEqual([expect.objectContaining({ id: customerId, user_id: userId })]);
    // The session of the fragment sets the password (the one given at registration may be chosen again) and the
    // account then signs in with it.
    const access = fragment.get('access_token')!;
    expect((await h.call('PUT', 'user', { headers: bearer(access), body: { password: 'secret-pass' } })).status).toBe(200);
    expect((await signIn(h, 'earlier@example.test', 'secret-pass')).user.id).toBe(userId);
    expect((await h.call('POST', 'token?grant_type=refresh_token', { body: { refresh_token: fragment.get('refresh_token') } })).status).toBe(200);

    // A second use answers otp_expired on the page the link was issued for, and writes nothing.
    const sessionsBefore = h.driver.rows('SELECT * FROM auth_sessions').length;
    const passwordBefore = h.driver.rows<{ encrypted_password: string }>('SELECT encrypted_password FROM auth_users')[0]!.encrypted_password;
    const second = await openLink(h, link);
    expect(second.headers.get('location')).toBe('https://www.micronshub.eu/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
    expect(h.driver.rows('SELECT * FROM auth_sessions')).toHaveLength(sessionsBefore);
    expect(h.driver.rows('SELECT * FROM auth_sessions WHERE revoked_at IS NOT NULL')).toHaveLength(1);
    expect(h.driver.rows<{ encrypted_password: string }>('SELECT encrypted_password FROM auth_users')[0]!.encrypted_password).toBe(passwordBefore);
  });

  it('S1 (b): the link mail is written in the language given at sign-up (data.language; step i18n-emails)', async () => {
    const h = harness();
    seedCustomer(h, 'svensk@example.test');
    await signUp(h, 'svensk@example.test', { first_name: 'Sven', language: 'sv' });
    await h.ctx.settle();
    const mail = h.mailer.sent[0]!;
    expect(mail.subject).toBe('Bekräfta din e-postadress för att se dina tidigare förfrågningar');
    expect(mail.text).toContain('Därefter väljer du kontots lösenord.');
    expect(linkFrom(h).startsWith('https://www.micronshub.eu/auth/v1/verify?token=')).toBe(true);
  });

  it('S1 (b): opening the link ends every earlier session of the account and voids the password given at registration', async () => {
    const h = harness();
    const customerId = seedCustomer(h, 'holder@example.test');
    // Registered with an address whose mailbox the registrant does not necessarily hold.
    const registrant = await (await h.call('POST', 'signup', { body: { email: 'holder@example.test', password: 'registrant-pass' } })).json() as Record<string, any>;
    const second = await signIn(h, 'holder@example.test', 'registrant-pass');
    expect((await h.call('GET', 'user', { headers: bearer(registrant.access_token) })).status).toBe(200);
    await h.ctx.settle();
    const link = linkFrom(h);
    // A recovery link issued meanwhile is voided as well.
    await h.call('POST', 'recover', { body: { email: 'holder@example.test' } });
    await h.ctx.settle();
    expect(h.driver.rows("SELECT * FROM auth_one_time_tokens WHERE token_type = 'recovery' AND used_at IS NULL")).toHaveLength(1);
    const invalidate = vi.spyOn(h.opts.sessions, 'invalidate');

    // One GET of the mailed link (the mailbox holder, or a program that opens links in mail).
    const opened = await openLink(h, link);
    expect(opened.status).toBe(303);
    expect(customers(h)).toEqual([expect.objectContaining({ id: customerId, user_id: registrant.user.id })]);

    // Earlier sessions: refused at once in this isolate (invalidate), and their refresh tokens are refused.
    const registrantSession = jwtPayload(registrant.access_token).session_id as string;
    const secondSession = jwtPayload(second.access_token).session_id as string;
    expect(invalidate).toHaveBeenCalledWith(expect.arrayContaining([registrantSession, secondSession]));
    for (const session of [registrant, second]) {
      const user = await h.call('GET', 'user', { headers: bearer(session.access_token) });
      expect(user.status).toBe(403);
      expect(((await user.json()) as Record<string, unknown>).code).toBe('session_not_found');
      const refreshed = await h.call('POST', 'token?grant_type=refresh_token', { body: { refresh_token: session.refresh_token } });
      expect(refreshed.status).toBe(400);
      expect(((await refreshed.json()) as Record<string, unknown>).code).toBe('refresh_token_not_found');
    }
    // The password given at registration no longer signs in (the identical invalid-credentials answer).
    const grant = await h.call('POST', 'token?grant_type=password', { body: { email: 'holder@example.test', password: 'registrant-pass' } });
    expect(grant.status).toBe(400);
    expect(((await grant.json()) as Record<string, unknown>).code).toBe('invalid_credentials');
    expect(h.driver.rows('SELECT * FROM auth_one_time_tokens WHERE used_at IS NULL')).toHaveLength(0);
    // Only the opener's new session is active.
    const access = fragmentOf(opened.headers.get('location')!).get('access_token')!;
    expect((await h.call('GET', 'user', { headers: bearer(access) })).status).toBe(200);
    expect(h.driver.rows('SELECT id FROM auth_sessions WHERE revoked_at IS NULL')).toEqual([{ id: jwtPayload(access).session_id }]);
  });

  it('S1 (b): a second consumption attempt in the same instant revokes, links and creates nothing', async () => {
    const h = harness();
    seedCustomer(h, 'earlier@example.test');
    await signUp(h, 'earlier@example.test');
    await h.ctx.settle();
    const link = linkFrom(h);
    const [a, b] = await Promise.all([openLink(h, link), openLink(h, link)]);
    const locations = [a.headers.get('location')!, b.headers.get('location')!];
    const won = locations.filter((l) => l.includes('#access_token='));
    expect(won).toHaveLength(1);
    expect(locations.filter((l) => l.includes('error_code=otp_expired'))).toHaveLength(1);
    const access = fragmentOf(won[0]!).get('access_token')!;
    expect((await h.call('GET', 'user', { headers: bearer(access) })).status).toBe(200);
  });

  it('S1 (b): the link expires after 24 h and links nothing', async () => {
    const h = harness();
    seedCustomer(h, 'earlier@example.test');
    await signUp(h, 'earlier@example.test');
    await h.ctx.settle();
    h.clock.ms += 24 * 3600 * 1000;
    const opened = await openLink(h, linkFrom(h));
    expect(opened.headers.get('location')).toContain('#error=access_denied&error_code=otp_expired');
    expect(customers(h)[0]).toMatchObject({ user_id: null });
  });

  it('S1 (d): a row with the address that belongs to another account is left alone', async () => {
    const h = harness();
    const owner = await seedUser(h, { email: 'owner@example.test' });
    const customerId = seedCustomer(h, 'taken@example.test', owner.id);
    const response = await signUp(h, 'taken@example.test');
    expect(response.status).toBe(200);
    expect(customers(h)).toEqual([expect.objectContaining({ id: customerId, user_id: owner.id })]);
    expect(h.driver.rows('SELECT * FROM auth_one_time_tokens')).toHaveLength(0);
  });

  it('the link only links rows of that address that still have no account', async () => {
    const h = harness();
    const owner = await seedUser(h, { email: 'owner@example.test' });
    const unlinked = seedCustomer(h, 'shared@example.test');
    const other = seedCustomer(h, 'other@example.test');
    await signUp(h, 'shared@example.test');
    await h.ctx.settle();
    const link = linkFrom(h);
    // Meanwhile staff attached the unlinked row to another account.
    h.driver.exec('UPDATE customers SET user_id = ? WHERE id = ?', owner.id, unlinked);
    expect((await openLink(h, link)).status).toBe(303);
    const rows = customers(h);
    expect(rows.find((r) => r.id === unlinked)).toMatchObject({ user_id: owner.id });
    expect(rows.find((r) => r.id === other)).toMatchObject({ user_id: null });
  });

  it('the link redirect uses the request origin when it passes the check, else the site origin', async () => {
    const preview = harness();
    seedCustomer(preview, 'earlier@example.test');
    await signUp(preview, 'earlier@example.test', {}, 'https://preview.microns.test');
    await preview.ctx.settle();
    expect(linkFrom(preview).startsWith('https://preview.microns.test/auth/v1/verify?')).toBe(true);
    expect(preview.driver.rows<{ redirect_to: string }>('SELECT redirect_to FROM auth_one_time_tokens')[0]!.redirect_to).toBe('https://preview.microns.test/reset-password');

    const foreign = harness();
    seedCustomer(foreign, 'earlier@example.test');
    await signUp(foreign, 'earlier@example.test', {}, 'https://data.microns.internal');
    await foreign.ctx.settle();
    expect(linkFrom(foreign).startsWith('https://www.micronshub.eu/auth/v1/verify?')).toBe(true);
  });

  it('a second sign-up with the address (any case) answers 422 user_already_exists', async () => {
    const h = harness();
    expect((await signUp(h, 'person@example.test')).status).toBe(200);
    const again = await signUp(h, 'PERSON@example.test');
    expect(again.status).toBe(422);
    expect(await again.json()).toEqual({ code: 'user_already_exists', error_code: 'user_already_exists', msg: 'User already registered', message: 'User already registered' });
  });

  it('two concurrent sign-ups with one address: one account, the other 422 (raw and driver-wrapped failures)', async () => {
    for (const wrapErrors of [false, true]) {
      const h = harness();
      h.driver.wrapErrors = wrapErrors;
      const [a, b] = await Promise.all([signUp(h, 'race@example.test'), signUp(h, 'race@example.test')]);
      expect([a.status, b.status].sort()).toEqual([200, 422]);
      expect(h.driver.rows('SELECT * FROM auth_users')).toHaveLength(1);
      expect(h.driver.rows('SELECT * FROM customers')).toHaveLength(1);
    }
  });

  it('validation: e-mail format 400, weak password 422 with reasons, too long 422, metadata', async () => {
    const h = harness();
    const invalid = await h.call('POST', 'signup', { body: { email: 'not-an-address', password: 'secret-pass' } });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ code: 'validation_failed', error_code: 'validation_failed', msg: 'Unable to validate email address: invalid format', message: 'Unable to validate email address: invalid format' });
    const weak = await h.call('POST', 'signup', { body: { email: 'a@example.test', password: '12345' } });
    expect(weak.status).toBe(422);
    expect(await weak.json()).toEqual({ code: 'weak_password', error_code: 'weak_password', msg: 'Password should be at least 6 characters.', message: 'Password should be at least 6 characters.', weak_password: { reasons: ['length'] } });
    const long = await h.call('POST', 'signup', { body: { email: 'a@example.test', password: 'x'.repeat(73) } });
    expect(long.status).toBe(422);
    expect(await long.json()).toEqual({ code: 'validation_failed', error_code: 'validation_failed', msg: 'Password cannot be longer than 72 characters', message: 'Password cannot be longer than 72 characters' });
    expect((await h.call('POST', 'signup', { body: { email: 'a@example.test', password: 'secret-pass', data: [1] } })).status).toBe(400);
    expect((await h.call('POST', 'signup', { body: { email: 'a@example.test', password: 'secret-pass', data: { blob: 'x'.repeat(17 * 1024) } } })).status).toBe(400);
    expect(h.driver.rows('SELECT * FROM auth_users')).toHaveLength(0);
  });

  it('is limited by ip:<ip> (429 over_request_rate_limit)', async () => {
    const limiter = { keys: [] as string[], async limit(o: { key: string }) { this.keys.push(o.key); return { success: false }; } };
    const h = harness({ env: { AUTH_RATE_LIMIT_IP: limiter as unknown as RateLimit } });
    const response = await h.call('POST', 'signup', { body: { email: 'a@example.test', password: 'secret-pass' }, headers: { 'cf-connecting-ip': '192.0.2.5' } });
    expect(response.status).toBe(429);
    expect(((await response.json()) as Record<string, string>).message).toContain('rate limit');
    expect(limiter.keys).toEqual(['ip:192.0.2.5']);
  });
});
