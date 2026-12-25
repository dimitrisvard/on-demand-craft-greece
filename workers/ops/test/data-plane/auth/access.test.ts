// Quote without an account, end to end over the real data plane and the migrated schema (roadmap WP 2.1): the same
// answer and mail for every address, the link in the mail, the page behind it, the session it starts, who never gets a
// link, and everything as before while the flags are off. The mail provider is a stub. Synthetic data only.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteDriver, type SqliteD1 } from '../../../../shared/test/helpers/sqlite-driver';
import { handleDataPlane } from '../../../src/data-plane/app';
import { ACCESS_PURPOSES, consumeAccessLink, createAccessLink, readAccessLink } from '../../../src/data-plane/auth/access-link';
import type { DataPlaneEnv } from '../../../src/data-plane/env';
import { MAX_REQUESTS_PER_ADDRESS } from '../../../src/data-plane/public-rfq-gate';
import { FakeKV } from '../../helpers/agent-env';
import { opsEnv } from '../../helpers/ops';
import { FakeLimiter, fragmentOf, jwtPayload } from './harness';

const BASE = 'https://www.micronshub.eu';
const T0 = Date.parse('2026-12-24T10:00:00.000Z');
const DAY = 86_400_000;
const NEW = 'new@example.test';
const LEAD = 'lead@example.test';
const ACCOUNT = 'account@example.test';
const uid = (n: number): string => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

interface Mail { to: string[]; subject: string; text: string; html: string }

let sqlite: SqliteD1;
let kv: FakeKV;
let env: DataPlaneEnv;
let pending: Array<Promise<unknown>>;
let mails: Mail[];
let lines: string[];

const flag = (key: string, enabled: boolean, value: Record<string, unknown> = {}): void => {
  kv.setJson(key, { enabled, value });
  sqlite.db.prepare('UPDATE feature_flags SET enabled = ?, value = ? WHERE key = ?').run(enabled ? 1 : 0, JSON.stringify(value), key);
};

function account(n: number, email: string, roles: string[] = ['customer']): string {
  sqlite.db.prepare("INSERT INTO auth_users (id, email, encrypted_password, created_at) VALUES (?, ?, '$2b$10$known', '2026-01-01T00:00:00+00:00')").run(uid(n), email);
  for (const role of roles) sqlite.db.prepare('INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)').run(crypto.randomUUID(), uid(n), role);
  return uid(n);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: T0 });
  sqlite = createSqliteDriver();
  kv = new FakeKV();
  pending = [];
  mails = [];
  lines = [];
  env = {
    ...opsEnv(), DB: sqlite.d1, FLAGS: kv, AUTH_JWT_SECRET: ['access', 'link', 'test', 'value', 'x'.repeat(16)].join('-'),
    AUTH_MAIL_FROM: 'Microns Hub <info@micronshub.eu>', TELEGRAM_BOT_TOKEN: undefined, TELEGRAM_CHAT_ID: undefined,
  } as unknown as DataPlaneEnv;
  vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Mail) : null;
    if (body?.to) mails.push(body);
    return new Response('{"id":"m1"}', { status: 200, headers: { 'content-type': 'application/json' } });
  });
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(' ')));
  flag('quote.no_account', true);
  sqlite.db.prepare("INSERT INTO customers (id, email, company_name, status) VALUES (?, ?, 'Known lead', 'active')").run(uid(901), LEAD);
  account(1, ACCOUNT);
  sqlite.db.prepare("INSERT INTO customers (id, email, company_name, status, user_id) VALUES (?, ?, 'Known account', 'active', ?)").run(uid(902), ACCOUNT, uid(1));
});
afterEach(() => {
  sqlite.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function call(method: string, path: string, body?: string, headers: Record<string, string> = {}): Promise<Response> {
  const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
  const r = await handleDataPlane(new Request(`${BASE}${path}`, { method, headers: { apikey: 'anon', ...headers }, body }), env, ctx);
  while (pending.length) await pending.shift();
  return r;
}
const json = { 'content-type': 'application/json' };
const form = { 'content-type': 'application/x-www-form-urlencoded', origin: 'null', 'sec-fetch-site': 'same-origin' };

const quote = (email: string, more: Record<string, unknown> = {}, headers: Record<string, string> = {}): Promise<Response> =>
  call('POST', '/rest/v1/rpc/create_public_rfq', JSON.stringify({ p_payload: { contact_email: email, language: 'de', parts: [{ quantity: 1, original_values: { files: ['a.step'] } }], ...more } }), { ...json, ...headers });
const customerMails = (): Mail[] => mails.filter((m) => !m.to.includes('info@micronshub.eu'));
const linkIn = (m: Mail | undefined): string => /https:\/\/\S+\/auth\/v1\/access\S*/.exec(m?.text ?? '')?.[0] ?? '';
const secretOf = (link: string): string => link.split('#')[1] ?? '';
const open = (secret: string, headers: Record<string, string> = form): Promise<Response> => call('POST', '/auth/v1/access', new URLSearchParams({ token: secret, lang: 'de' }).toString(), headers);
const rfqOf = async (r: Response): Promise<{ id: string; rfq_number: string }> => ((await r.json()) as Array<{ id: string; rfq_number: string }>)[0];
const portalRfqs = async (location: string): Promise<string[]> => {
  const r = await call('GET', '/rest/v1/rfqs?select=id&order=created_at', undefined, { authorization: `Bearer ${fragmentOf(location).get('access_token')}` });
  return ((await r.json()) as Array<{ id: string }>).map((x) => x.id);
};
const count = (table: string, where = '1'): number => Number(sqlite.rows(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)[0].n);

describe('acceptance', () => {
  it('only an e-mail and a file: one mail, its link opens the portal with that request, a second request lands in the same portal, a link works once', async () => {
    const first = await rfqOf(await quote(NEW));
    expect(customerMails()).toHaveLength(1);
    const link = linkIn(customerMails()[0]);
    expect(link).toMatch(/^https:\/\/www\.micronshub\.eu\/auth\/v1\/access\?lang=de#[A-Za-z0-9_-]{43}$/);

    const opened = await open(secretOf(link));
    expect(opened.status).toBe(303);
    const location = opened.headers.get('location') as string;
    expect(location.split('#')[0]).toBe(`${BASE}/customer/quotes/${first.id}`);
    expect(fragmentOf(location).get('type')).toBe('magiclink');
    expect(jwtPayload(fragmentOf(location).get('access_token') as string)).toMatchObject({ email: NEW, role: 'authenticated' });
    expect(await portalRfqs(location)).toEqual([first.id]);

    const again = await open(secretOf(link));
    expect(again.status).toBe(410);
    expect(again.headers.get('location')).toBeNull();
    expect(await again.text()).toContain('action="/auth/v1/access/request"');

    vi.setSystemTime(T0 + 60_000);
    const second = await rfqOf(await quote(NEW.toUpperCase()));
    const next = (await open(secretOf(linkIn(customerMails()[1])))).headers.get('location') as string;
    expect(jwtPayload(fragmentOf(next).get('access_token') as string).sub).toBe(jwtPayload(fragmentOf(location).get('access_token') as string).sub);
    expect(await portalRfqs(next)).toEqual([first.id, second.id]);
    expect([count('auth_users', `email = '${NEW}'`), count('customers', `email = '${NEW}'`)]).toEqual([1, 1]);
  });

  it('answer, headers and mail are the same for a new address, a known one and one with an account', async () => {
    const seen: string[] = [];
    for (const email of [NEW, LEAD, ACCOUNT]) {
      mails = [];
      const r = await quote(email);
      const text = await r.clone().text();
      const { id, rfq_number } = await rfqOf(r);
      const [mail] = customerMails();
      const mask = (s: string): string => s.replaceAll(id, '<id>').replaceAll(rfq_number, '<number>').replaceAll(secretOf(linkIn(mail)) || '-', '<secret>').replaceAll(email, '<email>');
      expect(linkIn(mail)).not.toBe('');
      seen.push(mask(JSON.stringify([r.status, [...r.headers], text, mail])));
    }
    expect(seen[1]).toBe(seen[0]);
    expect(seen[2]).toBe(seen[0]);
    expect(seen[0]).not.toContain('customer_id');
  });
});

describe('the page behind the link', () => {
  it('a GET changes nothing, sends no referrer and shows nothing of the link', async () => {
    await quote(NEW);
    const before = JSON.stringify(sqlite.rows('SELECT * FROM customer_access_links'));
    for (let i = 0; i < 3; i++) {
      const page = await call('GET', '/auth/v1/access?lang=fr');
      expect(page.status).toBe(200);
      expect(page.headers.get('referrer-policy')).toBe('no-referrer');
      expect(page.headers.get('cache-control')).toBe('no-store');
      expect(page.headers.get('x-robots-tag')).toContain('noindex');
      const csp = page.headers.get('content-security-policy') as string;
      const html = await page.text();
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain(/nonce="([^"]+)">\(function/.exec(html)?.[1]);
      expect(html).toContain('<html lang="fr">');
      expect(html).toContain('<form method="post" action="/auth/v1/access">');
      expect(html).toContain('« Mot de passe oublié ? »');
      expect(html).not.toMatch(/<script[^>]+src=|<link /);
    }
    expect(JSON.stringify(sqlite.rows('SELECT * FROM customer_access_links'))).toBe(before);
    expect(count('auth_sessions')).toBe(0);
    expect(await (await call('GET', '/auth/v1/access?lang=%22%3E%3Cscript%3E')).text()).toContain('<html lang="en">');
  });

  it('refuses a POST another site started, and leaves the link usable', async () => {
    await quote(NEW);
    const secret = secretOf(linkIn(customerMails()[0]));
    const foreign: Array<Record<string, string>> = [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'https://evil.example' }];
    for (const h of foreign) {
      expect((await open(secret, { 'content-type': form['content-type'], ...h })).status).toBe(410);
    }
    expect(count('auth_sessions')).toBe(0);
    expect((await open(secret)).status).toBe(303);
  });

  it('takes no address from the request: the landing page is always ours', async () => {
    await quote(NEW);
    const secret = secretOf(linkIn(customerMails()[0]));
    const r = await call('POST', '/auth/v1/access?redirect_to=https://evil.example/&next=//evil.example', new URLSearchParams({ token: secret, redirect_to: 'https://evil.example/', next: '//evil.example' }).toString(), form);
    expect(new URL(r.headers.get('location') as string).origin).toBe(BASE);
  });

  it('an expired link, a wrong secret and no secret start nothing', async () => {
    await quote(NEW);
    const secret = secretOf(linkIn(customerMails()[0]));
    for (const bad of ['', 'x', 'A'.repeat(43)]) expect((await open(bad)).status).toBe(410);
    vi.setSystemTime(T0 + 7 * DAY);
    expect((await open(secret)).status).toBe(410);
    expect(count('auth_sessions')).toBe(0);
    expect(count('auth_users', `email = '${NEW}'`)).toBe(0);
  });

  it('two openings at once start one session', async () => {
    await quote(NEW);
    const secret = secretOf(linkIn(customerMails()[0]));
    const states = (await Promise.all([open(secret), open(secret)])).map((r) => r.status).sort();
    expect(states).toEqual([303, 410]);
    expect(count('auth_sessions')).toBe(1);
  });
});

describe('what opening a link does to the account', () => {
  it('links the known customers row and attaches requests with this contact address and no customer, no other', async () => {
    const other = account(5, 'other@example.test');
    sqlite.db.prepare("INSERT INTO customers (id, email, company_name, status, user_id) VALUES (?, 'other@example.test', 'Other', 'active', ?)").run(uid(905), other);
    sqlite.db.prepare("INSERT INTO rfqs (id, company_name, contact_email, customer_id) VALUES (?, 'Other', ?, ?)").run(uid(801), ACCOUNT, uid(905));
    sqlite.db.prepare("INSERT INTO rfqs (id, company_name, contact_email) VALUES (?, 'Early', ?)").run(uid(802), ' Account@Example.test ');
    const mine = await rfqOf(await quote(ACCOUNT));
    const location = (await open(secretOf(linkIn(customerMails()[0])))).headers.get('location') as string;
    expect(location.split('#')[0]).toBe(`${BASE}/customer/quotes/${mine.id}`);
    expect((await portalRfqs(location)).sort()).toEqual([uid(802), mine.id].sort());
    expect(count('rfqs', `id = '${uid(801)}' AND customer_id = '${uid(905)}'`)).toBe(1);
  });

  it('the first link of an address somebody registered without proof ends the password and every session; later links do not', async () => {
    sqlite.exec(`INSERT INTO auth_sessions (id, user_id, not_after, amr) VALUES ('${uid(700)}', '${uid(1)}', '2027-06-01T00:00:00+00:00', 'password')`);
    await quote(ACCOUNT);
    await open(secretOf(linkIn(customerMails()[0])));
    const user = (): Record<string, unknown> => sqlite.rows('SELECT encrypted_password FROM auth_users WHERE id = ?', uid(1))[0];
    expect(String(user().encrypted_password)).toMatch(/^![0-9a-f]{64}$/);
    expect(count('auth_sessions', `id = '${uid(700)}' AND revoked_at IS NULL`)).toBe(0);

    // The holder of the mailbox has chosen a password since and is signed in elsewhere: both stay.
    sqlite.exec(`UPDATE auth_users SET encrypted_password = '$2b$10$chosen' WHERE id = '${uid(1)}'`);
    sqlite.exec(`INSERT INTO auth_sessions (id, user_id, not_after, amr) VALUES ('${uid(701)}', '${uid(1)}', '2027-06-01T00:00:00+00:00', 'password')`);
    vi.setSystemTime(T0 + 60_000);
    await quote(ACCOUNT);
    expect((await open(secretOf(linkIn(customerMails()[1])))).status).toBe(303);
    expect(user().encrypted_password).toBe('$2b$10$chosen');
    expect(count('auth_sessions', `id = '${uid(701)}' AND revoked_at IS NULL`)).toBe(1);
  });

  // Asks for a recovery mail, opens its link and, when `password` is given, finishes it with that password.
  const recover = async (password?: string): Promise<void> => {
    await call('POST', '/auth/v1/recover', JSON.stringify({ email: ACCOUNT }), json);
    const link = new URL(/https:\/\/\S+\/auth\/v1\/verify\S+/.exec(mails.at(-1)?.text ?? '')?.[0] as string);
    const session = fragmentOf((await call('GET', link.pathname + link.search)).headers.get('location') as string).get('access_token') as string;
    if (password) expect((await call('PUT', '/auth/v1/user', JSON.stringify({ password }), { ...json, authorization: `Bearer ${session}` })).status).toBe(200);
    mails = [];
  };
  const signIn = async (password: string): Promise<number> => (await call('POST', '/auth/v1/token?grant_type=password', JSON.stringify({ email: ACCOUNT, password }), json)).status;

  it('a password chosen through a recovery mail stays when the first link is opened', async () => {
    await recover('chosen-by-owner-1');
    await quote(ACCOUNT);
    expect((await open(secretOf(linkIn(customerMails()[0])))).status).toBe(303);
    expect(await signIn('chosen-by-owner-1')).toBe(200);
  });

  it('a recovery link that was only opened proves nothing about the stored password: it ends, whatever its holder did since', async () => {
    const signup = await call('POST', '/auth/v1/signup', JSON.stringify({ email: 'taken@example.test', password: 'set-by-stranger-1' }), json);
    expect(signup.status).toBe(200);
    const hash = sqlite.rows("SELECT encrypted_password AS h FROM auth_users WHERE email = 'taken@example.test'")[0].h as string;
    sqlite.db.prepare('UPDATE auth_users SET encrypted_password = ? WHERE id = ?').run(hash, uid(1));
    await recover();
    vi.setSystemTime(T0 + 60_000);
    const stranger = (await (await call('POST', '/auth/v1/token?grant_type=password', JSON.stringify({ email: ACCOUNT, password: 'set-by-stranger-1' }), json)).json()) as { access_token: string };
    expect((await call('PUT', '/auth/v1/user', JSON.stringify({ data: { x: 1 } }), { ...json, authorization: `Bearer ${stranger.access_token}` })).status).toBe(200);
    await quote(ACCOUNT);
    expect((await open(secretOf(linkIn(customerMails()[0])))).status).toBe(303);
    expect(await signIn('set-by-stranger-1')).toBe(400);
  });

  it('the customers row made by a link carries the names of the newest request, or none', async () => {
    const row = (email: string): unknown => sqlite.rows('SELECT first_name, last_name, contact_name, company_name FROM customers WHERE email = ?', email)[0];
    const lone = async (email: string, n: number, first: string | null, last: string | null): Promise<void> => {
      sqlite.db.prepare("INSERT INTO rfqs (id, company_name, contact_email, contact_first_name, contact_last_name) VALUES (?, 'Alone', ?, ?, ?)").run(uid(n), email, first, last);
      await call('POST', '/auth/v1/access/request', JSON.stringify({ email }), json);
      expect((await open(secretOf(linkIn(customerMails().at(-1))))).status).toBe(303);
    };
    await lone('named@example.test', 811, 'Ada', 'Example');
    expect(row('named@example.test')).toEqual({ first_name: 'Ada', last_name: 'Example', contact_name: 'Ada Example', company_name: 'Alone' });
    await lone('unnamed@example.test', 812, '', null);
    expect(row('unnamed@example.test')).toEqual({ first_name: '', last_name: null, contact_name: null, company_name: 'Alone' });
  });

  it("an address whose customers row belongs to another account gets its own row and never sees the other one's", async () => {
    sqlite.exec(`UPDATE customers SET email = '${NEW}' WHERE id = '${uid(902)}'`);
    sqlite.db.prepare("INSERT INTO rfqs (id, company_name, contact_email, customer_id) VALUES (?, 'Known account', ?, ?)").run(uid(803), NEW, uid(902));
    const mine = await rfqOf(await quote(NEW));
    const location = (await open(secretOf(linkIn(customerMails()[0])))).headers.get('location') as string;
    expect(await portalRfqs(location)).toEqual([mine.id]);
    expect(count('customers', `id = '${uid(902)}' AND user_id = '${uid(1)}'`)).toBe(1);
  });
});

describe('accounts that sign in with a password only', () => {
  const cases: Array<[string, (email: string) => void]> = [
    ['staff', (e) => void account(20, e, ['customer', 'sales_rep'])],
    ['admin', (e) => void account(20, e, ['admin'])],
    ['partner role', (e) => void account(20, e, ['customer', 'partner_seller'])],
    ['partner address without an account', (e) => sqlite.exec(`INSERT INTO production_partners (id, company_name, contact_name, email) VALUES ('${uid(30)}', 'P', 'P', '${e.toUpperCase()}')`)],
    ['tenant admin', (e) => sqlite.exec(`INSERT INTO user_tenant_roles (id, user_id, tenant_id, role) VALUES ('${uid(31)}', '${account(20, e)}', '00000000-0000-0000-0000-000000000001', 'tenant_admin')`)],
    ['deleted account', (e) => sqlite.exec(`UPDATE auth_users SET deleted_at = '2026-02-01T00:00:00+00:00' WHERE id = '${account(20, e)}'`)],
  ];
  it.each(cases)('%s: same answer, no link; a link from before does not sign in and creates no account', async (_, make) => {
    const email = 'inside@example.test';
    await quote(email);
    const early = secretOf(linkIn(customerMails()[0]));
    expect(early).not.toBe('');
    make(email);
    mails = [];
    const answer = await quote(email);
    expect(answer.status).toBe(200);
    expect(Object.keys(await rfqOf(answer))).toEqual(['id', 'rfq_number']);
    expect(customerMails()).toHaveLength(1);
    expect(customerMails()[0].text).not.toContain('/auth/v1/access');
    const users = count('auth_users');
    expect((await open(early)).status).toBe(410);
    expect([count('auth_sessions'), count('auth_users')]).toEqual([0, users]);
    mails = [];
    const asked = await call('POST', '/auth/v1/access/request', JSON.stringify({ email }), json);
    expect([asked.status, await asked.text(), mails.length]).toEqual([200, '{}', 0]);
  });
});

describe('asking for a new link', () => {
  const ask = (email: unknown, headers: Record<string, string> = json): Promise<Response> => call('POST', '/auth/v1/access/request', JSON.stringify({ email, language: 'sv' }), headers);

  it('the same answer for every address; a mail only to known ones; at most one a minute and five a day', async () => {
    const answers: string[] = [];
    for (const email of [ACCOUNT, LEAD, 'nobody@example.test', 'not an address', 7]) {
      const r = await ask(email);
      answers.push(JSON.stringify([r.status, [...r.headers], await r.text()]));
    }
    expect(new Set(answers).size).toBe(1);
    expect(mails.map((m) => m.to[0])).toEqual([ACCOUNT, LEAD]);
    expect(mails[0].subject).toBe('Din länk till Microns Hubs kundportal');
    const opened = await open(secretOf(linkIn(mails[1])));
    expect(opened.headers.get('location')?.split('#')[0]).toBe(`${BASE}/customer/projects`);

    mails = [];
    await ask(ACCOUNT);
    expect(mails).toHaveLength(0);
    for (let i = 1; i <= 8; i++) {
      vi.setSystemTime(T0 + i * 61_000);
      await ask(ACCOUNT);
    }
    expect(mails).toHaveLength(4);
  });

  it('the form of the page answers a page; limits by address and by IP answer 429 for every address', async () => {
    const body = new URLSearchParams({ email: ACCOUNT, lang: 'it' }).toString();
    const page = await call('POST', '/auth/v1/access/request', body, form);
    expect([page.status, page.headers.get('content-type'), mails.length]).toEqual([200, 'text/html; charset=utf-8', 1]);
    env = { ...env, AUTH_RATE_LIMIT_EMAIL: new FakeLimiter(1) as unknown as RateLimit };
    for (const email of [LEAD, 'nobody@example.test']) {
      expect((await ask(email)).status).toBe(200);
      expect((await ask(email)).status).toBe(429);
    }
    env = { ...env, AUTH_RATE_LIMIT_IP: new FakeLimiter(0) as unknown as RateLimit };
    expect((await ask('third@example.test')).status).toBe(429);
    expect((await open('A'.repeat(43))).status).toBe(429);
  });
});

describe('what is stored and logged', () => {
  it('only the hash of a secret is stored, and no log line has a secret, a session token or an address', async () => {
    await quote(NEW);
    const secret = secretOf(linkIn(customerMails()[0]));
    const location = (await open(secret)).headers.get('location') as string;
    await open(secret);
    const stored = JSON.stringify(['customer_access_links', 'auth_users', 'auth_sessions', 'rfqs', 'business_events'].map((t) => sqlite.rows(`SELECT * FROM ${t}`)));
    expect(stored).not.toContain(secret);
    const log = lines.join('\n');
    expect(log).toContain('data auth access POST 303');
    for (const x of [secret, NEW, fragmentOf(location).get('access_token') as string, fragmentOf(location).get('refresh_token') as string]) expect(log).not.toContain(x);
  });

  it('a database failure answers 503 and logs no address', async () => {
    env = { ...env, DB: { prepare: () => { throw new Error(`secret ${NEW}`); }, batch: async () => { throw new Error(`secret ${NEW}`); } } as unknown as D1Database };
    expect((await open('A'.repeat(43))).status).toBe(503);
    expect(await createAccessLink({ env, driver: { all: async () => { throw new Error(NEW); }, batch: async () => { throw new Error(NEW); } } }, { email: NEW, purpose: 'portal' })).toBeNull();
    expect(lines.join('\n')).not.toContain(NEW);
  });
});

describe('createAccessLink for other pages', () => {
  it('a link is read without using it up, used once, and only for its purpose and address', async () => {
    const deps = { env, driver: sqlite.driver };
    const link = await createAccessLink(deps, { email: ` ${NEW.toUpperCase()}`, purpose: 'portal', subject: { type: 'rfq', id: uid(1) }, language: 'no' });
    expect(link).toMatchObject({ expires_at: '2026-12-31T10:00:00+00:00' });
    expect(ACCESS_PURPOSES.portal.days).toBe(7);
    const secret = secretOf(link?.url as string);
    expect(await readAccessLink(deps, secret, 'portal')).toMatchObject({ email: NEW, subject_type: 'rfq', subject_id: uid(1), language: 'nb' });
    expect(await consumeAccessLink(deps, secret, 'portal')).toMatchObject({ email: NEW });
    expect(await consumeAccessLink(deps, secret, 'portal')).toBeNull();
    expect(await readAccessLink(deps, secret, 'portal')).toBeNull();
    for (const email of ['', 'x', 'a@b']) expect(await createAccessLink(deps, { email, purpose: 'portal' })).toBeNull();
  });
});

describe('a link asked for on the way to an order (roadmap WP 8.1)', () => {
  const landing = async (order: unknown): Promise<string> => {
    mails = [];
    vi.setSystemTime(Date.now() + DAY + 1000);
    expect((await call('POST', '/auth/v1/access/request', JSON.stringify({ email: LEAD, language: 'de', order }), json)).status).toBe(200);
    return ((await open(secretOf(linkIn(customerMails()[0])))).headers.get('location') as string).split('#')[0];
  };
  it('lands on the order when it belongs to the address and the customer area is on, else on the list', async () => {
    const list = `${BASE}/customer/projects`;
    sqlite.db.prepare("INSERT INTO orders (id, title, customer_id, status) VALUES (?, 'x', ?, 'new'), (?, 'y', ?, 'new')").run(uid(801), uid(901), uid(802), uid(902));
    expect(await landing(uid(801))).toBe(list);
    flag('portal.customer_area', true);
    expect(await landing(uid(801))).toBe(`${BASE}/customer/orders/${uid(801)}`);
    expect(await landing(uid(802))).toBe(list);
    for (const bad of ['https://evil.test', '../dashboard', 5, null]) expect(await landing(bad)).toBe(list);
  });
});

describe('the news box', () => {
  const consents = (): unknown[] => sqlite.rows('SELECT email, purpose, granted, source, text_version, ip_country FROM consents');
  it('a tick is stored with the text version, only while the box is shown', async () => {
    await quote(NEW, { marketing_opt_in: true });
    expect(consents()).toEqual([]);
    flag('quote.no_account', true, { marketing_box: true });
    for (const v of [undefined, false, 'true', 1]) await quote(NEW, { marketing_opt_in: v });
    expect(consents()).toEqual([]);
    await quote(NEW, { marketing_opt_in: true }, { 'cf-ipcountry': 'DE' });
    expect(consents()).toEqual([{ email: NEW, purpose: 'marketing_email', granted: 1, source: 'quote_form', text_version: 'quote_marketing_v1.de', ip_country: 'DE' }]);
  });
});

describe('anonymous requests', () => {
  it('quote.turnstile_enforce: only with the result of the site; signed-in callers are not asked', async () => {
    const session = fragmentOf((await (async () => { await quote(ACCOUNT); return open(secretOf(linkIn(customerMails()[0]))); })()).headers.get('location') as string).get('access_token') as string;
    flag('quote.turnstile_enforce', true);
    const rows = count('rfqs');
    expect((await quote(NEW)).status).toBe(403);
    expect((await quote(NEW, {}, { 'x-microns-turnstile': 'failed' })).status).toBe(403);
    expect((await quote(NEW, {}, { 'x-microns-turnstile': 'unavailable' })).status).toBe(503);
    expect(count('rfqs')).toBe(rows);
    expect((await quote(NEW, {}, { 'x-microns-turnstile': 'ok' })).status).toBe(200);
    expect((await quote(ACCOUNT, {}, { authorization: `Bearer ${session}` })).status).toBe(200);
  });

  // handleRest() decodes the path and drops slashes at its ends, so each of these runs the RPC.
  it.each(['rpc/create_public_rfq/', 'rpc/create%5Fpublic_rfq', '/rpc/create_public_rfq', 'rpc%2Fcreate_public_rfq'])('the spelling /rest/v1/%s is checked, limited and announced alike', async (path) => {
    const send = (headers: Record<string, string> = {}): Promise<Response> =>
      call('POST', `/rest/v1/${path}`, JSON.stringify({ p_payload: { contact_email: NEW, parts: [] } }), { ...json, ...headers });
    flag('quote.turnstile_enforce', true);
    expect((await send()).status).toBe(403);
    expect(count('rfqs')).toBe(0);
    expect((await send({ 'x-microns-turnstile': 'ok' })).status).toBe(200);
    expect(customerMails()).toHaveLength(1);
    for (let i = 1; i < MAX_REQUESTS_PER_ADDRESS; i++) sqlite.db.prepare("INSERT INTO rfqs (id, company_name, contact_email, created_at) VALUES (?, 'x', ?, ?)").run(uid(400 + i), NEW, '2026-12-24T09:00:00+00:00');
    expect((await send({ 'x-microns-turnstile': 'ok' })).status).toBe(429);
  });

  it(`one address: at most ${MAX_REQUESTS_PER_ADDRESS} in 24 hours, whatever its spelling`, async () => {
    for (let i = 0; i < MAX_REQUESTS_PER_ADDRESS; i++) sqlite.db.prepare("INSERT INTO rfqs (id, company_name, contact_email, created_at) VALUES (?, 'x', ?, ?)").run(uid(400 + i), NEW, '2026-12-24T09:00:00+00:00');
    expect((await quote(NEW.toUpperCase())).status).toBe(429);
    expect((await quote(LEAD)).status).toBe(200);
    vi.setSystemTime(T0 + DAY);
    expect((await quote(NEW)).status).toBe(200);
  });
});

describe('with the flags off', () => {
  beforeEach(() => flag('quote.no_account', false));
  it('no link in the mail, no row, the routes answer as an unknown path, and no limit by address', async () => {
    await quote(NEW, { marketing_opt_in: true });
    expect(customerMails()).toHaveLength(1);
    expect(customerMails()[0].text).not.toContain('/auth/');
    expect([count('customer_access_links'), count('consents')]).toEqual([0, 0]);
    const unknown = await call('GET', '/auth/v1/no-such-path');
    const expected = [unknown.status, await unknown.text()];
    for (const [m, p] of [['GET', 'access'], ['POST', 'access'], ['POST', 'access/request']] as const) {
      const r = await call(m, `/auth/v1/${p}`, m === 'POST' ? '{}' : undefined, json);
      expect([r.status, await r.text()]).toEqual(expected);
    }
    env = { ...env, AUTH_RATE_LIMIT_EMAIL: new FakeLimiter(0) as unknown as RateLimit };
    expect((await quote(NEW)).status).toBe(200);
  });
});
