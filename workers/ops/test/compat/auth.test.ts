// Conformance with the real client, Auth group (PHASE7_SPEC.md §5.4, §4.9): auth-js of supabase-js 2.101.1 against
// /auth/v1 of the ops data-plane app in-process: sign-up with hook S1 (a new customer row; the e-mail of an unlinked
// row: nothing linked until the button behind the mailed link is pressed, then the row is linked and the opener sets the password on
// /reset-password; the e-mail of another account's row: nothing), password sign-in with older and current bcrypt
// costs and the same answer for a wrong password and an unknown e-mail, refresh (near expiry, reuse within and after
// the grace), getUser, updateUser (password, same password, data) and what a password change ends, setSession,
// signOut, recovery from the preview host parsed by auth-js (PASSWORD_RECOVERY), used links, refused redirect hosts,
// rate limits, and a database or binding failure answered 503 without signing the user out.

import { createClient, type AuthChangeEvent, type SupabaseClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PUBLIC_ANON_KEY } from '../../../shared/src/data/constants';
import { customerText } from '../../../shared/src/mail/customer-messages.js';
import { handleDataPlane as siteDataPlane } from '../../../site/src/data/route';
import { resetRedirectCache } from '../../src/data-plane/auth/redirects';
import type { SiteDataEnv } from '../../../site/src/data/env';
import { seedRows } from './chain';
import { BASE, createWorld, memoryStorage, type World } from './world';

const PASSWORD = ['compat', 'pass', 'word', '1'].join('-');
const PREVIEW = 'https://preview.microns.test';

let world: World;

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world = await createWorld();
});

afterEach(() => {
  world.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A browser-like client of the in-process app; `events` records auth-js events. */
function browser(o: { detect?: boolean; fetchImpl?: typeof fetch } = {}): { sb: SupabaseClient; events: AuthChangeEvent[] } {
  const sb = createClient(BASE, PUBLIC_ANON_KEY, {
    auth: { persistSession: true, storage: memoryStorage(), autoRefreshToken: false, detectSessionInUrl: o.detect ?? false },
    global: { fetch: o.fetchImpl ?? world.fetch },
  });
  const events: AuthChangeEvent[] = [];
  sb.auth.onAuthStateChange((e) => void events.push(e));
  return { sb, events };
}

async function account(email: string, hash: string): Promise<string> {
  const id = crypto.randomUUID();
  await seedRows(world, { auth_users: [{ id, email, encrypted_password: hash, email_confirmed_at: new Date().toISOString() }], user_roles: [{ user_id: id, role: 'customer' }] });
  return id;
}

/** Runs `p` while the client's retry back-off timers run on a fake clock (auth-js retries a 5xx refresh). */
async function withFastRetries<T>(p: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  try {
    let settled = false;
    const pending = p().finally(() => { settled = true; });
    for (let i = 0; i < 40 && !settled; i++) await vi.advanceTimersByTimeAsync(10_000);
    return await pending;
  } finally {
    vi.useRealTimers();
  }
}

/** The verify link of the last mail (token and type), and the mail's link origin. */
function lastLink(): URL {
  const mail = world.mails[world.mails.length - 1];
  const m = /https?:\/\/[^\s"'<>]+\/auth\/v1\/verify\?[^\s"'<>]+/.exec(mail.html + ' ' + mail.text);
  if (!m) throw new Error('no verify link in the mail');
  return new URL(m[0].replace(/&amp;/g, '&'));
}

/** Opens the link as a browser does (a page that changes nothing) and presses its button. */
async function press(link: URL): Promise<Response> {
  const page = await world.fetch(`${BASE}${link.pathname}${link.search}`, { redirect: 'manual' });
  if (page.status !== 200) return page;
  const html = await page.text();
  const action = /<form method="post" action="([^"]+)">/.exec(html)![1];
  const fields = [...html.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)">/g)].map((m) => [m[1], m[2]]);
  const headers = { 'content-type': 'application/x-www-form-urlencoded', origin: 'null', 'sec-fetch-site': 'same-origin' };
  return world.fetch(`${BASE}${action}`, { method: 'POST', headers, body: new URLSearchParams(fields).toString(), redirect: 'manual' });
}

async function verify(link: URL): Promise<URL> {
  const res = await press(link);
  expect(res.status).toBe(303);
  return new URL(res.headers.get('location')!);
}

/** The link starts nothing any more: a page that says so, and no redirect. */
async function expectUsed(link: URL): Promise<void> {
  const res = await press(link);
  expect([res.status, res.headers.get('location')]).toEqual([410, null]);
  expect(await res.text()).toContain(customerText('en', 'verify_page', 'used'));
}

function fragment(location: URL): URLSearchParams {
  return new URLSearchParams(location.hash.slice(1));
}

async function restWith(token: string): Promise<number> {
  return (await world.fetch(`${BASE}/rest/v1/customers?select=id`, { headers: { apikey: PUBLIC_ANON_KEY, authorization: `Bearer ${token}` } })).status;
}

describe('sign-up and hook S1', () => {
  it('a new address: a session, the customer role and a customer row of the account', async () => {
    const { sb } = browser();
    const email = 'new.signup@example.test';
    const { data, error } = await sb.auth.signUp({ email, password: PASSWORD, options: { data: { first_name: 'Nia', last_name: 'New', company_name: 'New Co' } } });
    expect(error).toBeNull();
    expect(data.session?.user).toMatchObject({ email, user_metadata: { first_name: 'Nia', last_name: 'New', company_name: 'New Co' } });
    const uid = data.user!.id;
    expect((await world.rows('user_roles')).filter((r) => r.user_id === uid).map((r) => r.role)).toEqual(['customer']);
    expect((await world.rows('customers')).find((r) => r.user_id === uid)).toMatchObject({ email, first_name: 'Nia', company_name: 'New Co' });
  });

  it('the same address again: user_already_exists; a short password: weak_password with reasons', async () => {
    const { sb } = browser();
    const dup = await sb.auth.signUp({ email: world.accounts.customer.email, password: PASSWORD });
    expect([dup.error?.status, (dup.error as { code?: string })?.code]).toEqual([422, 'user_already_exists']);
    const weak = await sb.auth.signUp({ email: 'weak@example.test', password: '12345' });
    expect([weak.error?.status, (weak.error as { code?: string })?.code, (weak.error as { reasons?: string[] })?.reasons]).toEqual([422, 'weak_password', ['length']]);
  });

  it('the address of an unlinked row: nothing linked at sign-up; one link mail; its button links the row and leads to /reset-password', async () => {
    const rowId = crypto.randomUUID();
    await seedRows(world, { customers: [{ id: rowId, email: 'earlier.buyer@example.test', company_name: 'Earlier', user_id: null }] });
    const { sb } = browser();
    const { data, error } = await sb.auth.signUp({ email: 'earlier.buyer@example.test', password: PASSWORD });
    expect(error).toBeNull();
    const uid = data.user!.id;
    const session = data.session!;
    expect((await world.rows('customers')).find((r) => r.id === rowId)?.user_id).toBeNull();
    await world.settle();
    expect(world.mails).toHaveLength(1);
    const link = lastLink();
    expect(link.searchParams.get('type')).toBe('link');

    const location = await verify(link);
    expect(`${location.origin}${location.pathname}`).toBe(`${BASE}/reset-password`);
    const f = fragment(location);
    expect(f.get('type')).toBe('recovery');
    expect((await world.rows('customers')).find((r) => r.id === rowId)?.user_id).toBe(uid);
    // The registrant's earlier session and refresh token end; the registration password no longer signs in.
    const user = await world.fetch(`${BASE}/auth/v1/user`, { headers: { apikey: PUBLIC_ANON_KEY, authorization: `Bearer ${session.access_token}` } });
    expect([user.status, ((await user.json()) as { code: string }).code]).toEqual([403, 'session_not_found']);
    const refresh = await browser().sb.auth.refreshSession({ refresh_token: session.refresh_token });
    expect((refresh.error as { code?: string })?.code).toBe('refresh_token_not_found');
    const signIn = await browser().sb.auth.signInWithPassword({ email: 'earlier.buyer@example.test', password: PASSWORD });
    expect([signIn.error?.status, (signIn.error as { code?: string })?.code]).toEqual([400, 'invalid_credentials']);
    // The fragment session sets a password (the same one may be chosen again).
    const opened = browser().sb;
    expect((await opened.auth.setSession({ access_token: f.get('access_token')!, refresh_token: f.get('refresh_token')! })).error).toBeNull();
    expect((await opened.auth.updateUser({ password: PASSWORD })).error).toBeNull();
    expect((await browser().sb.auth.signInWithPassword({ email: 'earlier.buyer@example.test', password: PASSWORD })).error).toBeNull();
    await expectUsed(link);
  });

  it("the address of another account's row: no row is created and nothing is linked", async () => {
    await seedRows(world, { customers: [{ email: 'taken.row@example.test', company_name: 'Taken', user_id: world.accounts.partner.uid }] });
    const before = await world.rows('customers');
    const { error } = await browser().sb.auth.signUp({ email: 'taken.row@example.test', password: PASSWORD });
    expect(error).toBeNull();
    expect(await world.rows('customers')).toEqual(before);
    await world.settle();
    expect(world.mails).toEqual([]);
  });
});

describe('password sign-in', () => {
  it('an older cost and a cost-10 $2a$ hash both sign in; the older one is rehashed to cost 10', async () => {
    const low = (await bcrypt.hash(PASSWORD, 6)).replace(/^\$2b\$/, '$2a$');
    const ten = (await bcrypt.hash(PASSWORD, 10)).replace(/^\$2b\$/, '$2a$');
    const lowId = await account('low.cost@example.test', low);
    await account('ten.cost@example.test', ten);
    for (const email of ['low.cost@example.test', 'ten.cost@example.test']) {
      const { data, error } = await browser().sb.auth.signInWithPassword({ email, password: PASSWORD });
      expect(error, email).toBeNull();
      expect(data.session?.user.email).toBe(email);
    }
    const stored = world.sqlite.rows('SELECT encrypted_password FROM auth_users WHERE id = ?', lowId)[0].encrypted_password as string;
    expect(stored.startsWith('$2b$10$')).toBe(true);
  });

  it('a wrong password and an unknown address give the same answer, each after one bcrypt compare', async () => {
    await account('known@example.test', await bcrypt.hash(PASSWORD, 4));
    const compare = vi.spyOn(bcrypt, 'compare');
    const wrong = await browser().sb.auth.signInWithPassword({ email: 'known@example.test', password: 'wrong-password' });
    const wrongCalls = compare.mock.calls.length;
    const unknown = await browser().sb.auth.signInWithPassword({ email: 'nobody@example.test', password: 'wrong-password' });
    const unknownCalls = compare.mock.calls.length - wrongCalls;
    expect([wrong.error?.status, (wrong.error as { code?: string })?.code, wrong.error?.message]).toEqual([400, 'invalid_credentials', 'Invalid login credentials']);
    expect([unknown.error?.status, (unknown.error as { code?: string })?.code, unknown.error?.message]).toEqual([400, 'invalid_credentials', 'Invalid login credentials']);
    expect([wrongCalls, unknownCalls]).toEqual([1, 1]);
  });

  it('over the rate limit: 429 with "rate limit" in the message', async () => {
    world.limits.AUTH_RATE_LIMIT_IP = 0;
    const { error } = await browser().sb.auth.signInWithPassword({ email: 'known@example.test', password: PASSWORD });
    expect(error?.status).toBe(429);
    expect(error?.message.toLowerCase()).toContain('rate limit');
  });
});

describe('sessions: refresh, getUser, updateUser, setSession, signOut', () => {
  async function signedIn(): Promise<{ sb: SupabaseClient; events: AuthChangeEvent[]; email: string }> {
    const email = `session.${crypto.randomUUID().slice(0, 6)}@example.test`;
    await account(email, await bcrypt.hash(PASSWORD, 4));
    const b = browser();
    expect((await b.sb.auth.signInWithPassword({ email, password: PASSWORD })).error).toBeNull();
    return { ...b, email };
  }

  it('near its expiry, getSession refreshes the session (fake clock)', async () => {
    const { sb } = await signedIn();
    const first = (await sb.auth.getSession()).data.session!;
    vi.useFakeTimers({ toFake: ['Date'], now: (first.expires_at! - 20) * 1000 });
    const next = (await sb.auth.getSession()).data.session!;
    expect(next.access_token).not.toBe(first.access_token);
    expect(next.refresh_token).not.toBe(first.refresh_token);
  });

  it('a refresh token used again within 10 s returns the same child; after 10 s the whole session is revoked', async () => {
    const { sb } = await signedIn();
    const rt = (await sb.auth.getSession()).data.session!.refresh_token;
    const grant = (): Promise<Response> => world.fetch(`${BASE}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: PUBLIC_ANON_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: rt }) });
    const a = (await (await grant()).json()) as { refresh_token: string; access_token: string };
    const b = (await (await grant()).json()) as { refresh_token: string };
    expect(b.refresh_token).toBe(a.refresh_token);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11_000 });
    const late = await grant();
    expect([late.status, ((await late.json()) as { code: string }).code]).toEqual([400, 'refresh_token_already_used']);
    expect(await restWith(a.access_token)).toBe(401);
  });

  it('getUser; updateUser({data}); updateUser({password}) and same_password; a password change ends the other sessions and older links', async () => {
    const one = await signedIn();
    const two = browser();
    expect((await two.sb.auth.signInWithPassword({ email: one.email, password: PASSWORD })).error).toBeNull();
    const twoSession = (await two.sb.auth.getSession()).data.session!;
    expect((await one.sb.auth.resetPasswordForEmail(one.email, { redirectTo: `${BASE}/reset-password` })).error).toBeNull();
    await world.settle();
    const olderLink = lastLink();

    const user = await one.sb.auth.getUser();
    expect(user.data.user?.email).toBe(one.email);
    const data = await one.sb.auth.updateUser({ data: { phone_note: 'compat' } });
    expect(data.data.user?.user_metadata).toMatchObject({ phone_note: 'compat' });
    const same = await one.sb.auth.updateUser({ password: PASSWORD });
    expect([same.error?.status, (same.error as { code?: string })?.code]).toEqual([422, 'same_password']);
    expect((await one.sb.auth.updateUser({ password: `${PASSWORD}-new` })).error).toBeNull();
    // The other session: refresh refused, its access token refused on REST at once (same isolate), the older link used up.
    const refresh = await browser().sb.auth.refreshSession({ refresh_token: twoSession.refresh_token });
    expect((refresh.error as { code?: string })?.code).toBe('refresh_token_not_found');
    expect(await restWith(twoSession.access_token)).toBe(401);
    await expectUsed(olderLink);
    // The calling session stays valid.
    expect(await restWith((await one.sb.auth.getSession()).data.session!.access_token)).toBe(200);
  });

  it('setSession with a valid and with an expired access token (the client refreshes it)', async () => {
    const { sb } = await signedIn();
    const s = (await sb.auth.getSession()).data.session!;
    const fresh = browser().sb;
    expect((await fresh.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token })).data.session?.access_token).toBe(s.access_token);
    vi.useFakeTimers({ toFake: ['Date'], now: (s.expires_at! + 60) * 1000 });
    const later = browser().sb;
    const { data, error } = await later.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
    expect(error).toBeNull();
    expect(data.session?.access_token).not.toBe(s.access_token);
  });

  it('signOut() (global): the old access token is refused on REST at once', async () => {
    const { sb, events } = await signedIn();
    const token = (await sb.auth.getSession()).data.session!.access_token;
    expect(await restWith(token)).toBe(200);
    expect((await sb.auth.signOut()).error).toBeNull();
    expect(events).toContain('SIGNED_OUT');
    expect(await restWith(token)).toBe(401);
  });

  it('a database failure on /token: 503, and the client keeps its session (no SIGNED_OUT)', async () => {
    const { sb, events } = await signedIn();
    const before = (await sb.auth.getSession()).data.session!;
    world.failDb(1_000);
    const { error } = await withFastRetries(() => sb.auth.refreshSession());
    world.failDb(0);
    expect(error?.status).toBe(503);
    expect(events).not.toContain('SIGNED_OUT');
    expect((await sb.auth.getSession()).data.session?.refresh_token).toBe(before.refresh_token);
  });

  it('the site route with a throwing OPS binding on the refresh grant: 503 unexpected_failure, the session kept', async () => {
    const { sb, events, email } = await signedIn();
    void email;
    const before = (await sb.auth.getSession()).data.session!;
    const siteEnv = { OPS: { fetch: async () => { throw new Error('binding down'); } } } as unknown as SiteDataEnv;
    const viaSite = (async (input: RequestInfo | URL, init?: RequestInit) => siteDataPlane(new Request(input as RequestInfo, init), siteEnv, {} as ExecutionContext)) as typeof fetch;
    const site = browser({ fetchImpl: viaSite });
    await site.sb.auth.setSession({ access_token: before.access_token, refresh_token: before.refresh_token }).catch(() => undefined);
    const res = await viaSite(`${BASE}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: PUBLIC_ANON_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: before.refresh_token }) });
    expect([res.status, await res.json()]).toEqual([503, { code: 'unexpected_failure', error_code: 'unexpected_failure', msg: 'Temporary failure, please retry', message: 'Temporary failure, please retry' }]);
    const refreshed = await withFastRetries(() => site.sb.auth.refreshSession({ refresh_token: before.refresh_token }));
    expect(refreshed.error?.status).toBe(503);
    expect(site.events).not.toContain('SIGNED_OUT');
    expect(events).not.toContain('SIGNED_OUT');
  });
});

describe('recovery', () => {
  it('from the preview host: the link is on the preview origin; verify answers a fragment auth-js turns into PASSWORD_RECOVERY', async () => {
    const { sb } = browser();
    expect((await sb.auth.resetPasswordForEmail(world.accounts.customer.email, { redirectTo: `${PREVIEW}/reset-password` })).error).toBeNull();
    await world.settle();
    const link = lastLink();
    expect(link.origin).toBe(PREVIEW);
    const location = await verify(link);
    expect(`${location.origin}${location.pathname}`).toBe(`${PREVIEW}/reset-password`);
    expect(fragment(location).get('type')).toBe('recovery');

    // auth-js in a page opened at that URL (detectSessionInUrl): PASSWORD_RECOVERY, then the session is usable.
    vi.stubGlobal('window', { location: { href: location.href, hash: location.hash, search: '', origin: location.origin, pathname: location.pathname }, history: { replaceState: () => undefined }, addEventListener: () => undefined, removeEventListener: () => undefined });
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => undefined, removeEventListener: () => undefined });
    try {
      const page = browser({ detect: true });
      const { data } = await page.sb.auth.getSession();
      await new Promise((r) => setTimeout(r, 20)); // auth-js emits the event on the next tick
      expect(page.events).toContain('PASSWORD_RECOVERY');
      expect(data.session?.user.id).toBe(world.accounts.customer.uid);
      expect((await page.sb.auth.updateUser({ password: `${PASSWORD}-reset` })).error).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
    await expectUsed(link);
  });

  it('redirect_to on files.micronshub.eu or an inactive tenant: the link and its redirect use the site origin; an active tenant keeps its own', async () => {
    resetRedirectCache();
    await seedRows(world, { tenants: [{ slug: 'dormant', name: 'Dormant', is_active: false }, { slug: 'lively', name: 'Lively', is_active: true }] });
    const LIVELY = 'https://lively.micronshub.eu';
    const cases: Array<[redirect: string, linkOrigin: string, landing: string]> = [
      ['https://files.micronshub.eu/x', BASE, `${BASE}/#`],
      ['https://dormant.micronshub.eu/reset-password', BASE, `${BASE}/#`],
      // positive control: the fallback above comes from the inactive flag, not from a missing tenant row
      [`${LIVELY}/reset-password`, LIVELY, `${LIVELY}/reset-password#`],
    ];
    for (const [redirect, linkOrigin, landing] of cases) {
      const tenants = await world.rows('tenants');
      expect(tenants.find((t) => t.slug === 'dormant'), redirect).toMatchObject({ is_active: false });
      expect(tenants.find((t) => t.slug === 'lively'), redirect).toMatchObject({ is_active: true });
      // One token per user per 60 s: each round asks for the link of a new user.
      const email = `staff.${crypto.randomUUID().slice(0, 8)}@example.test`;
      await account(email, 'x');
      world.mails.length = 0;
      expect((await browser().sb.auth.resetPasswordForEmail(email, { redirectTo: redirect })).error).toBeNull();
      await world.settle();
      const link = lastLink();
      expect(link.origin, redirect).toBe(linkOrigin);
      const location = await verify(link);
      expect(location.href.startsWith(landing), `${redirect} -> ${location.origin}${location.pathname}`).toBe(true);
      expect(fragment(location).get('type'), redirect).toBe('recovery');
    }
  });
});
