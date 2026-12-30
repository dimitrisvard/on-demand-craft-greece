// Routing, error bodies, the API-version header and the 503 answers of the /auth/v1 surface (§4.9.3, F7-14, F7-19).

import { describe, expect, it } from 'vitest';
import { handleAuth } from '../../../src/data-plane/auth/router';
import { bearer, FORM_HEADERS, harness, pressLink, seedUser, signIn } from './harness';

const VERSION = '2024-01-01';

async function expectError(response: Response, status: number, code: string, message: string): Promise<void> {
  expect(response.status).toBe(status);
  expect(response.headers.get('x-supabase-api-version')).toBe(VERSION);
  expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
  expect(await response.text()).toBe(JSON.stringify({ code, error_code: code, msg: message, message }));
}

describe('/auth/v1 routing', () => {
  it('health answers the GoTrue name', async () => {
    const h = harness();
    const response = await h.call('GET', 'health');
    expect(response.status).toBe(200);
    expect(response.headers.get('x-supabase-api-version')).toBe(VERSION);
    expect(await response.json()).toEqual({ name: 'GoTrue', description: 'microns compat' });
  });

  it('every admin path answers 403 not_admin to every caller, the service bearer included', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'admin@example.test', roles: ['admin'] });
    const session = await signIn(h, user.email, user.password);
    for (const [method, path, headers] of [
      ['GET', 'admin/users?page=&per_page=', {}],
      ['POST', 'admin/users', bearer(session.access_token)],
      ['PUT', `admin/users/${user.id}`, bearer('service-test-value')],
      ['DELETE', `admin/users/${user.id}`, {}],
      ['POST', 'admin/generate_link', {}],
    ] as const) {
      await expectError(await h.call(method, path, { headers, body: method === 'GET' ? undefined : {} }), 403, 'not_admin', 'User not allowed');
    }
  });

  it('unknown paths and methods answer 404 not_found', async () => {
    const h = harness();
    for (const [method, path] of [['GET', 'token'], ['POST', 'user'], ['GET', 'settings'], ['POST', 'otp'], ['PUT', 'verify'], ['DELETE', 'verify'], ['GET', '__proto__'], ['GET', 'constructor']] as const) {
      await expectError(await h.call(method, path, { body: method === 'POST' ? {} : undefined }), 404, 'not_found', 'Not found');
    }
  });

  it('other grant types answer 400 unsupported_grant_type', async () => {
    const h = harness();
    for (const grant of ['pkce', 'id_token', '']) {
      await expectError(await h.call('POST', `token?grant_type=${grant}`, { body: {} }), 400, 'unsupported_grant_type', 'unsupported_grant_type');
    }
  });

  it('a body that is not a JSON object answers 400 bad_json', async () => {
    const h = harness();
    for (const body of ['{', '[1,2]', '"text"']) {
      await expectError(await h.call('POST', 'token?grant_type=password', { body }), 400, 'bad_json', 'Could not parse request body as JSON');
    }
  });

  it('a body above 64 KiB answers 400 validation_failed without being read in full', async () => {
    const h = harness();
    const tooLarge = 'Request body is too large';
    // Declared too large: refused before a byte is read.
    let pulls = 0;
    const declared = new Request('https://www.micronshub.eu/auth/v1/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(64 * 1024 + 1) },
      body: new ReadableStream<Uint8Array>({ pull(controller) { pulls++; controller.enqueue(new Uint8Array(1024)); } }),
      duplex: 'half',
    } as RequestInit);
    await expectError(await handleAuth(declared, 'signup', h.opts), 400, 'validation_failed', tooLarge);
    expect(pulls).toBeLessThanOrEqual(1);

    // No length declared: counted while it streams and cancelled once past the cap.
    let streamed = 0;
    let cancelled = false;
    const chunk = new TextEncoder().encode(' '.repeat(16 * 1024));
    const undeclared = new Request('https://www.micronshub.eu/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          streamed++;
          if (streamed > 64) controller.close();
          else controller.enqueue(chunk);
        },
        cancel() { cancelled = true; },
      }),
      duplex: 'half',
    } as RequestInit);
    await expectError(await handleAuth(undeclared, 'token', h.opts), 400, 'validation_failed', tooLarge);
    expect(streamed).toBeLessThanOrEqual(7);
    expect(cancelled).toBe(true);

    // Exactly 64 KiB is read and parsed.
    const base = JSON.stringify({ email: 'nobody@example.test', password: 'secret-pass', pad: '' });
    const exact = JSON.stringify({ email: 'nobody@example.test', password: 'secret-pass', pad: 'x'.repeat(64 * 1024 - base.length) });
    expect(new TextEncoder().encode(exact).length).toBe(64 * 1024);
    const accepted = await h.call('POST', 'token?grant_type=password', { body: exact });
    expect(accepted.status).toBe(400);
    expect(((await accepted.json()) as Record<string, unknown>).code).toBe('invalid_credentials');
    await expectError(await h.call('POST', 'token?grant_type=password', { body: `${exact} ` }), 400, 'validation_failed', tooLarge);
  });

  it('without AUTH_JWT_SECRET every token route answers 503 unexpected_failure (health and admin unaffected)', async () => {
    const h = harness({ env: { AUTH_JWT_SECRET: undefined } });
    for (const [method, path] of [['POST', 'token?grant_type=password'], ['POST', 'signup'], ['GET', 'user'], ['POST', 'recover'], ['GET', 'verify?type=recovery&token=x'], ['POST', 'verify']] as const) {
      await expectError(await h.call(method, path, { body: method === 'POST' ? {} : undefined }), 503, 'unexpected_failure', 'Temporary failure, please retry');
    }
    expect((await h.call('GET', 'health')).status).toBe(200);
    expect((await h.call('GET', 'admin/users')).status).toBe(403);
  });
});

describe('X-Supabase-Api-Version on every answer', () => {
  it('is set on 200, 204, 303, 4xx and 503 answers, the pages of a mailed link included', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const session = await signIn(h, user.email, user.password);
    const recover = await h.call('POST', 'recover', { body: { email: user.email } });
    await h.ctx.settle();
    const mailed = new URL(/https:\/\/\S+\/auth\/v1\/verify\?\S+/.exec(h.mailer.sent.at(-1)!.text)![0]);
    const answers = [
      await h.call('GET', 'health'),
      await h.call('GET', 'user', { headers: bearer(session.access_token) }),
      recover,
      await h.call('GET', `verify?type=recovery&token=${'A'.repeat(43)}`),
      await h.call('GET', `verify${mailed.search}`),
      await pressLink(h, mailed),
      await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'wrong' } }),
      await h.call('GET', 'admin/users'),
      await h.call('GET', 'nothing'),
      await h.call('POST', 'logout', { headers: bearer(session.access_token) }),
    ];
    h.driver.failAll = true;
    answers.push(await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: user.password } }));
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 410, 200, 303, 400, 403, 404, 204, 503]);
    for (const r of answers) expect(r.headers.get('x-supabase-api-version')).toBe(VERSION);
    await h.ctx.settle();
  });
});

describe('503 on a database failure, for every endpoint', () => {
  it('answers 503 unexpected_failure, never 500', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'person@example.test', password: 'secret-pass' });
    const session = await signIn(h, user.email, user.password);
    h.driver.failAll = true;
    const cases: Array<[string, string, Record<string, unknown> | string | undefined, Record<string, string>]> = [
      ['POST', 'token?grant_type=password', { email: user.email, password: user.password }, {}],
      ['POST', 'token?grant_type=refresh_token', { refresh_token: session.refresh_token }, {}],
      ['POST', 'signup', { email: 'new@example.test', password: 'secret-pass' }, {}],
      ['POST', 'logout?scope=global', undefined, bearer(session.access_token)],
      ['POST', 'recover', { email: user.email }, {}],
      // The button of a mailed link. Its page (GET) shows the button then: verify-page.test.ts.
      ['POST', 'verify', `type=recovery&token=${'A'.repeat(43)}`, { ...FORM_HEADERS }],
      ['GET', 'user', undefined, bearer(session.access_token)],
      ['PUT', 'user', { data: { a: 1 } }, bearer(session.access_token)],
    ];
    for (const [method, path, body, headers] of cases) {
      await expectError(await h.call(method, path, { body, headers }), 503, 'unexpected_failure', 'Temporary failure, please retry');
    }
  });
});
