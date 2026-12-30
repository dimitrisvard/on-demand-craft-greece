// POST /auth/v1/recover and the button behind its link, POST /auth/v1/verify with type=recovery (§4.9.3, F7-30). The page
// that a link opens: verify-page.test.ts.

import { describe, expect, it } from 'vitest';
import { resetRedirectCache } from '../../../src/data-plane/auth/redirects';
import { bearer, endedPage, FakeLimiter, FORM_HEADERS, fragmentOf, harness, jwtPayload, pressLink, seedUser, testCtx, type Harness } from './harness';

async function recover(h: Harness, email: string, redirectTo?: string, origin?: string, headers?: Record<string, string>): Promise<Response> {
  const query = redirectTo === undefined ? '' : `?redirect_to=${encodeURIComponent(redirectTo)}`;
  return h.call('POST', `recover${query}`, { origin, headers, body: { email, code_challenge: null, code_challenge_method: null, gotrue_meta_security: {} } });
}

function recoveryLink(h: Harness): string {
  const mail = h.mailer.sent.at(-1);
  if (!mail) throw new Error('no mail sent');
  const match = /https?:\/\/\S+\/auth\/v1\/verify\?token=[A-Za-z0-9_-]+&type=recovery&lang=[a-z]{2}(?=\s)/.exec(mail.text);
  if (!match) throw new Error('no link in the mail');
  return match[0];
}

const open = pressLink;

describe('recover', () => {
  it('answers 200 {} before any token is written or mail sent; the work runs in waitUntil', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const response = await recover(h, ' Person@example.test', 'https://www.micronshub.eu/reset-password');
    // Taken the moment the answer exists, before anything else can run.
    const tokensAtAnswer = h.driver.rows('SELECT * FROM auth_one_time_tokens').length;
    const sentAtAnswer = h.mailer.sent.length;
    expect(tokensAtAnswer).toBe(0);
    expect(sentAtAnswer).toBe(0);
    expect(h.ctx.pending).toHaveLength(1);
    expect(response.status).toBe(200);
    expect(response.headers.get('x-supabase-api-version')).toBe('2024-01-01');
    expect(await response.json()).toEqual({});
    await h.ctx.settle();
    const tokens = h.driver.rows<Record<string, unknown>>('SELECT user_id, token_type, redirect_to, created_at, expires_at, used_at FROM auth_one_time_tokens');
    expect(tokens).toEqual([{
      user_id: user.id, token_type: 'recovery', redirect_to: 'https://www.micronshub.eu/reset-password',
      created_at: '2026-12-06T10:00:00+00:00', expires_at: '2026-12-06T11:00:00+00:00', used_at: null,
    }]);
    expect(h.mailer.sent).toHaveLength(1);
    expect(h.mailer.sent[0]).toMatchObject({ from: 'Microns Hub <info@micronshub.eu>', to: ['person@example.test'], subject: 'Reset your Microns Hub password' });
    expect(h.mailer.sent[0]!.idempotency_key).toMatch(/^auth-recovery:[0-9a-f-]{36}$/);
    expect(recoveryLink(h).startsWith('https://www.micronshub.eu/auth/v1/verify?token=')).toBe(true);
  });

  it('answers 200 {} for an unknown address, sends nothing and schedules nothing', async () => {
    const h = harness();
    const response = await recover(h, 'nobody@example.test', 'https://www.micronshub.eu/reset-password');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
    expect(h.ctx.pending).toHaveLength(0);
    expect(h.mailer.sent).toHaveLength(0);
  });

  it('issues at most one token per user in 60 s', async () => {
    const h = harness();
    await seedUser(h, { email: 'person@example.test' });
    await recover(h, 'person@example.test');
    await h.ctx.settle();
    h.clock.ms += 59_000;
    await recover(h, 'person@example.test');
    await h.ctx.settle();
    expect(h.mailer.sent).toHaveLength(1);
    h.clock.ms += 2_000;
    await recover(h, 'person@example.test');
    await h.ctx.settle();
    expect(h.mailer.sent).toHaveLength(2);
  });

  it('builds the link on the origin of the checked redirect (preview, www, tenant); the issuer stays fixed', async () => {
    for (const [redirect, origin] of [
      ['https://preview.microns.test/reset-password', 'https://preview.microns.test'],
      ['https://www.micronshub.eu/reset-password', 'https://www.micronshub.eu'],
      ['https://acme.micronshub.eu/reset-password', 'https://acme.micronshub.eu'],
    ] as const) {
      const h = harness();
      h.driver.exec("INSERT INTO tenants (id, slug, name, is_active) VALUES (?, 'acme', 'Acme', 1)", crypto.randomUUID());
      await seedUser(h, { email: 'person@example.test' });
      await recover(h, 'person@example.test', redirect, origin);
      await h.ctx.settle();
      const link = recoveryLink(h);
      expect(new URL(link).origin).toBe(origin);
      const opened = await open(h, link);
      expect(opened.status).toBe(303);
      const location = opened.headers.get('location')!;
      expect(location.startsWith(`${redirect}#access_token=`)).toBe(true);
      expect(jwtPayload(fragmentOf(location).get('access_token')!).iss).toBe('https://www.micronshub.eu/auth/v1');
    }
  });

  it('a redirect on a host that is not allowed (files., inactive tenant) leads to ${SITE_ORIGIN}/', async () => {
    for (const redirect of ['https://files.micronshub.eu/reset-password', 'https://sleepy.micronshub.eu/reset-password', 'https://evil.example/reset-password']) {
      const h = harness();
      h.driver.exec("INSERT INTO tenants (id, slug, name, is_active) VALUES (?, 'sleepy', 'Sleepy', 0)", crypto.randomUUID());
      await seedUser(h, { email: 'person@example.test' });
      await recover(h, 'person@example.test', redirect);
      await h.ctx.settle();
      const link = recoveryLink(h);
      expect(link.startsWith('https://www.micronshub.eu/auth/v1/verify?')).toBe(true);
      const location = (await open(h, link)).headers.get('location')!;
      expect(location.startsWith('https://www.micronshub.eu/#access_token=')).toBe(true);
    }
  });

  it('a redirect on an allowed host whose path is not /reset-password or / stores and leads to ${SITE_ORIGIN}/', async () => {
    for (const redirect of [
      'https://www.micronshub.eu/api/marketing?action=track&type=click',
      'https://www.micronshub.eu/api/track',
      'https://www.micronshub.eu/auth/v1/verify',
      'https://www.micronshub.eu/storage/v1/object/public/x',
      'https://acme.micronshub.eu/login',
    ]) {
      const h = harness();
      h.driver.exec("INSERT INTO tenants (id, slug, name, is_active) VALUES (?, 'acme', 'Acme', 1)", crypto.randomUUID());
      await seedUser(h, { email: 'person@example.test' });
      await recover(h, 'person@example.test', redirect);
      await h.ctx.settle();
      expect(h.driver.rows('SELECT redirect_to FROM auth_one_time_tokens'), redirect).toEqual([{ redirect_to: 'https://www.micronshub.eu/' }]);
      const link = recoveryLink(h);
      expect(link.startsWith('https://www.micronshub.eu/auth/v1/verify?'), redirect).toBe(true);
      expect((await open(h, link)).headers.get('location')!.startsWith('https://www.micronshub.eu/#access_token='), redirect).toBe(true);
    }
  });

  it('is limited by ip:<ip> and mail:<email> (429 over_email_send_rate_limit)', async () => {
    const ipLimiter = new FakeLimiter(30);
    const mailLimiter = new FakeLimiter(1);
    const h = harness({ env: { AUTH_RATE_LIMIT_IP: ipLimiter as unknown as RateLimit, AUTH_RATE_LIMIT_EMAIL: mailLimiter as unknown as RateLimit } });
    const headers = { 'cf-connecting-ip': '192.0.2.8' };
    expect((await recover(h, 'Person@example.test', undefined, undefined, headers)).status).toBe(200);
    const limited = await recover(h, 'person@example.test', undefined, undefined, headers);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ code: 'over_email_send_rate_limit', error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded', message: 'email rate limit exceeded' });
    expect(ipLimiter.keys).toEqual(['ip:192.0.2.8', 'ip:192.0.2.8']);
    expect(mailLimiter.keys).toEqual(['mail:person@example.test', 'mail:person@example.test']);
  });

  it('writes the mail in the redirect\'s ?lang=, else in the language stored at sign-up, else in English (step i18n-emails)', async () => {
    const h = harness();
    await seedUser(h, { email: 'de@example.test', meta: { language: 'fr' } });
    await recover(h, 'de@example.test', 'https://www.micronshub.eu/reset-password?lang=de');
    await h.ctx.settle();
    expect(h.mailer.sent.at(-1)!.subject).toBe('Passwort für Ihr Konto bei Microns Hub zurücksetzen');
    expect(h.mailer.sent.at(-1)!.html).toContain('<html lang="de">');
    expect(recoveryLink(h).startsWith('https://www.micronshub.eu/auth/v1/verify?token=')).toBe(true);

    await seedUser(h, { email: 'fr@example.test', meta: { language: 'fr' } });
    await recover(h, 'fr@example.test', 'https://www.micronshub.eu/reset-password');
    await h.ctx.settle();
    expect(h.mailer.sent.at(-1)!.subject).toBe('Réinitialisez votre mot de passe Microns Hub');

    await seedUser(h, { email: 'xx@example.test' });
    await recover(h, 'xx@example.test', 'https://www.micronshub.eu/reset-password?lang=xx');
    await h.ctx.settle();
    expect(h.mailer.sent.at(-1)!.subject).toBe('Reset your Microns Hub password');
  });
});

describe('verify type=recovery', () => {
  it('signs in with amr recovery, type=recovery in the fragment; the link works once', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test' });
    await recover(h, user.email, 'https://www.micronshub.eu/reset-password');
    await h.ctx.settle();
    const link = recoveryLink(h);
    h.clock.ms += 30 * 60 * 1000;
    const opened = await open(h, link);
    expect(opened.status).toBe(303);
    expect(opened.headers.get('x-supabase-api-version')).toBe('2024-01-01');
    expect(opened.headers.get('cache-control')).toBe('no-store');
    const fragment = fragmentOf(opened.headers.get('location')!);
    expect(fragment.get('type')).toBe('recovery');
    expect(Number(fragment.get('expires_at'))).toBe(Math.floor(h.clock.ms / 1000) + 3600);
    const access = fragment.get('access_token')!;
    expect(jwtPayload(access)).toMatchObject({ sub: user.id, amr: [{ method: 'recovery' }] });
    expect((await h.call('GET', 'user', { headers: bearer(access) })).status).toBe(200);
    expect(h.driver.rows<{ used_at: string }>('SELECT used_at FROM auth_one_time_tokens')[0]!.used_at).toBe('2026-12-06T10:30:00+00:00');
    // A second use starts nothing and says so.
    expect(await endedPage(await open(h, link))).toBe('used');
    expect(h.driver.rows('SELECT * FROM auth_sessions')).toHaveLength(1);
  });

  it('two presses at once start one session', async () => {
    const h = harness();
    await seedUser(h, { email: 'person@example.test' });
    await recover(h, 'person@example.test');
    await h.ctx.settle();
    const link = recoveryLink(h);
    const answers = await Promise.all([open(h, link), open(h, link)]);
    expect(answers.map((r) => r.status).sort()).toEqual([303, 410]);
    expect(h.driver.rows('SELECT * FROM auth_sessions')).toHaveLength(1);
  });

  it('no redirect of the request is followed: not on success, not on failure', async () => {
    const h = harness();
    await seedUser(h, { email: 'person@example.test' });
    await recover(h, 'person@example.test', 'https://www.micronshub.eu/reset-password');
    await h.ctx.settle();
    const link = recoveryLink(h);
    for (const target of ['https://evil.example/x', 'https://preview.microns.test/reset-password']) {
      const more = `${link}&redirect_to=${encodeURIComponent(target)}`;
      expect(await endedPage(await open(h, more.replace(/token=[^&]+/, `token=${'A'.repeat(43)}`))), target).toBe('expired');
    }
    const opened = await open(h, `${link}&redirect_to=${encodeURIComponent('https://preview.microns.test/reset-password')}`);
    expect(opened.headers.get('location')!.startsWith('https://www.micronshub.eu/reset-password#access_token=')).toBe(true);
  });

  it('an expired, unknown, malformed or wrong-type token starts no session', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test' });
    await recover(h, user.email);
    await h.ctx.settle();
    const link = recoveryLink(h);
    const token = new URL(link).searchParams.get('token')!;
    const post = (body: Record<string, string>): Promise<Response> => h.call('POST', 'verify', { headers: { ...FORM_HEADERS }, body: new URLSearchParams(body).toString() });
    for (const body of [{ token, type: 'link' }, { token, type: 'magiclink' }, { token }, { token: 'A'.repeat(43), type: 'recovery' }, { token: token.slice(0, -1), type: 'recovery' }, { type: 'recovery' }]) {
      expect(await endedPage(await post(body as Record<string, string>)), JSON.stringify(Object.keys(body))).toBe('expired');
    }
    // JSON (verifyOtp of supabase-js) is not the button.
    expect(await endedPage(await h.call('POST', 'verify', { body: { token, type: 'recovery' } }))).toBe('expired');
    expect(h.driver.rows('SELECT used_at FROM auth_one_time_tokens')).toEqual([{ used_at: null }]);
    h.clock.ms += 3600 * 1000;
    expect(await endedPage(await open(h, link))).toBe('expired');
    expect(h.driver.rows('SELECT * FROM auth_sessions')).toHaveLength(0);
  });

  it('the redirect stored with a token is checked again when it is opened, path included', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test' });
    await recover(h, user.email, 'https://www.micronshub.eu/reset-password');
    await h.ctx.settle();
    const link = recoveryLink(h);
    // A stored redirect whose path the check does not accept.
    h.driver.exec("UPDATE auth_one_time_tokens SET redirect_to = 'https://www.micronshub.eu/api/track?x=1'");
    const opened = await open(h, link);
    expect(opened.status).toBe(303);
    expect(opened.headers.get('location')!.startsWith('https://www.micronshub.eu/#access_token=')).toBe(true);
    // The same for a tenant that was closed after the mail.
    const t = harness();
    t.driver.exec("INSERT INTO tenants (id, slug, name, is_active) VALUES (?, 'acme', 'Acme', 1)", crypto.randomUUID());
    await seedUser(t, { email: 'person@example.test' });
    await recover(t, 'person@example.test', 'https://acme.micronshub.eu/reset-password');
    await t.ctx.settle();
    t.driver.exec("UPDATE tenants SET is_active = 0 WHERE slug = 'acme'");
    resetRedirectCache();
    expect((await open(t, recoveryLink(t))).headers.get('location')!.startsWith('https://www.micronshub.eu/#access_token=')).toBe(true);
  });

  it('a password change voids an older recovery link', async () => {
    const h = harness({ ctx: testCtx() });
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    await recover(h, user.email);
    await h.ctx.settle();
    const link = recoveryLink(h);
    const session = await (await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: user.password } })).json() as Record<string, any>;
    expect((await h.call('PUT', 'user', { headers: bearer(session.access_token), body: { password: 'another-pass' } })).status).toBe(200);
    expect(await endedPage(await open(h, link))).toBe('used');
  });
});
