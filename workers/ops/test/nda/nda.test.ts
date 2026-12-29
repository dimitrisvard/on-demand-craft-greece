// The non-disclosure agreement of the quote form over the real engine and the migrated schema (roadmap WP 2.5): the text
// in force, an acceptance with its consent row, PDF and two mails, repeats, limits, what a visitor may type, the link to
// the request sent afterwards, and what happens when mails fail. Texts and people are invented.

import fontkit from '@pdf-lib/fontkit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanNdaEmail, cleanPartyText, isNdaText, NDA_NAME_RE, NDA_TEXT_ID_RE, ndaAcceptBody } from '../../../shared/src/business/nda';
import { FLAG_REGISTRY } from '../../../shared/src/flags/registry';
import { CUSTOMER_LANGUAGES, customerText } from '../../../shared/src/mail/customer-messages.js';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { dispatcherTick } from '../../src/cron/dispatcher';
import { handleDataPlane } from '../../src/data-plane/app';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { resetFormErrors } from '../../src/data-plane/form-errors';
import { dbFromEnv } from '../../src/db/factory';
import type { Db } from '../../src/db/postgrest';
import type { OpsEnv } from '../../src/env';
import { missingNeeds } from '../../src/flags/needs';
import { deliverPending, ownerMail, visitorMail, type NdaAcceptanceRow } from '../../src/nda/index';
import { renderNdaPdf } from '../../src/nda/pdf';
import boldTtf from '../../src/pdf/assets/LiberationSans-Bold.ttf';
import regularTtf from '../../src/pdf/assets/LiberationSans-Regular.ttf';
import type { OutboundMail, Ports } from '../../src/ports/index';
import { handleNda } from '../../src/routes/nda';
import { agentBindings, agentPorts, FakeKV, type AgentTestPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';
import { pdfText } from '../helpers/pdf-text';
import { FakeLimiter } from '../data-plane/auth/harness';
import { withoutIds } from '../../../shared/test/helpers/without-ids';

const T0 = Date.parse('2026-12-24T10:00:00.000Z');
const HOUR = 3_600_000;
const id = (n: number) => `e1000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TEXT_EN = 'Sample wording for a test.\n\n# 1. Purpose\n\nThe parties exchange drawings.';

let sqlite: SqliteD1;
let kv: FakeKV;
let env: OpsEnv;
let db: Db;
let test: AgentTestPorts;
let ports: Ports;
let limiter: FakeLimiter;
let now: number;
let mails: OutboundMail[];
let answerMail: (m: OutboundMail) => { ok: true; provider_id: string } | { ok: false; status: number; retryable: boolean; message: string };
let lines: string[];

const flag = (enabled: boolean, value: Record<string, unknown> = { text_id: 'test_v1' }) => kv.setJson('quote.nda', { enabled, mode: 'auto', value, rev: 2 });
const addText = (textId: string, language: string, body = TEXT_EN) => db.insert('nda_texts', {
  id: `${textId}.${language}`, text_id: textId, language, title: `Agreement ${textId}`, body, accept_label: 'I have read it and accept it.', approved_at: '2026-12-01T00:00:00+00:00',
});
const count = (table: string, where = '1'): number => Number(sqlite.rows(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)[0].n);
const body = (o: Record<string, unknown> = {}) => ({ id: id(1), name: 'Ada Example', company: 'Muster & Söhne GmbH', email: 'Ada@Customer.test', text_version: 'test_v1.en', accepted: true, ...o });

async function send(b: unknown, o: { settle?: boolean } = {}): Promise<Response> {
  const pending: Array<Promise<unknown>> = [];
  const res = await handleNda(new Request('https://x/nda-public', { method: 'POST', body: JSON.stringify(b), headers: { 'cf-ipcountry': 'DE' } }), env, ports, (p) => void pending.push(p));
  if (o.settle !== false) await Promise.all(pending);
  return res;
}
const read = (lang: string) => handleNda(new Request(`https://x/nda-public?lang=${lang}`), env, ports, () => undefined);

beforeEach(async () => {
  now = T0;
  sqlite = createSqliteDriver();
  kv = new FakeKV();
  limiter = new FakeLimiter(50);
  env = { ...opsEnv({ ...agentBindings({ FLAGS: kv as unknown as KVNamespace }), SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) }), DB: sqlite.d1, AUTH_RATE_LIMIT_EMAIL: limiter } as unknown as OpsEnv;
  db = dbFromEnv(env as never);
  test = { ...agentPorts(), db } as unknown as AgentTestPorts;
  test.clock.now = () => new Date(now);
  mails = [];
  answerMail = () => ({ ok: true, provider_id: 'm1' });
  ports = { ...test, mailer: { send: async (m: OutboundMail) => { mails.push(m); return answerMail(m); }, fetchMessageId: async () => null } } as unknown as Ports;
  lines = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(' ')));
  flag(true);
  await addText('test_v1', 'en');
});
afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

describe('without an approved text', () => {
  it('nothing is shown and nothing can be accepted: flag off, no text id, an id without a row', async () => {
    for (const set of [() => flag(false), () => flag(true, {}), () => flag(true, { text_id: 'other' }), () => flag(true, { text_id: 7 })]) {
      set();
      expect((await read('en')).status).toBe(404);
      expect((await send(body())).status).toBe(404);
    }
    expect([count('nda_acceptances'), count('consents'), mails.length]).toEqual([0, 0, 0]);
  });

  it('the switch refuses until the id names a stored English text', async () => {
    const need = (value: Record<string, unknown>) => missingNeeds(FLAG_REGISTRY['quote.nda'], value, { env, db } as never);
    expect((await need({})).length).toBe(2);
    expect(await need({ text_id: 'other' })).toEqual(['The approved text with this id is not stored yet.']);
    await addText('only_de', 'de');
    expect((await need({ text_id: 'only_de' })).length).toBe(1);
    expect(await need({ text_id: 'test_v1' })).toEqual([]);
  });

  it('a text id that no acceptance could name is refused by the switch and never shown', async () => {
    const spec = FLAG_REGISTRY['quote.nda'];
    expect(spec.needs?.flatMap((n) => (n.kind === 'value_format' ? [n.pattern.source] : []))).toEqual([NDA_TEXT_ID_RE.source]);
    for (const textId of ['nda_v1.1', 'NDA_v1', 'nda v1', 'x'.repeat(57)]) {
      await addText(textId, 'en');
      expect(await missingNeeds(spec, { text_id: textId }, { env, db } as never), textId).toEqual([expect.stringContaining('only small letters')]);
      flag(true, { text_id: textId });
      expect((await read('en')).status, textId).toBe(404);
    }
    expect(ndaAcceptBody(body({ text_version: `${'x'.repeat(56)}.en` }))).not.toBeNull();
    for (const version of ['nda_v1.1.en', 'NDA_v1.en', 'nda_v1xen', 'nda_v1.en\n']) expect(ndaAcceptBody(body({ text_version: version })), version).toBeNull();
  });

  it('the migrations bring the switch off and no text', () => {
    const fresh = createSqliteDriver();
    expect(fresh.rows("SELECT enabled, value FROM feature_flags WHERE key = 'quote.nda'")).toEqual([{ enabled: 0, value: '{"confidential_line":false}' }]);
    expect(Number(fresh.rows('SELECT count(*) AS n FROM nda_texts')[0].n)).toBe(0);
    fresh.close();
  });
});

describe('acceptance', () => {
  it('stores the acceptance and the consent, makes the PDF and sends both mails', async () => {
    const res = await send(body());
    expect([res.status, await res.json()]).toEqual([200, { v: 1, ok: true, id: id(1), text_version: 'test_v1.en', accepted_at: '2026-12-24T10:00:00+00:00' }]);
    const [row] = sqlite.rows('SELECT * FROM nda_acceptances');
    expect(row).toMatchObject({ id: id(1), name: 'Ada Example', company: 'Muster & Söhne GmbH', email: 'ada@customer.test', text_version: 'test_v1.en', ip_country: 'DE', pdf_key: `nda/${id(1)}.pdf`, visitor_mail: 'sent', owner_mail: 'sent' });
    expect(sqlite.rows('SELECT id, email, purpose, granted, source, text_version, ip_country, created_at FROM consents')).toEqual([
      { id: row.consent_id, email: 'ada@customer.test', purpose: 'nda', granted: 1, source: 'quote_form', text_version: 'test_v1.en', ip_country: 'DE', created_at: '2026-12-24T10:00:00+00:00' },
    ]);

    expect(mails.map((m) => [m.to, m.idempotency_key])).toEqual([[['ada@customer.test'], `nda:${id(1)}:visitor`], [['info@micronshub.eu'], `nda:${id(1)}:owner`]]);
    const [toVisitor, toOwner] = mails;
    expect(toVisitor.attachments?.[0].content_base64).toBe(toOwner.attachments?.[0].content_base64);
    const pdf = await pdfText(Uint8Array.from(atob(toVisitor.attachments?.[0].content_base64 as string), (c) => c.charCodeAt(0)));
    for (const part of ['MICRONS HUB DV E.E.', 'Muster & Söhne GmbH', 'Ada Example', 'ada@customer.test', 'test_v1.en', '2026-12-24 10:00 UTC', 'Agreement test_v1', 'The parties exchange drawings.', 'I have read it and accept it.', id(1)]) expect(pdf).toContain(part);
    // Nothing the visitor typed is in the mail to an address that may belong to somebody else.
    expect(`${toVisitor.subject}${toVisitor.text}${toVisitor.html}`).not.toMatch(/Ada|Example|Muster/i);
    expect(toOwner.html).toContain('Muster &amp; Söhne GmbH');
    expect(lines.join('\n')).not.toMatch(/ada@|Example|Muster/i);
  });

  it('a repeated request is the same acceptance: same answer, one row, no second mail; other values are refused', async () => {
    const first = await (await send(body())).text();
    now += HOUR;
    const again = await send(body());
    expect([again.status, await again.text()]).toEqual([200, first]);
    for (const other of [{ name: 'Bob' }, { company: 'Other' }, { email: 'bob@customer.test' }]) expect((await send(body(other))).status).toBe(409);
    expect([count('nda_acceptances'), count('consents'), mails.length]).toEqual([1, 1, 2]);
  });

  it('the same request twice at the same moment is one acceptance', async () => {
    const all = await Promise.all([send(body()), send(body()), send(body())]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect([count('nda_acceptances'), count('consents'), mails.length]).toEqual([1, 1, 2]);
  });

  it('one address gets three in 24 hours, also at the same moment; another address is not affected', async () => {
    const all = await Promise.all([1, 2, 3, 4, 5].map((n) => send(body({ id: id(n) }))));
    expect(all.map((r) => r.status).sort()).toEqual([200, 200, 200, 429, 429]);
    expect([count('nda_acceptances'), count('consents')]).toEqual([3, 3]);
    expect((await send(body({ id: id(9), email: 'bob@customer.test' }))).status).toBe(200);
    now += 25 * HOUR;
    expect((await send(body({ id: id(10) }))).status).toBe(200);
  });

  it('the limiter per address refuses, and one that fails lets nothing through', async () => {
    limiter.counts.set('nda:ada@customer.test', 50);
    expect((await send(body())).status).toBe(429);
    limiter.limit = async () => { throw new Error('down'); };
    expect((await send(body())).status).toBe(503);
    expect(count('nda_acceptances')).toBe(0);
  });
});

describe('failed acceptances in the weekly report', () => {
  const counted = () => sqlite.rows('SELECT form, reason, count FROM form_errors ORDER BY reason').map((r) => [r.form, r.reason, r.count]);

  it('counts what failed by reason; reading, accepting and a text that changed are no failures', async () => {
    resetFormErrors();
    await read('en');
    await send(body());
    await send(body({ name: 'Bob' })); // 409
    expect(counted()).toEqual([]);
    await send({ name: 'Ada' });
    limiter.counts.set('nda:ada@customer.test', 50);
    await send(body());
    flag(false);
    limiter.counts.clear();
    expect((await send(body({ id: id(2) }))).status).toBe(404);
    expect(counted()).toEqual([['nda', 'rate_limited', 1], ['nda', 'refused', 1], ['nda', 'server', 1]]);
    expect(withoutIds(JSON.stringify(sqlite.rows('SELECT * FROM form_errors')))).not.toMatch(/ada|customer/i);
  });

  it('a thrown error counts as ours and is still thrown', async () => {
    resetFormErrors();
    ports.db.rpc = async () => { throw new Error('down'); };
    ports.db.select = (async () => { throw new Error('down'); }) as never;
    await expect(send(body())).rejects.toThrow();
    await new Promise((r) => setTimeout(r, 0));
    expect(counted()).toEqual([['nda', 'server', 1]]);
  });
});

describe('the text', () => {
  it('in the language of the page when it is approved in it, else in English; the version names the language', async () => {
    const de = async () => (await (await read('de')).json()) as { text_version: string; language: string };
    expect(isNdaText(await (await read('en')).json())).toBe(true);
    expect(await de()).toMatchObject({ text_version: 'test_v1.en', language: 'en' });
    await addText('test_v1', 'de', 'Mustertext für einen Test.');
    expect(await de()).toMatchObject({ text_version: 'test_v1.de', language: 'de', body: 'Mustertext für einen Test.' });
    await send(body({ text_version: 'test_v1.de' }));
    expect(mails[0].subject).toBe(customerText('de', 'nda_accepted', 'subject'));
    expect(sqlite.rows('SELECT text_version FROM consents')).toEqual([{ text_version: 'test_v1.de' }]);
  });

  it('a new text: the old one can no longer be accepted, but stays readable and a late PDF still holds it', async () => {
    answerMail = () => ({ ok: false, status: 503, retryable: true, message: 'busy' });
    await test.bucket.put('x', 'x');
    const put = vi.spyOn(ports.blob, 'put').mockRejectedValue(new Error('down'));
    await send(body());
    put.mockRestore();
    await addText('test_v2', 'en', 'Completely new wording.');
    flag(true, { text_id: 'test_v2' });
    expect((await send(body({ id: id(2) }))).status).toBe(409);
    expect((await send(body({ id: id(3), text_version: 'unknown.en' }))).status).toBe(409);
    mails = [];
    answerMail = () => ({ ok: true, provider_id: 'm2' });
    now += 10 * 60_000;
    expect(await deliverPending(env, ports, new Date(now))).toBe(1);
    const pdf = await pdfText(Uint8Array.from(atob(mails[0].attachments?.[0].content_base64 as string), (c) => c.charCodeAt(0)));
    expect(pdf).toContain('The parties exchange drawings.');
    expect(pdf).toContain('test_v1.en');
    expect(pdf).not.toContain('Completely new wording.');
  });

  it('texts and acceptances cannot be changed or deleted through the data engine', async () => {
    await send(body());
    await expect(db.update('nda_texts', { body: 'x' }, { filters: [['id', 'eq', 'test_v1.en']] })).rejects.toThrow();
    await expect(db.update('nda_acceptances', { name: 'x' }, { filters: [['id', 'eq', id(1)]] })).rejects.toThrow();
    expect(sqlite.rows('SELECT body FROM nda_texts')).toEqual([{ body: TEXT_EN }]);
    expect(sqlite.rows('SELECT name FROM nda_acceptances')).toEqual([{ name: 'Ada Example' }]);
  });
});

describe('what a visitor may type', () => {
  it('refuses control characters, markup, links, hidden and unprintable signs, and long texts', async () => {
    for (const bad of ['', '   ', 'a\u0000b', 'a\u001bb', 'a\u202eb', 'a\u200bb', '<b>x</b>', 'see https://evil.test', 'www.evil.test', 'evil.com/claim', 'evil.test/claim', 'pay at dhl-pay.com', 'Pay at Dhl-Pay.Com now', 'dhl-pay.shop', 'dhl.pay.co.uk', 'x@y.test', '=1;2', '漢字', '😀', '---', 'x'.repeat(81), 7, null]) {
      expect(cleanPartyText(bad, 80), JSON.stringify(bad)).toBeNull();
      expect((await send(body({ name: bad }))).status, JSON.stringify(bad)).toBe(400);
    }
    expect([cleanPartyText('  Ada\r\n  O’Neil ', 80), cleanPartyText('Ελένη Παπαδοπούλου', 80), cleanPartyText('Łódź Sp. z o.o.', 80)]).toEqual(['Ada O’Neil', 'Ελένη Παπαδοπούλου', 'Łódź Sp. z o.o.']);
    expect(cleanPartyText('Your parcel is held, pay 2.99 EUR at dhl-pay.com/x7k', 120)).toBeNull();
    for (const good of ['Muster S.p.A.', 'Muster S.A. de C.V.', 'Muster S.A.de C.V.', 'Muster GmbH & Co.KG', 'Muster A/S', 'Dr.-Ing. J.P. Muster', 'Muster s.r.o.', 'St.Muster Ltd., c/o Example Inc.', 'Muster 3.5 AB']) expect(cleanPartyText(good, 80)).toBe(good);
    for (const bad of ['a@b', 'a@b.test,c@d.test', 'a b@c.test', 'a@b.test\r\nBcc: c@d.test', '<a@b.test>', 'ä@b.test', `${'a'.repeat(60)}@${'b'.repeat(200)}.test`]) expect(cleanNdaEmail(bad), bad).toBeNull();
    expect(cleanNdaEmail(' A.B+c@Sub.Example.test ')).toBe('a.b+c@sub.example.test');
    for (const bad of [{ accepted: false }, { accepted: 'true' }, { id: 'x' }, { text_version: '../x' }]) expect(ndaAcceptBody(body(bad))).toBeNull();
    expect([count('nda_acceptances'), mails.length]).toEqual([0, 0]);
    expect((await handleNda(new Request('https://x/nda-public', { method: 'POST', body: `"${'x'.repeat(9000)}"` }), env, ports, () => undefined)).status).toBe(400);
  });

  it('the PDF font has every sign that is let through', () => {
    const asBytes = (f: unknown) => new Uint8Array(f as ArrayBuffer);
    for (const font of [regularTtf, boldTtf].map((f) => (fontkit as unknown as { create(b: Uint8Array): { hasGlyphForCodePoint(c: number): boolean } }).create(asBytes(f)))) {
      const missing: string[] = [];
      for (let c = 0x20; c < 0x3000; c++) if (NDA_NAME_RE.test(String.fromCharCode(c)) && !font.hasGlyphForCodePoint(c)) missing.push(c.toString(16));
      expect(missing).toEqual([]);
    }
  });
});

describe('PDF and mails in every language', () => {
  const row: NdaAcceptanceRow = { id: id(1), text_version: 'test_v1.en', name: 'Ada', company: 'A <b> & Co', email: 'ada@customer.test', accepted_at: '2026-12-24T10:00:00+00:00', pdf_key: null, visitor_mail: 'pending', owner_mail: 'pending' };
  it.each(CUSTOMER_LANGUAGES)('%s', async (lang) => {
    const input = { ...row, text_version: `test_v1.${lang}`, language: lang, title: 'T', body: `${TEXT_EN}\n\n${'word '.repeat(1300)}`, accept_label: 'Yes.', accepted_at: new Date(row.accepted_at) };
    const [a, b] = [await renderNdaPdf(input), await renderNdaPdf(input)];
    expect(a.sha256).toBe(b.sha256);
    expect(a.pages).toBeGreaterThan(1);
    const text = (await pdfText(a.bytes)).replace(/\s+/g, ' ');
    for (const key of ['party1', 'party2', 'accepted', 'reference'] as const) expect(text).toContain(customerText(lang, 'nda_pdf', key));
    expect(text).not.toMatch(/IBAN/i);
    const mail = visitorMail({ ...row, text_version: `test_v1.${lang}` }, a.bytes);
    expect(mail.html).toContain(`lang="${lang}"`);
    expect(mail.text).toContain(`test_v1.${lang}`);
  });

  it('escapes in the mail to the owner', () => {
    const mail = ownerMail(row, new Uint8Array(1), ['info@micronshub.eu']);
    expect(mail.html).toContain('A &lt;b&gt; &amp; Co');
    expect(mail.html).not.toContain('<b>');
  });
});

describe('mails that fail', () => {
  it('are tried again by the 10-minute run with the same key and the same PDF', async () => {
    answerMail = (m) => (m.idempotency_key.endsWith(':owner') ? { ok: true, provider_id: 'm' } : { ok: false, status: 503, retryable: true, message: 'busy' });
    await send(body());
    expect(sqlite.rows('SELECT visitor_mail, owner_mail FROM nda_acceptances')).toEqual([{ visitor_mail: 'pending', owner_mail: 'sent' }]);
    expect(await deliverPending(env, ports, new Date(now))).toBe(0);
    const [before] = mails;
    mails = [];
    answerMail = () => ({ ok: true, provider_id: 'm' });
    now += 10 * 60_000;
    const report = await dispatcherTick(env, {} as ScheduledController, { ports });
    expect([report.nda_mails, report.errors.includes('nda_mails')]).toEqual([1, false]);
    expect(mails).toEqual([before]);
    expect(await deliverPending(env, ports, new Date(now))).toBe(0);
  });

  it('are given up after 23 hours; the acceptance stays and the owner hears of it without a name', async () => {
    answerMail = () => ({ ok: false, status: 503, retryable: true, message: 'busy' });
    await send(body());
    mails = [];
    now += 24 * HOUR;
    await deliverPending(env, ports, new Date(now));
    expect(mails).toEqual([]);
    expect(sqlite.rows('SELECT visitor_mail, owner_mail FROM nda_acceptances')).toEqual([{ visitor_mail: 'failed', owner_mail: 'failed' }]);
    const notice = JSON.stringify(test.telegram);
    expect(notice).toContain(id(1));
    expect(notice).not.toMatch(/ada@|Muster/i);
  });
});

describe('the request sent afterwards', () => {
  const request = async (more: Record<string, unknown>) => {
    const pending: Array<Promise<unknown>> = [];
    const sent: Array<{ to: string[]; text: string }> = [];
    vi.stubGlobal('fetch', async (_u: unknown, init?: RequestInit) => {
      const b = init?.body ? JSON.parse(String(init.body)) : null;
      if (b?.to) sent.push(b);
      return new Response('{"id":"m1"}', { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
    // Without the queue the mail does not wait for the file (data-plane/rfq-notify-wait.test.ts has that).
    const r = await handleDataPlane(new Request('https://www.micronshub.eu/rest/v1/rpc/create_public_rfq', {
      method: 'POST', headers: { apikey: 'anon', 'content-type': 'application/json' },
      body: JSON.stringify({ p_payload: { contact_email: 'ada@customer.test', language: 'de', parts: [{ quantity: 1, original_values: { files: ['a.step'] } }], ...more } }),
    }), { ...env, AGENT_EVENTS: undefined, TELEGRAM_BOT_TOKEN: undefined, AUTH_JWT_SECRET: 'x'.repeat(40) } as unknown as DataPlaneEnv, ctx);
    while (pending.length) await pending.shift();
    vi.unstubAllGlobals();
    expect(r.status).toBe(200);
    return { id: ((await r.json()) as Array<{ id: string }>)[0].id, admin: sent.find((m) => m.to.includes('info@micronshub.eu'))?.text ?? '' };
  };

  it('is linked to the acceptance, also a second one, and the mail to the owner says so', async () => {
    await send(body());
    const [a, b] = [await request({ nda_acceptance: id(1) }), await request({ nda_acceptance: id(1) })];
    expect(sqlite.rows('SELECT rfq_id, acceptance_id FROM nda_requests ORDER BY rowid')).toEqual([{ rfq_id: a.id, acceptance_id: id(1) }, { rfq_id: b.id, acceptance_id: id(1) }]);
    expect(a.admin).toContain('Non-disclosure agreement accepted before the upload: test_v1.en');
    sqlite.db.prepare('DELETE FROM rfqs WHERE id = ?').run(a.id);
    expect([count('nda_requests'), count('nda_acceptances')]).toEqual([1, 1]);
  });

  it('an unknown or broken id links nothing and the request is stored as before', async () => {
    for (const bad of [id(77), 'x', 7, null, { a: 1 }]) expect((await request({ nda_acceptance: bad })).admin).not.toContain('Non-disclosure');
    expect([count('nda_requests'), count('rfqs')]).toEqual([0, 5]);
  });
});
