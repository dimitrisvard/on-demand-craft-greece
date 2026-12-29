// Gmail connect in microns-ops: signed state, JSON authorize for admins, escaped pages, callback writes only the
// account named in the state, refresh never returns a token. Roadmap WP 7.2: the state works once and only in the browser
// that started it, Search Console, permissions and the status step. Google and PostgREST are fakes on the global fetch.

import { tampered } from '../../shared/test/helpers/tamper';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allows, allowsOne, GOOGLE_PERMISSIONS, permissionsOf, requestedScopes } from '../../shared/src/google/permissions';
import { sha256hex } from '../src/agents/ids';
import type { OpsCall, Principal } from '../../shared/src/http/rpc';
import type { OpsEnv, OpsHono } from '../src/env';
import { escapeHtml, handleGoogleAuth, jsonForScript, signState, verifyState, type OAuthState } from '../src/routes/google-auth';

const SUPABASE_URL = 'https://project.supabase.test';
const CLIENT_SECRET = ['google', 'client', 'secret', 'test'].join('-');
const REDIRECT_URI = 'https://www.micronshub.eu/api/marketing?action=google-auth&step=callback';
const ACCOUNT_ID = '5b0c8f3e-2d1a-4c6b-9e7f-0a1b2c3d4e5f';
const ADMIN: Principal = { class: 'ADMIN', uid: 'b7e1c2d3-0000-4000-8000-000000000001', roles: ['admin'] };
const PREVIEW_ORIGIN = 'https://abc123-microns-site.example-sub.workers.dev';

const GMAIL = 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly';
const DRAFTS = 'https://www.googleapis.com/auth/gmail.compose';
const SEARCH = 'https://www.googleapis.com/auth/webmasters';
/** The one-time cookie value of the browser that started the sign-in. */
const BINDING = 'b'.repeat(43);

interface Call { method: string; url: string; body: string }
let calls: Call[];
let accounts: Array<{ id: string; email?: string; provider?: string; is_active?: boolean; provider_config?: Record<string, unknown> }>;
let usedStates: Set<string>;
let gscConfig: Record<string, unknown> | null;
let siteAnswer: { status: number; body: Record<string, unknown> };
let tokenAnswer: { status: number; body: Record<string, unknown> };

function env(overrides: Partial<OpsEnv> = {}): OpsEnv {
  return {
    SUPABASE_URL,
    SITE_ORIGIN: 'https://www.micronshub.eu',
    SUPABASE_SERVICE_ROLE_KEY: 'service-test-value',
    SUPABASE_ANON_KEY: 'anon-test-value',
    RESEND_API_KEY: 'x', RESEND_WEBHOOK_SECRET: 'x', TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_CHAT_ID: 'x', APOLLO_API_KEY: 'x',
    GOOGLE_CLIENT_ID: 'client-id.apps.example',
    GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
    GOOGLE_REDIRECT_URI: REDIRECT_URI,
    SCRAPES: {} as OpsEnv['SCRAPES'],
    ...overrides,
  };
}

const ctx = { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;

async function run(functionUrl: string, o: { principal?: Principal; openerOrigin?: string; accept?: string; env?: OpsEnv; binding?: string | null } = {}) {
  const app = new Hono<OpsHono>();
  app.use('*', async (c, next) => {
    const call: OpsCall = { v: 1, requestId: 'r', endpoint: 'marketing', action: 'google-auth', functionUrl, principal: o.principal ?? { class: 'ANON' } };
    if (o.openerOrigin) call.openerOrigin = o.openerOrigin;
    if (o.binding !== null) call.oauthBinding = o.binding ?? BINDING;
    c.set('call', call);
    await next();
  });
  app.all('/api/marketing', (c) => handleGoogleAuth(c));
  const headers: Record<string, string> = {};
  if (o.accept) headers.accept = o.accept;
  const response = await app.fetch(new Request(`https://www.micronshub.eu${functionUrl}`, { headers }), o.env ?? env(), ctx);
  return { response, text: await response.text() };
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  calls = [];
  accounts = [{ id: ACCOUNT_ID, provider_config: { refresh_token: 'rt-old', access_token: 'at-old', google_email: 'box@example.test' } }];
  usedStates = new Set();
  gscConfig = { site_url: 'sc-domain:micronshub.eu', scopes: null, google_email: null, updated_at: '2026-04-01T00:00:00+00:00' };
  siteAnswer = { status: 200, body: { permissionLevel: 'siteOwner' } };
  tokenAnswer = { status: 200, body: { access_token: 'at-new', refresh_token: 'rt-new', expires_in: 3599 } };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    const body = request.method === 'GET' ? '' : await request.text();
    calls.push({ method: request.method, url: url.href, body });
    if (url.href === 'https://oauth2.googleapis.com/token') return Response.json(tokenAnswer.body, { status: tokenAnswer.status });
    if (url.href === 'https://gmail.googleapis.com/gmail/v1/users/me/profile') return Response.json({ emailAddress: 'box@example.test', messagesTotal: 1, historyId: '1' });
    if (url.href === 'https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Amicronshub.eu') return Response.json(siteAnswer.body, { status: siteAnswer.status });
    if (url.origin === SUPABASE_URL && url.pathname === '/rest/v1/oauth_state_uses') {
      const hash = (JSON.parse(body) as { state_sha256: string }).state_sha256;
      const first = !usedStates.has(hash);
      usedStates.add(hash);
      return Response.json(first ? [{ state_sha256: hash }] : [], { status: 201 });
    }
    if (url.origin === SUPABASE_URL && url.pathname === '/rest/v1/gsc_config') return request.method === 'GET' ? Response.json(gscConfig ? [gscConfig] : []) : new Response(null, { status: 204 });
    if (url.origin === SUPABASE_URL && url.pathname === '/rest/v1/gsc_weekly_reports') return Response.json([{ iso_week: '2026-W52', state: 'ok', updated_at: '2026-12-21T05:31:00+00:00' }]);
    if (url.origin === SUPABASE_URL && url.pathname === '/rest/v1/marketing_sender_accounts') {
      if (request.method === 'GET') {
        const id = url.searchParams.get('id')?.replace(/^eq\./, '');
        const email = url.searchParams.get('email')?.replace(/^eq\./, '');
        return Response.json(accounts.filter((a) => (id === undefined || a.id === id) && (email === undefined || a.email === email)));
      }
      return new Response(null, { status: 204 });
    }
    return new Response('unexpected', { status: 599 });
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stateFrom(url: string): string {
  return new URL(url).searchParams.get('state')!;
}

let nonces = 0;
async function validState(o: Partial<OAuthState> = {}): Promise<string> {
  return signState(CLIENT_SECRET, { v: 1, aid: ACCOUNT_ID, t: 'mailbox', uid: ADMIN.uid!, origin: 'https://www.micronshub.eu', n: `nonce-${++nonces}`, b: await sha256hex(BINDING), exp: Math.floor(Date.now() / 1000) + 600, ...o });
}

describe('state', () => {
  it('round trip: a signed state verifies and carries its fields', async () => {
    const token = await validState();
    expect(await verifyState(CLIENT_SECRET, token, Math.floor(Date.now() / 1000))).toMatchObject({ v: 1, aid: ACCOUNT_ID, uid: ADMIN.uid, origin: 'https://www.micronshub.eu' });
  });

  it('a tampered payload, a tampered signature, another key or an expired state does not verify', async () => {
    const token = await validState();
    const [payload, signature] = token.split('.');
    const forged = btoa(JSON.stringify({ v: 1, aid: 'new', uid: 'x', origin: 'https://evil.example', n: 'n', exp: 9_999_999_999 })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const now = Math.floor(Date.now() / 1000);
    expect(await verifyState(CLIENT_SECRET, `${forged}.${signature}`, now)).toBeNull();
    expect(await verifyState(CLIENT_SECRET, `${payload}.${tampered(signature)}`, now)).toBeNull();
    expect(await verifyState('another-secret', token, now)).toBeNull();
    expect(await verifyState(CLIENT_SECRET, await validState({ exp: now - 1 }), now)).toBeNull();
    for (const junk of [undefined, '', 'a', 'a.b.c', btoa('{"account_id":"new"}')]) expect(await verifyState(CLIENT_SECRET, junk, now)).toBeNull();
  });
});

describe('authorize (MK-3)', () => {
  const url = `/api/marketing?action=google-auth&step=authorize&account_id=${ACCOUNT_ID}`;

  it('ADMIN with Accept: application/json -> 200 {url} for Google with a signed state', async () => {
    const { response, text } = await run(url, { principal: ADMIN, accept: 'application/json' });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const google = new URL(JSON.parse(text).url);
    expect(google.origin + google.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(google.searchParams)).toMatchObject({
      client_id: 'client-id.apps.example', redirect_uri: REDIRECT_URI, response_type: 'code', access_type: 'offline', prompt: 'consent',
      scope: `${GMAIL} ${DRAFTS}`,
    });
    const state = await verifyState(CLIENT_SECRET, stateFrom(google.href), Math.floor(Date.now() / 1000));
    expect(state).toMatchObject({ aid: ACCOUNT_ID, uid: ADMIN.uid, origin: 'https://www.micronshub.eu' });
    expect(state!.exp - Math.floor(Date.now() / 1000)).toBeGreaterThan(590);
  });

  it('the opener origin from a preview host lands in state.origin', async () => {
    const { text } = await run(url, { principal: ADMIN, accept: 'application/json', openerOrigin: PREVIEW_ORIGIN });
    const state = await verifyState(CLIENT_SECRET, stateFrom(JSON.parse(text).url), Math.floor(Date.now() / 1000));
    expect(state?.origin).toBe(PREVIEW_ORIGIN);
  });

  it('account_id "new" (or none) needs no lookup; an unknown or malformed id -> 400', async () => {
    const { response } = await run('/api/marketing?action=google-auth&step=authorize', { principal: ADMIN, accept: 'application/json' });
    expect(response.status).toBe(200);
    expect(calls).toEqual([]);
    expect((await run('/api/marketing?action=google-auth&step=authorize&account_id=5b0c8f3e-2d1a-4c6b-9e7f-000000000000', { principal: ADMIN, accept: 'application/json' })).response.status).toBe(400);
    expect((await run('/api/marketing?action=google-auth&step=authorize&account_id=1%20or%201', { principal: ADMIN, accept: 'application/json' })).response.status).toBe(400);
  });

  it('an ANON navigation gets the sign-in-required page: no Google URL, no state, posted to SITE_ORIGIN', async () => {
    const { response, text } = await run(url, { accept: 'text/html' });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(text).toContain("{\"type\":\"google-oauth-error\",\"error\":\"sign_in_required\"}, \"https://www.micronshub.eu\"");
    expect(text).not.toContain('accounts.google.com');
    expect(text).not.toContain('state=');
  });

  it('an ADMIN without a JSON Accept and a staff caller with one also get the sign-in page', async () => {
    expect((await run(url, { principal: ADMIN })).text).toContain('sign_in_required');
    expect((await run(url, { principal: { class: 'STAFF', uid: 'u' }, accept: 'application/json' })).text).toContain('sign_in_required');
  });
});

describe('error step (MK-6, T16)', () => {
  it('error=<script> is never reflected; the code falls back to oauth_error', async () => {
    const { response, text } = await run(`/api/marketing?action=google-auth&error=${encodeURIComponent("<script>alert(1)</script>'")}`);
    expect(response.status).toBe(200);
    expect(text).not.toContain('<script>alert');
    expect(text).not.toContain('alert(1)');
    expect(text).toContain('"error":"oauth_error"');
    expect(text).toContain(', "https://www.micronshub.eu");');
  });

  it('a plain error code is kept and posted to SITE_ORIGIN only', async () => {
    const { text } = await run('/api/marketing?action=google-auth&step=callback&error=access_denied', { openerOrigin: 'https://evil.example' });
    expect(text).toContain('{"type":"google-oauth-error","error":"access_denied"}, "https://www.micronshub.eu"');
    expect(text).toContain('google_error=access_denied');
    expect(text).not.toContain("'*'");
  });
});

describe('callback (MK-4, T17)', () => {
  it('a modified state -> error page, no Google call and no database write', async () => {
    const token = await validState();
    const tampered = `${token.slice(0, 10)}${token[10] === 'A' ? 'B' : 'A'}${token.slice(11)}`;
    const { text } = await run(`/api/marketing?action=google-auth&step=callback&code=c&state=${encodeURIComponent(tampered)}`);
    expect(text).toContain('"error":"invalid_state"');
    expect(calls).toEqual([]);
  });

  it('a state without a signature is refused', async () => {
    const legacy = btoa(JSON.stringify({ account_id: ACCOUNT_ID }));
    const { text } = await run(`/api/marketing?action=google-auth&step=callback&code=c&state=${encodeURIComponent(legacy)}`);
    expect(text).toContain('invalid_state');
    expect(calls).toEqual([]);
  });

  it('a valid state: code exchanged, only state.aid updated, success posted to state.origin only', async () => {
    const state = await validState({ origin: PREVIEW_ORIGIN });
    const { response, text } = await run(`/api/marketing?action=google-auth&step=callback&code=auth-code&state=${encodeURIComponent(state)}&account_id=5b0c8f3e-2d1a-4c6b-9e7f-999999999999`);
    expect(response.status).toBe(200);
    const exchange = calls.find((c) => c.url === 'https://oauth2.googleapis.com/token')!;
    expect(Object.fromEntries(new URLSearchParams(exchange.body))).toMatchObject({ code: 'auth-code', redirect_uri: REDIRECT_URI, grant_type: 'authorization_code' });
    const writes = calls.filter((c) => c.url.startsWith(SUPABASE_URL) && !c.url.includes('oauth_state_uses'));
    expect(writes).toHaveLength(1);
    expect(writes[0].method).toBe('PATCH');
    expect(writes[0].url).toBe(`${SUPABASE_URL}/rest/v1/marketing_sender_accounts?id=eq.${ACCOUNT_ID}`);
    expect(JSON.parse(writes[0].body).provider_config).toMatchObject({ refresh_token: 'rt-new', access_token: 'at-new', google_email: 'box@example.test' });
    expect(text).toContain(`{"type":"google-oauth-success","email":"box@example.test"}, "${PREVIEW_ORIGIN}"`);
    expect(text).not.toContain('at-new');
  });

  it('aid "new": a new address gets an account; a known Google mailbox new tokens and is switched on; another provider is left alone', async () => {
    const go = async () => (await run(`/api/marketing?action=google-auth&step=callback&code=c&state=${encodeURIComponent(await validState({ aid: 'new' }))}`)).text;
    const writes = () => calls.filter((c) => c.url.includes('marketing_sender_accounts') && c.method !== 'GET');
    await go();
    expect(writes()).toHaveLength(1);
    expect(writes()[0].method).toBe('POST');
    expect(JSON.parse(writes()[0].body)).toMatchObject({ email: 'box@example.test', provider: 'google_workspace', is_active: true, provider_config: { refresh_token: 'rt-new', scopes: `${GMAIL} ${DRAFTS}` } });

    calls = [];
    accounts = [{ id: ACCOUNT_ID, email: 'box@example.test', provider: 'google_workspace' }];
    await go();
    expect(writes().map((w) => [w.method, new URL(w.url).searchParams.get('id'), JSON.parse(w.body)])).toEqual([['PATCH', `eq.${ACCOUNT_ID}`, { provider_config: expect.any(Object), updated_at: expect.any(String), is_active: true }]]);

    calls = [];
    accounts[0].provider = 'resend';
    expect(await go()).toContain('"error":"other_provider"');
    expect(writes()).toEqual([]);
  });

  it('a token error from Google is shown as a code, escaped, without a database write', async () => {
    tokenAnswer = { status: 400, body: { error: 'invalid_grant' } };
    const state = await validState();
    const { text } = await run(`/api/marketing?action=google-auth&step=callback&code=c&state=${encodeURIComponent(state)}`);
    expect(text).toContain('"error":"invalid_grant"');
    tokenAnswer = { status: 400, body: { error: "</script><script>alert('x')</script>" } };
    const second = await run(`/api/marketing?action=google-auth&step=callback&code=c&state=${encodeURIComponent(await validState())}`);
    expect(second.text).toContain('"error":"token_error"');
    expect(second.text).not.toContain('alert(');
    expect(calls.some((c) => c.url.includes('marketing_sender_accounts'))).toBe(false);
  });

  it('no code with a valid state -> no_code posted to the state origin', async () => {
    const state = await validState({ origin: PREVIEW_ORIGIN });
    const { text } = await run(`/api/marketing?action=google-auth&step=callback&state=${encodeURIComponent(state)}`);
    expect(text).toContain(`"error":"no_code"}, "${PREVIEW_ORIGIN}"`);
  });
});

describe('one sign-in, one browser (WP 7.2)', () => {
  const callback = (state: string) => `/api/marketing?action=google-auth&step=callback&code=c&state=${encodeURIComponent(state)}`;

  it('authorize sets a cookie for this host only, and its hash is in the state; the callback removes it', async () => {
    const { response, text } = await run('/api/marketing?action=google-auth&step=authorize', { principal: ADMIN, accept: 'application/json' });
    const cookie = response.headers.get('Set-Cookie')!;
    const [, value] = /^__Host-mh-google-connect=([A-Za-z0-9_-]{43}); Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/.exec(cookie)!;
    const state = stateFrom(JSON.parse(text).url);
    expect(await verifyState(CLIENT_SECRET, state, 0)).toMatchObject({ b: await sha256hex(value), t: 'mailbox' });
    expect(text).not.toContain(value);
    const done = await run(callback(state), { binding: value });
    expect(done.text).toContain('google-oauth-success');
    expect(done.response.headers.get('Set-Cookie')).toContain('__Host-mh-google-connect=; Path=/; Max-Age=0');
  });

  it('a state opened in another browser, or without the cookie: no Google call, no database access', async () => {
    const state = await validState();
    for (const binding of [null, 'x'.repeat(43)]) expect((await run(callback(state), { binding })).text).toContain('"error":"invalid_state"');
    expect(calls).toEqual([]);
  });

  it('the second use of a state stops before the code is exchanged', async () => {
    const state = await validState();
    expect((await run(callback(state))).text).toContain('google-oauth-success');
    calls = [];
    expect((await run(callback(state))).text).toContain('"error":"state_used"');
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(['/rest/v1/oauth_state_uses']);
    expect(calls[0].body).not.toContain('nonce');
  });

  it('the redirect address and the scopes never come from the request', async () => {
    const { text } = await run('/api/marketing?action=google-auth&step=authorize&redirect_uri=https%3A%2F%2Fevil.example&scope=everything&connect=evil', { principal: ADMIN, accept: 'application/json' });
    const p = new URL(JSON.parse(text).url).searchParams;
    expect([p.get('redirect_uri'), p.get('scope')]).toEqual([REDIRECT_URI, `${GMAIL} ${DRAFTS}`]);
  });
});

describe('Connect Google in Settings (WP 7.2)', () => {
  const go = async (scope?: string) => {
    if (scope !== undefined) tokenAnswer.body.scope = scope;
    return (await run(`/api/marketing?action=google-auth&step=callback&code=c&state=${encodeURIComponent(await validState({ aid: 'new', t: 'all' }))}`)).text;
  };
  const writes = (table: string) => calls.filter((c) => c.url.includes(`/rest/v1/${table}`) && c.method !== 'GET').map((c) => ({ method: c.method, body: JSON.parse(c.body) as Record<string, unknown> }));

  it('asks for exactly the permissions of the shared list, whatever account_id says', async () => {
    const { text } = await run(`/api/marketing?action=google-auth&step=authorize&connect=all&account_id=${ACCOUNT_ID}`, { principal: ADMIN, accept: 'application/json' });
    const url = JSON.parse(text).url as string;
    expect(new URL(url).searchParams.get('scope')).toBe(`${GMAIL} ${DRAFTS} ${SEARCH}`);
    expect(requestedScopes('all').split(' ')).toEqual(GOOGLE_PERMISSIONS.map((p) => p.scope));
    expect(await verifyState(CLIENT_SECRET, stateFrom(url), 0)).toMatchObject({ aid: 'new', t: 'all' });
  });

  it('stores both connections with the granted scopes; the page holds no token; the new mailbox is no campaign sender yet', async () => {
    const text = await go(`${SEARCH} ${GMAIL}`);
    expect(text).toContain('{"type":"google-oauth-success","email":"box@example.test","mailbox":"connected","search_console":"connected"}');
    expect(text).not.toMatch(/rt-new|at-new|google-client/);
    expect(writes('gsc_config')).toEqual([{ method: 'PATCH', body: { client_id: 'client-id.apps.example', client_secret: CLIENT_SECRET, refresh_token: 'rt-new', scopes: `${SEARCH} ${GMAIL}`, google_email: 'box@example.test', updated_at: expect.any(String) } }]);
    expect(writes('marketing_sender_accounts')[0].body).toMatchObject({ is_active: false });
  });

  it('a mailbox that is stored and switched off stays switched off', async () => {
    accounts = [{ id: ACCOUNT_ID, email: 'box@example.test', provider: 'google_workspace', is_active: false }];
    await go(`${SEARCH} ${GMAIL}`);
    expect(Object.keys(writes('marketing_sender_accounts')[0].body)).toEqual(['provider_config', 'updated_at']);
  });

  it('the first connection creates the row', async () => {
    gscConfig = null;
    await go();
    expect(writes('gsc_config')[0]).toMatchObject({ method: 'POST', body: { id: 1, service_account: {}, refresh_token: 'rt-new' } });
  });

  it('a permission that was unticked: the rest is stored, the missing one is named and the old Search Console connection stays', async () => {
    expect(await go(GMAIL)).toContain('"mailbox":"connected","search_console":"permission_missing"');
    expect(writes('gsc_config')).toEqual([]);
    calls = [];
    expect(await go(SEARCH)).toContain('"mailbox":"permission_missing","search_console":"connected"');
    expect(writes('marketing_sender_accounts')).toEqual([]);
    calls = [];
    expect(await go('openid')).toContain('"error":"permission_missing"');
    expect(calls.filter((c) => c.method !== 'GET').map((c) => new URL(c.url).pathname)).toEqual(['/rest/v1/oauth_state_uses', '/token']);
  });

  it('an account that cannot open the property, or Google not answering, never replaces the stored connection', async () => {
    for (const [status, body, code] of [[403, {}, 'no_property'], [404, {}, 'no_property'], [200, { permissionLevel: 'siteUnverifiedUser' }, 'no_property'], [503, {}, 'google_unavailable']] as const) {
      siteAnswer = { status, body };
      expect(await go()).toContain(`"search_console":"${code}"`);
    }
    expect(writes('gsc_config')).toEqual([]);
  });

  it('no refresh token in the answer: nothing is stored', async () => {
    delete tokenAnswer.body.refresh_token;
    expect(await go()).toContain('"error":"token_error"');
    expect(writes('gsc_config')).toEqual([]);
    expect(writes('marketing_sender_accounts')).toEqual([]);
  });
});

describe('status (MK-9)', () => {
  const url = '/api/marketing?action=google-auth&step=status';

  it('administrators see permissions and the last report, never a token', async () => {
    accounts = [
      { id: ACCOUNT_ID, email: 'box@example.test', provider: 'google_workspace', is_active: true, provider_config: { refresh_token: 'rt-old', access_token: 'at-old', scopes: 'https://www.googleapis.com/auth/gmail.send' } },
      { id: 'x', email: 'old@example.test', provider: 'google_workspace', is_active: false, provider_config: { refresh_token: 'rt-older' } },
    ];
    gscConfig = { ...gscConfig, scopes: SEARCH, google_email: 'box@example.test' };
    const { response, text } = await run(url, { principal: ADMIN });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(text).not.toMatch(/rt-|at-old|client_secret|refresh_token/);
    const body = JSON.parse(text);
    expect(body).toMatchObject({ ready: true, search_console: { connected: true, account: 'box@example.test', permissions: [{ key: 'search_console', granted: true }] }, last_report: { iso_week: '2026-W52', state: 'ok' } });
    expect(body.mailboxes).toMatchObject([{ email: 'box@example.test', active: true, connected: true, permissions: [{ key: 'gmail_send', granted: true }, { key: 'gmail_read', granted: false }, { key: 'gmail_drafts', granted: false }] }, { connected: true, permissions: null }]);
    // Only named columns leave the database for Search Console.
    expect(calls.find((c) => c.url.includes('gsc_config'))!.url).not.toMatch(/refresh_token|client_/);
  });

  it('nobody else, and a missing client is named as not ready', async () => {
    for (const principal of [{ class: 'STAFF', uid: 'u' }, { class: 'ANON' }] as Principal[]) expect((await run(url, { principal })).response.status).toBe(403);
    expect(calls).toEqual([]);
    expect(JSON.parse((await run(url, { principal: ADMIN, env: env({ GOOGLE_CLIENT_ID: '' }) })).text)).toMatchObject({ ready: false });
  });

  it('a wider scope covers a narrower one', () => {
    expect(permissionsOf('gmail', 'https://mail.google.com/')).toMatchObject([{ granted: true }, { granted: true }, { granted: true }]);
    // Without the drafts (optional, roadmap WP 6.2) the connection works as before.
    const before = 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly';
    expect([allows('gmail', before), allowsOne('gmail_drafts', before), allowsOne('gmail_drafts', `${before} https://www.googleapis.com/auth/gmail.compose`), allowsOne('gmail_drafts', null)]).toEqual([true, false, true, false]);
    // Reading alone is not enough: the sitemap buttons write.
    expect(permissionsOf('search_console', 'https://www.googleapis.com/auth/webmasters.readonly')).toMatchObject([{ granted: false }]);
    expect(permissionsOf('gmail', '')).toBeNull();
  });
});

describe('refresh (MK-5)', () => {
  it('ADMIN: refreshes server-side and answers {success, token_expiry} without any token', async () => {
    const { response, text } = await run(`/api/marketing?action=google-auth&step=refresh&account_id=${ACCOUNT_ID}`, { principal: ADMIN });
    expect(response.status).toBe(200);
    const body = JSON.parse(text);
    expect(Object.keys(body).sort()).toEqual(['success', 'token_expiry']);
    expect(body.success).toBe(true);
    expect(text).not.toContain('at-new');
    expect(text).not.toContain('rt-old');
    const write = calls.find((c) => c.method === 'PATCH')!;
    expect(JSON.parse(write.body).provider_config).toMatchObject({ refresh_token: 'rt-old', access_token: 'at-new', google_email: 'box@example.test' });
  });

  it('a non-admin principal -> 403 (defence in depth behind the site gate)', async () => {
    const { response } = await run(`/api/marketing?action=google-auth&step=refresh&account_id=${ACCOUNT_ID}`, { principal: { class: 'STAFF', uid: 'u' } });
    expect(response.status).toBe(403);
    expect(calls).toEqual([]);
  });

  it('no stored refresh token -> 400 as before', async () => {
    accounts[0].provider_config = {};
    const { response, text } = await run(`/api/marketing?action=google-auth&step=refresh&account_id=${ACCOUNT_ID}`, { principal: ADMIN });
    expect(response.status).toBe(400);
    expect(JSON.parse(text)).toEqual({ error: 'No refresh token available' });
  });
});

describe('page helpers', () => {
  it('escapeHtml and jsonForScript neutralise markup and line separators', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    const ls = String.fromCharCode(0x2028);
    expect(jsonForScript({ v: `</script>${ls}&` })).toBe('{"v":"\\u003c/script\\u003e\\u2028\\u0026"}');
  });

  it('an unknown step -> 400 with the handler\'s message', async () => {
    const { response, text } = await run('/api/marketing?action=google-auth&step=bogus');
    expect(response.status).toBe(400);
    expect(JSON.parse(text)).toEqual({ error: 'Invalid step. Use: authorize, callback, or refresh' });
  });
});
