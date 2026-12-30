// The page behind the links for a new password and for confirming an address (GET /auth/v1/verify, link.ts and
// verify-page.ts; DV7-32): a mail filter that opens a link uses nothing up, the button works exactly once, and the page
// says what is really the matter with a link: cut off, used, too old. Every link is taken from a mail. Synthetic data only.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUSTOMER_LANGUAGES, customerText } from '../../../../shared/src/mail/customer-messages.js';
import { FakeKV } from '../../helpers/agent-env';
import { bearer, FakeLimiter, FORM_HEADERS, fragmentOf, harness, jwtPayload, pressLink, seedUser, type Harness } from './harness';

const BASE = 'https://www.micronshub.eu';
const ADDRESS = 'holder@example.test';
const HOUR = 3600 * 1000;

type Kind = 'recovery' | 'link';
const KINDS: readonly Kind[] = ['recovery', 'link'];
/** How long a link of each kind lives. */
const LIFE: Record<Kind, number> = { recovery: HOUR, link: 24 * HOUR };

interface Page { status: number; headers: Headers; html: string; words: string }

let lines: string[];
beforeEach(() => {
  lines = [];
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(' ')));
});
afterEach(() => void vi.restoreAllMocks());

/** Mails a link of this kind, in German, and returns its address without the host. */
async function mailed(h: Harness, kind: Kind): Promise<string> {
  if (kind === 'recovery') {
    await seedUser(h, { email: ADDRESS, password: 'first-pass' });
    await h.call('POST', `recover?redirect_to=${encodeURIComponent(`${BASE}/reset-password?lang=de`)}`, { body: { email: ADDRESS } });
  } else {
    h.driver.exec("INSERT INTO customers (id, email, company_name, status, user_id) VALUES (?, ?, 'Earlier Ltd', 'lead', NULL)", crypto.randomUUID(), ADDRESS);
    await h.call('POST', 'signup', { body: { email: ADDRESS, password: 'first-pass', data: { language: 'de' } } });
  }
  await h.ctx.settle();
  const link = /https:\/\/www\.micronshub\.eu(\/auth\/v1\/verify\S+)/.exec(h.mailer.sent.at(-1)!.text)?.[1];
  expect(link).toMatch(new RegExp(`^/auth/v1/verify\\?token=[A-Za-z0-9_-]{43}&type=${kind}&lang=de$`));
  return link!;
}

const secretOf = (link: string): string => new URL(link, BASE).searchParams.get('token')!;

async function read(response: Response): Promise<Page> {
  const html = await response.text();
  const words = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  return { status: response.status, headers: response.headers, html, words };
}
const get = async (h: Harness, link: string, o: { method?: string; headers?: Record<string, string> } = {}): Promise<Page> =>
  read(await h.call(o.method ?? 'GET', link.slice('/auth/v1/'.length), { headers: o.headers }));

/** Presses the button of a page as a browser does: sends the fields of its form. */
async function press(h: Harness, page: Page): Promise<Response> {
  const form = /<form method="post" action="\/auth\/v1\/(verify)">([\s\S]*?)<\/form>/.exec(page.html);
  if (!form) throw new Error('no button on the page');
  const fields = [...form[2].matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)">/g)].map((m) => [m[1], m[2]]);
  return h.call('POST', form[1], { headers: { ...FORM_HEADERS }, body: new URLSearchParams(fields).toString() });
}
const hasButton = (page: Page): boolean => page.html.includes('action="/auth/v1/verify"');

const TABLES = ['auth_users', 'auth_sessions', 'auth_refresh_tokens', 'auth_one_time_tokens', 'customers', 'user_roles'];
const everything = (h: Harness): string => JSON.stringify(TABLES.map((t) => h.driver.rows(`SELECT * FROM ${t}`)));
const text = (key: 'title' | 'recovery_open' | 'link_open' | 'used' | 'recovery_expired' | 'link_expired' | 'again' | 'sign_in', lang = 'de'): string => customerText(lang, 'verify_page', key);
const missingText = (lang = 'de'): string => customerText(lang, 'access_page', 'missing');
const buttonText = (kind: Kind, lang = 'de'): string => (kind === 'recovery' ? customerText(lang, 'password_reset', 'button') : customerText(lang, 'account_link', 'button'));

describe.each(KINDS)('a %s link', (kind) => {
  it('opened by a mail filter and twice by the customer, it still lets the customer finish; the button works exactly once', async () => {
    const h = harness();
    const link = await mailed(h, kind);
    const before = everything(h);

    // The filter: HEAD, then GET without the headers of a browser. The customer: opens it, closes it, opens it again.
    const head = await get(h, link, { method: 'HEAD' });
    expect([head.status, head.html]).toEqual([200, '']);
    for (let i = 0; i < 2; i++) expect(hasButton(await get(h, link, { headers: { 'user-agent': 'LinkCheck/1.0' } }))).toBe(true);
    await get(h, link);
    const page = await get(h, link);
    expect(page.status).toBe(200);
    expect(page.words).toContain(text(`${kind}_open`));
    expect(page.words).toContain(buttonText(kind));
    expect(everything(h)).toBe(before);

    const opened = await press(h, page);
    expect(opened.status).toBe(303);
    const location = opened.headers.get('location')!;
    expect(location.startsWith(`${BASE}/reset-password${kind === 'recovery' ? '?lang=de' : ''}#access_token=`)).toBe(true);
    const access = fragmentOf(location).get('access_token')!;
    expect(fragmentOf(location).get('type')).toBe('recovery');
    expect(jwtPayload(access)).toMatchObject({ email: ADDRESS, amr: [{ method: kind === 'recovery' ? 'recovery' : 'otp' }] });
    // The customer finishes: a new password, and signs in with it.
    expect((await h.call('PUT', 'user', { headers: bearer(access), body: { password: 'second-pass' } })).status).toBe(200);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: ADDRESS, password: 'second-pass' } })).status).toBe(200);
    if (kind === 'link') expect(h.driver.rows('SELECT user_id FROM customers')).toEqual([{ user_id: jwtPayload(access).sub }]);

    // Exactly once: the same page pressed again, and the link opened again.
    const after = everything(h);
    const again = await press(h, page);
    expect(again.headers.get('location')).toBeNull();
    for (const ended of [await read(again), await get(h, link)]) {
      expect(ended.status).toBe(410);
      expect(ended.words).toContain(text('used'));
      expect(ended.html).toContain('<a href="/login">');
      expect(hasButton(ended)).toBe(false);
      expect(ended.html).not.toContain(secretOf(link));
    }
    expect(everything(h)).toBe(after);
  });

  it('cut off by a mail program: says so, not "used" or "expired", and offers a new one', async () => {
    const h = harness();
    const link = await mailed(h, kind);
    const secret = secretOf(link);
    const before = everything(h);
    for (const cut of [link.replace(secret, secret.slice(0, 30)), link.replace(secret, ''), link.replace(`token=${secret}&`, '')]) {
      const page = await get(h, cut);
      expect(page.status, cut).toBe(200);
      expect(page.words).toContain(missingText());
      for (const other of [text('used'), text('recovery_expired'), text('link_expired')]) expect(page.words).not.toContain(other);
      expect(page.html).toContain('<a href="/reset-password#error=access_denied">');
      expect(hasButton(page)).toBe(false);
    }
    // Cut within the secret, nothing else is left: the language of the browser.
    const bare = link.slice(0, link.indexOf(secret) + 20);
    expect((await get(h, bare, { headers: { 'accept-language': 'fr-CH, fr;q=0.9, en;q=0.8' } })).words).toContain(missingText('fr'));
    expect((await get(h, bare)).words).toContain(missingText('en'));
    expect(everything(h)).toBe(before);
    // The link itself still works.
    expect((await press(h, await get(h, link))).status).toBe(303);
  });

  it('cut behind the secret, with "&amp;" or with something behind it, it still works', async () => {
    for (const as of [(l: string) => l.slice(0, l.indexOf('&')), (l: string) => l.replace(/type=.*/, 'type='), (l: string) => l.replace(/type=.*/, 'type=re'),
      (l: string) => l.replaceAll('&', '&amp;'), (l: string) => `${l}.`, (l: string) => `${l}&utm_source=x`, (l: string) => l.replace(/&lang=de$/, '')]) {
      const h = harness();
      const link = as(await mailed(h, kind));
      const page = await get(h, link, { headers: { 'accept-language': 'de' } });
      expect([page.status, page.words.includes(buttonText(kind)), page.html.includes('<html lang="de">')], link).toEqual([200, true, true]);
      expect((await press(h, page)).headers.get('location'), link).toContain('#access_token=');
    }
  });

  it('too old: says so and for how long a link works; the button of a page left open starts nothing', async () => {
    const h = harness();
    const link = await mailed(h, kind);
    h.clock.ms += LIFE[kind] - 1000;
    const page = await get(h, link);
    expect(hasButton(page)).toBe(true);
    h.clock.ms += 1000;
    const before = everything(h);
    for (const ended of [await get(h, link), await read(await press(h, page))]) {
      expect(ended.status).toBe(410);
      expect(ended.words).toContain(text(`${kind}_expired`));
      expect(ended.words).not.toContain(text('used'));
      expect(ended.html).toContain('<a href="/reset-password#error=access_denied&amp;error_code=otp_expired&amp;');
      expect(hasButton(ended)).toBe(false);
    }
    expect(everything(h)).toBe(before);
  });

  it('a link of a mail sent before 30 December 2026 (no language) opens the same page and works', async () => {
    const h = harness();
    const old = (await mailed(h, kind)).replace('&lang=de', '');
    const page = await get(h, old);
    expect([page.status, hasButton(page)]).toEqual([200, true]);
    expect((await press(h, page)).headers.get('location')).toContain('#access_token=');
  });

  it('a link that names the other kind, or a secret that is not ours, is no longer valid and changes nothing', async () => {
    const h = harness();
    const link = await mailed(h, kind);
    const other: Kind = kind === 'recovery' ? 'link' : 'recovery';
    const before = everything(h);
    for (const [bad, says] of [[link.replace(`type=${kind}`, `type=${other}`), other], [link.replace(secretOf(link), 'A'.repeat(43)), kind]] as const) {
      const page = await get(h, bad);
      expect([page.status, page.words.includes(text(`${says}_expired`)), hasButton(page)]).toEqual([410, true, false]);
      expect((await pressLink(h, `${BASE}${bad}`)).status).toBe(410);
    }
    expect(everything(h)).toBe(before);
  });

  it('refuses the button when another site pressed it, and leaves the link usable', async () => {
    const h = harness();
    const link = await mailed(h, kind);
    const before = everything(h);
    for (const headers of [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'https://evil.example' }] as Array<Record<string, string>>) {
      const answer = await pressLink(h, `${BASE}${link}`, { headers });
      expect([answer.status, answer.headers.get('location')], JSON.stringify(headers)).toEqual([410, null]);
    }
    expect(everything(h)).toBe(before);
    expect((await pressLink(h, `${BASE}${link}`)).status).toBe(303);
  });

  it('an account deleted after the mail: the button starts nothing', async () => {
    const h = harness();
    const link = await mailed(h, kind);
    h.driver.exec("UPDATE auth_users SET deleted_at = '2026-12-06T10:00:00+00:00'");
    const sessions = h.driver.rows('SELECT * FROM auth_sessions').length;
    const ended = await read(await press(h, await get(h, link)));
    expect([ended.status, ended.words.includes(text(`${kind}_expired`))]).toEqual([410, true]);
    expect(h.driver.rows('SELECT * FROM auth_sessions')).toHaveLength(sessions);
  });

  it('the database is away: the page still shows the button, the button answers 503 and uses nothing up, and no secret is logged', async () => {
    const h = harness();
    const link = await mailed(h, kind);
    h.driver.failAll = true;
    const page = await get(h, link);
    expect([page.status, hasButton(page)]).toEqual([200, true]);
    expect((await get(h, link.slice(0, link.indexOf('&')))).status).toBe(503);
    expect((await press(h, page)).status).toBe(503);
    h.driver.failAll = false;
    expect(lines.join('\n')).toContain('auth link state failed');
    expect(lines.join('\n')).not.toContain(secretOf(link));
    expect((await press(h, page)).status).toBe(303);
  });

  it('sends no referrer, is not stored or indexed, loads no outside file, and works without JavaScript', async () => {
    const h = harness();
    const page = await get(h, await mailed(h, kind));
    expect(page.headers.get('referrer-policy')).toBe('no-referrer');
    expect(page.headers.get('cache-control')).toBe('no-store');
    expect(page.headers.get('x-robots-tag')).toContain('noindex');
    expect(page.headers.get('x-frame-options')).toBe('DENY');
    const policy = page.headers.get('content-security-policy')!;
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain(`form-action 'self' ${BASE};`);
    expect(policy).toContain(/nonce="([^"]+)">\(function/.exec(page.html)?.[1]);
    expect(page.html).not.toMatch(/<script[^>]+src=|<link /);
    expect(page.html.replace(/<script[\s\S]*?<\/script>/g, '')).toContain(`<button>${buttonText(kind)}</button></form>`);
  });
});

describe('what the page says', () => {
  it('a password changed after the mail ends the link, and the page names that reason too', async () => {
    const h = harness();
    const link = await mailed(h, 'recovery');
    const session = await (await h.call('POST', 'token?grant_type=password', { body: { email: ADDRESS, password: 'first-pass' } })).json() as { access_token: string };
    expect((await h.call('PUT', 'user', { headers: bearer(session.access_token), body: { password: 'second-pass' } })).status).toBe(200);
    const page = await get(h, link);
    expect(page.status).toBe(410);
    expect(page.words).toContain('das Passwort des Kontos wurde inzwischen geändert');
  });

  it('a confirmation that can no longer be used: the form for a portal link, while that sign-in is on, brings the earlier requests', async () => {
    const kv = new FakeKV();
    kv.setJson('quote.no_account', { enabled: true, value: {} });
    const h = harness({ env: { FLAGS: kv as unknown as KVNamespace } });
    const link = await mailed(h, 'link');
    h.clock.ms += LIFE.link;
    for (const ended of [await get(h, link), await get(h, link.replace(/token=[^&]+/, 'token=x'))]) {
      expect(ended.html).toContain('action="/auth/v1/access/request"');
      expect(ended.html).not.toContain('/reset-password');
    }
    const asked = await h.call('POST', 'access/request', { headers: { ...FORM_HEADERS }, body: new URLSearchParams({ email: ADDRESS, lang: 'de' }).toString() });
    expect(asked.status).toBe(200);
    await h.ctx.settle();
    const portal = /\/auth\/v1\/(access)\?(\S+)/.exec(h.mailer.sent.at(-1)!.text)!;
    expect((await h.call('POST', portal[1], { headers: { ...FORM_HEADERS }, body: portal[2] })).status).toBe(303);
    expect(h.driver.rows('SELECT count(*) AS n FROM customers WHERE user_id IS NOT NULL')).toEqual([{ n: 1 }]);
    // A link for a new password leads to the page that asks for one, whatever the switch says.
    const other = harness({ env: { FLAGS: kv as unknown as KVNamespace } });
    const recovery = await mailed(other, 'recovery');
    other.clock.ms += LIFE.recovery;
    expect((await get(other, recovery)).html).toContain('<a href="/reset-password#error=');
  });

  it('the button counts against the limit per IP, opening the page does not', async () => {
    const limiter = new FakeLimiter(0);
    const h = harness();
    const link = await mailed(h, 'recovery');
    h.opts = { ...h.opts, env: { ...h.env, AUTH_RATE_LIMIT_IP: limiter as unknown as RateLimit } };
    const page = await get(h, link);
    expect([page.status, limiter.keys.length]).toEqual([200, 0]);
    const busy = await read(await press(h, page));
    expect([busy.status, busy.words.includes(customerText('de', 'access_page', 'busy'))]).toEqual([429, true]);
    expect(h.driver.rows('SELECT used_at FROM auth_one_time_tokens')).toEqual([{ used_at: null }]);
  });

  it.each(CUSTOMER_LANGUAGES)('every state has its own sentence in %s, on the page itself', async (lang) => {
    const own = [text('recovery_open', lang), text('link_open', lang), text('used', lang), text('recovery_expired', lang), text('link_expired', lang), missingText(lang)];
    expect(new Set(own).size).toBe(own.length);
    for (const kind of KINDS) {
      const h = harness();
      const link = (await mailed(h, kind)).replace('lang=de', `lang=${lang}`);
      const secret = secretOf(link);
      const open = await get(h, link);
      expect(open.html).toContain(`<html lang="${lang}">`);
      const seen = [open.words, (await get(h, link.replace(secret, ''))).words];
      await press(h, open);
      seen.push((await get(h, link)).words, (await get(h, link.replace(secret, 'A'.repeat(43)))).words);
      const expected = [text(`${kind}_open`, lang), missingText(lang), text('used', lang), text(`${kind}_expired`, lang)];
      expected.forEach((sentence, i) => {
        expect(seen[i]).toContain(sentence);
        expect(seen[i]).toContain(text('title', lang));
        for (const other of expected.filter((s) => s !== sentence)) expect(seen[i]).not.toContain(other);
      });
    }
  });
});
