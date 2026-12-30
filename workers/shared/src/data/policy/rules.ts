// The access model as code: rules per table, class and command (PHASE7_SPEC.md §4.6, §4.6.1, §4.6.2).
//
// Default deny. A table that is not listed, or is listed with exposure 'server', is reachable by the service
// principal only: every browser request to it is refused (42501) before any SQL. On a browser table a principal
// that holds no class with a rule for the command reads no rows, updates and deletes no rows, and is refused an
// insert (42501). The rules of the classes a principal holds are OR-ed (§4.5); `update.check` defaults to `using`.
//
// Predicates are SQL over the row alias `r` that the engine passes in; values are bound through the Binder (never
// interpolated), and id sets are bound as one JSON array parameter. Subqueries run without row rules, so a rule can
// look at rows the principal could not read itself (an order's RFQ, a file's RFQ).

import { DEFAULT_TENANT_ID, MAX_PUBLIC_RFQ_FILES, RECENT_RFQ_WINDOW_MS } from '../constants';
import type { AuthContext, SqlValue } from '../types';
import type { PolicyClass } from './classes';

/** Returns '?' and appends the parameter. */
export interface Binder { value(v: SqlValue): string; json(v: readonly string[]): string }

/** `r` = SQL alias of the row under test. */
export type Pred = true | ((r: string, ctx: AuthContext, b: Binder) => string);

export interface TableRules {
  /** server = service principal only. */
  exposure: 'browser' | 'server';
  select?: Partial<Record<PolicyClass, Pred>>;
  /** WITH CHECK on the new row. */
  insert?: Partial<Record<PolicyClass, Pred>>;
  /** `check` defaults to `using`. */
  update?: Partial<Record<PolicyClass, { using: Pred; check?: Pred }>>;
  delete?: Partial<Record<PolicyClass, Pred>>;
}

type SqlPred = (r: string, ctx: AuthContext, b: Binder) => string;

// ===== Predicate macros (§4.6.1) =====
// Inner aliases carry the prefix `pol_` so they never shadow the row alias the engine chooses.

/** OWN(c): the row belongs to the signed-in account. */
const OWN = (c: string): SqlPred => (r, ctx, b) => `${r}.${c} = ${b.value(ctx.uid)}`;

/** CUST(c): the row belongs to one of the account's own customer rows. */
const CUST = (c: string): SqlPred => (r, ctx, b) => `${r}.${c} IN (SELECT value FROM json_each(${b.json(ctx.customerIds)}))`;

/** MYRFQ(c): the row references an RFQ of the account's own customer rows. */
const MYRFQ = (c: string): SqlPred => (r, ctx, b) =>
  `${r}.${c} IN (SELECT pol_mr.id FROM rfqs pol_mr WHERE pol_mr.customer_id IN (SELECT value FROM json_each(${b.json(ctx.customerIds)})))`;

/** MYORD(c): the row references an order of the account's own customer rows. */
const MYORD = (c: string): SqlPred => (r, ctx, b) =>
  `${r}.${c} IN (SELECT pol_mo.id FROM orders pol_mo WHERE pol_mo.customer_id IN (SELECT value FROM json_each(${b.json(ctx.customerIds)})))`;

/** PVIS over the orders alias `o`: assigned to one of the partner's rows, or new and not yet assigned. */
function partnerVisible(o: string, ctx: AuthContext, b: Binder): string {
  return `(${o}.partner_id IN (SELECT value FROM json_each(${b.json(ctx.partnerIds)})) OR (${o}.status = 'new' AND ${o}.partner_id IS NULL))`;
}

/** PORD(c): the row is (or references) an order the partner may see. */
const PORD = (c: string): SqlPred => (r, ctx, b) =>
  `${r}.${c} IN (SELECT pol_po.id FROM orders pol_po WHERE ${partnerVisible('pol_po', ctx, b)})`;

/** PRFQ(c): the row is (or references) the RFQ of an order the partner may see. */
const PRFQ = (c: string): SqlPred => (r, ctx, b) =>
  `${r}.${c} IN (SELECT pol_pr.rfq_id FROM orders pol_pr WHERE ${partnerVisible('pol_pr', ctx, b)} AND pol_pr.rfq_id IS NOT NULL)`;

/**
 * PARTNER_FILE: a file of a part. One without a part (a purchase order, a general document) stays with us and the customer,
 * its name too. A STEP file without a part is listed, because it tells which DXF our own nesting stored (partner-files.ts);
 * its content is refused.
 */
const PARTNER_FILE: SqlPred = (r) => `${r}.part_id IS NOT NULL OR ${r}.file_name LIKE '%.step' OR ${r}.file_name LIKE '%.stp'`;

/** PART(c): the column holds one of the partner's own partner ids. */
const PART = (c: string): SqlPred => (r, ctx, b) => `${r}.${c} IN (SELECT value FROM json_each(${b.json(ctx.partnerIds)}))`;

/** TADM(c): the column holds a tenant the account administers. */
const TADM = (c: string): SqlPred => (r, ctx, b) => `${r}.${c} IN (SELECT value FROM json_each(${b.json(ctx.tenantAdminIds)}))`;

/** DEFT(c): the row belongs to the default tenant (the shared catalogue). */
const DEFT = (c: string): SqlPred => (r) => `${r}.${c} = '${DEFAULT_TENANT_ID}'`;

/** RECENT(c): the row references an RFQ created at most 30 minutes before the request (F7-12). */
const RECENT = (c: string): SqlPred => (r, ctx, b) =>
  `${r}.${c} IN (SELECT pol_rc.id FROM rfqs pol_rc WHERE pol_rc.created_at >= ${b.value(recentCutoff(ctx.now))})`;

/** PUB: the row is published. */
const PUB: SqlPred = (r) => `${r}.status = 'published'`;

/**
 * ANONORD: the direct order of the public quote flow. A new order without an amount for a recent, approved RFQ,
 * carrying that RFQ's customer (or none), and the only order of that RFQ.
 */
const ANONORD: SqlPred = (r, ctx, b) =>
  `${r}.status = 'new' AND coalesce(${r}.total_amount, 0) = 0 AND ${RECENT('rfq_id')(r, ctx, b)}` +
  ` AND EXISTS (SELECT 1 FROM rfqs pol_aq WHERE pol_aq.id = ${r}.rfq_id AND pol_aq.status = 'approved'` +
  ` AND (${r}.customer_id IS NULL OR ${r}.customer_id = pol_aq.customer_id))` +
  ` AND NOT EXISTS (SELECT 1 FROM orders pol_ao WHERE pol_ao.rfq_id = ${r}.rfq_id AND pol_ao.id <> ${r}.id)`;

/**
 * FPATH: the stored file key starts with the referenced RFQ's id or its number, followed by '/' (the two upload
 * paths build `<rfq id>/<part>/<name>` and `<rfq number>/part-…/<name>`), and stays under that prefix: no '.' or
 * '..' segment, no empty segment and no backslash anywhere in the key (the segments the storage key rules refuse or
 * drop). A number counts only as the key's whole first segment (it holds no '/') and only while it belongs to this
 * RFQ alone: no other RFQ carries the same number, and no other RFQ has it (in any letter case) as its id. So a
 * number copied from another RFQ, or set to another RFQ's id, never reaches the keys of another RFQ. The id counts
 * only while no other RFQ has it (in any letter case) as its number, so keys stored under that number stay with the
 * RFQ that carries it; while such a number exists, neither RFQ gains a key under that prefix. The storage read rule
 * (storage/compat/buckets.ts `fpathMatches`) applies the same clauses. A write by any principal but the service
 * principal cannot create such a number (the unique value rule on rfqs.rfq_number, guards.ts) and keeps each RFQ's
 * id (the column guard on rfqs.id), and the numbering functions pick free numbers; the clauses hold for copied data,
 * which the post-copy verification counts.
 */
const FPATH: SqlPred = (r) =>
  `EXISTS (SELECT 1 FROM rfqs pol_fq WHERE pol_fq.id = ${r}.rfq_id AND ((substr(${r}.file_path, 1, 37) = pol_fq.id || '/'` +
  ` AND NOT EXISTS (SELECT 1 FROM rfqs pol_fr WHERE lower(pol_fr.rfq_number) = pol_fq.id AND pol_fr.id <> pol_fq.id))` +
  ` OR (pol_fq.rfq_number IS NOT NULL AND pol_fq.rfq_number <> '' AND instr(pol_fq.rfq_number, '/') = 0` +
  ` AND substr(${r}.file_path, 1, length(pol_fq.rfq_number) + 1) = pol_fq.rfq_number || '/'` +
  ` AND NOT EXISTS (SELECT 1 FROM rfqs pol_fn WHERE pol_fn.rfq_number = pol_fq.rfq_number AND pol_fn.id <> pol_fq.id)` +
  ` AND NOT EXISTS (SELECT 1 FROM rfqs pol_fi WHERE pol_fi.id = lower(pol_fq.rfq_number) AND pol_fi.id <> pol_fq.id))))` +
  ` AND instr('/' || ${r}.file_path || '/', '/../') = 0 AND instr('/' || ${r}.file_path || '/', '/./') = 0` +
  ` AND instr(${r}.file_path, '//') = 0 AND instr(${r}.file_path, '\\') = 0`;

/** ANONFILE: a file reference of the public quote flow: a recent RFQ, a key under that RFQ, at most 50 per RFQ. */
const ANONFILE: SqlPred = (r, ctx, b) =>
  `${RECENT('rfq_id')(r, ctx, b)} AND ${FPATH(r, ctx, b)}` +
  ` AND (SELECT count(*) FROM rfq_files pol_fc WHERE pol_fc.rfq_id = ${r}.rfq_id) <= ${MAX_PUBLIC_RFQ_FILES}`;

const or = (...preds: SqlPred[]): SqlPred => (r, ctx, b) => preds.map((p) => `(${p(r, ctx, b)})`).join(' OR ');
const and = (...preds: SqlPred[]): SqlPred => (r, ctx, b) => preds.map((p) => `(${p(r, ctx, b)})`).join(' AND ');
const sqlTrue = (expr: (r: string) => string): SqlPred => (r) => expr(r);

/**
 * A customer may create a row linked to its own account or an unlinked row, and in both cases only with its own
 * account e-mail address (case-insensitive): a customer row never carries another person's address, so mail that
 * arrives from that address is never attached to a row this account owns.
 */
const CUSTOMER_ROW_INSERT: SqlPred = and(
  or(OWN('user_id'), sqlTrue((r) => `${r}.user_id IS NULL`)),
  (r, ctx, b) => `lower(${r}.email) = lower(${b.value(ctx.email)})`,
);

/** The production_partners row is a partner, not an applicant. */
const IS_PARTNER: SqlPred = sqlTrue((r) => `${r}.status = 'partner'`);
/** The order is not given to an applicant of the supplier enquiry form (roadmap WP 9.5). */
const NOT_TO_APPLICANT: SqlPred = sqlTrue((r) => `(${r}.partner_id IS NULL OR ${r}.partner_id NOT IN (SELECT pol_ap.id FROM production_partners pol_ap WHERE pol_ap.status <> 'partner'))`);

/** A customer may order for its own customer rows, or without a customer for one of its own RFQs. */
const CUSTOMER_ORDER_INSERT: SqlPred = or(
  CUST('customer_id'),
  and(sqlTrue((r) => `${r}.customer_id IS NULL`), MYRFQ('rfq_id')),
);

/** A customer may reference a file of its own RFQ stored under that RFQ, or use the public quote flow. */
const CUSTOMER_FILE_INSERT: SqlPred = or(and(MYRFQ('rfq_id'), FPATH), ANONFILE);

/** A customer may delete its own RFQs while they are drafts. */
const CUSTOMER_DRAFT_DELETE: SqlPred = and(CUST('customer_id'), sqlTrue((r) => `${r}.status = 'draft'`));

/** The macros of §4.6.1 (exported for the policy tests). */
export const PREDICATE_MACROS = Object.freeze({
  OWN, CUST, MYRFQ, MYORD, PORD, PRFQ, PART, TADM, DEFT, RECENT, PUB, ANONORD, FPATH, ANONFILE,
});

// ===== Rule sets shared by several tables =====

function browser(rules: Omit<TableRules, 'exposure'>): TableRules {
  return Object.freeze({ exposure: 'browser', ...rules });
}

const SERVER: TableRules = Object.freeze({ exposure: 'server' });

/** Staff read; every write is the service principal's. */
const STAFF_READ = browser({ select: { staff: true } });

/** Staff read and write every row. */
const STAFF_ALL = browser({
  select: { staff: true },
  insert: { staff: true },
  update: { staff: { using: true } },
  delete: { staff: true },
});

/** Staff read and write every row; tenant administrators the rows of their tenants. */
const STAFF_AND_TENANT_ADMIN = browser({
  select: { staff: true, tenant_admin: TADM('tenant_id') },
  insert: { staff: true, tenant_admin: TADM('tenant_id') },
  update: { staff: { using: true }, tenant_admin: { using: TADM('tenant_id') } },
  delete: { staff: true, tenant_admin: TADM('tenant_id') },
});

/** Admins (and the super admin) read and write every row. */
const ADMIN_ALL = browser({
  select: { admin: true, super_admin: true },
  insert: { admin: true, super_admin: true },
  update: { admin: { using: true }, super_admin: { using: true } },
  delete: { admin: true, super_admin: true },
});

/** Published rows are public; nothing else is readable or writable from a browser. */
const PUBLISHED_ONLY = browser({ select: { anon: PUB } });

/** The shared catalogue: public rows of the default tenant; staff write rows of the default tenant only. */
const DEFAULT_CATALOGUE = browser({
  select: { anon: DEFT('tenant_id'), staff: true },
  insert: { staff: DEFT('tenant_id') },
  update: { staff: { using: true, check: DEFT('tenant_id') } },
  delete: { staff: true },
});

/** Per-tenant configuration: public reads; the super admin writes every row, tenant administrators their tenants'. */
const TENANT_CONFIG = browser({
  select: { anon: true },
  insert: { super_admin: true, tenant_admin: TADM('tenant_id') },
  update: { super_admin: { using: true }, tenant_admin: { using: TADM('tenant_id') } },
  delete: { super_admin: true, tenant_admin: TADM('tenant_id') },
});

// ===== The matrix (§4.6.2) =====

/** Every table and view of SCHEMA. */
export const RULES: Readonly<Record<string, TableRules>> = Object.freeze({
  // Agent layer: staff read; writes come from the server.
  agent_runs: STAFF_READ,
  cad_jobs: STAFF_READ,
  feature_flags: STAFF_READ,
  inbound_emails: STAFF_READ,
  pricing_rules: STAFF_READ,
  quote_workflows: STAFF_READ,
  stock_reservations: STAFF_READ,

  // Settings: admins only; protected values are masked (M1, masks.ts) and guarded (guards.ts).
  app_settings: ADMIN_ALL,

  // Content generation and publishing.
  article_generation_logs: STAFF_ALL,
  article_titles: STAFF_ALL,
  silo_categories: STAFF_ALL,
  articles: browser({
    select: { anon: PUB, staff: true },
    insert: { staff: true },
    update: { staff: { using: true } },
    delete: { staff: true },
  }),
  content_pages: PUBLISHED_ONLY,
  service_pages: PUBLISHED_ONLY,
  // SEO work order 2026-12-15: previous values of fields changed by the SEO scripts (server only), and the
  // verified outside sources articles may cite with their per-article assignment (public read, staff write).
  article_revisions: SERVER,
  // Re-translation requests the article repair writes for each language (server only: the ops cron drains them).
  article_retranslate_requests: SERVER,
  // Roadmap WP 1.1: the source of each request (staff see it in the Requests list), consents and the activity log.
  lead_attribution: STAFF_READ,
  consents: SERVER,
  business_events: SERVER,
  // Roadmap WP 1.2: texts waiting for approval (staff read them on the Approvals page).
  drafts: STAFF_READ,
  // Roadmap WP 1.4: messages to the owner that waited or failed (server only).
  notice_log: SERVER,
  // Roadmap WP 1.5: sender rules of the mail routing (server only; staff change them through /api/agent/start).
  intake_routes: SERVER,
  // Roadmap WP 1.6: findings of the nightly site audit (server only).
  site_findings: SERVER,
  // Roadmap WP 2.3: why a quote was not ordered (codes only). Staff add and correct their own answer; the customer's
  // answers (source 'reply', 'link') are written by the server.
  quote_outcomes: browser({
    select: { staff: true },
    insert: { staff: sqlTrue((r) => `${r}.source = 'staff'`) },
    update: { staff: { using: sqlTrue((r) => `${r}.source = 'staff'`), check: sqlTrue((r) => `${r}.source = 'staff'`) } },
  }),
  // Roadmap WP 4.1: costs asked from production partners (server only; staff read them through /api/agent/partner-cost).
  partner_cost_requests: SERVER,
  techpilot_rfqs: SERVER,
  // Roadmap WP 6.3: read and changed through /api/agent only.
  directory_listings: SERVER,
  // Roadmap WP 3.1: what the search index of the website holds (server only).
  site_index_pages: SERVER,
  // Roadmap WP 2.1: sign-in links for customers without a password (server only; token hashes).
  customer_access_links: SERVER,
  // Roadmap WP 1.7: failed form calls per day and reason, numbers only (server only).
  form_errors: SERVER,
  // Roadmap WP 4.4 and 7.5: mails, photos and ratings of an order (server only; the function order-updates shows them).
  order_mails: SERVER,
  order_photos: SERVER,
  order_reviews: SERVER,
  // Roadmap WP 8.1: hashes of stored files and prices as sent (server only), and the requests made with "Reorder" (staff see the mark).
  rfq_file_hashes: SERVER,
  quote_sent_prices: SERVER,
  reorders: STAFF_READ,
  // Roadmap WP 7.6: rates of the public cost estimates (server only; the site hands out the ones that are active).
  public_estimate_rules: SERVER,
  // Roadmap WP 7.3: which article was used for social drafts in which format (server only).
  social_stories: SERVER,
  // Roadmap WP 6.4: company look-ups by domain, their count and the lead scores (server only).
  company_profiles: SERVER,
  company_lookups: SERVER,
  lead_scores: SERVER,
  // Roadmap WP 3.2: conversations with the website assistant and its counters (server only).
  chat_sessions: SERVER,
  chat_messages: SERVER,
  chat_limits: SERVER,
  // Roadmap WP 5.1: calls to the telephone assistant (server only; staff read them through /api/agent/calls).
  phone_calls: SERVER,
  // Roadmap WP 5.2: permissions to call the assistant from the browser (server only).
  phone_web_grants: SERVER,
  // Roadmap WP 9.5: supplier enquiries (server only; the function supplier-enquiries shows them to staff).
  supplier_applications: SERVER,
  supplier_attempts: SERVER,
  // Roadmap WP 7.2: search figures (server only), the weekly report (staff see it in the SEO Console), used Google sign-ins.
  gsc_query_stats: SERVER,
  gsc_weekly_reports: STAFF_READ,
  oauth_state_uses: SERVER,
  // Roadmap WP 2.5: non-disclosure agreements (staff see an acceptance on the request page; the server does the rest).
  nda_texts: SERVER,
  nda_acceptances: STAFF_READ,
  nda_requests: STAFF_READ,
  replacement_requests: STAFF_READ,
  // Roadmap WP 7.4: case studies (staff see one through /functions/v1/case-study).
  case_study_texts: SERVER,
  case_studies: SERVER,
  case_study_photos: SERVER,
  // Roadmap WP 3.3: suggested questions per article (visitors get them through GET /api/chat).
  article_questions: SERVER,
  // Roadmap WP 6.2: companies that got a first mail and domains nobody writes to again (server only).
  outreach_prospects: SERVER,
  outreach_suppressions: SERVER,
  // Roadmap WP 10.1: free drawing checks and the mails with their results, one day long (server only).
  drawing_checks: SERVER,
  drawing_check_mails: SERVER,
  // Roadmap WP 10.6: files from the Fusion add-in on their way to the quote form, one day long (server only).
  addin_handovers: SERVER,
  // Roadmap WP 7.1: drafts under review (staff read and confirm them through /functions/v1/article-review).
  article_reviews: SERVER,
  // Roadmap WP 10.2: companies of the radar, read by the page Radar.
  radar_companies: STAFF_READ,
  // Roadmap WP 10.3: fairs whose exhibitors were imported. Written by microns-ops after its checks; staff may delete one.
  radar_fairs: browser({ select: { staff: true }, delete: { staff: true } }),
  // Roadmap WP 8.2: check of VAT numbers and payment against a purchase order (server only; the function purchase-terms).
  vat_checks: SERVER,
  order_vat_checks: SERVER,
  customer_po_terms: SERVER,
  order_po_terms: SERVER,
  po_files: SERVER,
  // Roadmap WP 9.2: calls of the quote tool for AI assistants.
  assistant_requests: SERVER,
  // Roadmap WP 9.4: links to shared quotes (server only; token hashes) and the price a customer hopes for: staff read it,
  // nobody writes it from a browser, and customers and partners do not see that there is one.
  quote_shares: SERVER,
  rfq_target_prices: STAFF_READ,
  // Roadmap WP 11: what a model read in the files of a web request (request page of staff only).
  rfq_file_readings: STAFF_READ,
  // Roadmap WP 10.8: design offices, their projects and which request stands in which project (server only: the functions
  // design-office and design-office-review name the fields that leave).
  design_offices: SERVER,
  design_office_attempts: SERVER,
  design_office_projects: SERVER,
  design_office_requests: SERVER,
  // What the radar found, between two steps of its run (server only).
  radar_staging: SERVER,
  // Roadmap WP 9.3: what a model answered to our buyer questions (server only).
  ai_visibility_answers: SERVER,
  outbound_link_pool: browser({
    select: { anon: true },
    insert: { staff: true },
    update: { staff: { using: true } },
    delete: { staff: true },
  }),
  article_outbound_links: browser({
    select: { anon: true },
    insert: { staff: true },
    update: { staff: { using: true } },
    delete: { staff: true },
  }),
  impressum_settings: browser({
    select: { anon: true },
    insert: { staff: true },
    update: { staff: { using: true } },
  }),

  // Capabilities and tenant configuration.
  capabilities_registry: browser({
    select: { anon: true },
    insert: { super_admin: true },
    update: { super_admin: { using: true } },
    delete: { super_admin: true },
  }),
  quote_fields_registry: browser({ select: { anon: true } }),
  tenant_capabilities: TENANT_CONFIG,
  tenant_quote_fields: TENANT_CONFIG,
  tenant_pages: browser({
    select: { anon: sqlTrue((r) => `${r}.is_published = 1`), super_admin: true, tenant_admin: TADM('tenant_id') },
    insert: { super_admin: true, tenant_admin: TADM('tenant_id') },
    update: { super_admin: { using: true }, tenant_admin: { using: TADM('tenant_id') } },
    delete: { super_admin: true, tenant_admin: TADM('tenant_id') },
  }),
  tenants: browser({
    select: { anon: sqlTrue((r) => `${r}.is_active = 1`), super_admin: true, tenant_admin: TADM('id') },
    insert: { super_admin: true },
    update: { super_admin: { using: true }, tenant_admin: { using: TADM('id') } },
    delete: { super_admin: true },
  }),

  // Catalogue and materials.
  catalog_materials: DEFAULT_CATALOGUE,
  material_categories: DEFAULT_CATALOGUE,
  catalog_stock_log: browser({ select: { staff: true }, insert: { staff: true } }),
  material_documents: STAFF_ALL,
  materials: STAFF_ALL,

  // Leads and growth.
  company_leads: STAFF_ALL,
  lead_keywords: STAFF_ALL,
  leads: STAFF_ALL,
  monitored_subreddits: STAFF_ALL,
  saved_searches: STAFF_ALL,

  // Search Console.
  gsc_inspection_cache: STAFF_READ,
  gsc_latest_submissions: STAFF_READ,
  gsc_monitored_urls: STAFF_ALL,

  // Marketing (sender credentials are masked, M2).
  marketing_analytics: STAFF_ALL,
  marketing_campaign_recipients: STAFF_ALL,
  marketing_campaigns: STAFF_ALL,
  marketing_events: STAFF_ALL,
  marketing_sender_accounts: STAFF_ALL,
  marketing_settings: STAFF_ALL,
  marketing_subscribers: STAFF_ALL,
  marketing_templates: STAFF_ALL,

  // Partners and production.
  partner_ratings: STAFF_ALL,
  // Applicants of the supplier enquiry form (roadmap WP 9.5) are not visible here: no list, order form or mail of a browser
  // can name one. Staff read them through the function supplier-enquiries.
  production_partners: browser({
    select: { partner: PART('id'), staff: IS_PARTNER, tenant_admin: and(TADM('tenant_id'), IS_PARTNER) },
    insert: { staff: IS_PARTNER, tenant_admin: and(TADM('tenant_id'), IS_PARTNER) },
    update: { staff: { using: IS_PARTNER, check: IS_PARTNER }, tenant_admin: { using: and(TADM('tenant_id'), IS_PARTNER), check: and(TADM('tenant_id'), IS_PARTNER) } },
    delete: { staff: IS_PARTNER, tenant_admin: and(TADM('tenant_id'), IS_PARTNER) },
  }),
  products: STAFF_AND_TENANT_ADMIN,
  quote_files: STAFF_ALL,

  // Accounts.
  customer_profiles: browser({
    select: { customer: OWN('user_id') },
    insert: { customer: OWN('user_id') },
    update: { customer: { using: OWN('user_id') } },
  }),
  customers: browser({
    select: { customer: OWN('user_id'), staff: true, tenant_admin: TADM('tenant_id') },
    insert: { customer: CUSTOMER_ROW_INSERT, staff: true, tenant_admin: TADM('tenant_id') },
    update: { customer: { using: OWN('user_id') }, staff: { using: true }, tenant_admin: { using: TADM('tenant_id') } },
    delete: { staff: true, tenant_admin: TADM('tenant_id') },
  }),
  user_emails: browser({
    select: { customer: OWN('user_id') },
    insert: { customer: OWN('user_id') },
    update: { customer: { using: OWN('user_id') } },
    delete: { customer: OWN('user_id') },
  }),
  user_roles: browser({ select: { customer: OWN('user_id'), staff: true } }),
  user_tenant_roles: browser({
    select: { customer: OWN('user_id'), super_admin: true },
    insert: { super_admin: true },
    update: { super_admin: { using: true } },
    delete: { super_admin: true },
  }),

  // RFQs, files and orders.
  rfqs: browser({
    select: { customer: CUST('customer_id'), partner: PRFQ('id'), staff: true, tenant_admin: TADM('tenant_id') },
    insert: { customer: CUST('customer_id'), staff: true, tenant_admin: TADM('tenant_id') },
    update: { customer: { using: CUST('customer_id') }, staff: { using: true }, tenant_admin: { using: TADM('tenant_id') } },
    delete: { customer: CUSTOMER_DRAFT_DELETE, staff: true, tenant_admin: TADM('tenant_id') },
  }),
  rfq_files: browser({
    select: { customer: MYRFQ('rfq_id'), partner: and(PRFQ('rfq_id'), PARTNER_FILE), staff: true },
    insert: { anon: ANONFILE, customer: CUSTOMER_FILE_INSERT, staff: true },
    update: { staff: { using: true } },
    delete: { customer: MYRFQ('rfq_id'), staff: true },
  }),
  rfq_items: browser({
    select: { customer: MYRFQ('rfq_id'), staff: true },
    insert: { staff: true },
    update: { staff: { using: true } },
    delete: { staff: true },
  }),
  orders: browser({
    select: { customer: CUST('customer_id'), partner: PORD('id'), staff: true, tenant_admin: TADM('tenant_id') },
    insert: { anon: and(ANONORD, NOT_TO_APPLICANT), customer: and(CUSTOMER_ORDER_INSERT, NOT_TO_APPLICANT), staff: NOT_TO_APPLICANT, tenant_admin: and(TADM('tenant_id'), NOT_TO_APPLICANT) },
    update: {
      partner: { using: PORD('id'), check: PART('partner_id') },
      staff: { using: true, check: NOT_TO_APPLICANT },
      tenant_admin: { using: TADM('tenant_id'), check: and(TADM('tenant_id'), NOT_TO_APPLICANT) },
    },
    delete: { staff: true, tenant_admin: TADM('tenant_id') },
  }),
  order_items: browser({
    select: { customer: MYORD('order_id'), partner: PORD('order_id'), staff: true },
    insert: { customer: MYORD('order_id'), staff: true },
    update: { staff: { using: true } },
    delete: { staff: true },
  }),

  // Server exposure: the service principal only (server code: /api handlers, Workflows, MCP tools).
  article_generation_queue: SERVER,
  customer_contacts: SERVER,
  funded_startups: SERVER,
  funding_feeds: SERVER,
  funding_scan_logs: SERVER,
  gsc_config: SERVER,
  gsc_index_log: SERVER,
  gsc_indexing_log: SERVER,
  inventory_settings: SERVER,
  lead_activity: SERVER,
  lead_notifications: SERVER,
  logs: SERVER,
  low_stock_alerts: SERVER,
  nesting_session_jobs: SERVER,
  nesting_session_sheets: SERVER,
  nesting_sessions: SERVER,
  rfq_part_files: SERVER,
  rfq_parts: SERVER,
  scan_logs: SERVER,
  stock_items: SERVER,
  stock_transactions: SERVER,
  tender_connectors: SERVER,
  tender_scan_logs: SERVER,
  tenders: SERVER,
  xometry_offers: SERVER,
  auth_one_time_tokens: SERVER,
  auth_refresh_tokens: SERVER,
  auth_sessions: SERVER,
  auth_users: SERVER,
  _p7_state: SERVER,
  _policy_guard: SERVER,
  _sequences: SERVER,
});

/**
 * Lower bound of `created_at` for RECENT: the request time minus 30 minutes, as a canonical timestamp (millisecond
 * precision, trailing zeros trimmed, `+00:00`), so text comparison with stored canonical timestamps is time order.
 */
export function recentCutoff(now: string): string {
  const ms = Date.parse(now);
  if (!Number.isFinite(ms)) throw new Error('policy: the request time is not a timestamp');
  const iso = new Date(ms - RECENT_RFQ_WINDOW_MS).toISOString();
  const [whole, fraction = ''] = iso.slice(0, -1).split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return `${whole}${trimmed === '' ? '' : `.${trimmed}`}+00:00`;
}
