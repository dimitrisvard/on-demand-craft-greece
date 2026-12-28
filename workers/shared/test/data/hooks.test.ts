// Table hooks (PHASE7_SPEC.md §4.8, F7-13, §5.7 "RPC and hooks"): every hook on insert, update and upsert through the
// engine as the service principal (as the ops Db port writes), and through the ops Db port itself once it is built.
// H-upd sets updated_at on every table that has it except feature_flags; H-contact, H-mkt, H-stock and H-tender
// reproduce the intended effect of the live triggers; H-flags reproduces the agent-layer trigger of feature_flags
// exactly (revisions, edit bookkeeping, immutable keys, no deletes). Raw SQL never fires a hook. Every value is
// synthetic (G7-6).

import { describe, expect, it } from 'vitest';
import { D1Db } from '../../../ops/src/db/d1';
import { flagCounterCatchUpStatement, HOOKS, hookedInsert, updateAfter, updateClause, updatedAtTables, type HookContext } from '../../src/data/hooks';
import { jsonbOrder } from '../../src/data/rpc/util';
import { SCHEMA } from '../../src/data/schema.generated';
import { DataError } from '../../src/data/types';
import type { SchemaMeta } from '../../src/data/types';
import { addUser, makeWorld, user, SERVICE, T1, T2, addTenant, type World } from './rpc/harness';

const START = '2026-12-06T10:00:00+00:00';
const LATER = '2026-12-06T10:05:00+00:00';
const EARLY = '2026-11-01T08:00:00+00:00';

/** A world whose clock is moved to LATER before the write under test. */
function later(w: World): void {
  w.now = new Date(Date.parse(LATER));
}

/** The status, code and message of a refused write. */
async function refusal(fn: () => Promise<unknown>): Promise<{ status: number; code: string; message: string }> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof DataError) return { status: e.status, code: e.body.code, message: e.body.message };
    throw e;
  }
  throw new Error('the write was not refused');
}

const STAFF = '1a000000-0000-4000-8000-000000000001';

describe('hook registry', () => {
  it('holds a hook for every ported trigger table, the append-only consents and agreements, the requests, the orders, the fairs and no other', () => {
    expect(Object.keys(HOOKS).sort()).toEqual(['articles', 'case_study_texts', 'consents', 'customers', 'feature_flags', 'marketing_events', 'nda_acceptances', 'nda_texts', 'orders', 'radar_fairs', 'rfqs', 'stock_items', 'tender_connectors']);
  });
});

// ===== H-upd =====

describe('H-upd: updated_at on every update', () => {
  const LIVE_TRIGGER_TABLES = [
    'article_titles', 'catalog_materials', 'company_leads', 'content_pages', 'funded_startups', 'marketing_analytics',
    'marketing_campaigns', 'marketing_sender_accounts', 'marketing_subscribers', 'marketing_templates', 'material_categories',
    'service_pages', 'silo_categories', 'tenant_pages', 'tenants', 'tenders',
  ];

  it('covers every table with an updated_at column, the 16 of the live triggers included, and never feature_flags', () => {
    const tables = updatedAtTables(SCHEMA);
    const withColumn = Object.values(SCHEMA.tables)
      .filter((t) => t.kind === 'table' && t.columns.some((c) => c.name === 'updated_at') && t.name !== 'feature_flags')
      .map((t) => t.name)
      .sort();
    expect([...tables]).toEqual(withColumn);
    for (const t of LIVE_TRIGGER_TABLES) expect(tables, t).toContain(t);
    expect(tables).not.toContain('feature_flags');
    expect(tables).not.toContain('gsc_latest_submissions');
  });

  it('an update sets the request time whatever the patch carries; an insert keeps a given value', async () => {
    const w = makeWorld();
    const id = 'a4000000-0000-4000-8000-000000000001';
    await w.insert('article_titles', { id, title: 'A title', updated_at: EARLY });
    expect(w.rows('article_titles', '"id" = ?', id)[0].updated_at).toBe(EARLY);
    later(w);
    await w.update('article_titles', { title: 'Renamed', updated_at: EARLY }, { id });
    expect(w.rows('article_titles', '"id" = ?', id)[0]).toMatchObject({ title: 'Renamed', updated_at: LATER });
  });

  it('applies to tables that had no live trigger too (orders, rfqs, agent_runs)', async () => {
    const w = makeWorld();
    const order = 'a4000000-0000-4000-8000-000000000002';
    const rfq = 'a4000000-0000-4000-8000-000000000003';
    await w.insert('orders', { id: order, title: 'Order', updated_at: EARLY });
    await w.insert('rfqs', { id: rfq, company_name: 'X', updated_at: EARLY });
    const [run] = await w.rpc('agent_run_begin', { p_agent: 'quote', p_trigger: 'email', p_idempotency_key: 'k1' }) as Array<{ run_id: string }>;
    later(w);
    await w.update('orders', { status: 'in_production' }, { id: order });
    await w.update('rfqs', { status: 'quoted' }, { id: rfq });
    await w.update('agent_runs', { workflow_name: 'quote-workflow' }, { id: run.run_id });
    expect(w.rows('orders', '"id" = ?', order)[0].updated_at).toBe(LATER);
    expect(w.rows('rfqs', '"id" = ?', rfq)[0].updated_at).toBe(LATER);
    expect(w.rows('agent_runs', '"id" = ?', run.run_id)[0].updated_at).toBe(LATER);
  });

  it('the update branch of an upsert sets it; the insert branch keeps the value given', async () => {
    const w = makeWorld();
    await w.insert('silo_categories', { name: 'laser', updated_at: EARLY });
    later(w);
    await w.upsert('silo_categories', [{ name: 'laser', updated_at: EARLY }, { name: 'bending', updated_at: EARLY }], ['name'], 'merge');
    const rows = Object.fromEntries(w.rows('silo_categories').map((r) => [r.name, r.updated_at]));
    expect(rows).toEqual({ laser: LATER, bending: EARLY });
  });

  it('ignore-duplicates leaves an existing row and its updated_at alone', async () => {
    const w = makeWorld();
    await w.insert('silo_categories', { name: 'laser', updated_at: EARLY });
    later(w);
    await w.upsert('silo_categories', [{ name: 'laser' }], ['name'], 'ignore');
    expect(w.rows('silo_categories')[0].updated_at).toBe(EARLY);
  });

  it('raw SQL (the data move) fires no hook', async () => {
    const w = makeWorld();
    w.exec(`INSERT INTO "article_titles" ("id", "title", "updated_at") VALUES ('a4000000-0000-4000-8000-000000000009', 'Raw', '${EARLY}')`);
    w.exec(`UPDATE "article_titles" SET "title" = 'Raw 2' WHERE "id" = 'a4000000-0000-4000-8000-000000000009'`);
    expect(w.rows('article_titles')[0]).toMatchObject({ title: 'Raw 2', updated_at: EARLY });
  });
});

// ===== H-contact =====

describe('H-contact: customers.contact_name from the names', () => {
  const C1 = 'c4000000-0000-4000-8000-000000000001';
  const C2 = 'c4000000-0000-4000-8000-000000000002';
  const C3 = 'c4000000-0000-4000-8000-000000000003';

  it('insert: first and last name joined when contact_name is NULL; a given contact_name or a missing name stays', async () => {
    const w = makeWorld();
    await w.insert('customers', [
      { id: C1, first_name: 'Ada', last_name: 'Example' },
      { id: C2, first_name: 'Ada', last_name: 'Example', contact_name: 'Purchasing' },
      { id: C3, first_name: 'Ada' },
    ]);
    expect(w.rows('customers').map((c) => c.contact_name)).toEqual(['Ada Example', 'Purchasing', null]);
  });

  it('update: from the patched and the current names, only while the resulting contact_name is NULL', async () => {
    const w = makeWorld();
    await w.insert('customers', [{ id: C1, first_name: 'Ada' }, { id: C2, first_name: 'Ada', last_name: 'Example', contact_name: 'Purchasing' }]);
    await w.update('customers', { last_name: 'Lovelace' }, { id: C1 });
    await w.update('customers', { last_name: 'Other' }, { id: C2 });
    expect(w.rows('customers').map((c) => c.contact_name)).toEqual(['Ada Lovelace', 'Purchasing']);
    // Clearing contact_name while both names are present fills it again (the trigger sees NEW.contact_name NULL).
    await w.update('customers', { contact_name: null, first_name: 'Grace' }, { id: C2 });
    expect(w.rows('customers', '"id" = ?', C2)[0].contact_name).toBe('Grace Other');
  });

  it('upsert: the insert branch and the update branch both apply it', async () => {
    const w = makeWorld();
    await w.insert('customers', { id: C1, first_name: 'Ada' });
    await w.upsert('customers', [{ id: C1, last_name: 'Example' }, { id: C2, first_name: 'Grace', last_name: 'Hopper' }], ['id'], 'merge');
    expect(w.rows('customers').map((c) => [c.id, c.contact_name])).toEqual([[C1, 'Ada Example'], [C2, 'Grace Hopper']]);
  });
});

// ===== H-mkt =====

describe('H-mkt: marketing_analytics counts from marketing_events', () => {
  const CAMPAIGN = 'e4000000-0000-4000-8000-000000000001';
  const OTHER_CAMPAIGN = 'e4000000-0000-4000-8000-000000000002';
  const S1 = 'f4000000-0000-4000-8000-000000000001';
  const S2 = 'f4000000-0000-4000-8000-000000000002';
  const S3 = 'f4000000-0000-4000-8000-000000000003';

  async function campaign(): Promise<World> {
    const w = makeWorld();
    await w.insert('marketing_campaigns', [
      { id: CAMPAIGN, name: 'Autumn', subject_a: 'Hello', body: 'Body' },
      { id: OTHER_CAMPAIGN, name: 'Other', subject_a: 'Hi', body: 'Body' },
    ]);
    await w.insert('marketing_subscribers', [
      { id: S1, email: 's1@example.test' }, { id: S2, email: 's2@example.test' }, { id: S3, email: 's3@example.test' },
    ]);
    await w.insert('marketing_analytics', [{ campaign_id: CAMPAIGN, updated_at: EARLY }, { campaign_id: OTHER_CAMPAIGN, updated_at: EARLY }]);
    return w;
  }
  const counts = (w: World, c = CAMPAIGN) => {
    const a = w.rows('marketing_analytics', '"campaign_id" = ?', c)[0];
    return { opens: a.opens, clicks: a.clicks, bounces: a.bounces };
  };
  const event = (subscriber: string | null, type: string, c: string | null = CAMPAIGN) => ({ campaign_id: c, subscriber_id: subscriber, event_type: type });

  it('a first open or click of a subscriber counts once; every bounce counts; other events do not count', async () => {
    const w = await campaign();
    later(w);
    for (const e of [event(S1, 'opened'), event(S1, 'opened'), event(S2, 'opened'), event(S1, 'clicked'), event(S1, 'clicked'),
      event(S1, 'bounced'), event(S1, 'bounced'), event(S2, 'sent'), event(S2, 'delivered')]) {
      await w.insert('marketing_events', e);
    }
    expect(counts(w)).toEqual({ opens: 2, clicks: 1, bounces: 2 });
    expect(counts(w, OTHER_CAMPAIGN)).toEqual({ opens: 0, clicks: 0, bounces: 0 });
    expect(w.rows('marketing_analytics', '"campaign_id" = ?', CAMPAIGN)[0].updated_at).toBe(LATER);
    expect(w.rows('marketing_analytics', '"campaign_id" = ?', OTHER_CAMPAIGN)[0].updated_at).toBe(EARLY);
  });

  it('an event without a subscriber counts every time; one without a campaign changes nothing', async () => {
    const w = await campaign();
    await w.insert('marketing_events', event(null, 'opened'));
    await w.insert('marketing_events', event(null, 'opened'));
    await w.insert('marketing_events', event(S1, 'opened', null));
    expect(counts(w)).toEqual({ opens: 2, clicks: 0, bounces: 0 });
  });

  it('two first opens of one subscriber in one insert count neither (the rows see each other, as an AFTER ROW trigger)', async () => {
    const w = await campaign();
    await w.insert('marketing_events', [event(S3, 'opened'), event(S3, 'opened'), event(S2, 'clicked')]);
    expect(counts(w)).toEqual({ opens: 0, clicks: 1, bounces: 0 });
  });

  it('upsert: a new event counts, the update branch of an existing event does not count again', async () => {
    const w = await campaign();
    const id = 'f4100000-0000-4000-8000-000000000001';
    await w.upsert('marketing_events', [{ id, ...event(S1, 'opened') }], ['id'], 'merge');
    await w.upsert('marketing_events', [{ id, ...event(S1, 'opened'), metadata: { ua: 'x' } }], ['id'], 'merge');
    expect(counts(w)).toEqual({ opens: 1, clicks: 0, bounces: 0 });
    expect(w.rows('marketing_events')).toHaveLength(1);
  });
});

// ===== H-stock =====

describe('H-stock: stock_items areas, remaining values and the depleted status', () => {
  const MAT = 'e5000000-0000-4000-8000-000000000001';
  const I1 = 'f5000000-0000-4000-8000-000000000001';
  const I2 = 'f5000000-0000-4000-8000-000000000002';
  const I3 = 'f5000000-0000-4000-8000-000000000003';
  const I4 = 'f5000000-0000-4000-8000-000000000004';

  async function material(): Promise<World> {
    const w = makeWorld();
    await w.insert('materials', { id: MAT, name: 'S235 2 mm', category: 'sheet_metal' });
    return w;
  }
  const item = (w: World, id: string) => w.rows('stock_items', '"id" = ?', id)[0];

  it('insert: total = width × height (a given total is replaced), remaining values default, updated_at = now', async () => {
    const w = await material();
    await w.insert('stock_items', [
      { id: I1, material_id: MAT, width_mm: 2.05, height_mm: 1.5, total_area_mm2: 99, quantity: 3, updated_at: EARLY },
      { id: I2, material_id: MAT, total_area_mm2: 500, remaining_area_mm2: 120.5 },
      { id: I3, material_id: MAT, width_mm: 100, height_mm: 10, remaining_area_mm2: -4, remaining_quantity: 2 },
      { id: I4, material_id: MAT, width_mm: 100, height_mm: 10, quantity: 2, remaining_quantity: 0 },
    ]);
    // 2.05 × 1.5 = 3.075 → 3.08 (decimal half away from zero, not the binary 3.0749999…)
    expect(item(w, I1)).toMatchObject({ total_area_mm2: 3.08, remaining_area_mm2: 3.08, remaining_quantity: 3, status: 'available', updated_at: START });
    expect(item(w, I2)).toMatchObject({ total_area_mm2: 500, remaining_area_mm2: 120.5, remaining_quantity: 1, status: 'available' });
    expect(item(w, I3)).toMatchObject({ total_area_mm2: 1000, remaining_area_mm2: 0, remaining_quantity: 2, status: 'depleted' });
    expect(item(w, I4)).toMatchObject({ remaining_area_mm2: 1000, remaining_quantity: 0, status: 'depleted' });
  });

  it('update: total computed only while NULL (also from the current dimensions); depleted at a remaining value <= 0', async () => {
    const w = await material();
    await w.insert('stock_items', [
      { id: I1, material_id: MAT, width_mm: 2.05, height_mm: 1.5 },
      { id: I2, material_id: MAT, width_mm: 100, height_mm: 10 },
    ]);
    later(w);
    // NULL total with the current dimensions: computed in SQL with decimal rounding.
    await w.update('stock_items', { total_area_mm2: null }, { id: I1 });
    expect(item(w, I1)).toMatchObject({ total_area_mm2: 3.08, updated_at: LATER });
    // New dimensions with a NULL total in the same patch; a total that is present is kept.
    await w.update('stock_items', { width_mm: 1.15, height_mm: 1.1, total_area_mm2: null }, { id: I1 });
    expect(item(w, I1).total_area_mm2).toBe(1.27);
    await w.update('stock_items', { width_mm: 3 }, { id: I1 });
    expect(item(w, I1).total_area_mm2).toBe(1.27);
    // Remaining area below zero: clamped to 0 and depleted.
    await w.update('stock_items', { remaining_area_mm2: -1 }, { id: I2 });
    expect(item(w, I2)).toMatchObject({ remaining_area_mm2: 0, status: 'depleted' });
    await w.update('stock_items', { status: 'available', remaining_area_mm2: 400 }, { id: I2 });
    expect(item(w, I2)).toMatchObject({ remaining_area_mm2: 400, status: 'available' });
    await w.update('stock_items', { remaining_quantity: 0 }, { id: I2 });
    expect(item(w, I2)).toMatchObject({ remaining_quantity: 0, status: 'depleted' });
  });

  it('update: the rule applies to the resulting row even when the patch names none of its columns', async () => {
    const w = await material();
    await w.insert('stock_items', { id: I1, material_id: MAT, width_mm: 100, height_mm: 10 });
    w.exec(`UPDATE "stock_items" SET "remaining_area_mm2" = 0, "status" = 'available' WHERE "id" = '${I1}'`);
    await w.update('stock_items', { notes: 'counted' }, { id: I1 });
    expect(item(w, I1)).toMatchObject({ notes: 'counted', status: 'depleted', remaining_area_mm2: 0 });
  });

  it('upsert: the insert branch derives the areas, the update branch applies the depleted rule', async () => {
    const w = await material();
    await w.upsert('stock_items', [{ id: I1, material_id: MAT, width_mm: 200, height_mm: 10 }], ['id'], 'merge');
    expect(item(w, I1)).toMatchObject({ total_area_mm2: 2000, remaining_area_mm2: 2000 });
    await w.upsert('stock_items', [{ id: I1, material_id: MAT, remaining_area_mm2: -10 }], ['id'], 'merge');
    expect(item(w, I1)).toMatchObject({ total_area_mm2: 2000, remaining_area_mm2: 0, status: 'depleted' });
  });
});

// ===== H-tender =====

describe('H-tender: tender_connectors scan fields', () => {
  const TC = 'e6000000-0000-4000-8000-000000000001';

  async function connector(): Promise<World> {
    const w = makeWorld();
    await w.insert('tender_connectors', { id: TC, country_code: 'GR', country_name: 'Greece', last_scan_at: EARLY, last_scanned_at: EARLY, last_scan_count: 4, scan_count: 4 });
    return w;
  }
  const row = (w: World) => w.rows('tender_connectors', '"id" = ?', TC)[0];

  it('a changed last_scan_at sets last_scanned_at; a changed last_scan_count sets scan_count', async () => {
    const w = await connector();
    await w.update('tender_connectors', { last_scan_at: LATER }, { id: TC });
    expect(row(w)).toMatchObject({ last_scan_at: LATER, last_scanned_at: LATER, scan_count: 4 });
    await w.update('tender_connectors', { last_scan_count: 9 }, { id: TC });
    expect(row(w)).toMatchObject({ last_scan_count: 9, scan_count: 9 });
  });

  it('an unchanged value leaves the mirror alone, and the mirror wins over a value the patch gives', async () => {
    const w = await connector();
    await w.update('tender_connectors', { last_scan_at: EARLY, last_scanned_at: START, last_scan_count: 4, scan_count: 7 }, { id: TC });
    expect(row(w)).toMatchObject({ last_scanned_at: START, scan_count: 7 });
    await w.update('tender_connectors', { last_scan_at: LATER, last_scanned_at: START, last_scan_count: 2, scan_count: 7 }, { id: TC });
    expect(row(w)).toMatchObject({ last_scanned_at: LATER, scan_count: 2 });
  });

  it('upsert: the update branch mirrors as an update does', async () => {
    const w = await connector();
    await w.upsert('tender_connectors', [{ country_code: 'GR', country_name: 'Greece', last_scan_count: 12 }], ['country_code'], 'merge');
    expect(row(w)).toMatchObject({ last_scan_count: 12, scan_count: 12, last_scanned_at: EARLY });
  });
});

// ===== H-flags =====

/** The revision counter `_sequences('feature_flags_rev')`. */
function flagCounter(w: World): number {
  return Number(w.db.rows('SELECT "value" FROM "_sequences" WHERE "name" = \'feature_flags_rev\'')[0].value);
}

function flagMaxRev(w: World): number {
  return Math.max(...w.rows('feature_flags').map((r) => Number(r.rev)));
}

/**
 * A raw writer that takes "counter + 1" as the new revision (the §4.8 A1 form, as the kill-switch SQL of the data-move
 * tools writes it; no hook runs): the counter is advanced first, then the row takes it.
 */
function counterPlusOneWriter(w: World, key: string, enabled: boolean): void {
  w.exec('UPDATE "_sequences" SET "value" = "value" + 1 WHERE "name" = \'feature_flags_rev\'');
  w.exec(`UPDATE "feature_flags" SET "enabled" = ${enabled ? 1 : 0}, "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), `
    + `"kv_seed_pending" = 0 WHERE "key" = '${key}' AND "tenant_id" = '${T1}'`);
}

/** The flag revision counter after the migrations: the seed's 13, plus one each for migrations 0008 (content_daily paused), 0014 (resumed), 0016 (seo.strict_404 on), 0311 (agent.daily_digest), 0313 (agent.rfq_intake: value.routes), 0315 (agent.site_repair), 0317 (quote.partner_cost_link), 0319 (agent.site_index), two for 0321 (quote.no_account, quote.turnstile_enforce), one each for 0322 (agent.rfq_suggest), 0325 (agent.order_updates), 0327 (agent.quote: value.follow_up_days) and 0328 (agent.missing_info), and one each for the flags of WP 7.6 (site.calculators, agent.translation_check), WP 6.4 (agent.enrichment), WP 3.2 (agent.chat), WP 7.2 (agent.gsc_weekly), WP 2.5 (quote.nda) and WP 2.6 (quote.sketch_upload), one for WP 6.5 (agent.growth.reddit: value.alert_mail), one for WP 2.4 (quote.options), one for WP 6.1 (agent.techpilot), one for WP 3.3 (agent.chat_questions), two for WP 10.4 (site.materials, site.price_range), one for WP 6.2 (agent.outreach), one for WP 10.1 (site.drawing_check), one for WP 7.3 (agent.social_drafts), one for WP 4.5 (quote.quality_docs), one for WP 6.3 (agent.directories), one for WP 7.1 (agent.content_daily: topics and fact_check), one for WP 5.1 (agent.voice), one for WP 7.4 (agent.case_studies), one for WP 10.2 (agent.lead_radar), one for WP 5.2 (site.call_button), one for WP 10.5 (site.bend_data), one for WP 10.6 (site.addin_handover), one for WP 8.1 (portal.customer_area), two for WP 8.2 (portal.po_terms, portal.vat_check), one for WP 10.7 (site.replacement_parts), one for WP 9.2 (site.ai_quote_tool) and two for WP 9.4 (portal.quote_share, quote.target_price), one for WP 9.1 (site.whatsapp_link) and one for WP 9.3 (agent.ai_visibility), and one for WP 9.5 (site.supplier_form), and one for WP 10.8 (portal.design_office), and eleven for 0395 (ten flags on, dashboard.growth_tools added). */
const SEED_REV = 74;

describe('H-flags: feature_flags revisions and edit bookkeeping', () => {
  const KEY = 'agent.growth.hn';
  const flag = (w: World, key = KEY, tenant = T1) => w.rows('feature_flags', '"key" = ? AND "tenant_id" = ?', key, tenant)[0];
  const maxRev = (w: World) => Math.max(...w.rows('feature_flags').map((r) => Number(r.rev)));

  async function flags(): Promise<World> {
    const w = makeWorld();
    addTenant(w, T2, 'second');
    // The seeded row as the sync leaves it: in KV, nothing pending.
    w.exec(`UPDATE "feature_flags" SET "kv_synced_rev" = "rev", "kv_seed_pending" = 0, "updated_at" = '${EARLY}' WHERE "key" = '${KEY}'`);
    return w;
  }

  it('the seed holds revisions 1…13, migrations 0008 and 0014 move agent.content_daily on twice and 0016 moves seo.strict_404, 0311 adds agent.daily_digest, 0313 moves agent.rfq_intake, 0315 adds agent.site_repair, 0317 adds quote.partner_cost_link, 0319 adds agent.site_index, 0321 adds two quote flags, 0322 adds agent.rfq_suggest, 0325 adds agent.order_updates, 0327 moves agent.quote, 0328 adds agent.missing_info, then WP 7.6 adds two flags, WP 6.4, 3.2, 7.2, 2.5 and 2.6 one each, WP 6.5 moves agent.growth.reddit, WP 2.4 adds quote.options, WP 6.1 adds agent.techpilot, WP 3.3 adds agent.chat_questions, WP 10.4 adds two, WP 6.2 adds agent.outreach, WP 10.1 adds site.drawing_check, WP 7.3 adds agent.social_drafts, WP 4.5 adds quote.quality_docs, WP 6.3 adds agent.directories, WP 7.1 moves agent.content_daily, WP 5.1 adds agent.voice, WP 7.4 adds agent.case_studies, WP 10.2 adds agent.lead_radar, WP 5.2 adds site.call_button, WP 10.5 adds site.bend_data, WP 10.6 adds site.addin_handover, WP 8.1 adds portal.customer_area, WP 8.2 adds portal.po_terms and portal.vat_check, WP 10.7 adds site.replacement_parts, WP 9.2 adds site.ai_quote_tool, WP 9.4 adds two, WP 9.1 adds site.whatsapp_link, WP 9.3 adds agent.ai_visibility, WP 9.5 adds site.supplier_form, WP 10.8 adds portal.design_office, 0395 switches ten on and adds dashboard.growth_tools, the counter follows', () => {
    const w = makeWorld();
    expect(w.rows('feature_flags').map((r) => r.rev).sort((a, b) => Number(a) - Number(b))).toEqual([2, 5, 7, 8, 9, 10, 12, 13, 16, 17, 18, 20, 22, 23, 24, 25, 26, 27, 30, 31, 32, 33, 34, 35, 37, 38, 40, 41, 42, 44, 45, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 57, 59, 60, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, SEED_REV]);
    expect(w.db.rows('SELECT "value" FROM "_sequences" WHERE "name" = \'feature_flags_rev\'')).toEqual([{ value: SEED_REV }]);
  });

  it('insert: rev from the counter (a caller rev is ignored), created_at = updated_at = now (caller values ignored)', async () => {
    const w = await flags();
    later(w);
    await w.insert('feature_flags', { key: 'test.one', enabled: true, rev: 999, created_at: EARLY, updated_at: EARLY });
    await w.insert('feature_flags', { key: 'test.one', tenant_id: T2, rev: 5 });
    expect(flag(w, 'test.one')).toMatchObject({ rev: SEED_REV + 1, created_at: LATER, updated_at: LATER, enabled: true, kv_seed_pending: false });
    expect(flag(w, 'test.one', T2)).toMatchObject({ rev: SEED_REV + 2, created_at: LATER });
    expect(w.db.rows('SELECT "value" FROM "_sequences" WHERE "name" = \'feature_flags_rev\'')).toEqual([{ value: SEED_REV + 2 }]);
  });

  it('a kv_synced_rev-only update keeps rev and updated_at (H-upd never touches feature_flags)', async () => {
    const w = await flags();
    const before = flag(w);
    later(w);
    await w.update('feature_flags', { kv_synced_rev: before.rev, kv_synced_at: LATER }, { key: KEY });
    expect(flag(w)).toMatchObject({ rev: before.rev, updated_at: EARLY, kv_synced_at: LATER });
  });

  it('a description edit keeps rev, resets kv_seed_pending and sets updated_at', async () => {
    const w = await flags();
    w.exec(`UPDATE "feature_flags" SET "kv_seed_pending" = 1 WHERE "key" = '${KEY}'`);
    const before = flag(w);
    later(w);
    await w.update('feature_flags', { description: 'Hacker News scan' }, { key: KEY });
    expect(flag(w)).toMatchObject({ rev: before.rev, kv_seed_pending: false, updated_at: LATER, description: 'Hacker News scan' });
  });

  it('an updated_by change is an edit too; an unchanged description is not', async () => {
    const w = await flags();
    addUser(w, STAFF, 'staff@example.test', ['admin']);
    const before = flag(w);
    later(w);
    await w.update('feature_flags', { description: before.description }, { key: KEY });
    expect(flag(w)).toMatchObject({ rev: before.rev, updated_at: EARLY });
    await w.update('feature_flags', { updated_by: STAFF }, { key: KEY });
    expect(flag(w)).toMatchObject({ rev: before.rev, updated_at: LATER, updated_by: STAFF });
  });

  it('a change of enabled or value takes a new revision above every earlier one; the same value in another key order does not', async () => {
    const w = await flags();
    const before = flag(w);
    later(w);
    await w.update('feature_flags', { enabled: !before.enabled }, { key: KEY });
    const a = flag(w);
    expect(a.rev).toBe(SEED_REV + 1);
    expect(a).toMatchObject({ updated_at: LATER, kv_seed_pending: false });
    const reordered = Object.fromEntries(Object.entries(before.value as Record<string, unknown>).reverse());
    await w.update('feature_flags', { value: reordered }, { key: KEY });
    expect(flag(w).rev).toBe(SEED_REV + 1);
    await w.update('feature_flags', { value: { ...(before.value as object), mode: 'shadow' } }, { key: KEY });
    expect(flag(w).rev).toBe(SEED_REV + 2);
    expect(maxRev(w)).toBe(SEED_REV + 2);
    // The next insert continues above every revision handed out.
    await w.insert('feature_flags', { key: 'test.after' });
    expect(flag(w, 'test.after').rev).toBe(SEED_REV + 3);
  });

  it('one update changing several rows: each changed row gets a revision above every earlier one, unchanged rows keep theirs', async () => {
    const w = await flags();
    const keys = ['agent.growth.hn', 'agent.growth.reddit', 'agent.ops_digest', 'seo.strict_404'];
    const before = Object.fromEntries(keys.map((k) => [k, flag(w, k)]));
    const earlierMax = maxRev(w);
    await w.engine.update('feature_flags', { enabled: false }, [{ kind: 'cond', column: 'key', op: 'in', negate: false, value: keys }],
      { onConflict: null, resolution: null, returning: null, missingDefault: false, columns: null, single: false }, w.ctx());
    for (const k of keys) {
      const changed = before[k].enabled !== false;
      if (changed) expect(Number(flag(w, k).rev), k).toBeGreaterThan(earlierMax);
      else expect(flag(w, k).rev, k).toBe(before[k].rev);
    }
    await w.insert('feature_flags', { key: 'test.after' });
    expect(Number(flag(w, 'test.after').rev)).toBeGreaterThan(Math.max(...keys.map((k) => Number(flag(w, k).rev))));
  });

  it('a caller rev on update is ignored', async () => {
    const w = await flags();
    const before = flag(w);
    await w.update('feature_flags', { rev: 999 }, { key: KEY });
    expect(flag(w)).toMatchObject({ rev: before.rev, updated_at: EARLY });
    await w.update('feature_flags', { rev: 999, enabled: !before.enabled }, { key: KEY });
    expect(flag(w).rev).toBe(SEED_REV + 1);
  });

  it('a change of key or tenant_id answers 403 42501 and changes nothing', async () => {
    const w = await flags();
    const before = flag(w);
    expect(await refusal(() => w.update('feature_flags', { key: 'agent.growth.other' }, { key: KEY })))
      .toEqual({ status: 403, code: '42501', message: 'feature_flags key and tenant_id are immutable' });
    expect(await refusal(() => w.update('feature_flags', { tenant_id: T2, enabled: true }, { key: KEY })))
      .toEqual({ status: 403, code: '42501', message: 'feature_flags key and tenant_id are immutable' });
    expect(flag(w)).toEqual(before);
    // The same key and tenant in a patch are not a change.
    await w.update('feature_flags', { key: KEY, tenant_id: T1, kv_synced_rev: before.rev }, { key: KEY });
    expect(flag(w)).toEqual(before);
  });

  it('a delete answers 403 42501 for every principal, the service principal included', async () => {
    const w = await flags();
    const expected = { status: 403, code: '42501', message: 'feature_flags rows are not deleted; set enabled = false instead' };
    expect(await refusal(() => w.remove('feature_flags', { key: KEY }))).toEqual(expected);
    addUser(w, STAFF, 'staff@example.test', ['admin']);
    const staff = w.ctx(user(STAFF, 'staff@example.test'), { roles: ['admin'], staff: true, admin: true });
    expect(await refusal(() => w.remove('feature_flags', { key: KEY }, staff))).toEqual(expected);
    expect(w.rows('feature_flags')).toHaveLength(57);
  });

  it('upsert: a new row takes a revision, an existing one follows the update rule, ignore-duplicates changes nothing', async () => {
    const w = await flags();
    const before = flag(w);
    later(w);
    await w.upsert('feature_flags', [
      { key: KEY, tenant_id: T1, enabled: before.enabled, value: before.value, kv_synced_rev: before.rev },
      { key: 'test.new', tenant_id: T1, enabled: true, rev: 1 },
    ], ['key', 'tenant_id'], 'merge');
    expect(flag(w)).toMatchObject({ rev: before.rev, updated_at: EARLY });
    expect(flag(w, 'test.new')).toMatchObject({ rev: SEED_REV + 1, created_at: LATER, updated_at: LATER });
    await w.upsert('feature_flags', [{ key: KEY, tenant_id: T1, enabled: !before.enabled }], ['key', 'tenant_id'], 'merge');
    expect(flag(w)).toMatchObject({ rev: SEED_REV + 2, updated_at: LATER, enabled: !before.enabled });
    await w.upsert('feature_flags', [{ key: KEY, tenant_id: T1, enabled: before.enabled }], ['key', 'tenant_id'], 'ignore');
    expect(flag(w)).toMatchObject({ rev: SEED_REV + 2, enabled: !before.enabled });
  });

  it('two concurrent upserts of one new flag: the row that turned out to exist keeps its revision', async () => {
    for (const resolution of ['merge', 'ignore'] as const) {
      const w = await flags();
      const row = { key: 'test.race', tenant_id: T1, enabled: true, value: { mode: 'assist' } };
      // Both calls read "no row" in Phase A; the second batch finds the first one's row.
      await Promise.all([w.upsert('feature_flags', [row], ['key', 'tenant_id'], resolution), w.upsert('feature_flags', [row], ['key', 'tenant_id'], resolution)]);
      expect(flag(w, 'test.race').rev, resolution).toBe(SEED_REV + 1);
    }
  });

  // ----- value equality (jsonb: key order free) and the stored form -----

  const storedValue = (w: World, key: string): string =>
    String(w.db.rows('SELECT "value" FROM "feature_flags" WHERE "key" = ? AND "tenant_id" = ?', key, T1)[0].value);

  it('the same value in a third key order is not a change: rev, kv_seed_pending, updated_at and the stored text stay', async () => {
    const w = await flags();
    const key = 'agent.rfq_intake';
    // The seed text is neither in jsonb key order nor in the order the patch sends; the row waits for the KV import.
    const seeded = '{"mode":"shadow","min_confidence":0.7,"ack":false,"routes":true}';
    expect(storedValue(w, key)).toBe(seeded);
    const before = flag(w, key);
    expect(before.kv_seed_pending).toBe(true);
    later(w);
    await w.update('feature_flags', { value: { min_confidence: 0.7, routes: true, ack: false, mode: 'shadow' } }, { key });
    expect(flag(w, key)).toEqual(before);
    expect(storedValue(w, key)).toBe(seeded);
  });

  it('numbers compare by value (20.0 = 20), not by type of text; a member of another type is a change', async () => {
    const w = await flags();
    const key = 'agent.growth.tenders';
    w.exec(`UPDATE "feature_flags" SET "value" = '{"llm_cap":20.0,"mode":"assist","relevance":false}' WHERE "key" = '${key}'`);
    const before = flag(w, key);
    await w.update('feature_flags', { value: { mode: 'assist', relevance: false, llm_cap: 20 } }, { key });
    expect(flag(w, key).rev).toBe(before.rev);
    await w.update('feature_flags', { value: { mode: 'assist', relevance: false, llm_cap: '20' } }, { key });
    expect(Number(flag(w, key).rev)).toBeGreaterThan(Number(before.rev));
    const r1 = flag(w, key);
    await w.update('feature_flags', { value: { mode: 'assist', relevance: 0, llm_cap: '20' } }, { key });
    expect(Number(flag(w, key).rev)).toBeGreaterThan(Number(r1.rev));
  });

  it('the engine stores values in jsonb key order; nested objects then compare by value, arrays by position, keys exactly', async () => {
    const w = await flags();
    const key = 'test.nested';
    await w.insert('feature_flags', { key, value: { mode: 'assist', zz: 1, b: { y: [1, 2], x: true } } });
    expect(storedValue(w, key)).toBe('{"b":{"x":true,"y":[1,2]},"zz":1,"mode":"assist"}');
    const r0 = flag(w, key);
    await w.update('feature_flags', { value: { zz: 1, mode: 'assist', b: { y: [1, 2], x: true } } }, { key });
    expect(flag(w, key).rev).toBe(r0.rev);
    await w.update('feature_flags', { value: { mode: 'assist', zz: 1, b: { y: [2, 1], x: true } } }, { key });
    const r1 = flag(w, key);
    expect(Number(r1.rev)).toBeGreaterThan(Number(r0.rev));
    expect(storedValue(w, key)).toBe('{"b":{"x":true,"y":[2,1]},"zz":1,"mode":"assist"}');
    await w.update('feature_flags', { value: { mode: 'assist', b: { x: true, y: [2, 1] } } }, { key });
    const r2 = flag(w, key);
    expect(Number(r2.rev), 'a missing key').toBeGreaterThan(Number(r1.rev));
    await w.update('feature_flags', { value: { mode: 'assist', b: { x: true, y: [2, 1] }, extra: null } }, { key });
    expect(Number(flag(w, key).rev), 'an extra key').toBeGreaterThan(Number(r2.rev));
  });

  // ----- the revision counter stays at or above every stored revision -----

  it('a dashboard edit, its write-through, then a counter + 1 writer: the row moves to a new revision and is in the sync batch', async () => {
    const w = await flags();
    const before = flag(w);
    later(w);
    // updateFlagIfRev: one PATCH filtered by key, tenant and the revision the editor read.
    await w.update('feature_flags', { enabled: !before.enabled, value: before.value }, { key: KEY, tenant_id: T1, rev: before.rev });
    const edited = flag(w);
    expect(Number(edited.rev)).toBeGreaterThan(Number(before.rev));
    // writeThrough: the KV put of that revision, then its mark.
    expect(await w.rpc('feature_flags_mark_synced', { p_key: KEY, p_tenant_id: T1, p_rev: edited.rev })).toBe(true);
    expect(flagCounter(w)).toBeGreaterThanOrEqual(flagMaxRev(w));
    counterPlusOneWriter(w, KEY, before.enabled as boolean);
    const after = flag(w);
    expect(Number(after.rev)).toBeGreaterThan(Number(edited.rev));
    const batch = (await w.rpc('feature_flags_sync_batch', {})) as Array<{ flag_key: string; rev: number; kv_value: { enabled: boolean } }>;
    expect(batch.filter((b) => b.flag_key === KEY).map((b) => [b.rev, b.kv_value.enabled])).toEqual([[after.rev, before.enabled]]);
  });

  it('the sync batch raises the counter to the revisions it reads: a counter + 1 writer between the read and the mark is not lost', async () => {
    const w = await flags();
    const before = flag(w);
    await w.update('feature_flags', { enabled: !before.enabled }, { key: KEY });
    type Item = { flag_key: string; rev: number; kv_value: { enabled: boolean } };
    const read = ((await w.rpc('feature_flags_sync_batch', {})) as Item[]).find((b) => b.flag_key === KEY) as Item;
    expect(read.rev).toBe(flag(w).rev);
    counterPlusOneWriter(w, KEY, before.enabled as boolean);
    expect(Number(flag(w).rev)).toBeGreaterThan(read.rev);
    // The put of the older revision landed; its mark finds the row moved on.
    expect(await w.rpc('feature_flags_mark_synced', { p_key: KEY, p_tenant_id: T1, p_rev: read.rev })).toBe(false);
    const next = ((await w.rpc('feature_flags_sync_batch', {})) as Item[]).find((b) => b.flag_key === KEY) as Item;
    expect([next.rev, next.kv_value.enabled]).toEqual([flag(w).rev, before.enabled]);
  });

  it('afterUpdate: a change of enabled or value appends the counter catch-up; other patches and tables append nothing', () => {
    const hc: HookContext = { now: LATER, uuid: () => 'unused', principal: SERVICE };
    expect(updateAfter('feature_flags', { enabled: true }, hc)).toEqual([flagCounterCatchUpStatement()]);
    expect(updateAfter('feature_flags', { value: { mode: 'assist' } }, hc)).toEqual([flagCounterCatchUpStatement()]);
    expect(updateAfter('feature_flags', { kv_synced_rev: 3, description: 'x', updated_by: null }, hc)).toEqual([]);
    expect(updateAfter('stock_items', { remaining_area_mm2: 1 }, hc)).toEqual([]);
    expect(updateAfter('no_such_table', { enabled: true }, hc)).toEqual([]);
  });

  it('an update batch as the hook contract builds it (the UPDATE, then afterUpdate) leaves the counter at every revision', async () => {
    const w = await flags();
    const hc: HookContext = { now: LATER, uuid: () => 'unused', principal: SERVICE };
    const patch = { enabled: false };
    const set = updateClause('feature_flags', patch, hc);
    await w.db.driver.batch([
      { sql: `UPDATE "feature_flags" SET ${set.sql} WHERE "key" IN (?, ?)`, params: [...set.params, 'agent.growth.hn', 'agent.growth.reddit'] },
      ...updateAfter('feature_flags', patch, hc),
    ]);
    expect(flag(w).rev).toBe(SEED_REV + 1);
    expect(flagCounter(w)).toBe(SEED_REV + 1);
    counterPlusOneWriter(w, KEY, true);
    expect(flag(w).rev).toBe(SEED_REV + 2);
  });

  it('the catch-up raises a counter that is behind, never lowers one, and recreates a missing counter row', async () => {
    const w = await flags();
    w.exec(`UPDATE "feature_flags" SET "rev" = ${SEED_REV + 5} WHERE "key" = 'mcp.remote'`);
    await w.db.driver.batch([flagCounterCatchUpStatement()]);
    expect(flagCounter(w)).toBe(SEED_REV + 5);
    w.exec(`UPDATE "_sequences" SET "value" = ${SEED_REV + 9} WHERE "name" = 'feature_flags_rev'`);
    await w.db.driver.batch([flagCounterCatchUpStatement()]);
    expect(flagCounter(w)).toBe(SEED_REV + 9);
    w.exec('DELETE FROM "_sequences" WHERE "name" = \'feature_flags_rev\'');
    await w.db.driver.batch([flagCounterCatchUpStatement()]);
    expect(flagCounter(w)).toBe(SEED_REV + 5);
  });
});

/** True once the engine runs the afterUpdate statements in its update batch (BA7 with WP7-2). */
async function engineRunsAfterUpdate(): Promise<boolean> {
  const w = makeWorld();
  await w.update('feature_flags', { enabled: false }, { key: 'agent.growth.hn' });
  return flagCounter(w) >= flagMaxRev(w);
}

describe.skipIf(!(await engineRunsAfterUpdate()))('H-flags counter through the engine (afterUpdate, BA7 with WP7-2)', () => {
  it('an engine update and a merge upsert leave the counter at every revision; a counter + 1 writer then moves the row on', async () => {
    const w = makeWorld();
    await w.update('feature_flags', { enabled: false }, { key: 'agent.growth.hn' });
    expect(flagCounter(w)).toBe(flagMaxRev(w));
    await w.upsert('feature_flags', [
      { key: 'agent.growth.reddit', tenant_id: T1, enabled: false },
      { key: 'test.new', tenant_id: T1, enabled: true },
    ], ['key', 'tenant_id'], 'merge');
    expect(flagCounter(w)).toBeGreaterThanOrEqual(flagMaxRev(w));
    const earlier = flagMaxRev(w);
    counterPlusOneWriter(w, 'agent.growth.reddit', true);
    expect(Number(w.rows('feature_flags', '"key" = ?', 'agent.growth.reddit')[0].rev)).toBeGreaterThan(earlier);
  });
});

// ===== The hooks' schema =====

describe('hook bodies encode with the schema they are given', () => {
  it('updateClause and hookedInsert pass their schema to the hook (HookContext.schema)', () => {
    // A copy of the generated schema whose stock_items.width_mm has scale 0: the hook must round with it.
    const meta = SCHEMA.tables.stock_items;
    const schema: SchemaMeta = {
      ...SCHEMA,
      tables: {
        ...SCHEMA.tables,
        stock_items: { ...meta, columns: meta.columns.map((c) => (c.name === 'width_mm' || c.name === 'height_mm' ? { ...c, scale: 0 } : c)) },
      },
    };
    const hc: HookContext = { now: START, uuid: () => 'unused', principal: SERVICE };
    const row = { id: 'f8000000-0000-4000-8000-000000000001', width_mm: 2.4, height_mm: 1.4 };
    // scale 2: 2.4 × 1.4 = 3.36; scale 0: 2 × 1 = 2.
    expect(hookedInsert('stock_items', row, hc).values.total_area_mm2).toBe(3.36);
    expect(hookedInsert('stock_items', row, hc, schema).values.total_area_mm2).toBe(2);
    expect(updateClause('stock_items', { width_mm: 2.4, height_mm: 1.4 }, hc).params).toContain(3.36);
    expect(updateClause('stock_items', { width_mm: 2.4, height_mm: 1.4 }, hc, schema).params).not.toContain(3.36);
  });

  it('the stored value of a flag is the jsonb key order of the value (helper parity)', () => {
    const hc: HookContext = { now: START, uuid: () => 'unused', principal: SERVICE };
    const value = { mode: 'assist', zz: 1, b: { y: 1, x: 2 } };
    expect(hookedInsert('feature_flags', { key: 'test.parity', value }, hc).values.value).toBe(JSON.stringify(jsonbOrder(value)));
  });
});

// ===== Through the ops Db port =====

/** True once WP7-7 has built D1Db (the wave-0 stub throws "not implemented"). */
async function d1DbBuilt(): Promise<boolean> {
  try {
    await new D1Db(makeWorld().engine).select('tenants', { limit: 1 });
    return true;
  } catch (e) {
    return !(e instanceof Error && /not implemented/.test(e.message));
  }
}

describe.skipIf(!(await d1DbBuilt()))('hooks through the ops Db port (D1Db)', () => {
  const MAT = 'e7000000-0000-4000-8000-000000000001';
  const ITEM = 'f7000000-0000-4000-8000-000000000001';
  const CUST = 'c7000000-0000-4000-8000-000000000001';
  const CAMPAIGN = 'e7000000-0000-4000-8000-000000000002';
  const SUB = 'f7000000-0000-4000-8000-000000000002';
  const TCON = 'e7000000-0000-4000-8000-000000000003';

  it('insert and update apply H-stock, H-contact and H-upd', async () => {
    const w = makeWorld();
    const db = new D1Db(w.engine);
    await db.insert('materials', { id: MAT, name: 'S235', category: 'sheet_metal' });
    await db.insert('stock_items', { id: ITEM, material_id: MAT, width_mm: 2.05, height_mm: 1.5 });
    expect(w.rows('stock_items')[0]).toMatchObject({ total_area_mm2: 3.08, remaining_area_mm2: 3.08 });
    later(w);
    await db.update('stock_items', { remaining_area_mm2: 0 }, { filters: [['id', 'eq', ITEM]] });
    expect(w.rows('stock_items')[0]).toMatchObject({ status: 'depleted', updated_at: LATER });
    await db.insert('customers', { id: CUST, first_name: 'Ada' });
    await db.update('customers', { last_name: 'Example' }, { filters: [['id', 'eq', CUST]] });
    expect(w.rows('customers')[0]).toMatchObject({ contact_name: 'Ada Example', updated_at: LATER });
  });

  it('H-mkt and H-tender', async () => {
    const w = makeWorld();
    const db = new D1Db(w.engine);
    await db.insert('marketing_campaigns', { id: CAMPAIGN, name: 'C', subject_a: 'S', body: 'B' });
    await db.insert('marketing_subscribers', { id: SUB, email: 'sub@example.test' });
    await db.insert('marketing_analytics', { campaign_id: CAMPAIGN });
    await db.insert('marketing_events', { campaign_id: CAMPAIGN, subscriber_id: SUB, event_type: 'clicked' });
    await db.insert('marketing_events', { campaign_id: CAMPAIGN, subscriber_id: SUB, event_type: 'clicked' });
    expect(w.rows('marketing_analytics')[0].clicks).toBe(1);
    await db.insert('tender_connectors', { id: TCON, country_code: 'CY', country_name: 'Cyprus' });
    await db.update('tender_connectors', { last_scan_at: LATER, last_scan_count: 3 }, { filters: [['id', 'eq', TCON]] });
    expect(w.rows('tender_connectors')[0]).toMatchObject({ last_scanned_at: LATER, scan_count: 3 });
  });

  const merge = (onConflict: string[]) => ({ onConflict, ignoreDuplicates: false });
  const ignore = (onConflict: string[]) => ({ onConflict, ignoreDuplicates: true });

  it('upserts apply H-stock and H-upd: the insert branch derives the areas, the update branch the depleted rule, ignore changes nothing', async () => {
    const w = makeWorld();
    const db = new D1Db(w.engine);
    await db.insert('materials', { id: MAT, name: 'S235', category: 'sheet_metal' });
    await db.insert('stock_items', [{ id: ITEM, material_id: MAT, width_mm: 200, height_mm: 10 }], merge(['id']));
    expect(w.rows('stock_items')[0]).toMatchObject({ total_area_mm2: 2000, remaining_area_mm2: 2000, updated_at: START });
    later(w);
    await db.insert('stock_items', [{ id: ITEM, material_id: MAT, remaining_area_mm2: -10 }], merge(['id']));
    expect(w.rows('stock_items')[0]).toMatchObject({ total_area_mm2: 2000, remaining_area_mm2: 0, status: 'depleted', updated_at: LATER });
    w.now = new Date(Date.parse('2026-12-06T10:09:00+00:00'));
    await db.insert('stock_items', [{ id: ITEM, material_id: MAT, remaining_area_mm2: 50 }], ignore(['id']));
    expect(w.rows('stock_items')).toHaveLength(1);
    expect(w.rows('stock_items')[0]).toMatchObject({ remaining_area_mm2: 0, status: 'depleted', updated_at: LATER });
  });

  it('upserts apply H-contact and H-upd on both branches', async () => {
    const w = makeWorld();
    const db = new D1Db(w.engine);
    const CUST2 = 'c7000000-0000-4000-8000-000000000002';
    await db.insert('customers', [{ id: CUST, first_name: 'Ada', last_name: null }], merge(['id']));
    later(w);
    await db.insert('customers', [{ id: CUST, first_name: 'Ada', last_name: 'Example' }, { id: CUST2, first_name: 'Grace', last_name: 'Hopper' }], merge(['id']));
    expect(w.rows('customers').map((c) => [c.id, c.contact_name, c.updated_at])).toEqual([[CUST, 'Ada Example', LATER], [CUST2, 'Grace Hopper', LATER]]);
    await db.insert('customers', [{ id: CUST, first_name: 'Other', last_name: 'Name' }], ignore(['id']));
    expect(w.rows('customers', '"id" = ?', CUST)[0]).toMatchObject({ first_name: 'Ada', contact_name: 'Ada Example' });
  });

  it('upserts apply H-mkt (a new event counts once; an existing one, merged or ignored, does not count again) and H-tender', async () => {
    const w = makeWorld();
    const db = new D1Db(w.engine);
    const EVENT = 'f7100000-0000-4000-8000-000000000001';
    await db.insert('marketing_campaigns', { id: CAMPAIGN, name: 'C', subject_a: 'S', body: 'B' });
    await db.insert('marketing_subscribers', { id: SUB, email: 'sub@example.test' });
    await db.insert('marketing_analytics', { campaign_id: CAMPAIGN });
    const ev = { id: EVENT, campaign_id: CAMPAIGN, subscriber_id: SUB, event_type: 'opened' };
    await db.insert('marketing_events', [ev], merge(['id']));
    await db.insert('marketing_events', [ev], merge(['id']));
    await db.insert('marketing_events', [ev], ignore(['id']));
    expect(w.rows('marketing_analytics')[0].opens).toBe(1);
    expect(w.rows('marketing_events')).toHaveLength(1);
    await db.insert('tender_connectors', [{ id: TCON, country_code: 'CY', country_name: 'Cyprus', last_scan_count: 2, scan_count: 2 }], merge(['id']));
    later(w);
    await db.insert('tender_connectors', [{ country_code: 'CY', country_name: 'Cyprus', last_scan_at: LATER, last_scan_count: 5 }], merge(['country_code']));
    expect(w.rows('tender_connectors')[0]).toMatchObject({ last_scan_count: 5, scan_count: 5, last_scanned_at: LATER });
  });

  it('H-upd on a merge upsert of a table with only the generic hook; ignore-duplicates keeps updated_at', async () => {
    const w = makeWorld();
    const db = new D1Db(w.engine);
    await db.insert('silo_categories', [{ name: 'laser', updated_at: EARLY }], merge(['name']));
    later(w);
    await db.insert('silo_categories', [{ name: 'laser', updated_at: EARLY }, { name: 'bending', updated_at: EARLY }], merge(['name']));
    expect(Object.fromEntries(w.rows('silo_categories').map((r) => [r.name, r.updated_at]))).toEqual({ laser: LATER, bending: EARLY });
    w.now = new Date(Date.parse('2026-12-06T10:09:00+00:00'));
    await db.insert('silo_categories', [{ name: 'laser' }], ignore(['name']));
    expect(w.rows('silo_categories', '"name" = ?', 'laser')[0].updated_at).toBe(LATER);
  });

  it('H-flags: bookkeeping keeps rev and updated_at, an edit takes a revision, a merge upsert follows the update rule', async () => {
    const w = makeWorld();
    const db = new D1Db(w.engine);
    const key = 'agent.growth.reddit';
    const before = w.rows('feature_flags', '"key" = ?', key)[0];
    later(w);
    await db.update('feature_flags', { kv_synced_rev: before.rev }, { filters: [['key', 'eq', key]] });
    expect(w.rows('feature_flags', '"key" = ?', key)[0]).toMatchObject({ rev: before.rev, updated_at: before.updated_at });
    await db.update('feature_flags', { enabled: !before.enabled }, { filters: [['key', 'eq', key]] });
    expect(w.rows('feature_flags', '"key" = ?', key)[0]).toMatchObject({ rev: SEED_REV + 1, updated_at: LATER });
    await db.insert('feature_flags', { key, tenant_id: T1, enabled: before.enabled }, { onConflict: ['key', 'tenant_id'], ignoreDuplicates: false });
    expect(w.rows('feature_flags', '"key" = ?', key)[0]).toMatchObject({ rev: SEED_REV + 2, enabled: before.enabled });
  });
});
