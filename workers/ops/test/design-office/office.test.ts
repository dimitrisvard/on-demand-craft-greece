// Design offices (roadmap WP 10.8) through the real form route, data plane and migrated schema: the acceptance of the plan
// (an approved office creates two client projects, forwards a quote and sees only its own data; a normal customer sees
// none of this), guessed ids, the status, what the PDF for passing on may hold, and the weekly report. Synthetic data only.

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedQuote, tokenHash } from '../../../shared/src/business/quote-share';
import { surchargePartOf } from '../../../shared/src/business/quote-options';
import { documentPart } from '../../../shared/src/business/quality-docs';
import type { OfficeList, OfficeState } from '../../../shared/src/business/design-office';
import { SCHEMA } from '../../../shared/src/data/schema.generated';
import { CUSTOMER_LANGUAGES } from '../../../shared/src/mail/customer-messages.js';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { dispatcherTick } from '../../src/cron/dispatcher';
import { collectDesignOffices } from '../../src/digest/additions';
import { forwardInput, renderForwardPdf } from '../../src/pdf/quote-pdf';
import { handleDesignOffice } from '../../src/routes/design-office';
import type { FakeKV } from '../helpers/agent-env';
import { opsCall } from '../helpers/ops';
import { pdfText } from '../helpers/pdf-text';
import { RecordingLogger } from '../helpers/recorders';
import { call, CUSTOMER, DAY, RFQ, UID, world, type Who, type World } from '../orders/helpers';

// Many runs, pages or languages in one test: a slow machine needs longer than the default of five seconds.
vi.setConfig({ testTimeout: 60_000 });

const FN = '/functions/v1/design-office';
const REVIEW = '/functions/v1/design-office-review';
const id = (n: number) => `d1081000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [STRANGER, STRANGER_RFQ, RFQ2, QW, P1, P2] = [1, 2, 3, 4, 5, 6].map(id);
const FORM = { company: 'Example Design', country: 'DE', contact: 'Erika Example', email: 'customer@example.test', website: 'https://design.example', message: 'We draw brackets', language: 'de' };
const NOTE = 'agreed-by-phone-terms';
const EVERYBODY: ReadonlyArray<Who | undefined> = ['customer', 'stranger', 'partner', 'staff', undefined];

let w: World;
let logger: RecordingLogger;
let stop: () => void;
const flag = (enabled: boolean, value: Record<string, unknown> = {}) => (w.env.FLAGS as unknown as FakeKV).setJson('portal.design_office', { enabled, value });
/** Signed in by a link in a mail (proves the address) or with a password. */
const signIn = (who: Who, amr: 'otp' | 'password' = 'otp') => {
  const sid = UID[who].replace(/^5a/, '5b');
  w.sqlite.exec(`INSERT INTO auth_sessions (id, user_id, not_after, amr) VALUES ('${sid}', '${UID[who]}', '2099-01-01T00:00:00+00:00', '${amr}') ON CONFLICT (id) DO UPDATE SET amr = '${amr}'`);
};
const state = async (who: Who = 'customer') => (await (await call(w, 'GET', FN, undefined, who)).json()) as OfficeState;
const office = async (who: Who = 'customer') => { const s = await state(who); if (!('projects' in s)) throw new Error('no office'); return s; };
const post = async (path: string, body: Record<string, unknown>, who: Who | null = 'customer') => {
  const r = await call(w, 'POST', `${FN}${path}`, body, who ?? undefined);
  return { status: r.status, body: (await r.json()) as { id?: string; error?: string } };
};
const pdf = (rfq: string, who: Who | null = 'customer', lang = 'en') => call(w, 'GET', `${FN}/quote?rfq=${rfq}&lang=${lang}`, undefined, who ?? undefined);
const review = async (body: Record<string, unknown>, who: Who | null = 'staff') => {
  const r = await call(w, 'POST', REVIEW, body, who ?? undefined);
  return [r.status, ((await r.json()) as { error?: string }).error ?? 'ok'];
};
const offices = async () => (await (await call(w, 'GET', REVIEW, undefined, 'staff')).json()) as OfficeList;

async function apply(form: Record<string, unknown> = {}, o: Partial<OpsCall> = {}, ip = 'a') {
  const pending: Array<Promise<unknown>> = [];
  const c = { ...opsCall({ endpoint: 'design-office', action: 'post', functionUrl: '/api/design-office' }), chat: { ipKey: ip.repeat(64), verified: true }, ...o } as OpsCall;
  const r = await handleDesignOffice(new Request('https://x/api/design-office', { method: 'POST', body: JSON.stringify({ ...FORM, ...form }) }), w.env, c, (p) => void pending.push(p), { ports: w.ports });
  await Promise.all(pending);
  return { status: r.status, text: await r.text() };
}
/** The way of an office: application, "yes" of staff, sign-in by the link in a mail. */
async function approvedOffice(): Promise<string> {
  await apply();
  const [item] = (await offices()).items;
  await review({ id: item.id, action: 'status', status: 'approved', from: 'applied' });
  await review({ id: item.id, action: 'note', terms_note: NOTE });
  signIn('customer');
  return item.id;
}

beforeEach(async () => {
  w = await world();
  logger = new RecordingLogger();
  stop = logger.start();
  vi.stubGlobal('fetch', async () => { throw new Error('no network in this test'); });
  flag(true);
  w.sqlite.exec(`UPDATE customers SET user_id = '${UID.customer}', email = 'customer@example.test' WHERE id = '${CUSTOMER}'`);
  const doc = documentPart('dimensional_report', 40, 40);
  const express = { offered: true, factor: 1.5, rule_id: 'rule-secret', days: 7, typed: [] };
  await w.db.update('rfqs', {
    rfq_number: 'RFQ-06122026-9', title: 'Brackets', status: 'sent', currency: 'EUR', shipping_cost: 35, total_amount: 275, general_notes: 'internal note',
    parts_details: [
      { id: P1, product_name: 'Bracket', quantity: 10, unit_price: 10, total_price: 100, comments: 'note for staff', original_values: { processLabel: 'CNC milling', materialLabel: 'Aluminium', materialSubtypeLabel: '6082', toleranceLabel: 'ISO 2768-m', files: ['secret-drawing.pdf'] } },
      { id: P2, product_name: 'secret-plate.dxf', quantity: 2, unit_price: 20, total_price: 40, description: 'Process: Laser cutting\nMaterial: Steel S235\nThickness: 3 mm\nFile: secret-plate.dxf' },
      doc, surchargePartOf(60),
    ],
  }, { filters: [['id', 'eq', RFQ]] });
  await w.db.insert('quote_workflows', {
    id: QW, rfq_id: RFQ, quote_version: 1, workflow_instance_id: `quote-${RFQ}-v1`, status: 'sent', currency: 'EUR', total_amount: 275, sent_at: new Date().toISOString(), offer_date: new Date().toISOString().slice(0, 10), quote_pdf_r2_key: `quotes/${RFQ}/v1/quote.pdf`,
    pricing: { v: 2, currency: 'EUR', subtotal: 180, min_order_surcharge: 60, shipping: 35, total_net: 275, complete: true, basis: { min_order_value: 240, shipping_flat: 35 }, lines: [
      { line_no: 1, part_id: P1, product_name: 'Bracket', qty: 10, unit_price: 10, line_total: 100, partner_cost: { cost: 'cost-secret' }, options: { offered: true, edited: false, calculator: [], breaks: [{ qty: 20, unit_price: 9, typed: false, calculator: null }], express } },
      { line_no: 2, part_id: P2, product_name: 'x', qty: 2, unit_price: 20, line_total: 40 },
      { line_no: 3, part_id: doc.id, product_name: 'x', qty: 1, unit_price: 40, line_total: 40, document: 'dimensional_report' },
    ] },
  });
  await w.db.insert('rfqs', { id: RFQ2, company_name: 'Example GmbH', rfq_number: 'RFQ-06122026-10', status: 'received', contact_email: 'buyer@example.test', customer_id: CUSTOMER, parts_details: [{ id: id(8), product_name: 'Cover', quantity: 1 }] });
  await w.db.insert('customers', { id: STRANGER, company_name: 'Other Ltd', email: 'stranger@example.test', user_id: UID.stranger });
  await w.db.insert('rfqs', { id: STRANGER_RFQ, company_name: 'Other Ltd', rfq_number: 'RFQ-07122026-1', title: 'Foreign', status: 'sent', currency: 'EUR', contact_email: 'stranger@example.test', customer_id: STRANGER, parts_details: [{ id: id(9), product_name: 'Foreign part', quantity: 1, unit_price: 5, total_price: 5 }] });
});
afterEach(() => {
  stop();
  w.sqlite.close();
  vi.unstubAllGlobals();
  for (const line of logger.lines) expect(JSON.stringify(line)).not.toMatch(/example\.test|Erika|Client [AB]|K-17|Example Design|agreed-by-phone/);
});

describe('switched off', () => {
  it('the portal pages and the form answer like unknown addresses to everybody; staff can still read and decide', async () => {
    await approvedOffice();
    flag(false);
    for (const who of EVERYBODY) for (const [m, path] of [['GET', ''], ['POST', '/project'], ['GET', `/quote?rfq=${RFQ}`]] as const) {
      const r = await call(w, m, `${FN}${path}`, m === 'POST' ? { client_name: 'x' } : undefined, who);
      const unknown = await call(w, m, `/functions/v1/no-such-name${path}`, m === 'POST' ? { client_name: 'x' } : undefined, who);
      expect([r.status, await r.text()]).toEqual([unknown.status, await unknown.text()]);
      expect(r.status).toBe(404);
    }
    expect((await apply()).status).toBe(404);
    expect((await offices())).toMatchObject({ enabled: false, items: [{ status: 'approved' }] });
  });

  it('is seeded off', () => {
    expect(w.sqlite.rows("SELECT enabled, value FROM feature_flags WHERE key = 'portal.design_office'")).toEqual([{ enabled: 0, value: '{}' }]);
  });
});

describe('the application', () => {
  it('stores the text for staff, sends no mail and tells the owner once a day without a word of it', async () => {
    expect(await apply()).toEqual({ status: 200, text: '{"ok":true}' });
    const known = await apply({ company: 'Somebody else' }, {}, 'b');
    expect(known).toEqual({ status: 200, text: '{"ok":true}' });
    await apply({ email: 'second@example.test' }, {}, 'c');
    expect((await offices()).items.map((i) => i.company).sort()).toEqual(['Example Design', 'Example Design']);
    expect(w.ports.mailer.sent).toEqual([]);
    const told = JSON.stringify(w.ports.telegram);
    expect(told.match(/A design office has applied/g)).toHaveLength(1);
    expect(told).toContain('https://www.micronshub.eu/dashboard/customers/design-offices');
    expect(told).not.toMatch(/Example Design|Erika|example\.test|bracket/);
  });

  it('refuses without the security check, over the limits and with wrong fields', async () => {
    expect(await apply({}, { chat: { ipKey: 'a'.repeat(64), verified: false } })).toEqual({ status: 403, text: '{"error":"verification_required"}' });
    expect((await apply({}, { chat: undefined })).status).toBe(404);
    expect((await apply({}, { endpoint: 'chat' })).status).toBe(404);
    expect(await apply({ email: 'x' })).toEqual({ status: 422, text: '{"error":"invalid","fields":["email"]}' });
    expect((await apply({ message: 'x'.repeat(9000) })).status).toBe(413);
    flag(true, { max_per_visitor_per_day: 1, max_per_day: 2 });
    await apply();
    expect(await apply()).toEqual({ status: 429, text: '{"error":"visitor_limit"}' });
    await apply({ email: 'second@example.test' }, {}, 'b');
    expect(await apply({ email: 'third@example.test' }, {}, 'c')).toEqual({ status: 429, text: '{"error":"day_limit"}' });
    expect(w.sqlite.rows('SELECT count(*) AS n FROM design_offices')[0].n).toBe(2);
  });
});

describe('the acceptance of the plan', () => {
  it('an approved office creates two client projects, forwards a quote and sees only its own data', async () => {
    await approvedOffice();
    expect(await state()).toMatchObject({ office: { company: 'Example Design' }, projects: [], ungrouped: expect.arrayContaining([expect.objectContaining({ id: RFQ, quote: true }), expect.objectContaining({ id: RFQ2, quote: false })]) });
    const a = (await post('/project', { client_name: 'Client A', reference: 'K-17' })).body.id!;
    const b = (await post('/project', { client_name: 'Client B' })).body.id!;
    expect((await post('/assign', { rfq_id: RFQ, project_id: a })).status).toBe(200);
    expect((await post('/assign', { rfq_id: RFQ2, project_id: b })).status).toBe(200);
    const s = await office();
    expect(s.projects.map((p) => [p.client_name, p.reference, p.requests.map((r) => r.number)]).sort()).toEqual([['Client A', 'K-17', ['RFQ-06122026-9']], ['Client B', null, ['RFQ-06122026-10']]]);
    expect(s.ungrouped).toEqual([]);
    expect(JSON.stringify(s)).not.toMatch(/Foreign|Other Ltd|RFQ-07122026|agreed-by-phone|terms_note|Erika/);

    // The PDF.
    const r = await pdf(RFQ);
    expect([r.status, r.headers.get('content-type'), r.headers.get('cache-control'), r.headers.get('content-disposition')]).toEqual([200, 'application/pdf', 'private, no-store', 'attachment; filename="Microns-Hub-RFQ-06122026-9.pdf"']);
    const text = await pdfText(new Uint8Array(await r.arrayBuffer()));
    for (const part of ['RFQ-06122026-9', 'Bracket', 'Aluminium 6082', '275']) expect(text, part).toContain(part);

    // The link of WP 9.4, by the functions the portal page uses.
    w.sqlite.exec("UPDATE feature_flags SET enabled = 1 WHERE key = 'portal.quote_share'");
    const made = await call(w, 'POST', '/rest/v1/rpc/quote_share_create', { p_rfq_id: RFQ, p_language: 'de' }, 'customer');
    expect(made.status).toBe(200);
    const [{ path }] = (await made.json()) as Array<{ path: string }>;
    const open = await w.db.rpc<Record<string, unknown>>('quote_share_open', { p_token_sha256: await tokenHash(path.split('#')[1]) });
    expect(open).toMatchObject({ state: 'open', total_net: 275 });
    expect(JSON.stringify(open)).not.toMatch(/Client A|K-17|Example/);
    // Grouping changes no request, and an order stays with the account.
    expect(w.sqlite.rows(`SELECT customer_id, status FROM rfqs WHERE id = '${RFQ}'`)).toEqual([{ customer_id: CUSTOMER, status: 'sent' }]);
  });

  it('a normal customer, a partner, staff, a visitor and another office see none of this, also with the right ids', async () => {
    await approvedOffice();
    const project = (await post('/project', { client_name: 'Client A' })).body.id!;
    await post('/assign', { rfq_id: RFQ, project_id: project });
    const before = JSON.stringify(await office());
    const tries: Array<[string, Record<string, unknown>]> = [
      ['/project-update', { id: project, client_name: 'taken' }], ['/project-delete', { id: project }], ['/assign', { rfq_id: RFQ, project_id: null }], ['/assign', { rfq_id: STRANGER_RFQ, project_id: project }], ['/assign', { rfq_id: RFQ, project_id: project }],
    ];
    for (const who of ['stranger', 'partner', 'staff', null] as const) {
      const answer = await call(w, 'GET', FN, undefined, who ?? undefined);
      if (who) expect(await answer.json(), who).toEqual({ v: 1, office: null });
      else expect(answer.status).toBe(401);
      for (const [path, body] of [...tries, ['/project', { client_name: 'x' }] as (typeof tries)[number]]) expect((await post(path, body, who)).status, `${who} ${path}`).toBe(who ? 404 : 401);
      expect((await pdf(RFQ, who)).status, String(who)).toBe(who ? 404 : 401);
    }
    // Another approved office.
    await apply({ email: 'stranger@example.test', company: 'Second Office' }, {}, 'b');
    const second = (await offices()).items.find((i) => i.email === 'stranger@example.test')!;
    await review({ id: second.id, action: 'status', status: 'approved', from: 'applied' });
    signIn('stranger');
    expect(await state('stranger')).toEqual({ v: 1, office: { company: 'Second Office' }, projects: [], ungrouped: [expect.objectContaining({ id: STRANGER_RFQ })] });
    for (const [path, body] of tries) expect((await post(path, body, 'stranger')).status, path).toBe(404);
    expect((await pdf(RFQ, 'stranger')).status).toBe(404);
    // And the first office with ids of the second.
    const theirs = (await post('/project', { client_name: 'Theirs' }, 'stranger')).body.id!;
    for (const [path, body] of [['/project-update', { id: theirs, client_name: 'x' }], ['/project-delete', { id: theirs }], ['/assign', { rfq_id: RFQ, project_id: theirs }], ['/assign', { rfq_id: STRANGER_RFQ, project_id: project }]] as typeof tries) expect((await post(path, body)).status, path).toBe(404);
    expect((await pdf(STRANGER_RFQ)).status).toBe(404);
    expect(JSON.stringify(await office())).toBe(before);
    expect(JSON.stringify(await office('stranger'))).toContain('Theirs');
    // Staff find neither office in the portal, and nobody but staff the review.
    for (const who of ['customer', 'stranger', 'partner', null] as const) {
      expect((await call(w, 'GET', REVIEW, undefined, who ?? undefined)).status).toBe(who ? 403 : 401);
      expect((await review({ id: second.id, action: 'status', status: 'ended', from: 'approved' }, who))[0]).toBe(who ? 403 : 401);
    }
    // Nor do the tables answer in the data API.
    for (const table of ['design_offices', 'design_office_projects', 'design_office_requests', 'design_office_attempts']) for (const who of EVERYBODY) {
      const r = await call(w, 'GET', `/rest/v1/${table}?select=*`, undefined, who);
      const body = await r.text();
      expect(r.status >= 400 || body === '[]', `${table} ${who}`).toBe(true);
    }
  });
});

describe('the status', () => {
  it('works only after the address is proven, and only staff move it', async () => {
    await apply();
    signIn('customer');
    expect(await state()).toEqual({ v: 1, office: null });
    const { id: officeId } = (await offices()).items[0];
    await review({ id: officeId, action: 'status', status: 'approved', from: 'applied' });
    signIn('customer', 'password');
    expect(await state()).toEqual({ v: 1, office: null });
    expect((await offices()).items[0].connected).toBe(false);
    signIn('customer');
    expect((await office()).office.company).toBe('Example Design');
    expect((await offices()).items[0].connected).toBe(true);
  });

  it('ended: everything of the office is gone from the portal, the projects stay and come back', async () => {
    const officeId = await approvedOffice();
    const project = (await post('/project', { client_name: 'Client A' })).body.id!;
    await post('/assign', { rfq_id: RFQ, project_id: project });
    expect(await review({ id: officeId, action: 'status', status: 'ended', from: 'applied' })).toEqual([409, 'changed_meanwhile']);
    expect(await review({ id: officeId, action: 'status', status: 'applied', from: 'approved' })).toEqual([409, 'changed_meanwhile']);
    expect(await review({ id: officeId, action: 'status', status: 'ended', from: 'approved' })).toEqual([200, 'ok']);
    expect(await state()).toEqual({ v: 1, office: null });
    expect((await post('/project-delete', { id: project })).status).toBe(404);
    expect((await pdf(RFQ)).status).toBe(404);
    expect((await offices()).items[0]).toMatchObject({ status: 'ended', projects: 1, terms_note: NOTE });
    await review({ id: officeId, action: 'status', status: 'approved', from: 'ended' });
    expect((await office()).projects[0].requests).toHaveLength(1);
  });

  it('a project can be changed and deleted; its requests stay; an office deleted by staff leaves them too', async () => {
    const officeId = await approvedOffice();
    const project = (await post('/project', { client_name: 'Client A', reference: 'K-17' })).body.id!;
    await post('/assign', { rfq_id: RFQ, project_id: project });
    expect((await post('/project-update', { id: project, client_name: 'Client B', reference: '' })).status).toBe(200);
    expect((await office()).projects[0]).toMatchObject({ client_name: 'Client B', reference: null });
    expect(await post('/project-update', { id: project, client_name: ' ' })).toMatchObject({ status: 422, body: { error: 'invalid' } });
    expect((await post('/assign', { rfq_id: RFQ, project_id: 'x' })).status).toBe(404);
    expect((await post('/assign', { rfq_id: RFQ })).status).toBe(404);
    expect((await office()).ungrouped.map((r) => r.id)).toEqual([RFQ2]);
    await post('/assign', { rfq_id: RFQ, project_id: null });
    expect((await office()).ungrouped).toHaveLength(2);
    await post('/assign', { rfq_id: RFQ, project_id: project });
    expect((await post('/project-delete', { id: project })).status).toBe(200);
    expect((await office()).ungrouped).toHaveLength(2);
    expect(await review({ id: officeId, action: 'delete' })).toEqual([200, 'ok']);
    expect(w.sqlite.rows('SELECT (SELECT count(*) FROM design_offices) AS o, (SELECT count(*) FROM rfqs) AS r')).toEqual([{ o: 0, r: 3 }]);
    expect(await review({ id: officeId, action: 'delete' })).toEqual([404, 'not_found']);
  });

  it('at most 200 projects', async () => {
    const officeId = await approvedOffice();
    await office();
    w.sqlite.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200) INSERT INTO design_office_projects (id, office_id, client_name) SELECT 'd1082000-0000-4000-8000-' || printf('%012d', i), '${officeId}', 'x' FROM n`);
    expect(await post('/project', { client_name: 'one more' })).toMatchObject({ status: 409, body: { error: 'too_many' } });
  });
});

describe('the PDF for passing on', () => {
  it('has no name of the customer or office, file, note, cost, VAT row or client name; every amount of the offer is there', async () => {
    await approvedOffice();
    await post('/project', { client_name: 'Client A', reference: 'K-17' });
    const text = await pdfText(new Uint8Array(await (await pdf(RFQ)).arrayBuffer()));
    expect(text).not.toMatch(/Example GmbH|Example Design|Erika|Anna|Muster|buyer@|example\.test|secret|note for staff|internal note|rule-|Client A|K-17|agreed|BILL TO|\bVAT 0|reverse charge|\{\w+\}|undefined|NaN/i);
    for (const s of ['Part 2', 'Laser cutting', 'Steel S235', '3 mm', '100.00', '40.00', '60.00', '35.00', '275.00', '180.00', 'Microns Hub DV']) expect(text, s).toContain(s);
  });

  it('is drawn in all 14 languages', async () => {
    const q = sharedQuote({ rfq_number: 'RFQ-06122026-9', currency: 'EUR', shipping_cost: 35 }, [{ product_name: 'Bracket', quantity: 2, unit_price: 3, total_price: 6 }, documentPart('dimensional_report', 40, 40), surchargePartOf(60)], '2027-01-05', null);
    const seen = new Set<string>();
    for (const lang of CUSTOMER_LANGUAGES) {
      const text = await pdfText((await renderForwardPdf(forwardInput(q, lang)!, new Date('2026-12-25T00:00:00Z'))).bytes);
      expect(text, lang).not.toMatch(/\{\w+\}|undefined|NaN|\uFFFD/);
      expect(text, lang).toContain('2027-01-05');
      seen.add(text);
    }
    expect(seen.size).toBe(14);
  });

  it('a quote without shipping has no shipping row, as on the shared page, and never "on request"', async () => {
    const text = async (shipping_cost: number) => {
      const q = sharedQuote({ rfq_number: 'RFQ-06122026-9', currency: 'EUR', shipping_cost }, [{ product_name: 'Bracket', quantity: 2, unit_price: 3, total_price: 6 }], '2027-01-05', null);
      return pdfText((await renderForwardPdf(forwardInput(q, 'en')!, new Date('2026-12-25T00:00:00Z'))).bytes);
    };
    const without = await text(0);
    expect(without).toMatch(/TOTAL \(EUR, net\)/);
    expect(without).not.toMatch(/on request|Shipping Cost/i);
    expect(await text(4)).toMatch(/Shipping Cost/i);
  });

  it('no quote for an agreement on confidentiality, for a request that is not open, or in another currency', async () => {
    await approvedOffice();
    expect((await pdf(RFQ2)).status).toBe(409);
    for (const bad of ['', 'x', id(999)]) expect((await pdf(bad)).status, bad).toBe(404);
    w.sqlite.exec(`UPDATE rfqs SET currency = 'USD' WHERE id = '${RFQ}'`);
    expect((await pdf(RFQ)).status).toBe(409);
    w.sqlite.exec(`UPDATE rfqs SET currency = 'EUR' WHERE id = '${RFQ}'`);
    const at = new Date().toISOString();
    await w.db.insert('nda_texts', { id: 'nda-v1.en', text_id: 'nda-v1', language: 'en', title: 'x', body: 'x', accept_label: 'x', approved_at: at });
    await w.db.insert('nda_acceptances', { id: id(20), consent_id: id(21), text_version: 'nda-v1.en', name: 'x', company: 'x', email: 'x@example.test', accepted_at: at });
    await w.db.insert('nda_requests', { rfq_id: RFQ, acceptance_id: id(20) });
    const r = await pdf(RFQ);
    expect([r.status, await r.json()]).toEqual([409, { error: 'nda' }]);
  });

  // The list of what may be printed. A field added to the shared quote or to the PDF fails here, so that somebody decides
  // whether an office may pass it on to its client.
  it('takes exactly the named fields', () => {
    const options = { lines: [{ part_id: P1, options: [{ qty: 10, speed: 'standard', unit_price: 10, line_total: 100, days: 21, cost: 1 }, { qty: 20, speed: 'standard', unit_price: 9, line_total: 180, days: 21, cost: 1 }] }], min_order_value: 240 };
    const q = sharedQuote({ rfq_number: 'RFQ-06122026-9', currency: 'EUR', shipping_cost: 1, target_price: 5, general_notes: 'x' } as never, [{ id: P1, product_name: 'Bracket', quantity: 10, unit_price: 10, total_price: 100, margin: 3, partner_cost: 4, target_price: 5, comments: 'x' }], '2027-01-05', options as never);
    expect(Object.keys(q).sort()).toEqual(['currency', 'lines', 'min_order_value', 'number', 'shipping', 'state', 'subtotal', 'total_net', 'valid_until']);
    const input = forwardInput({ ...q, new_field: 'LEAK', lines: q.lines.map((l) => ({ ...l, new_field: 'LEAK' })) } as never, 'en')!;
    expect(Object.keys(input).sort()).toEqual(['language', 'lines', 'offer_no', 'options', 'shipping', 'subtotal', 'total_net', 'valid_until']);
    for (const l of input.lines) expect(Object.keys(l).sort()).toEqual(['description', 'pos', 'product_name', 'qty', 'total', 'unit_price']);
    expect(Object.keys(input.options!).sort()).toEqual(['lines', 'minimum']);
    for (const l of input.options!.lines) {
      expect(Object.keys(l).sort()).toEqual(['options', 'pos', 'product_name']);
      for (const o of l.options) expect(Object.keys(o).sort()).toEqual(['days', 'line_total', 'qty', 'speed', 'unit_price']);
    }
    expect(JSON.stringify(input)).not.toContain('LEAK');
  });

  it('no other column of the request, the quote or the office reaches it, whatever tables hold later', async () => {
    await approvedOffice();
    await office();
    const keep: Record<string, string[]> = {
      rfqs: ['id', 'customer_id', 'tenant_id', 'status', 'rfq_number', 'currency', 'parts_details', 'shipping_cost', 'company_name', 'contact_first_name', 'contact_last_name'],
      quote_workflows: ['id', 'rfq_id', 'tenant_id', 'quote_version', 'status', 'pricing', 'offer_date', 'sent_at', 'currency'],
      design_offices: ['id', 'user_id', 'status'],
    };
    let filled = 0;
    for (const [table, fixed] of Object.entries(keep)) for (const { name } of (SCHEMA.tables as unknown as Record<string, { columns: Array<{ name: string }> }>)[table].columns) {
      if (fixed.includes(name)) continue;
      for (const v of [`'LEAK-${name}'`, `'{"LEAK":"LEAK-${name}"}'`, '987654']) {
        try {
          w.sqlite.exec(`UPDATE "${table}" SET "${name}" = ${v}`);
          filled += 1;
          break;
        } catch { /* a CHECK or a type: the next value */ }
      }
    }
    expect(filled).toBeGreaterThan(30);
    w.sqlite.exec(`UPDATE rfqs SET parts_details = json_set(parts_details, '$[0].LEAKkey', 'LEAK-part', '$[0].original_values.LEAKkey', 'LEAK-original', '$[0].target_price', '987654', '$[0].margin', 'LEAK-margin') WHERE id = '${RFQ}'`);
    w.sqlite.exec(`UPDATE quote_workflows SET pricing = json_set(pricing, '$.LEAKkey', 'LEAK-pricing', '$.lines[0].LEAKkey', 'LEAK-line', '$.vat', 'LEAK-vat')`);
    const r = await pdf(RFQ);
    expect(r.status).toBe(200);
    const text = await pdfText(new Uint8Array(await r.arrayBuffer()));
    expect(text).toContain('Bracket');
    expect(text).not.toMatch(/LEAK|987.?654/);
  });
});

describe('staff', () => {
  it('nothing but the review reads what was agreed, and no pricing, mail or draft file knows design offices', () => {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const files = ['ops/src', 'shared/src', 'site/src'].flatMap((d) => (readdirSync(`${root}${d}`, { recursive: true }) as string[]).filter((f) => /\.(ts|js)$/.test(f)).map((f) => `${d}/${f}`));
    const naming = (re: RegExp) => files.filter((f) => re.test(readFileSync(`${root}${f}`, 'utf8'))).sort();
    expect(naming(/terms_note/)).toEqual(['ops/src/data-plane/functions/design-office-review.ts', 'shared/src/business/design-office.ts', 'shared/src/data/schema.generated.ts']);
    expect(naming(/design_offices?\b/).filter((f) => /pricing|drafts|mail|orders|agents/.test(f))).toEqual([]);
  });

  it('a wrong action, a foreign id and a note that is too long are refused', async () => {
    const officeId = await approvedOffice();
    expect(await review({ id: officeId, action: 'x' })).toEqual([400, 'bad_action']);
    expect(await review({ id: 'x', action: 'delete' })).toEqual([404, 'not_found']);
    expect(await review({ id: officeId, action: 'note', terms_note: 'x'.repeat(2001) })).toEqual([422, 'invalid']);
    expect((await offices()).items[0].terms_note).toBe(NOTE);
  });
});

it('the weekly report counts offices, the SQL spot check says the same, and the ten-minute job deletes old ones with the switch off', async () => {
  const now = Date.now();
  const week = { start: new Date(now - 3_600_000).toISOString(), end: new Date(now + 3_600_000).toISOString() } as never;
  expect(await collectDesignOffices(w.db, week)).toBeNull();
  await approvedOffice();
  await apply({ email: 'second@example.test' }, {}, 'b');
  expect(await collectDesignOffices(w.db, week)).toEqual({ received: 2, waiting: 1, approved: 1, not_connected: 1 });
  await office();
  expect(await collectDesignOffices(w.db, week)).toMatchObject({ not_connected: 0 });
  const sql = readFileSync(new URL('../../../../scripts/roadmap/digest-figures.v2.sql', import.meta.url), 'utf8');
  const figures = w.sqlite.rows(sql.replaceAll("'now'", `'${new Date(now + 7 * DAY).toISOString()}'`)).filter((r) => String(r.figure).startsWith('design offices')).map((r) => [r.figure, r.value]).sort();
  expect(figures).toEqual([['design offices: applications in the week', '2'], ['design offices: approved (now)', '1'], ['design offices: approved, not signed in yet (now)', '0'], ['design offices: without a decision (now)', '1']]);
  flag(false);
  w.sqlite.exec("UPDATE design_offices SET created_at = '2020-01-01T00:00:00+00:00' WHERE status = 'applied'");
  const report = await dispatcherTick(w.env, {} as ScheduledController, { ports: w.ports });
  expect([report.design_offices_deleted, report.errors.includes('design_offices')]).toEqual([1, false]);
  expect((await offices()).items.map((i) => i.status)).toEqual(['approved']);
});
