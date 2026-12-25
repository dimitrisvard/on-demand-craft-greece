// What the RPCs report to the host (engine option onEffects, roadmap WP 1.1) and the append-only tables. Synthetic
// data only (G7-6).

import { describe, expect, it, vi } from 'vitest';
import type { RpcEffect } from '../../../src/business/events';
import { createEngine } from '../../../src/data/engine';
import { ANON, attempt, makeWorld, type World } from './harness';

const RFQ = '30000000-0000-4000-8000-000000000001';
const MAIL = '40000000-0000-4000-8000-000000000001';

function world(onEffects?: (e: readonly RpcEffect[]) => void | Promise<void>): { w: World; seen: RpcEffect[] } {
  const seen: RpcEffect[] = [];
  const w = makeWorld();
  (w as { engine: unknown }).engine = createEngine({ driver: w.db.driver, now: () => w.now, onEffects: onEffects ?? ((e) => void seen.push(...e)) });
  return { w, seen };
}
const summary = (seen: RpcEffect[]) => seen.map((e) => (e.kind === 'event' ? e.event.type : `attribution:${e.attribution.channel}`));
const PAYLOAD = { company_name: 'Example', contact_email: 'a@example.test', language: 'de', parts: [{ quantity: 1 }] };
const rfqRow = (status: string) => ({ id: RFQ, company_name: 'Example', rfq_number: 'RFQ-1', status, parts_details: [{ quantity: 1, unit_price: 5, total_price: 5 }] });

describe('new requests', () => {
  it('the form reports its cleaned source and the arrival; an old tab without fields works as before', async () => {
    const { w, seen } = world();
    const attribution = { landing_path: '/de/x?a=1', referrer_host: 'www.google.com', gclid: 'Cj0KCQiA_abc-123', channel: 'phone' };
    const [r] = (await w.rpc('create_public_rfq', { p_payload: { ...PAYLOAD, attribution } }, w.ctx(ANON), 'rest')) as Array<{ id: string }>;
    expect(seen).toEqual([
      { kind: 'attribution', attribution: { subject_type: 'rfq', subject_id: r.id, channel: 'web_form', language: 'de', landing_path: '/de/x', referrer_host: 'www.google.com', utm_source: null, utm_medium: null, utm_campaign: null, gclid: 'Cj0KCQiA_abc-123', first_seen_at: null } },
      { kind: 'event', event: { type: 'rfq_received', subject_type: 'rfq', subject_id: r.id, payload: { channel: 'web_form', parts: 1 }, key: `rfq_received:${r.id}` } },
    ]);
    for (const odd of [undefined, null, 'x', [1]]) {
      seen.length = 0;
      await w.rpc('create_public_rfq', { p_payload: { ...PAYLOAD, attribution: odd } }, w.ctx(ANON), 'rest');
      expect(summary(seen)).toEqual(['attribution:web_form', 'rfq_received']);
    }
  });

  it('only the server links a request to a call of the quote tool for AI assistants, once (roadmap WP 9.2)', async () => {
    const { w } = world();
    const id = '50000000-0000-4000-8000-000000000001';
    await w.insert('assistant_requests', [{ id, day: '2026-01-01', ip_key: 'k', content_key: 'c', created_at: w.now.toISOString() }]);
    const send = async (ctx?: ReturnType<World['ctx']>) => ((await w.rpc('create_public_rfq', { p_payload: { ...PAYLOAD, assistant_request: id } }, ctx)) as Array<{ id: string }>)[0].id;
    await send(w.ctx(ANON));
    expect(w.rows('assistant_requests')[0].rfq_id).toBeNull();
    const first = await send();
    await send();
    expect(w.rows('assistant_requests')[0].rfq_id).toBe(first);
  });

  it('a refused request reports nothing; a failing or throwing host never fails the call', async () => {
    const { w, seen } = world();
    await attempt(() => w.rpc('create_public_rfq', { p_payload: {} }, w.ctx(ANON), 'rest'));
    expect(seen).toEqual([]);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const fail of [() => { throw new Error('x'); }, async () => { throw new Error('x'); }]) {
      const f = world(fail);
      expect(await f.w.rpc('create_public_rfq', { p_payload: PAYLOAD }, f.w.ctx(ANON), 'rest')).toHaveLength(1);
    }
    vi.restoreAllMocks();
  });

  it('the e-mail intake reports once, with its source or the channel the caller names', async () => {
    const { w, seen } = world();
    const mail = (id: string) => ({ id, message_id: `<${id}@example.test>`, message_id_sha256: id.replaceAll('-', '').padEnd(64, '0'), mailbox: 'rfq', from_email: 'a@example.test', received_at: '2026-12-06T09:00:00Z' });
    const second = MAIL.replace(/1$/, '2');
    await w.insert('inbound_emails', [mail(MAIL), mail(second)]);
    await w.rpc('create_email_rfq', { p_inbound_email_id: MAIL, p_payload: PAYLOAD, p_source: 'email' });
    await w.rpc('create_email_rfq', { p_inbound_email_id: MAIL, p_payload: PAYLOAD, p_source: 'email' });
    expect(summary(seen)).toEqual(['attribution:email', 'rfq_received']);
    seen.length = 0;
    await w.rpc('create_email_rfq', { p_inbound_email_id: second, p_payload: { ...PAYLOAD, attribution: { channel: 'directory' } }, p_source: 'email' });
    expect(summary(seen)).toEqual(['attribution:directory', 'rfq_received']);
  });
});

describe('orders', () => {
  it('a quoted request becomes an order: order_created and quote_won, once', async () => {
    const { w, seen } = world();
    await w.insert('rfqs', rfqRow('sent'));
    const staff = w.ctx({ kind: 'user', uid: '10000000-0000-4000-8000-000000000001', email: null, sessionId: '99999999-0000-4000-8000-000000000001' }, { staff: true });
    const [o] = (await w.rpc('quote_accept', { p_rfq_id: RFQ }, staff, 'rest')) as Array<{ order_id: string }>;
    await w.rpc('quote_accept', { p_rfq_id: RFQ }, staff, 'rest');
    expect(summary(seen)).toEqual(['order_created', 'quote_won']);
    expect(seen[1]).toMatchObject({ event: { subject_id: RFQ, payload: { order_id: o.order_id }, key: `quote_won:${RFQ}` } });
  });

  it('a quoted request marked as received wins as well, by its price or by its e-mailed quote; an approved one was won before', async () => {
    const { w, seen } = world();
    const staff = w.ctx({ kind: 'user', uid: '10000000-0000-4000-8000-000000000001', email: null, sessionId: '99999999-0000-4000-8000-000000000001' }, { staff: true });
    const create = async (n: number, row: Record<string, unknown>, sentAt?: string) => {
      const id = RFQ.replace(/1$/, String(n));
      await w.insert('rfqs', { ...rfqRow('received'), ...row, id, rfq_number: `RFQ-${n}` });
      if (sentAt) await w.insert('quote_workflows', { rfq_id: id, quote_version: 1, workflow_instance_id: `quote-${id}-v1`, sent_at: sentAt });
      seen.length = 0;
      await w.rpc('order_create_from_rfq', { p_rfq_id: id }, staff, 'rest');
      return summary(seen);
    };
    expect(await create(1, {})).toEqual(['order_created', 'quote_won']);
    expect(await create(2, { parts_details: [] })).toEqual(['order_created']);
    expect(await create(3, { parts_details: [] }, '2026-11-01T09:00:00Z')).toEqual(['order_created', 'quote_won']);
    expect(await create(4, { status: 'approved' }, '2026-11-01T09:00:00Z')).toEqual(['order_created']);
  });

  it('an order without a quote wins nothing; a declined quote is lost once', async () => {
    const { w, seen } = world();
    const staff = w.ctx({ kind: 'user', uid: '10000000-0000-4000-8000-000000000001', email: null, sessionId: '99999999-0000-4000-8000-000000000001' }, { staff: true });
    await w.insert('rfqs', rfqRow('draft'));
    await w.rpc('order_create_from_rfq', { p_rfq_id: RFQ }, staff, 'rest');
    expect(summary(seen)).toEqual(['order_created']);
    seen.length = 0;
    const other = RFQ.replace(/1$/, '2');
    await w.insert('rfqs', { ...rfqRow('sent'), id: other, rfq_number: 'RFQ-2' });
    await w.rpc('quote_decline', { p_rfq_id: other }, staff, 'rest');
    await w.rpc('quote_decline', { p_rfq_id: other }, staff, 'rest');
    expect(summary(seen)).toEqual(['quote_lost']);
  });
});

describe('append-only tables', () => {
  it('consents and business_events refuse a change, consents also a delete, for the service principal too', async () => {
    const { w } = world();
    const [c] = await w.insert('consents', { email: 'a@example.test', purpose: 'marketing_email', granted: true, source: 'quote_form', text_version: 'v1' });
    const [e] = await w.insert('business_events', { type: 'quote_won', subject_type: 'rfq', subject_id: RFQ, event_key: 'k' });
    expect(await attempt(() => w.update('consents', { granted: false }, { id: c.id as string }))).toMatchObject({ error: { code: '42501' } });
    expect(await attempt(() => w.remove('consents', { id: c.id as string }))).toMatchObject({ error: { code: '42501' } });
    expect(await attempt(() => w.update('business_events', { type: 'quote_lost' }, { id: e.id as string }))).toMatchObject({ error: { code: '42501' } });
    expect(w.rows('consents')).toHaveLength(1);
    expect(w.rows('consents')[0].granted).toBe(true);
  });
});

describe('retention', () => {
  it('the purge clears click ids after 90 days and removes the source of deleted requests; its answer keeps its shape', async () => {
    const { w } = world();
    const days = (n: number) => new Date(w.now.getTime() - n * 86_400_000).toISOString();
    const row = (subject_id: string, age: number) => ({ subject_type: 'rfq', subject_id, channel: 'web_form', landing_path: '/de', gclid: 'Cj0KCQiA_abc-123', created_at: days(age) });
    const second = RFQ.replace(/1$/, '2');
    await w.insert('rfqs', [rfqRow('draft'), { ...rfqRow('draft'), id: second, rfq_number: 'RFQ-2' }]);
    await w.insert('lead_attribution', [row(RFQ, 91), row(second, 89), row(RFQ.replace(/1$/, '3'), 1)]);
    expect(await w.rpc('agent_retention_purge', {})).toEqual({ runs_deleted: 0, emails_deleted: 0, excerpts_cleared: 0, run_outputs_cleared: 0 });
    expect(w.rows('lead_attribution').map((r) => [r.subject_id, r.landing_path, r.gclid])).toEqual([[RFQ, '/de', null], [second, '/de', 'Cj0KCQiA_abc-123']]);
  });

  it('the purge deletes closed drafts after 13 months and the drafts of deleted requests; open ones stay', async () => {
    const { w } = world();
    await w.insert('rfqs', [rfqRow('draft')]);
    const old = new Date(w.now.getTime() - 400 * 86_400_000).toISOString();
    const draft = (dedupe_key: string, o: Record<string, unknown>) => ({ dedupe_key, channel: 'test', source: 'test', title: 't', body: 'b', status: 'sent', expires_at: old, subject_type: null, subject_id: null, created_at: w.now.toISOString(), ...o });
    await w.insert('drafts', [
      draft('old', { created_at: old }), draft('old-open', { created_at: old, status: 'pending' }), draft('new', {}),
      draft('gone', { subject_type: 'rfq', subject_id: RFQ.replace(/1$/, '3') }), draft('kept', { subject_type: 'rfq', subject_id: RFQ }),
    ]);
    await w.rpc('agent_retention_purge', {});
    expect(w.rows('drafts').map((r) => r.dedupe_key).sort()).toEqual(['kept', 'new', 'old-open']);
  });

  it('the purge deletes companies that did not answer after 90 days, the others after 13 months, each with its drafts (roadmap WP 6.2)', async () => {
    const { w } = world();
    const at = (days: number) => new Date(w.now.getTime() - days * 86_400_000).toISOString();
    const ids: Record<string, string> = Object.fromEntries(['silent-old', 'silent-new', 'answered', 'answered-old'].map((s, i) => [s, `0e000000-0000-4000-8000-00000000000${i}`]));
    const row = (name: string, days: number, status: string) => ({ id: ids[name], domain: `${name}.example`, source: 'company_leads', company_name: name, country: 'GB', language: 'en', status, created_at: at(days) });
    await w.insert('outreach_prospects', [row('silent-old', 91, 'closed'), row('silent-new', 89, 'followed_up'), row('answered', 91, 'replied'), row('answered-old', 400, 'replied')]);
    await w.insert('outreach_suppressions', [{ domain: 'silent-old.example', reason: 'contacted' }]);
    await w.insert('drafts', [
      ...['silent-old', 'silent-new'].map((s) => ({ channel: 'outreach_email', source: 'outreach', dedupe_key: s, status: 'approved', title: s, body: 'x', subject_type: 'outreach_prospect', subject_id: ids[s], expires_at: at(0) })),
      { channel: 'reddit_reply', source: 'x', dedupe_key: 'other', status: 'pending', title: 'other', body: 'x', expires_at: at(0) },
    ]);
    await w.rpc('agent_retention_purge', {});
    expect(w.rows('outreach_prospects').map((r) => r.company_name).sort()).toEqual(['answered', 'silent-new']);
    expect(w.rows('drafts').map((r) => r.title).sort()).toEqual(['other', 'silent-new']);
    expect(w.rows('outreach_suppressions')).toHaveLength(1);
  });

  it('the purge deletes companies of the radar after 180 days (roadmap WP 10.2)', async () => {
    const { w } = world();
    const row = (name: string, days: number) => ({ source: 'ted_awards', source_ref: name, company_name: name, company_key: name, country: 'SE', status: 'drafted', created_at: new Date(w.now.getTime() - days * 86_400_000).toISOString() });
    await w.insert('radar_companies', [row('old', 181), row('new', 179)]);
    await w.rpc('agent_retention_purge', {});
    expect(w.rows('radar_companies').map((r) => r.company_name)).toEqual(['new']);
  });

  it('the purge deletes a fair 30 days after its last day, with its companies and only them; deleting a fair by hand does the same (roadmap WP 10.3)', async () => {
    const { w } = world();
    const day = (n: number) => new Date(w.now.getTime() + n * 86_400_000).toISOString();
    const ids = ['0f000000-0000-4000-8000-000000000001', '0f000000-0000-4000-8000-000000000002', '0f000000-0000-4000-8000-000000000003'];
    await w.insert('radar_fairs', [-31, -29, 60].map((n, i) => ({ id: ids[i], name: `F${i}`, place: 'Lyon', country: 'FR', starts_on: day(n - 2).slice(0, 10), ends_on: day(n).slice(0, 10) })));
    const row = (name: string, source: string, ref: string, days: number) => ({ source, source_ref: ref, company_name: name, company_key: name, country: 'FR', created_at: day(-days) });
    await w.insert('radar_companies', [row('over', 'fairs', ids[0], 5), row('waits', 'fairs', ids[1], 200), row('soon', 'fairs', ids[2], 1), row('grant', 'grants', ids[0], 5)]);
    await w.rpc('agent_retention_purge', {});
    expect(w.rows('radar_fairs').map((r) => r.name).sort()).toEqual(['F1', 'F2']);
    expect(w.rows('radar_companies').map((r) => r.company_name).sort()).toEqual(['grant', 'soon', 'waits']);
    await w.remove('radar_fairs', { id: ids[2] });
    expect(w.rows('radar_companies').map((r) => r.company_name).sort()).toEqual(['grant', 'waits']);
  });

  it('the purge deletes calls of the quote tool for AI assistants after 30 days, not their requests (roadmap WP 9.2)', async () => {
    const { w } = world();
    const row = (key: string, days: number) => ({ id: crypto.randomUUID(), day: '2026-01-01', ip_key: 'k', content_key: key, created_at: new Date(w.now.getTime() - days * 86_400_000).toISOString() });
    await w.insert('assistant_requests', [row('old', 31), row('new', 29)]);
    await w.rpc('agent_retention_purge', {});
    expect(w.rows('assistant_requests').map((r) => r.content_key)).toEqual(['new']);
  });

  it('the purge deletes readings of files after 90 days, not their requests; deleting a request deletes its reading (roadmap WP 11)', async () => {
    const { w } = world();
    const second = RFQ.replace(/1$/, '2');
    const row = (rfq_id: string, days: number) => ({ rfq_id, reading: { v: 1, notes: 'x' }, created_at: new Date(w.now.getTime() - days * 86_400_000).toISOString() });
    await w.insert('rfqs', [rfqRow('draft'), { ...rfqRow('draft'), id: second, rfq_number: 'RFQ-2' }]);
    await w.insert('rfq_file_readings', [row(RFQ, 91), row(second, 89)]);
    await w.rpc('agent_retention_purge', {});
    expect(w.rows('rfq_file_readings').map((r) => r.rfq_id)).toEqual([second]);
    expect(w.rows('rfqs')).toHaveLength(2);
    await w.remove('rfqs', { id: second });
    expect(w.rows('rfq_file_readings')).toEqual([]);
  });

  it('the purge clears the excerpts of model answers after 90 days and deletes the rows after 13 months (roadmap WP 9.3)', async () => {
    const { w } = world();
    const row = (question_id: string, days: number) => ({ iso_week: '2026-W01', question_id, language: 'en', try_no: 1, tries: 1, model: 'm', named: false, excerpt: 'text', created_at: new Date(w.now.getTime() - days * 86_400_000).toISOString() });
    await w.insert('ai_visibility_answers', [row('gone', 400), row('old', 91), row('new', 89)]);
    await w.rpc('agent_retention_purge', {});
    expect(w.rows('ai_visibility_answers').map((r) => [r.question_id, r.excerpt])).toEqual([['old', null], ['new', 'text']]);
  });

  it('the purge deletes search figures after 6 months and used sign-ins after one (roadmap WP 7.2)', async () => {
    const { w } = world();
    const at = (days: number) => new Date(w.now.getTime() - days * 86_400_000).toISOString();
    const row = (query: string, days: number) => ({ query, page: '/en', period_start: at(days + 27).slice(0, 10), period_end: at(days).slice(0, 10), position: 9, created_at: at(days) });
    await w.insert('gsc_query_stats', [row('old', 190), row('new', 170)]);
    await w.insert('oauth_state_uses', [{ state_sha256: 'old', used_at: at(32) }, { state_sha256: 'new', used_at: at(20) }]);
    await w.rpc('agent_retention_purge', {});
    expect([w.rows('gsc_query_stats').map((r) => r.query), w.rows('oauth_state_uses').map((r) => r.state_sha256)]).toEqual([['new'], ['new']]);
  });

  it('the purge deletes rows of the notice log after 90 days', async () => {
    const { w } = world();
    const at = (days: number) => new Date(w.now.getTime() - days * 86_400_000).toISOString();
    const row = (notice_key: string, days: number) => ({ notice_key, notice_type: 'tender_found', channel: 'telegram', outcome: 'digest', created_at: at(days) });
    await w.insert('notice_log', [row('old', 91), row('new', 89)]);
    await w.rpc('agent_retention_purge', {});
    expect(w.rows('notice_log').map((r) => r.notice_key)).toEqual(['new']);
  });
  it('the purge deletes links in mails 30 days after they expired', async () => {
    const { w } = world();
    const row = (n: string, days: number) => ({ token_sha256: n, email: 'a@example.test', expires_at: new Date(w.now.getTime() - days * 86_400_000).toISOString() });
    await w.insert('customer_access_links', [row('old', 31), row('new', 29)]);
    await w.rpc('agent_retention_purge', {});
    expect(w.rows('customer_access_links').map((r) => r.token_sha256)).toEqual(['new']);
  });
});
