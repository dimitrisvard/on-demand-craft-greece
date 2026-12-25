// The page of a shared quote (flag portal.quote_share, roadmap WP 9.4) on the migrated schema: what a GET, a scanner and the
// page's script get in every state, in every language, and that no log line or answer holds the token.
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { quoteMark, tokenHash } from '../../../shared/src/business/quote-share';
import { CUSTOMER_LANGUAGES, CUSTOMER_MESSAGES } from '../../../shared/src/mail/customer-messages.js';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { dbFromEnv } from '../../src/db/factory';
import type { OpsEnv, OpsHono } from '../../src/env';
import { createShareHandler } from '../../src/quote-share/page';
import { agentBindings, agentPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';
import { RecordingLogger } from '../helpers/recorders';

const RFQ = '0a940000-0000-4000-8000-00000000000a';
const QW = '1a940000-0000-4000-8000-00000000000a';
const TOKEN = 'Ab_-'.repeat(10) + 'xyz';
const URL_ = 'https://ops.internal/quote/shared';
const PARTS = [
  { id: 'p1', product_name: 'Bracket <b>"x"</b>', quantity: 1500, unit_price: 1.5, total_price: 2250, original_values: { processLabel: 'CNC <i>milling</i>', thickness: '3' } },
  { id: 'p2', product_name: 'drawing.step', quantity: 1, unit_price: 10, total_price: 10 },
  { id: 'd1', product_name: 'x', quantity: 1, unit_price: 40, total_price: 40, original_values: { source: 'quality_document', document: 'dimensional_report' } },
];

let sqlite: SqliteD1;
let env: OpsEnv;
let app: Hono<OpsHono>;
let logger: RecordingLogger;
let stop: () => void;

function build(on: boolean): void {
  const bindings = agentBindings();
  (bindings.FLAGS as unknown as { setJson: (k: string, v: unknown) => void }).setJson('portal.quote_share', { enabled: on, value: {}, rev: 1 });
  env = opsEnv({ ...bindings, DB: sqlite.d1, SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) } as never);
  app = new Hono<OpsHono>();
  app.all('/quote/shared', createShareHandler(() => agentPorts({ db: dbFromEnv(env) as never })));
}

beforeEach(async () => {
  sqlite = createSqliteDriver();
  build(true);
  sqlite.exec(`UPDATE feature_flags SET enabled = 1 WHERE key = 'portal.quote_share'`);
  const today = new Date().toISOString().slice(0, 10);
  const pricing = { v: 2, currency: 'EUR', subtotal: 2300, min_order_surcharge: 0, shipping: 35, total_net: 2335, complete: true, basis: { min_order_value: 2300, shipping_flat: 35 }, lines: [
    { line_no: 1, part_id: 'p1', product_name: 'x', qty: 1500, unit_price: 1.5, line_total: 2250, options: { offered: true, edited: false, calculator: [], breaks: [{ qty: 100, unit_price: 2, typed: true, calculator: null }], express: { offered: true, factor: 2, rule_id: 'r', days: 7, typed: [] } } },
    { line_no: 2, part_id: 'p2', product_name: 'x', qty: 1, unit_price: 10, line_total: 10 }, { line_no: 3, part_id: 'd1', product_name: 'x', qty: 1, unit_price: 40, line_total: 40, document: 'dimensional_report' }] };
  const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'`;
  sqlite.exec(`INSERT INTO rfqs (id, rfq_number, company_name, status, contact_email, currency, shipping_cost, parts_details) VALUES ('${RFQ}', 'RFQ-05102026-1', 'Hidden GmbH', 'sent', 'hidden@example.test', 'EUR', 35, ${q(PARTS)})`);
  sqlite.exec(`INSERT INTO quote_workflows (id, workflow_instance_id, rfq_id, quote_version, status, offer_date, sent_at, pricing) VALUES ('${QW}', 'quote-${RFQ}-v1', '${RFQ}', 1, 'sent', '${today}', '${today}T00:00:00+00:00', ${q(pricing)})`);
  sqlite.exec(`INSERT INTO quote_shares VALUES ('${RFQ}', '${await tokenHash(TOKEN)}', '${await quoteMark(QW, PARTS, 35)}', 'de', '${today}T00:00:00+00:00', '2100-01-01T00:00:00+00:00')`);
  logger = new RecordingLogger();
  stop = logger.start();
});
afterEach(() => {
  stop();
  sqlite.close();
  expect(JSON.stringify(logger.lines)).not.toMatch(new RegExp(`${TOKEN}|Hidden|${RFQ}`));
});

const ask = (method: string, lang = 'en', body?: string) => app.request(new Request(`${URL_}?lang=${lang}`, { method, body }), undefined, env);
const read = async (lang = 'en', token = TOKEN) => { const res = await ask('POST', lang, token); return { status: res.status, html: await res.text(), headers: res.headers }; };

describe('GET', () => {
  it('is the same empty page for everybody: no quote in it, private, not indexed, script only with the nonce', async () => {
    const res = await ask('GET', 'de');
    expect(res.status).toBe(200);
    for (const [k, v] of Object.entries({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff' })) expect(res.headers.get(k), k).toContain(v);
    const csp = res.headers.get('content-security-policy')!;
    expect(csp).toMatch(/default-src 'none'; script-src 'nonce-([\w-]+)'; style-src 'nonce-\1'; connect-src 'self'; form-action 'none'/);
    const html = await res.text();
    expect(html).toContain('<html lang="de">');
    expect(html).not.toMatch(/RFQ-|Bracket|https?:|<form|<a |<button|<input/);
    expect((html.match(/nonce="/g) ?? []).length).toBe(2);
  });
});

describe('POST', () => {
  it('shows number, parts, choices, document, amounts and validity as text, and nothing that acts', async () => {
    const { status, html, headers } = await read();
    expect(status).toBe(200);
    expect(headers.get('x-shared-quote')).toBe('1');
    expect(headers.get('cache-control')).toContain('no-store');
    expect(headers.get('x-robots-tag')).toContain('noindex');
    for (const s of ['Offer RFQ-05102026-1', 'Valid until', 'Bracket &#60;b&#62;', '1,500', '€1.50', '€2,250.00', '3 mm', 'Part 2', 'Dimensional report with photos', 'For the whole order', 'Express', '7 working days', '€4,500.00', '€2,335.00', 'EUR 2,300.00', 'Total without VAT']) expect(html, s).toContain(s);
    expect(html).not.toMatch(/<(?:a|button|form|input|script|img|b|i)\b|Hidden|hidden@|drawing\.step|margin|accept_/);
  });

  it('every language has its own words and number format', async () => {
    const seen = new Set<string>();
    for (const lang of CUSTOMER_LANGUAGES) {
      const { status, html } = await read(lang);
      expect(status, lang).toBe(200);
      expect(html).not.toMatch(/\{\w+\}|undefined|NaN/);
      seen.add(CUSTOMER_MESSAGES[lang].quote_share.intro);
      seen.add(CUSTOMER_MESSAGES[lang].quote_share.invalid);
    }
    expect(seen.size).toBe(28);
    expect((await read('de')).html).toContain('2.335,00\u00a0€');
  });

  it('accepted, changed: 410 and one sentence without a price', async () => {
    sqlite.exec(`UPDATE rfqs SET shipping_cost = 36`);
    const closed = await read();
    sqlite.exec(`UPDATE rfqs SET status = 'approved'`);
    const accepted = await read();
    expect([closed.status, accepted.status]).toEqual([410, 410]);
    expect(closed.html).toContain('changed or is no longer open');
    expect(accepted.html).toContain('has been accepted');
    expect(closed.html + accepted.html).not.toMatch(/€|RFQ-|Bracket/);
  });

  it('unknown, malformed, expired, switched off: one and the same 404', async () => {
    const pages = [await read('en', 'x'.repeat(43)), await read('en', ''), await read('en', `${TOKEN}x`), await read('en', "' OR 1=1 --")];
    sqlite.exec(`UPDATE quote_shares SET expires_at = '2026-01-01T00:00:00+00:00'`);
    pages.push(await read());
    sqlite.exec('DELETE FROM quote_shares');
    pages.push(await read());
    expect(pages.map((p) => p.status)).toEqual([404, 404, 404, 404, 404, 404]);
    expect(new Set(pages.map((p) => p.html)).size).toBe(1);
  });

  it('a failing database: 503 and the sentence to try again, never "invalid"', async () => {
    sqlite.exec('DROP TABLE quote_shares');
    const { status, html } = await read();
    expect(status).toBe(503);
    expect(html).toContain('could not be loaded');
  });
});

it('the flag off: 404 without a body for a link that exists, for every method; other methods 405 while it is on', async () => {
  for (const m of ['PUT', 'DELETE', 'PATCH']) expect((await ask(m)).status).toBe(405);
  build(false);
  for (const [m, body] of [['GET'], ['POST', TOKEN]] as Array<[string, string?]>) {
    const res = await ask(m, 'en', body);
    expect([res.status, await res.text(), res.headers.get('x-shared-quote')]).toEqual([404, '', null]);
  }
});
