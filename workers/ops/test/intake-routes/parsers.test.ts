// Roadmap WP 1.5, pure parts: which rule wins, the kind of a routed request, Gmail's confirmation mail, TED notices,
// and the seed of migration 0313 (known senders, value.routes on, the flag itself stays off).

import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isIntakeRoute, matchIntakeRoute } from '../../../shared/src/business/intake-routes';
import { confirmationLink, forwardText, GOOGLE_FORWARDING_SENDER, readForwardRequest } from '../../src/intake-routes/forward-verification';
import { readTenderNotices, tedNumber } from '../../src/intake-routes/tender-alert';
import { routedKind, triageRules, type MailSignals } from '../../src/mail-in/intake';
import { htmlLinks, htmlToText, parseMime } from '../../src/mail-in/parse';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';

const rule = (sender_pattern: string, route: string, subject_pattern = '') => ({ sender_pattern, subject_pattern, route });

describe('matchIntakeRoute', () => {
  const rules = [rule('example.com', 'ignore'), rule('alerts.example.com', 'reddit_alert'), rule('a@alerts.example.com', 'techpilot'), rule('example.com', 'tender_alert', 'New Notice'), rule('example.org', 'nonsense')];
  it.each([
    ['x@example.com', 'hello', 'ignore'],
    ['x@sub.example.com', null, 'ignore'],
    ['x@example.com', 'a new notice today', 'tender_alert'],
    ['x@alerts.example.com', 'new notice', 'reddit_alert'],
    ['A@Alerts.Example.com', '', 'techpilot'],
    ['x@notexample.com', '', null],
    ['x@example.com.evil.test', '', null],
    ['example.com@evil.test', '', null],
    ['x@example.org', '', null],
    ['', '', null],
    [null, null, null],
  ])('%s / %s -> %s', (from, subject, expected) => {
    expect(matchIntakeRoute(rules, from, subject)).toBe(expected);
  });
  it('isIntakeRoute refuses inherited names', () => {
    expect([isIntakeRoute('ignore'), isIntakeRoute('toString'), isIntakeRoute(null)]).toEqual([true, false, false]);
  });
});

it('routedKind: staff decide; a sender rule leaves newsletters out, never as spam', () => {
  const d = { route: 'directory_enquiry' as const, by: 'rule' as const, platform: false };
  expect((['rfq', 'reply', 'techpilot', 'spam', 'other', 'auto_reply'] as const).map((k) => routedKind(k, d))).toEqual(['rfq', 'rfq', 'rfq', 'other', 'other', 'other']);
  expect(routedKind('spam', { ...d, by: 'staff' })).toBe('rfq');
  expect(routedKind('spam', { route: 'request', by: 'staff', platform: false })).toBe('rfq');
  expect(routedKind('other', { route: 'request', by: 'staff', platform: true })).toBe('techpilot');
});

it('a forwarded mail with a failed check goes to the model instead of spam', () => {
  const s = { dmarc_fail: true, attachments: 0, forwarded: false } as MailSignals;
  expect(triageRules(s).kind).toBe('spam');
  expect(triageRules({ ...s, forwarded: true }).kind).toBeNull();
});

describe('Gmail forwarding confirmation', () => {
  const LINK = 'https://mail-settings.google.com/mail/vf-%5BANGjdJ-example%5D-token';
  const mail = (o: { from_email?: string; subject?: string; text?: string } = {}) => ({ from_email: GOOGLE_FORWARDING_SENDER, subject: '(#123456789) Gmail Forwarding Confirmation - Receive Mail from ada@example.com', text: `Confirm:\n${LINK}\nCancel:\n${LINK.replace('/vf-', '/uf-')}`, links: [], ...o });
  it('reads code, link and account; the text masks the account and says when not to confirm', () => {
    const r = readForwardRequest(mail())!;
    expect(r).toEqual({ link: LINK, code: '123456789', account: 'ada@example.com' });
    const text = forwardText(r);
    expect(text).toContain('ONLY if you added this address');
    expect(text).toContain(LINK);
    expect(text).not.toContain('ada@example.com');
    expect(text).not.toContain('/uf-');
  });
  it('works without a code', () => {
    expect(readForwardRequest(mail({ subject: 'Gmail Forwarding Confirmation' }))).toMatchObject({ code: null, link: LINK });
  });
  it.each([
    ['another sender', { from_email: 'forwarding-noreply@google.com.evil.test' }],
    ['another Google sender', { from_email: 'noreply@google.com' }],
    ['only the cancel link', { text: LINK.replace('/vf-', '/uf-') }],
    ['another host', { text: LINK.replace('google.com', 'google.com.evil.test') }],
    ['two different links', { text: `${LINK}\n${LINK}2` }],
    ['no link', { text: 'Code: 123456789' }],
  ])('refuses %s', (_name, o) => {
    expect(readForwardRequest(mail(o))).toBeNull();
  });
  it.each(['http://mail-settings.google.com/mail/vf-abcdefghijkl', 'https://a:b@mail-settings.google.com/mail/vf-abcdefghijkl', 'https://mail-settings.google.com:8443/mail/vf-abcdefghijkl', 'https://mail-settings.google.com/mail/vf-abcdefghijkl?continue=x', 'https://sites.google.com/mail/vf-abcdefghijkl', 'https://mail-settings.google.com/mail/../x/vf-abcdefghijkl', 'nonsense'])('no link: %s', (url) => {
    expect(confirmationLink(url)).toBeNull();
  });
});

it('the fixtures of the routes are synthetic: example domains, and only the platforms\' own sender addresses', () => {
  const dir = new URL('../fixtures/mime/routes/', import.meta.url);
  const senders = new Set(['notifications@techpilot.net', 'admin@f5bot.com', GOOGLE_FORWARDING_SENDER, 'no-reply@ted.europa.eu', 'service@wlw.de']);
  for (const f of readdirSync(dir)) {
    for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) {
      if (!senders.has(m[0])) expect(m[1], `${f}: ${m[1]}`).toMatch(/(^|\.)example\.(com|de|gr|net)$/);
    }
  }
});

describe('TED notices', () => {
  it('numbers from links and text, one entry each, titles without addresses', async () => {
    const raw = readFileSync(new URL('../fixtures/mime/routes/ted-alert.eml', import.meta.url));
    const m = await parseMime(new Uint8Array(raw).buffer, { links: true });
    expect(readTenderNotices(m)).toEqual([
      { number: '123456-2026', title: 'Example Agency: machined steel parts' },
      { number: '123457-2026', title: 'Example City: sheet metal enclosures' },
    ]);
    expect(readTenderNotices({ text: 'Steel frames for a depot\n00123458-2026\n123459-2026 - Turned parts', links: [] })).toEqual([
      { number: '123458-2026', title: 'Steel frames for a depot' },
      { number: '123459-2026', title: 'Turned parts' },
    ]);
    expect(readTenderNotices({ text: 'Nothing new this week', links: [] })).toEqual([]);
  });
  it('only the TED host counts', () => {
    expect(tedNumber('https://ted.europa.eu/de/notice/-/detail/00123456-2026')).toBe('123456-2026');
    expect(tedNumber('https://ted.europa.eu.evil.test/en/notice/-/detail/123456-2026')).toBeNull();
    expect(tedNumber('http://ted.europa.eu/en/notice/-/detail/123456-2026')).toBeNull();
  });
  it('at most 50 notices of one mail', () => {
    expect(readTenderNotices({ text: Array.from({ length: 80 }, (_, i) => `${100000 + i}-2026`).join('\n'), links: [] })).toHaveLength(50);
  });
});

it('htmlLinks: http(s) only, entities decoded', () => {
  expect(htmlLinks('<a class="x" href="https://a.example/?a=1&amp;b=2"><b>One</b> two</a><a href="javascript:x()">no</a><a href=\'http://b.example\'>B</a>')).toEqual([
    { href: 'https://a.example/?a=1&b=2', text: 'One two' },
    { href: 'http://b.example', text: 'B' },
  ]);
  expect(htmlLinks('<abbr>x</abbr><a name="top"><A HREF="https://a.example">not closed <a href="https://b.example">B</A><a href="https://c.example">end')).toEqual([
    { href: 'https://a.example', text: 'not closed' },
    { href: 'https://b.example', text: 'B' },
  ]);
  expect(htmlLinks('<a href="https://a.example">x</a>'.repeat(300))).toHaveLength(200);
});

it.each(['<', '<!--', '<p ', '<style>', '<head', '<title></script>', '<a href="x">', '<a href="https://a.example">', '<a href="x"', '<a ', '<a href=', '<a href="', '<a href="https://a.example"><', '</a', '</a>', '<a href="https://a.example">x</a '])(
  'htmlLinks and htmlToText stay fast on 1 MB of %s', (part) => {
    const html = part.repeat(Math.ceil(1_000_000 / part.length));
    const started = performance.now();
    htmlLinks(html);
    htmlToText(html);
    expect(performance.now() - started).toBeLessThan(2000);
  });

it('parseMime reads the links only when asked', async () => {
  const mail = new TextEncoder().encode('From: a@example.com\r\nContent-Type: text/html\r\n\r\n<a href="https://a.example">A</a>');
  expect((await parseMime(mail)).links).toEqual([]);
  expect((await parseMime(mail, { links: true })).links).toEqual([{ href: 'https://a.example', text: 'A' }]);
});

describe('migration 0313', () => {
  let db: SqliteD1;
  beforeEach(() => { db = createSqliteDriver(); });
  afterEach(() => db.close());
  it('known senders with known routes; value.routes on, the flag off with its other settings', () => {
    const rules = db.rows('SELECT sender_pattern, subject_pattern, route, enabled FROM intake_routes') as Array<{ sender_pattern: string; subject_pattern: string; route: string; enabled: number }>;
    expect(rules).toHaveLength(9);
    for (const r of rules) {
      expect(isIntakeRoute(r.route)).toBe(true);
      expect(r.route).not.toBe('ignore');
      expect(r.sender_pattern).toBe(r.sender_pattern.toLowerCase());
    }
    expect(matchIntakeRoute(rules, GOOGLE_FORWARDING_SENDER, '')).toBe('forward_verification');
    expect(matchIntakeRoute(rules, 'someone@google.com', '')).toBeNull();
    const [flag] = db.rows("SELECT enabled, value, rev FROM feature_flags WHERE key = 'agent.rfq_intake'") as Array<{ enabled: number; value: string; rev: number }>;
    expect([Boolean(flag.enabled), JSON.parse(flag.value), flag.rev]).toEqual([false, { mode: 'shadow', min_confidence: 0.7, ack: false, routes: true }, 18]);
  });
});
