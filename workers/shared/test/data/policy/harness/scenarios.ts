// One scenario per browser table of the matrix (PHASE7_SPEC.md §4.6.2): the labelled rows each persona reads,
// updates and deletes, and the labelled insert candidates. The expected outcome per persona is the hand-written oracle
// policy-matrix.expected.json; these fixtures only name the rows.

import { SCHEMA } from '../../../../src/data/schema.generated';
import type { SqlValue } from '../../../../src/data/types';
import type { Row } from './client';
import { encodeFor } from './mini-engine';
import type { TestDb } from './sqlite';
import { fixedId, IDS, LONG_AGO, minutesAgo, newId, put, type Actor } from './world';

export type Key = Record<string, SqlValue>;

export interface Scenario {
  table: string;
  /** Columns that identify a row (default: the primary key). */
  key?: readonly string[];
  /** A view: read only. */
  view?: boolean;
  /** Seeds parents, the labelled rows and their children; returns label → key. */
  seed(t: TestDb): Record<string, Key>;
  /** Insert candidates by label, for the acting account. */
  inserts?(actor: Actor): Record<string, Row>;
  /** Runs before one insert candidate (inside its rollback), e.g. to free a unique slot the candidate needs. */
  prepare?(label: string, t: TestDb, actor: Actor): void;
  /** The update every persona tries on every labelled row. */
  touch?: Row;
  /** Labelled rows that are not delete targets (parents of base rows). */
  noDelete?: readonly string[];
}

export function keyColumns(s: Scenario): readonly string[] {
  return s.key ?? SCHEMA.tables[s.table].primaryKey;
}

export function keyOf(s: Scenario, row: Row): Key {
  const m = SCHEMA.tables[s.table];
  const out: Key = {};
  for (const c of keyColumns(s)) {
    const col = m.columns.find((x) => x.name === c);
    if (col === undefined) throw new Error(`fixture: no column ${s.table}.${c}`);
    out[c] = encodeFor(col, row[c]);
  }
  return out;
}

const hex = (c: string): string => c.repeat(64);

// ===== Shared parents =====

export const C = { OWN: fixedId(20, 1), FOREIGN: fixedId(20, 2), TADM: fixedId(20, 3), UNLINKED: fixedId(20, 4) };

export const R = {
  MINE: fixedId(21, 1),
  MINE_SUBMITTED: fixedId(21, 2),
  FOREIGN: fixedId(21, 3),
  PART: fixedId(21, 4),
  RECENT: fixedId(21, 5),
  APPROVED_RECENT: fixedId(21, 6),
  TADM: fixedId(21, 7),
};

export const RFQ_NUMBER = {
  MINE: 'RFQ-01112026-1',
  FOREIGN: 'RFQ-01112026-2',
  PART: 'RFQ-01112026-3',
  RECENT: 'RFQ-06122026-1',
  APPROVED_RECENT: 'ORD-06122026-1',
};

export const O = { MINE: fixedId(22, 1), FOREIGN: fixedId(22, 2), PART: fixedId(22, 3), NEW: fixedId(22, 4) };

const MC_DEF = fixedId(23, 1);
const CM_DEF = fixedId(23, 2);
const CAP_A = 'cap_a';
const CAP_B = 'cap_b';

export function seedCustomers(t: TestDb): void {
  put(t, 'customers', { id: C.OWN, user_id: IDS.U_CUST, email: 'own-row@example.test', company_name: 'Own Ltd', created_at: LONG_AGO });
  put(t, 'customers', { id: C.FOREIGN, user_id: IDS.U_X, email: 'foreign-row@example.test', company_name: 'Foreign Ltd', created_at: LONG_AGO });
  put(t, 'customers', { id: C.TADM, user_id: null, tenant_id: IDS.T_OTHER, email: 'tenant-row@example.test', company_name: 'Tenant Ltd', created_at: LONG_AGO });
}

export function seedRfq(t: TestDb, id: string, values: Row): Row {
  return put(t, 'rfqs', { id, company_name: 'Synthetic GmbH', created_at: LONG_AGO, ...values });
}

function seedCatalogueParents(t: TestDb): void {
  put(t, 'material_categories', { id: MC_DEF, tenant_id: IDS.T_DEF, name: 'Sheets', slug: 'sheets', form_factor: 'sheet' });
  put(t, 'catalog_materials', { id: CM_DEF, tenant_id: IDS.T_DEF, category_id: MC_DEF, name: 'S235 sheet', material_grade: 'S235', form_factor: 'sheet' });
}

// ===== Builders =====

/** A table with one seeded row 'row' and one insert candidate 'new'. */
function single(table: string, row: () => Row, candidate: () => Row, touch: Row, extra: Partial<Scenario> = {}): Scenario {
  const s: Scenario = {
    table,
    touch,
    seed(t) {
      return { row: keyOf(s, put(t, table, row())) };
    },
    inserts: () => ({ new: candidate() }),
    ...extra,
  };
  return s;
}

const [NDA_1, NDA_2] = ['7d000000-0000-4000-8000-000000000001', '7d000000-0000-4000-8000-000000000002'];
const [NDA_RFQ_1, NDA_RFQ_2] = ['7d000000-0000-4000-8000-000000000011', '7d000000-0000-4000-8000-000000000012'];
const ndaRow = (id: string, name = 'A'): Row => ({ id, consent_id: newId(), text_version: 'nda.en', name, company: 'B', email: 'a@example.test', accepted_at: '2026-12-24T10:00:00+00:00' });
function seedNdaText(t: TestDb): void {
  put(t, 'nda_texts', { id: 'nda.en', text_id: 'nda', language: 'en', title: 'T', body: 'B', accept_label: 'L', approved_at: '2026-12-01T00:00:00+00:00' });
}

/** As `single`, with parents seeded first. */
function withParents(table: string, parents: (t: TestDb) => void, row: () => Row, candidate: () => Row, touch: Row): Scenario {
  const s: Scenario = {
    table,
    touch,
    seed(t) {
      parents(t);
      return { row: keyOf(s, put(t, table, row())) };
    },
    inserts: () => ({ new: candidate() }),
  };
  return s;
}

function labelled(table: string, seed: (t: TestDb, s: Scenario) => Record<string, Row>, rest: Omit<Scenario, 'table' | 'seed'>): Scenario {
  const s: Scenario = {
    table,
    ...rest,
    seed(t) {
      const rows = seed(t, s);
      return Object.fromEntries(Object.entries(rows).map(([label, row]) => [label, keyOf(s, row)]));
    },
  };
  return s;
}

const PARENT_RFQ = fixedId(24, 1);
const PARENT_ORDER = fixedId(24, 2);
const PARENT_ITEM = fixedId(24, 3);
const PARENT_MATERIAL = fixedId(24, 4);
const PARENT_RFQ_2 = fixedId(24, 5);
const PARENT_MATERIAL_2 = fixedId(24, 6);

// ===== Scenarios =====

export const SCENARIOS: readonly Scenario[] = [
  // Agent layer: staff read.
  single('agent_runs',
    () => ({ id: newId(), agent: 'quote_intake', trigger: 'manual', idempotency_key: 'seeded-key' }),
    () => ({ id: newId(), agent: 'quote_intake', trigger: 'manual', idempotency_key: 'new-key' }),
    { error: 'touched' }),
  single('inbound_emails',
    () => ({ id: newId(), message_id: '<seeded@example.test>', message_id_sha256: hex('a'), mailbox: 'rfq', from_email: 'sender@example.test', received_at: LONG_AGO }),
    () => ({ id: newId(), message_id: '<new@example.test>', message_id_sha256: hex('b'), mailbox: 'rfq', from_email: 'sender@example.test', received_at: LONG_AGO }),
    { subject: 'touched' }),
  withParents('quote_workflows', (t) => { seedRfq(t, PARENT_RFQ, {}); seedRfq(t, PARENT_RFQ_2, {}); },
    () => ({ id: newId(), rfq_id: PARENT_RFQ, quote_version: 1, workflow_instance_id: `quote-${PARENT_RFQ}-v1` }),
    () => ({ id: newId(), rfq_id: PARENT_RFQ_2, quote_version: 1, workflow_instance_id: `quote-${PARENT_RFQ_2}-v1` }),
    { current_step: 'touched' }),
  single('feature_flags',
    () => ({ key: 'test.seeded', tenant_id: IDS.T_DEF }),
    () => ({ key: 'test.new', tenant_id: IDS.T_DEF }),
    { description: 'touched' }),
  single('pricing_rules',
    () => ({ id: newId(), process: 'cnc', rule_key: 'base_rate', value: 1, unit: 'eur_per_hour' }),
    () => ({ id: newId(), process: 'cnc', rule_key: 'setup_fee', value: 2, unit: 'eur' }),
    { notes: 'touched' }),
  single('cad_jobs',
    () => ({ id: newId(), idempotency_key: `${hex('c')}:analyse:${hex('d')}`, job_type: 'analyse', input_r2_key: 'cad/seeded', input_sha256: hex('c') }),
    () => ({ id: newId(), idempotency_key: `${hex('c')}:analyse:${hex('e')}`, job_type: 'analyse', input_r2_key: 'cad/new', input_sha256: hex('c') }),
    { error: 'touched' }),
  withParents('stock_reservations',
    (t) => {
      put(t, 'orders', { id: PARENT_ORDER, title: 'Parent order', created_at: LONG_AGO });
      put(t, 'order_items', { id: PARENT_ITEM, order_id: PARENT_ORDER, product_name: 'Part' });
      put(t, 'materials', { id: PARENT_MATERIAL, name: 'Steel', category: 'sheet' });
      put(t, 'materials', { id: PARENT_MATERIAL_2, name: 'Aluminium', category: 'sheet' });
    },
    () => ({ id: newId(), order_item_id: PARENT_ITEM, order_id: PARENT_ORDER, material_id: PARENT_MATERIAL, quantity: 1, expires_at: LONG_AGO }),
    () => ({ id: newId(), order_item_id: PARENT_ITEM, order_id: PARENT_ORDER, material_id: PARENT_MATERIAL_2, quantity: 2, expires_at: LONG_AGO }),
    { area_mm2: 5 }),

  // Settings: admins.
  labelled('app_settings', (t) => ({
    plain: put(t, 'app_settings', { id: newId(), key: 'plain_setting', value: 'plain-value', is_secret: false }),
    secret: put(t, 'app_settings', { id: newId(), key: 'protected_setting', value: ['seeded', 'value', String(Date.now())].join('-'), is_secret: true }),
  }), {
    inserts: () => ({ new: { id: newId(), key: 'new_setting', value: 'new-value' } }),
    touch: { description: 'touched' },
  }),

  // Content.
  single('article_generation_logs', () => ({ id: newId(), summary_data: { seeded: true } }), () => ({ id: newId(), summary_data: {} }), { summary_data: { touched: true } }),
  single('article_titles', () => ({ id: newId(), title: 'Seeded title' }), () => ({ id: newId(), title: 'New title' }), { title: 'touched' }),
  single('silo_categories', () => ({ id: newId(), name: 'silo-seeded' }), () => ({ id: newId(), name: 'silo-new' }), { name: 'silo-touched' }),
  labelled('articles', (t) => ({
    published: put(t, 'articles', { id: newId(), title: 'Published', slug: 'published', content: 'c', status: 'published' }),
    draft: put(t, 'articles', { id: newId(), title: 'Draft', slug: 'draft', content: 'c', status: 'draft' }),
  }), {
    inserts: () => ({
      published_new: { id: newId(), title: 'New published', slug: 'published-new', content: 'c', status: 'published' },
      draft_new: { id: newId(), title: 'New draft', slug: 'draft-new', content: 'c', status: 'draft' },
    }),
    touch: { excerpt: 'touched' },
  }),
  ...(['content_pages', 'service_pages'] as const).map((table) => labelled(table, (t) => ({
    published: put(t, table, { id: newId(), slug: 'published', language: 'en', title: 'P', meta_description: 'm', h1: 'h', tagline: 't', lead_paragraph: 'l', status: 'published' }),
    draft: put(t, table, { id: newId(), slug: 'draft', language: 'en', title: 'D', meta_description: 'm', h1: 'h', tagline: 't', lead_paragraph: 'l', status: 'draft' }),
  }), {
    inserts: () => ({ new: { id: newId(), slug: 'new', language: 'en', title: 'N', meta_description: 'm', h1: 'h', tagline: 't', lead_paragraph: 'l', status: 'published' } }),
    touch: { tagline: 'touched' },
  })),
  single('impressum_settings', () => ({ id: newId() }), () => ({ id: newId() }), { address_country: 'touched' }),

  // Capabilities and tenant configuration.
  single('capabilities_registry', () => ({ key: 'cap_seeded', label: 'Seeded' }), () => ({ key: 'cap_new', label: 'New' }), { label: 'touched' }),
  withParents('quote_fields_registry', (t) => { put(t, 'capabilities_registry', { key: CAP_A, label: 'A' }); },
    () => ({ id: newId(), capability: CAP_A, field_key: 'f1', label: 'F1', field_type: 'text' }),
    () => ({ id: newId(), capability: CAP_A, field_key: 'f2', label: 'F2', field_type: 'text' }),
    { label: 'touched' }),
  labelled('tenant_capabilities', (t) => {
    put(t, 'capabilities_registry', { key: CAP_A, label: 'A' });
    put(t, 'capabilities_registry', { key: CAP_B, label: 'B' });
    return {
      deft: put(t, 'tenant_capabilities', { id: newId(), tenant_id: IDS.T_DEF, capability: CAP_A }),
      tadm: put(t, 'tenant_capabilities', { id: newId(), tenant_id: IDS.T_OTHER, capability: CAP_A }),
    };
  }, {
    inserts: () => ({
      deft_new: { id: newId(), tenant_id: IDS.T_DEF, capability: CAP_B },
      tadm_new: { id: newId(), tenant_id: IDS.T_OTHER, capability: CAP_B },
    }),
    touch: { sort_order: 7 },
  }),
  labelled('tenant_quote_fields', (t) => {
    put(t, 'capabilities_registry', { key: CAP_A, label: 'A' });
    return {
      deft: put(t, 'tenant_quote_fields', { id: newId(), tenant_id: IDS.T_DEF, capability: CAP_A, field_key: 'f1' }),
      tadm: put(t, 'tenant_quote_fields', { id: newId(), tenant_id: IDS.T_OTHER, capability: CAP_A, field_key: 'f1' }),
    };
  }, {
    inserts: () => ({
      deft_new: { id: newId(), tenant_id: IDS.T_DEF, capability: CAP_A, field_key: 'f2' },
      tadm_new: { id: newId(), tenant_id: IDS.T_OTHER, capability: CAP_A, field_key: 'f2' },
    }),
    touch: { sort_order: 7 },
  }),
  labelled('tenant_pages', (t) => ({
    deft_pub: put(t, 'tenant_pages', { id: newId(), tenant_id: IDS.T_DEF, slug: 'home', title: 'Home', is_published: true }),
    deft_draft: put(t, 'tenant_pages', { id: newId(), tenant_id: IDS.T_DEF, slug: 'draft', title: 'Draft', is_published: false }),
    tadm_pub: put(t, 'tenant_pages', { id: newId(), tenant_id: IDS.T_OTHER, slug: 'home', title: 'Home', is_published: true }),
    tadm_draft: put(t, 'tenant_pages', { id: newId(), tenant_id: IDS.T_OTHER, slug: 'draft', title: 'Draft', is_published: false }),
  }), {
    inserts: () => ({
      deft_new: { id: newId(), tenant_id: IDS.T_DEF, slug: 'new', title: 'New' },
      tadm_new: { id: newId(), tenant_id: IDS.T_OTHER, slug: 'new', title: 'New' },
    }),
    touch: { title: 'touched' },
  }),
  labelled('tenants', (t) => {
    // The tenant administrator also administers the inactive tenant: it reads that tenant through its own rule, while
    // the public rule shows active tenants only.
    put(t, 'user_tenant_roles', { id: newId(), user_id: IDS.U_TADM, tenant_id: IDS.T_INACTIVE, role: 'tenant_admin', created_at: LONG_AGO });
    return {
      default: { id: IDS.T_DEF },
      tadm: { id: IDS.T_OTHER },
      inactive: { id: IDS.T_INACTIVE },
      active: put(t, 'tenants', { id: newId(), slug: 'extra', name: 'Extra tenant', is_active: true }),
    };
  }, {
    inserts: () => ({
      new_active: { id: newId(), slug: 'new-active', name: 'New active' },
      new_inactive: { id: newId(), slug: 'new-inactive', name: 'New inactive', is_active: false },
    }),
    touch: { welcome_message: 'touched' },
    // The default tenant is the parent of the base partner rows.
    noDelete: ['default'],
  }),

  // Catalogue and materials.
  ...(['catalog_materials', 'material_categories'] as const).map((table) => labelled(table, (t) => {
    put(t, 'material_categories', { id: MC_DEF, tenant_id: IDS.T_DEF, name: 'Sheets', slug: 'sheets', form_factor: 'sheet' });
    if (table === 'material_categories') {
      return {
        deft: { id: MC_DEF },
        other: put(t, table, { id: newId(), tenant_id: IDS.T_OTHER, name: 'Other sheets', slug: 'other-sheets', form_factor: 'sheet' }),
      };
    }
    return {
      deft: put(t, table, { id: newId(), tenant_id: IDS.T_DEF, category_id: MC_DEF, name: 'Default', material_grade: 'S235', form_factor: 'sheet' }),
      other: put(t, table, { id: newId(), tenant_id: IDS.T_OTHER, category_id: MC_DEF, name: 'Other', material_grade: 'S235', form_factor: 'sheet' }),
    };
  }, {
    inserts: () => table === 'material_categories'
      ? {
          deft_new: { id: newId(), tenant_id: IDS.T_DEF, name: 'New', slug: 'new-default', form_factor: 'sheet' },
          other_new: { id: newId(), tenant_id: IDS.T_OTHER, name: 'New', slug: 'new-other', form_factor: 'sheet' },
        }
      : {
          deft_new: { id: newId(), tenant_id: IDS.T_DEF, category_id: MC_DEF, name: 'New', material_grade: 'S355', form_factor: 'sheet' },
          other_new: { id: newId(), tenant_id: IDS.T_OTHER, category_id: MC_DEF, name: 'New', material_grade: 'S355', form_factor: 'sheet' },
        },
    touch: table === 'material_categories' ? { description: 'touched' } : { notes: 'touched' },
  })),
  withParents('catalog_stock_log', seedCatalogueParents,
    () => ({ id: newId(), material_id: CM_DEF, change_type: 'receive', quantity_before: 0, quantity_change: 1, quantity_after: 1 }),
    () => ({ id: newId(), material_id: CM_DEF, change_type: 'consume', quantity_before: 1, quantity_change: -1, quantity_after: 0 }),
    { reason: 'touched' }),
  withParents('material_documents', seedCatalogueParents,
    () => ({ id: newId(), category_id: MC_DEF, title: 'Sheet data', file_url: 'https://files.example.test/a.pdf' }),
    () => ({ id: newId(), material_id: CM_DEF, title: 'New data', file_url: 'https://files.example.test/b.pdf' }),
    { title: 'touched' }),
  // Source of each request (roadmap WP 1.1).
  single('lead_attribution', () => ({ id: newId(), subject_type: 'rfq', subject_id: newId(), channel: 'web_form' }),
    () => ({ id: newId(), subject_type: 'rfq', subject_id: newId(), channel: 'email' }), { language: 'de' }),
  // Accepted non-disclosure agreements and their requests (roadmap WP 2.5).
  withParents('nda_acceptances', seedNdaText, () => ndaRow(newId()), () => ndaRow(newId(), 'New'), { visitor_mail: 'sent' }),
  withParents('nda_requests', (t) => {
    seedNdaText(t);
    for (const id of [NDA_1, NDA_2]) put(t, 'nda_acceptances', ndaRow(id));
    for (const id of [NDA_RFQ_1, NDA_RFQ_2]) seedRfq(t, id, {});
  }, () => ({ rfq_id: NDA_RFQ_1, acceptance_id: NDA_1 }), () => ({ rfq_id: NDA_RFQ_2, acceptance_id: NDA_1 }), { acceptance_id: NDA_2 }),
  // Answers of the page "Part no longer available?" (roadmap WP 10.7).
  withParents('replacement_requests', (t) => {
    for (const id of [NDA_RFQ_1, NDA_RFQ_2]) seedRfq(t, id, {});
  }, () => ({ rfq_id: NDA_RFQ_1, safety: 'yes', rights_version: 'v1', created_at: '2026-12-01T00:00:00+00:00' }), () => ({ rfq_id: NDA_RFQ_2, safety: 'no', rights_version: 'v1', created_at: '2026-12-01T00:00:00+00:00' }), { safety: 'unsure' }),
  // Requests made with "Reorder" in the customer area (roadmap WP 8.1): staff read, nobody writes.
  withParents('reorders', (t) => {
    for (const id of [NDA_RFQ_1, NDA_RFQ_2]) seedRfq(t, id, {});
  }, () => ({ id: newId(), rfq_id: NDA_RFQ_1, request_id: NDA_RFQ_1, user_id: newId(), created_at: '2026-12-01T00:00:00Z' }), () => ({ id: newId(), rfq_id: NDA_RFQ_2, request_id: NDA_RFQ_2, user_id: newId(), created_at: '2026-12-01T00:00:00Z' }), { order_number: 'touched' }),
  // Texts waiting for approval (roadmap WP 1.2).
  single('drafts', () => ({ id: newId(), channel: 'test', source: 'test', dedupe_key: newId(), title: 'Seeded', body: 'Text', expires_at: '2027-01-01T00:00:00Z' }),
    () => ({ id: newId(), channel: 'test', source: 'test', dedupe_key: newId(), title: 'New', body: 'Text', expires_at: '2027-01-01T00:00:00Z' }), { title: 'touched' }),
  // The price a customer hopes for (roadmap WP 9.4).
  withParents('rfq_target_prices', (t) => {
    for (const id of [NDA_RFQ_1, NDA_RFQ_2]) seedRfq(t, id, {});
  }, () => ({ rfq_id: NDA_RFQ_1, amount: 1, basis: 'piece', created_at: '2026-12-01T00:00:00+00:00' }), () => ({ rfq_id: NDA_RFQ_2, amount: 2, basis: 'total', created_at: '2026-12-01T00:00:00+00:00' }), { amount: 3 }),
  // What a model read in the files of a web request (roadmap WP 11).
  withParents('rfq_file_readings', (t) => {
    for (const id of [NDA_RFQ_1, NDA_RFQ_2]) seedRfq(t, id, {});
  }, () => ({ rfq_id: NDA_RFQ_1, reading: { v: 1 }, created_at: '2026-12-01T00:00:00+00:00' }), () => ({ rfq_id: NDA_RFQ_2, reading: { v: 1 }, created_at: '2026-12-01T00:00:00+00:00' }), { reading: { v: 2 } }),
  // Lost reasons (roadmap WP 2.3): staff write their own answer only.
  labelled('quote_outcomes', (t) => {
    seedRfq(t, R.MINE, {});
    const row = (source: string) => put(t, 'quote_outcomes', { id: newId(), rfq_id: R.MINE, quote_version: 1, reason: 'price', source });
    return { staff: row('staff'), link: row('link'), reply: row('reply') };
  }, {
    inserts: () => ({
      staff_new: { id: newId(), rfq_id: R.MINE, quote_version: 2, reason: 'other', source: 'staff' },
      link_new: { id: newId(), rfq_id: R.MINE, quote_version: 2, reason: 'other', source: 'link' },
    }),
    touch: { reason: 'delivery_time' },
  }),
  // Outbound link pool and its article assignments (SEO work order 15 Dec 2026, Phase 2.4).
  single('outbound_link_pool', () => ({ id: `pool-${newId()}`, publisher: 'ISO', kind: 'standard', title: 'Seeded', url: 'https://www.iso.org/standard/1.html' }),
    () => ({ id: `pool-${newId()}`, publisher: 'ISO', kind: 'standard', title: 'New', url: 'https://www.iso.org/standard/2.html' }), { note: 'touched' }),
  withParents('article_outbound_links', (t) => { put(t, 'outbound_link_pool', { id: 'pool-parent', publisher: 'ISO', kind: 'standard', title: 'P', url: 'https://www.iso.org/standard/3.html' }); },
    () => ({ translation_id: newId(), pool_id: 'pool-parent', position: 1 }),
    () => ({ translation_id: newId(), pool_id: 'pool-parent', position: 2 }),
    { supports_sentence: 'touched' }),
  single('materials', () => ({ id: newId(), name: 'Steel', category: 'sheet' }), () => ({ id: newId(), name: 'Aluminium', category: 'sheet' }), { notes: 'touched' }),

  // Leads and growth.
  single('company_leads',
    () => ({ id: newId(), source: 'manual', source_url: 'https://example.test/company-a', company_name: 'Lead A' }),
    () => ({ id: newId(), source: 'manual', source_url: 'https://example.test/company-b', company_name: 'Lead B' }),
    { description: 'touched' }),
  single('lead_keywords', () => ({ id: newId(), keyword: 'kw-seeded' }), () => ({ id: newId(), keyword: 'kw-new' }), { category: 'touched' }),
  single('leads',
    () => ({ id: newId(), source: 'reddit', title: 'Seeded lead', external_id: 'e1', source_url: 'https://example.test/lead-1' }),
    () => ({ id: newId(), source: 'reddit', title: 'New lead', external_id: 'e2', source_url: 'https://example.test/lead-2' }),
    { notes: 'touched' }),
  single('monitored_subreddits', () => ({ id: newId(), subreddit: 'seeded' }), () => ({ id: newId(), subreddit: 'newsub' }), { description: 'touched' }),
  single('saved_searches', () => ({ id: newId(), search_url: 'https://example.test/s1' }), () => ({ id: newId(), search_url: 'https://example.test/s2' }), { name: 'touched' }),

  // Search Console.
  // Weekly Search Console report (roadmap WP 7.2).
  single('gsc_weekly_reports', () => ({ id: newId(), iso_week: newId(), state: 'ok' }), () => ({ id: newId(), iso_week: newId(), state: 'ok' }), { state: 'touched' }),
  // Companies of the radar (roadmap WP 10.2).
  single('radar_companies', () => ({ id: newId(), source: 'ted_awards', source_ref: newId(), company_name: 'A', company_key: 'a', country: 'SE' }), () => ({ id: newId(), source: 'ted_awards', source_ref: newId(), company_name: 'B', company_key: 'b', country: 'SE' }), { status: 'filtered' }),
  // Trade fairs of the radar (roadmap WP 10.3).
  single('radar_fairs', () => ({ id: newId(), name: newId(), place: 'Lyon', country: 'FR', starts_on: '2027-03-09', ends_on: '2027-03-12' }), () => ({ id: newId(), name: newId(), place: 'Lyon', country: 'FR', starts_on: '2027-03-09', ends_on: '2027-03-12' }), { place: 'Paris' }),
  single('gsc_inspection_cache', () => ({ url: 'https://example.test/a' }), () => ({ url: 'https://example.test/b' }), { coverage_state: 'touched' }),
  labelled('gsc_latest_submissions', (t) => {
    put(t, 'gsc_indexing_log', { id: 1, url: 'https://example.test/a', action: 'URL_UPDATED', status: 'success', submitted_at: LONG_AGO });
    put(t, 'gsc_indexing_log', { id: 2, url: 'https://example.test/a', action: 'URL_UPDATED', status: 'error', submitted_at: LONG_AGO });
    return { row: { url: 'https://example.test/a' } };
  }, {
    key: ['url'],
    view: true,
    // Writes to the view are refused for every principal (400 55000); these are the attempted writes.
    inserts: () => ({ new: { url: 'https://example.test/b', submitted_at: LONG_AGO } }),
    touch: { submitted_by: 'touched' },
  }),
  single('gsc_monitored_urls', () => ({ id: 1, url: 'https://example.test/m1' }), () => ({ id: 2, url: 'https://example.test/m2' }), { label: 'touched' }),

  // Marketing.
  single('marketing_analytics', () => ({ id: newId() }), () => ({ id: newId() }), { opens: 5 }),
  single('marketing_campaign_recipients', () => ({ id: newId() }), () => ({ id: newId() }), { custom_subject: 'touched' }),
  single('marketing_campaigns', () => ({ id: newId(), name: 'Seeded', subject_a: 's', body: 'b' }), () => ({ id: newId(), name: 'New', subject_a: 's', body: 'b' }), { name: 'touched' }),
  single('marketing_events', () => ({ id: newId(), event_type: 'sent' }), () => ({ id: newId(), event_type: 'delivered' }), { resend_email_id: 'touched' }),
  single('marketing_settings', () => ({ id: newId() }), () => ({ id: newId() }), { tracking_domain: 'touched.example.test' }),
  single('marketing_subscribers', () => ({ id: newId(), email: 'subscriber@example.test' }), () => ({ id: newId(), email: 'subscriber-new@example.test' }), { name: 'touched' }),
  single('marketing_templates', () => ({ id: newId(), name: 'Seeded', subject: 's', body: 'b' }), () => ({ id: newId(), name: 'New', subject: 's', body: 'b' }), { name: 'touched' }),
  single('marketing_sender_accounts',
    () => ({ id: newId(), email: 'sender-a@example.test', display_name: 'A', provider: 'resend', provider_config: { api_key: ['seeded', 'key', String(Date.now())].join('-') } }),
    () => ({ id: newId(), email: 'sender-b@example.test', display_name: 'B', provider: 'resend', provider_config: {} }),
    { display_name: 'touched' }),

  // Partners and production.
  withParents('partner_ratings', () => undefined,
    () => ({ id: newId(), partner_id: IDS.PP_OTHER, score: 3, comment: 'ok' }),
    () => ({ id: newId(), partner_id: IDS.PP_OTHER, score: 4, comment: 'good' }),
    { comment: 'touched' }),
  labelled('production_partners', (t) => ({
    own: { id: IDS.PP_OWN },
    other: { id: IDS.PP_OTHER },
    tadm: put(t, 'production_partners', { id: newId(), company_name: 'Tenant Works', contact_name: 'T', email: 'tenant-partner@example.test', tenant_id: IDS.T_OTHER }),
  }), {
    inserts: () => ({
      new: { id: newId(), company_name: 'New Works', contact_name: 'N', email: 'new-partner@example.test', tenant_id: IDS.T_DEF },
      tadm_new: { id: newId(), company_name: 'New Tenant Works', contact_name: 'N', email: 'new-tenant-partner@example.test', tenant_id: IDS.T_OTHER },
    }),
    touch: { phone: 'touched' },
  }),
  labelled('products', (t) => ({
    deft: put(t, 'products', { id: newId(), name: 'Default product', tenant_id: IDS.T_DEF }),
    tadm: put(t, 'products', { id: newId(), name: 'Tenant product', tenant_id: IDS.T_OTHER }),
  }), {
    inserts: () => ({
      new: { id: newId(), name: 'New product', tenant_id: IDS.T_DEF },
      tadm_new: { id: newId(), name: 'New tenant product', tenant_id: IDS.T_OTHER },
    }),
    touch: { description: 'touched' },
  }),
  single('quote_files',
    () => ({ id: newId(), quote_request_id: fixedId(25, 1), file_name: 'a.step', file_path: 'q/a.step', file_type: 'step', file_size: 1 }),
    () => ({ id: newId(), quote_request_id: fixedId(25, 1), file_name: 'b.step', file_path: 'q/b.step', file_type: 'step', file_size: 1 }),
    { file_name: 'touched' }),

  // Accounts.
  labelled('customer_profiles', (t) => ({
    cust: put(t, 'customer_profiles', { id: newId(), user_id: IDS.U_CUST }),
    other: put(t, 'customer_profiles', { id: newId(), user_id: IDS.U_X }),
  }), {
    inserts: (actor) => ({
      self: { id: newId(), user_id: actor.uid, company_name: 'Self' },
      foreign: { id: newId(), user_id: IDS.U_Y, company_name: 'Foreign' },
    }),
    prepare(label, t, actor) {
      // One profile per account: the actor's own seeded profile makes room for the candidate.
      if (label === 'self' && actor.uid !== null) t.run('DELETE FROM customer_profiles WHERE user_id = ?', [actor.uid]);
    },
    touch: { company_name: 'touched' },
  }),
  labelled('customers', (t) => {
    seedCustomers(t);
    return {
      own: { id: C.OWN },
      foreign: { id: C.FOREIGN },
      tadm: { id: C.TADM },
      unlinked: put(t, 'customers', { id: C.UNLINKED, user_id: null, email: 'unlinked-row@example.test', company_name: 'Unlinked Ltd' }),
    };
  }, {
    inserts: (actor) => ({
      // The account's own address in another letter case: matching ignores case.
      self_linked: { id: newId(), user_id: actor.uid, email: actor.email?.toUpperCase() ?? null, company_name: 'Self' },
      self_linked_other_mail: { id: newId(), user_id: actor.uid, email: 'self-linked@example.test', company_name: 'Self, other address' },
      self_unlinked_mail: { id: newId(), user_id: null, email: actor.email, company_name: 'Self unlinked' },
      foreign_linked: { id: newId(), user_id: IDS.U_Y, email: 'foreign-linked@example.test', company_name: 'Foreign' },
      foreign_linked_own_mail: { id: newId(), user_id: IDS.U_Y, email: actor.email, company_name: 'Foreign, own address' },
      other_unlinked: { id: newId(), user_id: null, email: 'other-unlinked@example.test', company_name: 'Other' },
      tadm_new: { id: newId(), user_id: null, tenant_id: IDS.T_OTHER, email: 'tenant-new@example.test', company_name: 'Tenant new' },
      // A row of the administered tenant linked to the acting account, or to another account (staff only).
      tadm_linked_self: { id: newId(), user_id: actor.uid, tenant_id: IDS.T_OTHER, email: 'tenant-linked-self@example.test', company_name: 'Tenant, self' },
      tadm_linked_foreign: { id: newId(), user_id: IDS.U_Y, tenant_id: IDS.T_OTHER, email: 'tenant-linked-foreign@example.test', company_name: 'Tenant, foreign' },
    }),
    touch: { company_name: 'touched' },
  }),
  labelled('user_emails', (t) => ({
    own: put(t, 'user_emails', { id: newId(), user_id: IDS.U_CUST, sender: 'a@example.test', recipient: 'b@example.test' }),
    other: put(t, 'user_emails', { id: newId(), user_id: IDS.U_X, sender: 'a@example.test', recipient: 'b@example.test' }),
  }), {
    inserts: (actor) => ({
      self: { id: newId(), user_id: actor.uid, sender: 'a@example.test', recipient: 'b@example.test' },
      foreign: { id: newId(), user_id: IDS.U_Y, sender: 'a@example.test', recipient: 'b@example.test' },
    }),
    touch: { subject: 'touched' },
  }),
  labelled('user_roles', () => ({
    cust: { id: IDS.R_CUST }, part: { id: IDS.R_PART }, staff: { id: IDS.R_STAFF },
    admin: { id: IDS.R_ADMIN }, tadm: { id: IDS.R_TADM }, x: { id: IDS.R_X },
  }), {
    inserts: (actor) => ({
      self_admin: { id: newId(), user_id: actor.uid, role: 'admin' },
      foreign: { id: newId(), user_id: IDS.U_Y, role: 'customer' },
    }),
    touch: { role: 'accountant' },
  }),
  labelled('user_tenant_roles', (t) => ({
    super: { id: IDS.UT_SUPER },
    tadm: { id: IDS.UT_TADM },
    cust: put(t, 'user_tenant_roles', { id: newId(), user_id: IDS.U_CUST, tenant_id: IDS.T_OTHER, role: 'customer' }),
  }), {
    inserts: (actor) => ({
      self_tadm: { id: newId(), user_id: actor.uid, tenant_id: IDS.T_INACTIVE, role: 'tenant_admin' },
      foreign: { id: newId(), user_id: IDS.U_Y, tenant_id: IDS.T_INACTIVE, role: 'customer' },
    }),
    touch: { role: 'viewer' },
  }),

  // RFQs, files and orders.
  labelled('rfqs', (t) => {
    seedCustomers(t);
    const rows = {
      mine_draft: seedRfq(t, R.MINE, { customer_id: C.OWN, status: 'draft', rfq_number: RFQ_NUMBER.MINE }),
      mine_submitted: seedRfq(t, R.MINE_SUBMITTED, { customer_id: C.OWN, status: 'submitted' }),
      foreign: seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, status: 'draft', rfq_number: RFQ_NUMBER.FOREIGN }),
      partner: seedRfq(t, R.PART, { customer_id: C.FOREIGN, status: 'approved', rfq_number: RFQ_NUMBER.PART }),
      tadm: seedRfq(t, R.TADM, { customer_id: C.TADM, tenant_id: IDS.T_OTHER, status: 'draft' }),
    };
    put(t, 'orders', { id: O.PART, title: 'Partner order', customer_id: C.FOREIGN, rfq_id: R.PART, partner_id: IDS.PP_OWN, status: 'in_production', created_at: LONG_AGO });
    return rows;
  }, {
    inserts: () => ({
      mine_new: { id: newId(), company_name: 'Mine', customer_id: C.OWN },
      foreign_new: { id: newId(), company_name: 'Foreign', customer_id: C.FOREIGN },
      nocust: { id: newId(), company_name: 'Nobody' },
      tadm_new: { id: newId(), company_name: 'Tenant', customer_id: C.TADM, tenant_id: IDS.T_OTHER },
    }),
    touch: { general_notes: 'touched' },
  }),
  labelled('rfq_items', (t) => {
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN });
    return {
      mine: put(t, 'rfq_items', { id: newId(), rfq_id: R.MINE, product_name: 'Mine' }),
      foreign: put(t, 'rfq_items', { id: newId(), rfq_id: R.FOREIGN, product_name: 'Foreign' }),
    };
  }, {
    inserts: () => ({
      mine_new: { id: newId(), rfq_id: R.MINE, product_name: 'Mine new' },
      foreign_new: { id: newId(), rfq_id: R.FOREIGN, product_name: 'Foreign new' },
    }),
    touch: { description: 'touched' },
  }),
  labelled('rfq_files', (t) => {
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN, rfq_number: RFQ_NUMBER.MINE });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.FOREIGN });
    seedRfq(t, R.PART, { customer_id: C.FOREIGN, rfq_number: RFQ_NUMBER.PART, status: 'approved' });
    seedRfq(t, R.RECENT, { rfq_number: RFQ_NUMBER.RECENT, created_at: minutesAgo(5) });
    put(t, 'orders', { id: O.PART, title: 'Partner order', customer_id: C.FOREIGN, rfq_id: R.PART, partner_id: IDS.PP_OWN, status: 'in_production', created_at: LONG_AGO });
    const file = (rfq: string, path: string): Row => put(t, 'rfq_files', { id: newId(), rfq_id: rfq, file_name: 'f.step', file_path: path, file_type: 'step', file_size: 1 });
    return {
      mine: file(R.MINE, `${R.MINE}/p1/f.step`),
      foreign: file(R.FOREIGN, `${R.FOREIGN}/p1/f.step`),
      partner: file(R.PART, `${RFQ_NUMBER.PART}/part-1/f.step`),
      recent: file(R.RECENT, `${RFQ_NUMBER.RECENT}/part-1/f.step`),
    };
  }, {
    inserts: () => {
      const file = (rfq: string, path: string): Row => ({ id: newId(), rfq_id: rfq, file_name: 'n.step', file_path: path, file_type: 'step', file_size: 1 });
      return {
        mine_by_id: file(R.MINE, `${R.MINE}/p2/n.step`),
        mine_by_number: file(R.MINE, `${RFQ_NUMBER.MINE}/part-2/n.step`),
        mine_bad_path: file(R.MINE, `${R.FOREIGN}/p2/n.step`),
        foreign_new: file(R.FOREIGN, `${R.FOREIGN}/p2/n.step`),
        recent_anon: file(R.RECENT, `${RFQ_NUMBER.RECENT}/part-2/n.step`),
        recent_bad_path: file(R.RECENT, `${R.MINE}/p2/n.step`),
      };
    },
    touch: { file_name: 'touched.step' },
  }),
  labelled('orders', (t) => {
    seedCustomers(t);
    seedRfq(t, R.MINE, { customer_id: C.OWN });
    seedRfq(t, R.FOREIGN, { customer_id: C.FOREIGN });
    seedRfq(t, R.APPROVED_RECENT, { status: 'approved', rfq_number: RFQ_NUMBER.APPROVED_RECENT, created_at: minutesAgo(5) });
    const order = (values: Row): Row => put(t, 'orders', { id: newId(), title: 'Order', created_at: LONG_AGO, ...values });
    return {
      mine: order({ customer_id: C.OWN, rfq_id: R.MINE, status: 'in_production' }),
      foreign: order({ customer_id: C.FOREIGN, rfq_id: R.FOREIGN, status: 'in_production' }),
      partner: order({ customer_id: C.FOREIGN, partner_id: IDS.PP_OWN, status: 'in_production' }),
      unassigned: order({ customer_id: C.FOREIGN, status: 'new' }),
      other_partner: order({ customer_id: C.FOREIGN, partner_id: IDS.PP_OTHER, status: 'new' }),
      tadm: order({ customer_id: C.TADM, tenant_id: IDS.T_OTHER, status: 'in_production' }),
    };
  }, {
    inserts: () => ({
      mine_new: { id: newId(), title: 'Mine', customer_id: C.OWN, rfq_id: R.MINE },
      myrfq_nocust: { id: newId(), title: 'Mine without customer', rfq_id: R.MINE },
      foreign_new: { id: newId(), title: 'Foreign', customer_id: C.FOREIGN },
      anon_order: { id: newId(), title: 'Direct order', rfq_id: R.APPROVED_RECENT, status: 'new', total_amount: 0 },
      tadm_new: { id: newId(), title: 'Tenant', customer_id: C.TADM, tenant_id: IDS.T_OTHER },
    }),
    touch: { title: 'touched' },
  }),
  labelled('order_items', (t) => {
    seedCustomers(t);
    put(t, 'orders', { id: O.MINE, title: 'Mine', customer_id: C.OWN, status: 'in_production' });
    put(t, 'orders', { id: O.FOREIGN, title: 'Foreign', customer_id: C.FOREIGN, status: 'in_production' });
    put(t, 'orders', { id: O.PART, title: 'Partner', customer_id: C.FOREIGN, partner_id: IDS.PP_OWN, status: 'in_production' });
    put(t, 'orders', { id: O.NEW, title: 'Unassigned', customer_id: C.FOREIGN, status: 'new' });
    const item = (order: string): Row => put(t, 'order_items', { id: newId(), order_id: order, product_name: 'Item' });
    return { mine: item(O.MINE), foreign: item(O.FOREIGN), partner: item(O.PART), unassigned: item(O.NEW) };
  }, {
    inserts: () => ({
      mine_new: { id: newId(), order_id: O.MINE, product_name: 'New' },
      foreign_new: { id: newId(), order_id: O.FOREIGN, product_name: 'New' },
      partner_new: { id: newId(), order_id: O.PART, product_name: 'New' },
    }),
    touch: { description: 'touched' },
  }),
];

/** Labels of the delete targets of a scenario. */
export function deleteTargets(s: Scenario, labels: readonly string[]): string[] {
  return labels.filter((l) => !(s.noDelete ?? []).includes(l));
}
