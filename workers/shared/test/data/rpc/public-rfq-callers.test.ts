// The fields of create_public_rfq that belong to one sender each, all in one payload: target_price (the quote form, WP 9.4), assistant_request (roadmap WP 9.2),
// addin_handover (WP 10.6), replacement (WP 10.7), drawing_check (WP 10.1), and create_reorder_rfq (WP 8.1), which takes none
// of them. Each is honoured for its own sender only, and the source follows.
import { beforeEach, expect, it } from 'vitest';
import { createEngine } from '../../../src/data/engine';
import type { RpcEffect } from '../../../src/business/events';
import { sha256Hex } from '../../../src/sha256';
import type { DataPrincipal } from '../../../src/data/types';
import { addUser, ANON, makeWorld, SERVICE, user, type World } from './harness';

const UID = '10000000-0000-4000-8000-000000000001';
const CLAIM = '20000000-0000-4000-8000-000000000001';
const ORDER = '30000000-0000-4000-8000-000000000001';
const [TOKEN, KEY, CHECK] = ['T', 'K', 'C'].map((c) => c.repeat(43));
const REPLACEMENT = { safety: 'yes', rights: true, files: ['a.jpg'] };
const ALL = {
  contact_email: 'ada@customer.test', parts: [{ quantity: 2 }], assistant_request: CLAIM, addin_handover: `${TOKEN}.${KEY}`, drawing_check: CHECK,
  attribution: { channel: 'ai_assistant' }, reorder_of: 'PO-1', target_price: { amount: 5, basis: 'total' },
};

let w: World;
beforeEach(async () => {
  w = makeWorld();
  w.exec(`UPDATE "feature_flags" SET "enabled" = 1 WHERE "key" IN ('site.replacement_parts', 'quote.target_price')`);
  addUser(w, UID, 'ada@customer.test');
  const at = w.now.toISOString();
  const later = new Date(w.now.getTime() + 3_600_000).toISOString();
  await w.insert('assistant_requests', [{ id: CLAIM, day: at.slice(0, 10), ip_key: 'a', content_key: 'b', created_at: at }]);
  await w.rpc('addin_handover_begin', { p_token_sha256: await sha256Hex(TOKEN), p_files: [{ name: 'a.step', kind: 'step', size: 3, object: 'addin-handover/x/1.step' }], p_ip_key: 'a', p_limits: { ip_day: 2, day: 3 } });
  w.exec(`UPDATE "addin_handovers" SET "status" = 'ready', "visit_sha256" = '${await sha256Hex(KEY)}'`);
  await w.insert('drawing_checks', [{ id: '40000000-0000-4000-8000-000000000001', token_sha256: await sha256Hex(CHECK), day: at.slice(0, 10), ip_key: 'a', file_sha256: 'b', kind: 'pdf', language: 'en', status: 'done', run_id: '40000000-0000-4000-8000-000000000002', created_at: at, expires_at: later }]);
});

/** Which of the five took the request, and the source it was reported with. */
async function sent(name: string, args: Record<string, unknown>, who: DataPrincipal): Promise<{ linked: string[]; channel: unknown }> {
  const reported: RpcEffect[] = [];
  const engine = createEngine({ driver: w.db.driver, now: () => w.now, onEffects: (e) => void reported.push(...e) });
  await engine.rpc(name, args, w.ctx(who), who.kind === 'service' ? 'server' : 'rest');
  const id = w.rows('rfqs').at(-1)?.id;
  const linked = ['assistant_requests', 'addin_handovers', 'drawing_checks', 'replacement_requests', 'rfq_target_prices'].filter((t) => w.rows(t).some((row) => row.rfq_id === id));
  const source = reported.find((e) => e.kind === 'attribution');
  return { linked, channel: source?.kind === 'attribution' ? source.attribution.channel : null };
}
const send = (payload: Record<string, unknown>, who: DataPrincipal) => sent('create_public_rfq', { p_payload: payload }, who);

it.each([['a visitor', ANON], ['a signed-in customer', user(UID, 'ada@customer.test')]])('%s: never the claim or the source of the AI assistants', async (_n, who) => {
  expect(await send(ALL, who)).toEqual({ linked: ['addin_handovers', 'drawing_checks', 'rfq_target_prices'], channel: 'fusion_addin' });
});

it('without the files of the add-in the drawing check is the source', async () => {
  expect(await send({ ...ALL, addin_handover: `${TOKEN}.${'X'.repeat(43)}` }, ANON), 'the key of another tab').toEqual({ linked: ['drawing_checks', 'rfq_target_prices'], channel: 'drawing_check' });
});

it('microns-ops names the claim of an assistant', async () => {
  const { addin_handover: _a, drawing_check: _d, target_price: _t, ...payload } = ALL;
  expect(await send(payload, SERVICE)).toEqual({ linked: ['assistant_requests'], channel: 'ai_assistant' });
});

it.each([['a visitor', ANON], ['microns-ops', SERVICE]])('a replacement part of %s takes nothing of the others', async (_n, who) => {
  const { linked, channel } = await send({ ...ALL, replacement: REPLACEMENT, attribution: undefined }, who);
  expect([linked, channel]).toEqual([['replacement_requests'], 'replacement_part']);
});

it('a reorder takes none of them', async () => {
  await w.insert('customers', [{ id: '50000000-0000-4000-8000-000000000001', user_id: UID, email: 'ada@customer.test', company_name: 'Ada' }]);
  await w.insert('orders', [{ id: ORDER, customer_id: '50000000-0000-4000-8000-000000000001', po_number: 'PO-1', title: 'Order', status: 'delivered' }]);
  const args = { p_reorder_id: '60000000-0000-4000-8000-000000000001', p_order_id: ORDER, p_user_id: UID, p_order_number: 'PO-1', p_payload: { ...ALL, replacement: REPLACEMENT, attribution: undefined } };
  expect(await sent('create_reorder_rfq', args, SERVICE)).toEqual({ linked: [], channel: 'web_form' });
  expect(w.rows('reorders')).toHaveLength(1);
});
