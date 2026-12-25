// The read-only link to a quote (flag portal.quote_share, roadmap WP 9.4): who makes and ends it, what it answers in every
// state, and that nothing but the named fields leaves the server, whatever columns a table has. Every value is synthetic.
import { describe, expect, it } from 'vitest';
import { documentPart } from '../../../src/business/quality-docs';
import { surchargePartOf } from '../../../src/business/quote-options';
import { quoteMark, sharedQuote, tokenHash, type SharedQuote } from '../../../src/business/quote-share';
import { SCHEMA } from '../../../src/data/schema.generated';
import { addUser, ANON, attempt, makeWorld, user, type World } from './harness';

const id = (n: number) => `d9400000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [UID, OTHER, STAFF, PARTNER, CUST, CUST2, RFQ, QW, P1, P2] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(id);
type Row = Record<string, unknown>;
const DAY = 86_400_000;

const switchOn = (w: World, on = 1) => w.exec(`UPDATE "feature_flags" SET "enabled" = ${on} WHERE "key" = 'portal.quote_share'`);
const express = { offered: true, factor: 1.5, rule_id: 'rule-secret', days: 7, typed: [] };

async function quoted({ offer = true, on = true }: { offer?: boolean; on?: boolean } = {}): Promise<World> {
  const w = makeWorld();
  if (on) switchOn(w);
  addUser(w, UID, 'cust@example.test', ['customer']);
  addUser(w, OTHER, 'other@example.test', ['customer']);
  addUser(w, STAFF, 'staff@example.test', ['sales_rep']);
  await w.insert('customers', [{ id: CUST, email: 'cust@example.test', company_name: 'Examplia GmbH', user_id: UID, status: 'active' }, { id: CUST2, email: 'other@example.test', company_name: 'Other', user_id: OTHER, status: 'active' }]);
  const doc = documentPart('dimensional_report', 40, 40);
  await w.insert('rfqs', [{
    id: RFQ, company_name: 'Examplia GmbH', contact_first_name: 'Ada', contact_last_name: 'Lovelace', contact_email: 'ada@examplia.test', rfq_number: 'RFQ-06122026-9', title: 'RFQ-06122026-9 - Examplia GmbH', status: 'sent',
    customer_id: CUST, shipping_cost: 35, currency: 'EUR', total_amount: 275,
    parts_details: [
      { id: P1, product_name: 'Bracket', quantity: 10, unit_price: 10, total_price: 100, comments: 'note for staff', original_values: { processLabel: 'CNC milling', materialLabel: 'Aluminium', materialSubtypeLabel: '6082', surfaceTreatment: 'none', toleranceLabel: 'ISO 2768-m', comments: 'call me on +49 30 1234567', files: ['secret-drawing.pdf'] } },
      { id: P2, product_name: 'secret-plate.dxf', quantity: 2, unit_price: 20, total_price: 40, description: 'Process: Laser cutting\nMaterial: Steel S235\nThickness: 3 mm\nFile: secret-plate.dxf\nComments: for Examplia' },
      doc, surchargePartOf(60),
    ],
  }]);
  if (offer) {
    await w.insert('quote_workflows', [{
      id: QW, rfq_id: RFQ, quote_version: 1, workflow_instance_id: `quote-${RFQ}-v1`, status: 'sent', currency: 'EUR', total_amount: 275, sent_at: w.now.toISOString(), offer_date: '2026-12-06', quote_pdf_r2_key: `quotes/${RFQ}/v1/quote.pdf`,
      pricing: { v: 2, currency: 'EUR', subtotal: 180, min_order_surcharge: 60, shipping: 35, total_net: 275, complete: true, basis: { min_order_value: 240, shipping_flat: 35 }, lines: [
        { line_no: 1, part_id: P1, product_name: 'Bracket', qty: 10, unit_price: 10, line_total: 100, partner_cost: { cost: 'cost-secret' }, options: { offered: true, edited: false, calculator: [], breaks: [{ qty: 20, unit_price: 9, typed: false, calculator: null }], express } },
        { line_no: 2, part_id: P2, product_name: 'x', qty: 2, unit_price: 20, line_total: 40 },
        { line_no: 3, part_id: doc.id, product_name: 'x', qty: 1, unit_price: 40, line_total: 40, document: 'dimensional_report' },
      ] },
    }]);
  }
  return w;
}
const customer = (w: World) => w.ctx(user(UID, 'cust@example.test'), { customerIds: [CUST] });
const share = async (w: World, language = 'de') => ((await w.rpc('quote_share_create', { p_rfq_id: RFQ, p_language: language }, customer(w), 'rest')) as Row[])[0] as { path: string; last_day: string };
const state = async (w: World) => ((await w.rpc('quote_share_state', { p_rfq_id: RFQ }, customer(w), 'rest')) as Row[])[0];
const tokenOf = (path: string) => path.split('#')[1];
const open = async (w: World, token: string) => w.rpc('quote_share_open', { p_token_sha256: await tokenHash(token) });

describe('the link', () => {
  it('the flag is seeded off: no state, no link, and nothing is written', async () => {
    const w = await quoted({ on: false });
    expect(w.rows('feature_flags', '"key" = ?', 'portal.quote_share')[0]).toMatchObject({ enabled: false });
    expect(await state(w)).toBeUndefined();
    expect(await share(w)).toBeUndefined();
    expect(w.rows('quote_shares')).toEqual([]);
  });

  it('is made by the customer, ends with the last valid day, and only its hash is stored', async () => {
    const w = await quoted();
    expect(await state(w)).toEqual({ available: true, reason: null, last_day: '2026-12-20', active: false });
    const made = await share(w);
    expect(made.last_day).toBe('2026-12-20');
    expect(made.path).toMatch(/^\/quote\/shared\?lang=de#[A-Za-z0-9_-]{43}$/);
    const [row] = w.rows('quote_shares');
    expect(row).toMatchObject({ rfq_id: RFQ, token_sha256: await tokenHash(tokenOf(made.path)), expires_at: '2026-12-21T00:00:00+00:00' });
    expect(JSON.stringify(w.rows('quote_shares'))).not.toContain(tokenOf(made.path));
    expect(await state(w)).toEqual({ available: true, reason: null, last_day: '2026-12-20', active: true });
    w.now = new Date('2026-12-20T23:59:59Z');
    expect(await open(w, tokenOf(made.path))).toMatchObject({ state: 'open' });
    w.now = new Date('2026-12-21T00:00:00Z');
    expect(await open(w, tokenOf(made.path))).toBeNull();
    expect(await state(w)).toMatchObject({ available: false, reason: 'not_open', active: false });
  });

  it('nobody else makes, sees or ends it, and the reading function is not reachable from outside', async () => {
    const w = await quoted();
    await share(w);
    const others = [w.ctx(user(OTHER, 'other@example.test'), { customerIds: [CUST2] }), w.ctx(user(STAFF, 'staff@example.test'), { staff: true, roles: ['sales_rep'] }), w.ctx(user(PARTNER, 'p@example.test'), { partner: true, partnerIds: [id(30)] }), w.ctx(ANON)];
    for (const ctx of others) for (const name of ['quote_share_state', 'quote_share_create', 'quote_share_revoke']) {
      expect(await attempt(() => w.rpc(name, { p_rfq_id: RFQ }, ctx, 'rest')), name).toMatchObject({ error: {} });
    }
    for (const ctx of [customer(w), ...others]) expect(await attempt(() => w.rpc('quote_share_open', { p_token_sha256: 'a'.repeat(64) }, ctx, 'rest'))).toMatchObject({ error: {} });
    expect(w.rows('quote_shares')).toHaveLength(1);
  });

  it('a new link ends the old one; switching off ends it, also while the flag is off', async () => {
    const w = await quoted();
    const [a, b] = [tokenOf((await share(w)).path), tokenOf((await share(w)).path)];
    expect(await open(w, a)).toBeNull();
    expect(await open(w, b)).toMatchObject({ state: 'open' });
    switchOn(w, 0);
    expect(await open(w, b)).toBeNull();
    expect(await w.rpc('quote_share_revoke', { p_rfq_id: RFQ }, customer(w), 'rest')).toEqual([{ revoked: true }]);
    switchOn(w);
    expect(await open(w, b)).toBeNull();
    expect(await w.rpc('quote_share_revoke', { p_rfq_id: RFQ }, customer(w), 'rest')).toEqual([{ revoked: false }]);
  });

  it('the hash of another kind of token opens nothing', async () => {
    const w = await quoted();
    const token = tokenOf((await share(w)).path);
    const { sha256Hex } = await import('../../../src/sha256');
    for (const h of [await sha256Hex(token), token, '', null, 'x'.repeat(64)]) expect(await attempt(() => w.rpc('quote_share_open', { p_token_sha256: h }))).toSatisfy((r: unknown) => r === null || 'error' in (r as Row));
  });

  it('a quote sent by hand has no stored validity: 14 days from the link, and no date on the page', async () => {
    const w = await quoted({ offer: false });
    const made = await share(w, 'x"y');
    expect(made).toMatchObject({ last_day: '2026-12-20', path: expect.stringContaining('lang=en#') });
    expect(await open(w, tokenOf(made.path))).toMatchObject({ state: 'open', valid_until: null, min_order_value: null });
    w.now = new Date(w.now.getTime() + 15 * DAY);
    expect(await open(w, tokenOf(made.path))).toBeNull();
  });

  it('no link for a request with a non-disclosure agreement; one added later ends the link', async () => {
    const w = await quoted();
    const token = tokenOf((await share(w)).path);
    const at = w.now.toISOString();
    await w.insert('nda_texts', [{ id: 'nda-v1.en', text_id: 'nda-v1', language: 'en', title: 'x', body: 'x', accept_label: 'x', approved_at: at }]);
    await w.insert('nda_acceptances', [{ id: id(20), consent_id: id(21), text_version: 'nda-v1.en', name: 'Ada', company: 'Example', email: 'ada@example.test', accepted_at: at }]);
    await w.insert('nda_requests', [{ rfq_id: RFQ, acceptance_id: id(20) }]);
    expect(await open(w, token)).toBeNull();
    expect(await state(w)).toMatchObject({ available: false, reason: 'nda', active: false });
    expect(await attempt(() => share(w))).toEqual({ error: { code: 'P0001', message: 'This quote cannot be shared.' } });
  });

  it('a request without a price or not sent cannot be shared', async () => {
    const w = await quoted();
    for (const status of ['draft', 'received', 'approved', 'rejected']) {
      w.exec(`UPDATE "rfqs" SET "status" = '${status}'`);
      expect(await attempt(() => share(w)), status).toMatchObject({ error: { code: 'P0001' } });
    }
    w.exec(`UPDATE "rfqs" SET "status" = 'sent', "parts_details" = '[{"id":"p","quantity":2,"unit_price":0,"total_price":0}]'`);
    expect(await attempt(() => share(w))).toMatchObject({ error: { code: 'P0001' } });
  });

  it('goes with the request, and the clean-up deletes it 30 days after its end', async () => {
    const w = await quoted();
    await share(w);
    w.now = new Date('2027-01-19T00:00:00Z');
    await w.rpc('agent_retention_purge');
    expect(w.rows('quote_shares')).toHaveLength(1);
    w.now = new Date('2027-01-21T00:00:00Z');
    await w.rpc('agent_retention_purge');
    expect(w.rows('quote_shares')).toEqual([]);
  });
});

describe('what it answers', () => {
  const PRICE = /unit_price|total|line/;

  it('accepted: one word, no prices; declined, a new version, a changed quantity, price or shipping: closed', async () => {
    const changes: Array<[string, string]> = [
      ['accepted', `UPDATE "rfqs" SET "status" = 'approved'`],
      ['closed', `UPDATE "rfqs" SET "status" = 'rejected'`],
      ['closed', `UPDATE "rfqs" SET "status" = 'received'`],
      ['closed', `UPDATE "rfqs" SET "shipping_cost" = 36`],
      ['closed', `UPDATE "rfqs" SET "parts_details" = json_set("parts_details", '$[0].unit_price', 11)`],
      ['closed', `UPDATE "rfqs" SET "parts_details" = json_set("parts_details", '$[0].quantity', 11)`],
      ['closed', `UPDATE "quote_workflows" SET "id" = '${id(40)}'`],
    ];
    for (const [expected, sql] of changes) {
      const w = await quoted();
      const token = tokenOf((await share(w)).path);
      w.exec(sql);
      const answer = await open(w, token);
      expect(answer, sql).toEqual({ state: expected });
      expect(JSON.stringify(answer)).not.toMatch(PRICE);
      if (expected === 'closed') expect(await state(w)).toMatchObject({ active: false });
    }
  });

  it('a corrected part name is not a new quote', async () => {
    const w = await quoted();
    const token = tokenOf((await share(w)).path);
    w.exec(`UPDATE "rfqs" SET "parts_details" = json_set("parts_details", '$[0].product_name', 'Bracket left')`);
    expect(((await open(w, token)) as SharedQuote).lines[0].name).toBe('Bracket left');
  });

  it('a quote with choices, a quality document and a surcharge: every amount of the offer, no file name, no note', async () => {
    const w = await quoted();
    expect(await open(w, tokenOf((await share(w)).path))).toEqual({
      state: 'open', number: 'RFQ-06122026-9', currency: 'EUR', valid_until: '2026-12-20', subtotal: 240, shipping: 35, total_net: 275, min_order_value: 240,
      lines: [
        { kind: 'part', name: 'Bracket', specs: ['CNC milling', 'Aluminium 6082', 'ISO 2768-m'], thickness: null, quantity: 10, unit_price: 10, total_price: 100, options: [
          { qty: 10, speed: 'standard', unit_price: 10, line_total: 100, days: 21 }, { qty: 20, speed: 'standard', unit_price: 9, line_total: 180, days: 21 },
          { qty: 10, speed: 'express', unit_price: 15, line_total: 150, days: 7 }, { qty: 20, speed: 'express', unit_price: 13.5, line_total: 270, days: 7 },
        ] },
        { kind: 'part', name: null, specs: ['Laser cutting', 'Steel S235'], thickness: '3', quantity: 2, unit_price: 20, total_price: 40 },
        { kind: 'dimensional_report', name: null, specs: [], thickness: null, quantity: 1, unit_price: 40, total_price: 40 },
        { kind: 'surcharge', name: null, specs: [], thickness: null, quantity: 1, unit_price: 60, total_price: 60 },
      ],
    });
  });

  it('names and materials with an address, a phone number, the customer or a file in them are left out', () => {
    const rfq = { company_name: 'Examplia GmbH', contact_first_name: 'Ada', contact_last_name: 'Lovelace' };
    for (const product_name of ['Flange for Examplia', 'ask ada@examplia.test', 'www.examplia.test/x', 'call +49 30 1234567', 'Lovelace holder', 'plate_v3.STEP', 'a.pdf (rev 2)', '', null, 5, { a: 1 }, 'Part 1 RFQ-06122026-9-1', 'Part 3']) {
      const q = sharedQuote(rfq, [{ product_name, original_values: { material: product_name } }], null, null);
      expect(q.lines[0].name, String(product_name)).toBeNull();
      if (typeof product_name === 'string' && !product_name.startsWith('Part')) expect(q.lines[0].specs, product_name).toEqual([]);
    }
    expect(sharedQuote(rfq, [{ product_name: 'x'.repeat(500) }], null, null).lines[0].name).toHaveLength(120);
    expect(sharedQuote({ ...rfq, rfq_number: 'Examplia 1', currency: 'x' }, [], null, null)).toMatchObject({ number: null, currency: 'EUR' });
  });

  it('texts and names of any length take no time: whoever has the link can open it again and again', () => {
    const N = 100_000;
    const rfq = { company_name: `x${' '.repeat(N)}x`, contact_first_name: 'a-'.repeat(N), contact_last_name: ', '.repeat(N) };
    const long = ['a-', 'a.', '1-', '0', '01 ', '+1 ', 'a@', '@a.', '.step', '1.1.2000'].map((s) => s.repeat(N));
    const parts = [
      ...long.map((s) => ({ product_name: s, original_values: { processLabel: s, materialLabel: s, toleranceLabel: s, thickness: s } })),
      ...long.map((s) => ({ product_name: s, description: `Material: ${s}\nThickness: 5${' '.repeat(N)}x` })),
    ];
    // Computing time of this process, not the clock: a busy machine lets it wait. About 0.3 s; without the limits one long
    // company name alone takes more than 20 s.
    const start = process.cpuUsage();
    expect(sharedQuote(rfq, parts, null, null).lines).toHaveLength(parts.length);
    expect(process.cpuUsage(start).user / 1000).toBeLessThan(5000);
  }, 60_000);

  it('a text cut for the page is searched beyond the cut', () => {
    const rfq = { company_name: 'Examplia GmbH' };
    for (const tail of ['ask ada@examplia.test', 'for Examplia']) {
      expect(sharedQuote(rfq, [{ product_name: `${'flange '.repeat(16)}${tail}` }], null, null).lines[0].name).toBeNull();
    }
  });
});

// The rule of the package: the page shows named fields. Here every text column of the tables behind it, and unknown keys in
// every JSON object, hold a mark; a column added later is filled as well, so it fails here before it reaches a colleague.
it('no other column and no unknown key reaches the answer', async () => {
  const w = await quoted();
  const token = tokenOf((await share(w)).path);
  const keep: Record<string, string[]> = {
    rfqs: ['id', 'customer_id', 'tenant_id', 'status', 'rfq_number', 'currency', 'parts_details', 'shipping_cost', 'company_name', 'contact_first_name', 'contact_last_name'],
    quote_workflows: ['id', 'rfq_id', 'tenant_id', 'quote_version', 'status', 'pricing', 'offer_date', 'sent_at', 'currency'],
  };
  let filled = 0;
  for (const [table, fixed] of Object.entries(keep)) {
    for (const { name: column } of (SCHEMA.tables as unknown as Record<string, { columns: Array<{ name: string }> }>)[table].columns) {
      if (fixed.includes(column)) continue;
      for (const value of [`'LEAK-${table}-${column}'`, `'{"LEAK":"LEAK-${table}-${column}"}'`, '987654']) {
        try {
          w.exec(`UPDATE "${table}" SET "${column}" = ${value}`);
          filled += 1;
          break;
        } catch { /* a CHECK or a type: try the next value */ }
      }
    }
  }
  expect(filled).toBeGreaterThan(30);
  w.exec(`UPDATE "rfqs" SET "company_name" = 'LEAKCOMPANY', "contact_first_name" = 'LEAKFIRST', "contact_last_name" = 'LEAKLAST',
    "parts_details" = json_set("parts_details", '$[0].LEAK', 'LEAK', '$[0].cost', 987654, '$[0].notes', 'LEAK', '$[0].original_values.LEAK', 'LEAK', '$[0].original_values.comments', 'LEAK', '$[2].LEAK', 'LEAK')`);
  w.exec(`UPDATE "quote_workflows" SET "pricing" = json_set("pricing", '$.LEAK', 'LEAK', '$.margin', 987654, '$.lines[0].LEAK', 'LEAK', '$.lines[0].options.LEAK', 'LEAK', '$.lines[0].options.breaks[0].LEAK', 'LEAK')`);
  const answer = (await open(w, token)) as SharedQuote;
  expect(answer.state).toBe('open');
  expect(JSON.stringify(answer)).not.toMatch(/LEAK|987654|secret|@|Examplia|Ada|staff/i);
  expect(Object.keys(answer).sort()).toEqual(['currency', 'lines', 'min_order_value', 'number', 'shipping', 'state', 'subtotal', 'total_net', 'valid_until']);
  expect(Object.keys(answer.lines[0]).sort()).toEqual(['kind', 'name', 'options', 'quantity', 'specs', 'thickness', 'total_price', 'unit_price']);
  expect(Object.keys(answer.lines[0].options![0]).sort()).toEqual(['days', 'line_total', 'qty', 'speed', 'unit_price']);
});

it('the mark follows version, quantities, prices and shipping only', async () => {
  const parts = [{ id: 'a', quantity: 1, unit_price: 2, total_price: 2 }];
  const mark = await quoteMark('v', parts, 5);
  expect(await quoteMark('v', [{ ...parts[0], unit_price: '2', product_name: 'n' }], '5')).toBe(mark);
  for (const other of [quoteMark('w', parts, 5), quoteMark('v', parts, 6), quoteMark('v', [...parts, ...parts], 5), quoteMark('v', [{ ...parts[0], quantity: 2 }], 5)]) expect(await other).not.toBe(mark);
});
