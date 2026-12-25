// Table hooks: the intended effect of every live trigger, run by the engine inside the write batch
// (PHASE7_SPEC.md §4.8, F7-13). Hooks are not SQLite triggers: raw SQL (the data move, fixtures) never fires them.
//
// Engine contract (WP7-2 calls these; the RPC ports of rpc/* use the same helpers):
//   - Values passed in and returned are JSON values (as decoded or as the client sent them), never stored forms.
//   - beforeInsert(row): called per row after the column defaults (§4.3.4), before encoding; the returned row is what
//     is encoded and inserted. It may throw RpcError.
//   - updateSet(patch): called for every UPDATE (and for the DO UPDATE of an upsert, per row) with the columns the
//     write sets, even when the patch names none of the hook's columns, because a trigger fires on every update. The
//     returned terms bind their own stored-form parameters and may reference the current row by unqualified column
//     names (SQLite evaluates every SET term against the row before the update). A hook term replaces the patch's term
//     for the same column, so the terms go after the patch terms; updateClause() below builds the whole SET list.
//   - afterInsert(row): statements appended to the same batch after the INSERT statements (before the policy guard).
//   - afterUpdate(patch) (optional, additive; BA7 with WP7-2): statements appended to the same batch right after the
//     UPDATE statement (update path: once per call with the patch; merge upsert: once per row with that row's patch,
//     after the row statements), before the policy guard. They must be harmless when no row changed.
//   - afterDelete() (optional, additive; roadmap WP 1.1): statements appended to the same batch after the DELETE. They do
//     not learn which rows went, so they must be harmless when none did, and they return no rows.
//   - HookContext.schema (optional, additive): the engine's schema; the hook bodies encode with it (the generated
//     schema when absent). updateClause() and hookedInsert() pass their schema argument.
//   - deny: commands refused for every principal, the service principal included; hookDenial() gives the error.
//   - H-upd (every table of updatedAtTables()): `updated_at` = the request time on every UPDATE and on the update branch
//     of an upsert, whatever the patch carries.
//   - Immutable columns (IMMUTABLE_COLUMNS): a change answers 403 42501 immutableColumnError(); the engine checks it in
//     its Phase A read. The feature_flags hook also makes a change fail inside the UPDATE itself (fail closed), so
//     the row can never change even where that check is missing.

import { roundNumeric } from './codec';
import { DEFAULT_TENANT_ID } from './constants';
import { columnMeta, dec, decMul, decToNumber, encodeColumn, fromCodec, ident, jsonbOrder, RpcError } from './rpc/util';
import { SCHEMA } from './schema.generated';
import type { DataPrincipal, SchemaMeta, SqlStatement, SqlValue } from './types';

export interface HookContext {
  now: string;
  uuid(): string;
  principal: DataPrincipal;
  /** The schema the write is encoded with (additive); the generated schema when absent. */
  schema?: SchemaMeta;
}

/** Right-hand side of `SET col = …`. */
export interface SetExpr { sql: string; params: SqlValue[] }

export interface TableHooks {
  /** Full row after defaults. */
  beforeInsert?(row: Record<string, unknown>, hc: HookContext): Record<string, unknown>;
  /** Extra SET terms; may reference current columns. */
  updateSet?(patch: Record<string, unknown>, hc: HookContext): Record<string, SetExpr>;
  /** Appended to the same batch. */
  afterInsert?(row: Record<string, unknown>, hc: HookContext): SqlStatement[];
  /** Appended to the same batch right after the UPDATE (and after the row statements of a merge upsert); additive. */
  afterUpdate?(patch: Record<string, unknown>, hc: HookContext): SqlStatement[];
  /** Appended to the same batch right after the DELETE; additive. */
  afterDelete?(): SqlStatement[];
  /** RpcError code for refused commands. */
  deny?: { delete?: string; truncate?: string };
}

// ===== Small SQL builders =====

/** A piece of SQL with its parameters in text order. */
interface Frag { sql: string; params: SqlValue[] }

/** Joins SQL text and fragments; parameters follow the text order by construction. Plain strings are inlined. */
function q(strings: TemplateStringsArray, ...parts: Array<Frag | string>): Frag {
  let text = strings[0];
  const params: SqlValue[] = [];
  parts.forEach((p, i) => {
    if (typeof p === 'string') text += p;
    else {
      text += p.sql;
      params.push(...p.params);
    }
    text += strings[i + 1];
  });
  return { sql: text, params };
}

/** A bound value. */
function bound(v: SqlValue): Frag {
  return { sql: '?', params: [v] };
}

/** True when the patch sets the column. */
function sets(patch: Record<string, unknown>, column: string): boolean {
  return Object.prototype.hasOwnProperty.call(patch, column) && patch[column] !== undefined;
}

/** The schema the hook encodes with: the engine's (HookContext.schema), else the generated one. */
function schemaOf(hc: HookContext | undefined): SchemaMeta {
  return hc?.schema ?? SCHEMA;
}

/** The new value of a column inside a SET term: the patch's value (stored form, bound) when the patch sets it, else the current column. */
function newValue(schema: SchemaMeta, table: string, patch: Record<string, unknown>, column: string): Frag {
  return sets(patch, column) ? bound(encodeColumn(schema, table, column, patch[column])) : { sql: ident(column), params: [] };
}

/**
 * round(a * b, s) for numeric(·, sa) and numeric(·, sb) operands, computed on scaled integers so the rounding is
 * decimal (half away from zero), as Postgres rounds a numeric product on assignment. SQLite's round() works on the
 * binary value (round(1.005, 2) = 1), so it is used only to turn the scaled operands back into exact integers.
 */
function mulRound(a: Frag, b: Frag, sa: number, sb: number, s: number): Frag {
  const k = 10 ** (sa + sb - s);
  const product = (): Frag => q`(CAST(round((${a}) * ${String(10 ** sa)}) AS INTEGER) * CAST(round((${b}) * ${String(10 ** sb)}) AS INTEGER))`;
  const magnitude = k === 1 ? q`abs(${product()})` : q`((abs(${product()}) + ${String(k / 2)}) / ${String(k)})`;
  return q`(CASE WHEN ${product()} < 0 THEN -1 ELSE 1 END) * ${magnitude} / ${(10 ** s).toFixed(1)}`;
}

/** Text of a JSON value as Postgres CONCAT shows it (strings as is). */
function textOf(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
}

const isNull = (v: unknown): boolean => v === null || v === undefined;

/** A numeric JSON value rounded to the column's scale (the value the row would hold), or null. */
function numericValue(schema: SchemaMeta, table: string, column: string, v: unknown): number | null {
  const stored = encodeColumn(schema, table, column, v);
  return stored === null ? null : Number(stored);
}

// ===== feature_flags revisions (H-flags) =====
//
// Counter invariant: the counter `_sequences('feature_flags_rev')` is at or above every stored `rev` once a batch
// that wrote a revision has committed, so a writer that takes "counter + 1" (the §4.8 A1 form, used by the
// kill-switch SQL of scripts/phase7) always gets a revision above every earlier one, for every row. Every revision
// writer keeps it:
//   - insert (afterInsert) and the RPCs: nextFlagRevStatement() first, then FLAG_REV_CURRENT;
//   - the engine's UPDATE, where no statement can run before the UPDATE: FLAG_REV_NEXT_INLINE inside the UPDATE and
//     flagCounterCatchUpStatement() right after it in the same batch (afterUpdate; it takes effect once the engine
//     runs afterUpdate, an amendment with WP7-2);
//   - in any case feature_flags_sync_batch and feature_flags_mark_synced (rpc/feature-flags.ts) run the catch-up in
//     their own batch, so no revision is read by the sync batch or marked synced while the counter is below it, and a
//     "counter + 1" writer after that moves the row to a revision the mirror has not seen.

/** Name of the revision counter in `_sequences`. */
export const FLAG_REV_SEQUENCE = 'feature_flags_rev';

/**
 * Advances the revision counter to one above every revision handed out before: one above the larger of the counter
 * and the largest `rev` present (rows are never deleted, so every revision ever given is at most that maximum).
 * Creates the counter row when it is missing. Run it first; FLAG_REV_CURRENT then reads the new revision.
 */
export function nextFlagRevStatement(): SqlStatement {
  return {
    sql: 'INSERT INTO "_sequences" ("name", "value") VALUES (?, (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1) '
      + 'ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value")',
    params: [FLAG_REV_SEQUENCE],
  };
}

/**
 * Raises the revision counter to the largest `rev` present when it is below it (creates the row when it is missing);
 * writes nothing when the counter is already at or above every revision. Restores the counter invariant after a
 * statement that wrote FLAG_REV_NEXT_INLINE.
 */
export function flagCounterCatchUpStatement(): SqlStatement {
  return {
    sql: 'INSERT INTO "_sequences" ("name", "value") SELECT ?, coalesce(max(f."rev"), 0) FROM "feature_flags" f WHERE 1 '
      + 'ON CONFLICT ("name") DO UPDATE SET "value" = excluded."value" WHERE excluded."value" > "_sequences"."value"',
    params: [FLAG_REV_SEQUENCE],
  };
}

/** The revision nextFlagRevStatement() took (SQL scalar). */
export const FLAG_REV_CURRENT = `(SELECT s."value" FROM "_sequences" s WHERE s."name" = '${FLAG_REV_SEQUENCE}')`;

/**
 * A new revision inside a single UPDATE (the engine's update path): one above the larger of the counter and every
 * `rev` present, so it is above every revision handed out before. The UPDATE does not advance the counter itself;
 * flagCounterCatchUpStatement() (afterUpdate, same batch) raises it to this revision. Rows changed by one multi-row
 * UPDATE share that revision (Postgres gives each its own sequence value); the sync compares revisions per row
 * (kv_synced_rev against rev), so only "above every earlier revision" matters.
 */
export const FLAG_REV_NEXT_INLINE = `(max(coalesce((SELECT max(f."rev") FROM "feature_flags" f), 0), coalesce(${FLAG_REV_CURRENT}, 0)) + 1)`;

/**
 * True (1) when the stored value `n."c"` equals the value `n."v"` (jsonb key order) or `n."s"` (as sent) as jsonb
 * compares them: the same compact text, or two objects with the same keys whose members are equal (numbers by value,
 * other scalars by type and value, nested objects and arrays by their compact text, which is jsonb key order for
 * every value the engine wrote). The row's "value" is read once into the CTE (n."c"): inside json_each(…) an
 * unqualified "value" would name json_each's own column.
 */
const SAME_FLAG_VALUE = 'coalesce(json(n."c") IS json(n."v") OR json(n."c") IS json(n."s") OR ('
  + 'json_type(n."c") = \'object\' AND json_type(n."v") = \'object\' '
  + 'AND (SELECT count(*) FROM json_each(n."c")) = (SELECT count(*) FROM json_each(n."v")) '
  + 'AND NOT EXISTS (SELECT 1 FROM json_each(n."c") a WHERE NOT coalesce(CASE '
  + 'WHEN a."type" IN (\'object\', \'array\') THEN json_type(n."v", a."fullkey") = a."type" AND json(json_extract(n."v", a."fullkey")) = json(a."value") '
  + 'WHEN a."type" IN (\'integer\', \'real\') THEN json_type(n."v", a."fullkey") IN (\'integer\', \'real\') AND json_extract(n."v", a."fullkey") = a."atom" '
  + 'ELSE json_type(n."v", a."fullkey") IS a."type" AND json_extract(n."v", a."fullkey") IS a."atom" END, 0))), 0)';

/** SQL scalar (0/1): the current row's value equals the patch's value as jsonb compares them (key order free). */
function sameFlagValue(schema: SchemaMeta, v: unknown): Frag {
  const canonical = bound(encodeColumn(schema, 'feature_flags', 'value', jsonbOrder(v)));
  const asSent = bound(encodeColumn(schema, 'feature_flags', 'value', v));
  return q`(WITH n("v", "s", "c") AS (SELECT ${canonical}, ${asSent}, "value") SELECT ${SAME_FLAG_VALUE} FROM n)`;
}

const FLAGS_IMMUTABLE_MESSAGE = 'feature_flags key and tenant_id are immutable';
const FLAGS_DELETE_MESSAGE = 'feature_flags rows are not deleted; set enabled = false instead';

const featureFlagsHooks: TableHooks = {
  // Insert: a new revision from the counter (in the same batch, afterInsert), created_at = updated_at = now; the
  // caller's rev and times are ignored; the value is stored in jsonb key order (as Postgres stores jsonb). rev holds 0
  // until the afterInsert statements of the batch set it; only a row this batch inserted holds 0 (every stored
  // revision is at least 1), so a row an upsert found existing at execution time keeps its revision.
  beforeInsert(row, hc) {
    const out: Record<string, unknown> = { ...row, rev: 0, created_at: hc.now, updated_at: hc.now };
    if (!isNull(row.value)) out.value = jsonbOrder(row.value);
    return out;
  },
  afterInsert(row, hc) {
    const schema = schemaOf(hc);
    const tenant = isNull(row.tenant_id) ? DEFAULT_TENANT_ID : row.tenant_id;
    return [
      nextFlagRevStatement(),
      {
        sql: `UPDATE "feature_flags" SET "rev" = ${FLAG_REV_CURRENT} WHERE "key" = ? AND "tenant_id" = ? AND "rev" = 0`,
        params: [encodeColumn(schema, 'feature_flags', 'key', row.key), encodeColumn(schema, 'feature_flags', 'tenant_id', tenant)],
      },
    ];
  },
  // Update: key and tenant_id never change; a change of enabled or value (jsonb equality: key order free) takes a new
  // revision, else rev is kept; a change of enabled, value, description or updated_by is an edit: kv_seed_pending
  // = false and updated_at = now; otherwise updated_at is kept (sync bookkeeping does not count as an edit). A
  // changed value is stored in jsonb key order; an equal one keeps its stored text.
  updateSet(patch, hc) {
    const schema = schemaOf(hc);
    const nv = (col: string): Frag => newValue(schema, 'feature_flags', patch, col);
    const out: Record<string, SetExpr> = {};
    for (const col of ['key', 'tenant_id']) {
      if (sets(patch, col)) out[col] = q`CASE WHEN ${ident(col)} IS ${nv(col)} THEN ${ident(col)} ELSE NULL END`;
    }
    const changed = (): Frag[] => {
      const parts: Frag[] = [];
      if (sets(patch, 'enabled')) parts.push(q`"enabled" IS NOT ${nv('enabled')}`);
      if (sets(patch, 'value')) parts.push(q`NOT ${sameFlagValue(schema, patch.value)}`);
      return parts;
    };
    const edited = (): Frag[] => {
      const parts = changed();
      for (const col of ['description', 'updated_by']) if (sets(patch, col)) parts.push(q`${ident(col)} IS NOT ${nv(col)}`);
      return parts;
    };
    const any = (parts: Frag[]): Frag => (parts.length === 0 ? { sql: '0', params: [] } : parts.reduce((a, b) => q`${a} OR ${b}`));
    if (sets(patch, 'value')) {
      out.value = q`CASE WHEN ${sameFlagValue(schema, patch.value)} THEN "value" ELSE ${bound(encodeColumn(schema, 'feature_flags', 'value', jsonbOrder(patch.value)))} END`;
    }
    out.rev = q`CASE WHEN (${any(changed())}) THEN ${FLAG_REV_NEXT_INLINE} ELSE "rev" END`;
    out.kv_seed_pending = q`CASE WHEN (${any(edited())}) THEN 0 ELSE ${nv('kv_seed_pending')} END`;
    out.updated_at = q`CASE WHEN (${any(edited())}) THEN ${bound(hc.now)} ELSE "updated_at" END`;
    return out;
  },
  // Only a change of enabled or value can write a new revision; the catch-up keeps the counter invariant.
  afterUpdate(patch) {
    return sets(patch, 'enabled') || sets(patch, 'value') ? [flagCounterCatchUpStatement()] : [];
  },
  deny: { delete: '42501', truncate: '42501' },
};

// ===== stock_items (H-stock) =====

const STOCK_DEPLETED = 'depleted';

const stockItemsHooks: TableHooks = {
  // total_area_mm2 = width_mm * height_mm on insert; remaining_area_mm2 ← total and remaining_quantity ← quantity when
  // NULL; a remaining value <= 0 is clamped to 0 and the item is depleted; updated_at = now.
  beforeInsert(row, hc) {
    const schema = schemaOf(hc);
    const out = { ...row };
    const w = isNull(out.width_mm) ? null : numericValue(schema, 'stock_items', 'width_mm', out.width_mm);
    const h = isNull(out.height_mm) ? null : numericValue(schema, 'stock_items', 'height_mm', out.height_mm);
    if (w !== null && h !== null) {
      const total = columnMeta(schema, 'stock_items', 'total_area_mm2');
      out.total_area_mm2 = fromCodec(() => roundNumeric(total, decToNumber(decMul(dec(w), dec(h)))));
    }
    if (isNull(out.remaining_area_mm2) && !isNull(out.total_area_mm2)) out.remaining_area_mm2 = out.total_area_mm2;
    if (isNull(out.remaining_quantity)) out.remaining_quantity = isNull(out.quantity) ? null : out.quantity;
    const rem = isNull(out.remaining_area_mm2) ? null : numericValue(schema, 'stock_items', 'remaining_area_mm2', out.remaining_area_mm2);
    if (rem !== null && rem <= 0) {
      out.status = STOCK_DEPLETED;
      out.remaining_area_mm2 = 0;
    }
    const rq = isNull(out.remaining_quantity) ? null : numericValue(schema, 'stock_items', 'remaining_quantity', out.remaining_quantity);
    if (rq !== null && rq <= 0) {
      out.status = STOCK_DEPLETED;
      out.remaining_quantity = 0;
    }
    out.updated_at = hc.now;
    return out;
  },
  // Update: total_area_mm2 = width_mm * height_mm when it is NULL; the depleted rule on the resulting row; updated_at by
  // H-upd. The product of two patch values is computed exactly here; otherwise in SQL on scaled integers.
  updateSet(patch, hc) {
    const schema = schemaOf(hc);
    const nv = (col: string): Frag => newValue(schema, 'stock_items', patch, col);
    const totalCol = columnMeta(schema, 'stock_items', 'total_area_mm2');
    const product = (): Frag => {
      if (sets(patch, 'width_mm') && sets(patch, 'height_mm') && !isNull(patch.width_mm) && !isNull(patch.height_mm)) {
        const w = numericValue(schema, 'stock_items', 'width_mm', patch.width_mm) as number;
        const h = numericValue(schema, 'stock_items', 'height_mm', patch.height_mm) as number;
        return bound(fromCodec(() => roundNumeric(totalCol, decToNumber(decMul(dec(w), dec(h))))));
      }
      const sw = columnMeta(schema, 'stock_items', 'width_mm').scale ?? 2;
      const sh = columnMeta(schema, 'stock_items', 'height_mm').scale ?? 2;
      return mulRound(nv('width_mm'), nv('height_mm'), sw, sh, totalCol.scale ?? 2);
    };
    const areaGone = (): Frag => q`${nv('remaining_area_mm2')} <= 0`;
    const qtyGone = (): Frag => q`${nv('remaining_quantity')} <= 0`;
    return {
      total_area_mm2: q`CASE WHEN ${nv('total_area_mm2')} IS NULL AND ${nv('width_mm')} IS NOT NULL AND ${nv('height_mm')} IS NOT NULL THEN ${product()} ELSE ${nv('total_area_mm2')} END`,
      remaining_area_mm2: q`CASE WHEN ${areaGone()} THEN 0 ELSE ${nv('remaining_area_mm2')} END`,
      remaining_quantity: q`CASE WHEN ${qtyGone()} THEN 0 ELSE ${nv('remaining_quantity')} END`,
      status: q`CASE WHEN ${areaGone()} OR ${qtyGone()} THEN '${STOCK_DEPLETED}' ELSE ${nv('status')} END`,
    };
  },
};

// ===== customers (H-contact) =====

const customersHooks: TableHooks = {
  // contact_name = first_name || ' ' || last_name when it is NULL and both names are present.
  beforeInsert(row) {
    if (isNull(row.contact_name) && !isNull(row.first_name) && !isNull(row.last_name)) {
      return { ...row, contact_name: `${textOf(row.first_name)} ${textOf(row.last_name)}` };
    }
    return row;
  },
  updateSet(patch, hc) {
    const nv = (col: string): Frag => newValue(schemaOf(hc), 'customers', patch, col);
    return {
      contact_name: q`CASE WHEN ${nv('contact_name')} IS NULL AND ${nv('first_name')} IS NOT NULL AND ${nv('last_name')} IS NOT NULL THEN ${nv('first_name')} || ' ' || ${nv('last_name')} ELSE ${nv('contact_name')} END`,
    };
  },
};

// ===== marketing_events (H-mkt) =====

const marketingEventsHooks: TableHooks = {
  // A first 'opened' / 'clicked' of a subscriber for a campaign counts once in marketing_analytics; every 'bounced'
  // counts. Runs after the event rows of the batch are written, so two first events in one write count neither (as
  // the AFTER INSERT trigger did for a multi-row insert).
  afterInsert(row, hc) {
    const schema = schemaOf(hc);
    const type = row.event_type;
    const campaign = isNull(row.campaign_id) ? null : encodeColumn(schema, 'marketing_events', 'campaign_id', row.campaign_id);
    if (type === 'bounced') {
      return [{
        sql: 'UPDATE "marketing_analytics" SET "bounces" = "bounces" + 1, "updated_at" = ? WHERE "campaign_id" = ?',
        params: [hc.now, campaign],
      }];
    }
    if (type !== 'opened' && type !== 'clicked') return [];
    const counter = type === 'opened' ? 'opens' : 'clicks';
    const subscriber = isNull(row.subscriber_id) ? null : encodeColumn(schema, 'marketing_events', 'subscriber_id', row.subscriber_id);
    const id = encodeColumn(schema, 'marketing_events', 'id', row.id);
    return [{
      sql: `UPDATE "marketing_analytics" SET "${counter}" = "${counter}" + 1, "updated_at" = ? WHERE "campaign_id" = ? `
        + 'AND NOT EXISTS (SELECT 1 FROM "marketing_events" e WHERE e."campaign_id" = ? AND e."subscriber_id" = ? '
        + 'AND e."event_type" = ? AND e."id" <> ?)',
      params: [hc.now, campaign, campaign, subscriber, type, id],
    }];
  },
};

// ===== tender_connectors (H-tender) =====

const tenderConnectorsHooks: TableHooks = {
  // A patch that changes last_scan_at also sets last_scanned_at; one that changes last_scan_count also sets scan_count.
  updateSet(patch, hc) {
    const nv = (col: string): Frag => newValue(schemaOf(hc), 'tender_connectors', patch, col);
    const out: Record<string, SetExpr> = {};
    const mirror = (source: string, target: string): void => {
      if (!sets(patch, source)) return;
      out[target] = q`CASE WHEN ${nv(source)} IS NOT ${ident(source)} THEN ${nv(source)} ELSE ${nv(target)} END`;
    };
    mirror('last_scan_at', 'last_scanned_at');
    mirror('last_scan_count', 'scan_count');
    return out;
  },
};

// ===== rfqs (roadmap WP 1.1) =====

/**
 * Removes the source rows (landing path, click id) of requests that no longer exist. Attribution has no foreign key
 * because its subject may be a request, a lead or a customer.
 */
export const RFQ_ATTRIBUTION_SWEEP: Readonly<SqlStatement> = Object.freeze({
  sql: 'DELETE FROM "lead_attribution" WHERE "subject_type" = \'rfq\' AND NOT EXISTS (SELECT 1 FROM "rfqs" r WHERE r."id" = "lead_attribution"."subject_id")',
  params: [],
});

/** Removes the drafted texts (roadmap WP 1.2) of requests that no longer exist: they may name the customer. */
export const RFQ_DRAFT_SWEEP: Readonly<SqlStatement> = Object.freeze({
  sql: 'DELETE FROM "drafts" WHERE "subject_type" = \'rfq\' AND NOT EXISTS (SELECT 1 FROM "rfqs" r WHERE r."id" = "drafts"."subject_id")',
  params: [],
});

/** Removes the drafted texts about orders (roadmap WP 4.4 and 7.4) that no longer exist; meta.order_id names the order. */
export const ORDER_DRAFT_SWEEP: Readonly<SqlStatement> = Object.freeze({
  sql: 'DELETE FROM "drafts" WHERE "channel" IN (\'order_update\', \'review_request\', \'case_study_request\', \'case_study\') AND json_extract("meta", \'$.order_id\') IS NOT NULL'
    + ' AND NOT EXISTS (SELECT 1 FROM "orders" o WHERE o."id" = json_extract("drafts"."meta", \'$.order_id\'))',
  params: [],
});

const ordersHooks: TableHooks = {
  afterDelete: () => [{ ...ORDER_DRAFT_SWEEP }],
};

/** Removes the scores (roadmap WP 6.4) of requests that no longer exist. */
export const RFQ_SCORE_SWEEP: Readonly<SqlStatement> = Object.freeze({
  sql: 'DELETE FROM "lead_scores" WHERE "subject_type" = \'rfq\' AND NOT EXISTS (SELECT 1 FROM "rfqs" r WHERE r."id" = "lead_scores"."subject_id")',
  params: [],
});

/** Removes the exhibitors (roadmap WP 10.3) of fairs that no longer exist. */
export const FAIR_COMPANY_SWEEP: Readonly<SqlStatement> = Object.freeze({
  sql: 'DELETE FROM "radar_companies" WHERE "source" = \'fairs\' AND NOT EXISTS (SELECT 1 FROM "radar_fairs" f WHERE f."id" = "radar_companies"."source_ref")',
  params: [],
});

const radarFairsHooks: TableHooks = {
  afterDelete: () => [{ ...FAIR_COMPANY_SWEEP }],
};

const rfqsHooks: TableHooks = {
  // Erasing a request erases where it came from, what was drafted for it and its score.
  afterDelete: () => [{ ...RFQ_ATTRIBUTION_SWEEP }, { ...RFQ_DRAFT_SWEEP }, { ...RFQ_SCORE_SWEEP }],
};

// ===== articles (H-review) =====

const articlesHooks: TableHooks = {
  // Roadmap WP 7.1: an article with an open review (article_reviews, released_at null) does not become 'published',
  // whoever asks, and gets no published_at; neither does a case study whose consent was taken back (WP 7.4). Every other status and every other column is written as asked. "id" is the article's: article_reviews
  // has no column of that name.
  updateSet(patch, hc) {
    const none: Record<string, SetExpr> = {};
    if (!sets(patch, 'status')) return none;
    const status = newValue(schemaOf(hc), 'articles', patch, 'status');
    if (status.params[0] !== 'published') return none;
    const held = q`"status" IS NOT 'published' AND EXISTS (SELECT 1 FROM "article_reviews" r WHERE r."article_id" = "id" AND r."released_at" IS NULL)
      OR "status" IS NOT 'published' AND "translation_id" IN (SELECT s."translation_id" FROM "case_studies" s WHERE s."status" = 'withdrawn' AND s."translation_id" IS NOT NULL)`;
    const kept = (col: string): SetExpr => q`CASE WHEN ${held} THEN ${ident(col)} ELSE ${newValue(schemaOf(hc), 'articles', patch, col)} END`;
    // The date of a publication that did not happen is not written either.
    return { status: kept('status'), ...(sets(patch, 'published_at') ? { published_at: kept('published_at') } : {}) };
  },
};

/** Hooks by table (§4.8). H-upd is not listed here: it applies to every table of updatedAtTables(). */
export const HOOKS: Readonly<Record<string, TableHooks>> = Object.freeze({
  articles: articlesHooks,
  // Append-only (roadmap WP 1.1): a withdrawal of a consent is a new row.
  consents: { deny: { delete: '42501', truncate: '42501' } },
  // Roadmap WP 2.5: what was accepted, and the wordings, can always be read again.
  nda_texts: { deny: { delete: '42501', truncate: '42501' } },
  nda_acceptances: { deny: { delete: '42501', truncate: '42501' } },
  // Roadmap WP 7.4: the wording a customer agreed to.
  case_study_texts: { deny: { delete: '42501', truncate: '42501' } },
  customers: customersHooks,
  feature_flags: featureFlagsHooks,
  marketing_events: marketingEventsHooks,
  orders: ordersHooks,
  radar_fairs: radarFairsHooks,
  rfqs: rfqsHooks,
  stock_items: stockItemsHooks,
  tender_connectors: tenderConnectorsHooks,
});

const UPDATED_AT_CACHE = new WeakMap<SchemaMeta, readonly string[]>();

/** Tables whose `updated_at` the engine maintains (H-upd): every table with the column except feature_flags. */
export function updatedAtTables(schema: SchemaMeta): readonly string[] {
  const hit = UPDATED_AT_CACHE.get(schema);
  if (hit) return hit;
  const out = Object.freeze(Object.values(schema.tables)
    .filter((t) => t.kind === 'table' && t.hasUpdatedAt && t.name !== 'feature_flags'
      && t.columns.some((c) => c.name === 'updated_at'))
    .map((t) => t.name)
    .sort());
  UPDATED_AT_CACHE.set(schema, out);
  return out;
}

/** Columns that never change (a change → immutableColumnError()). */
export const IMMUTABLE_COLUMNS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  feature_flags: Object.freeze(['key', 'tenant_id']),
  // Append-only tables (roadmap WP 1.1): no column of a stored row ever changes.
  consents: Object.freeze(['id', 'email', 'purpose', 'granted', 'source', 'text_version', 'ip_country', 'created_at']),
  nda_texts: Object.freeze(['id', 'text_id', 'language', 'title', 'body', 'accept_label', 'approved_at', 'created_at']),
  case_study_texts: Object.freeze(['id', 'text_id', 'language', 'title', 'body', 'accept_label', 'rights_label', 'approved_at', 'created_at']),
  nda_acceptances: Object.freeze(['id', 'consent_id', 'text_version', 'name', 'company', 'email', 'ip_country', 'accepted_at']),
  business_events: Object.freeze(['id', 'type', 'subject_type', 'subject_id', 'event_key', 'payload', 'created_at']),
});

/** 403 42501 for a change of an immutable column. */
export function immutableColumnError(table: string): RpcError {
  return new RpcError('42501', table === 'feature_flags' ? FLAGS_IMMUTABLE_MESSAGE : `${table} columns ${(IMMUTABLE_COLUMNS[table] ?? []).join(', ')} are immutable`, 403);
}

/** The error for a command a hook refuses (every principal, the service principal included), or null. */
export function hookDenial(table: string, command: 'delete' | 'truncate'): RpcError | null {
  const code = hooksFor(table)?.deny?.[command];
  if (!code) return null;
  return new RpcError(code, table === 'feature_flags' ? FLAGS_DELETE_MESSAGE : `${command} on ${table} is not allowed`, 403);
}

/** The hooks of a table (own entries only). */
function hooksFor(table: string): TableHooks | undefined {
  return Object.prototype.hasOwnProperty.call(HOOKS, table) ? HOOKS[table] : undefined;
}

/**
 * The SET list of an UPDATE as the engine builds it: the patch's columns (stored forms), H-upd, then the table's hook
 * terms, a hook term replacing the patch's term for the same column. The RPC ports use it for their own updates,
 * followed in the same batch by updateAfter() of the same patch.
 */
export function updateClause(table: string, patch: Record<string, unknown>, hc: HookContext, schema: SchemaMeta = SCHEMA): SetExpr {
  const terms = new Map<string, SetExpr>();
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    terms.set(k, { sql: '?', params: [encodeColumn(schema, table, k, v)] });
  }
  if (updatedAtTables(schema).includes(table)) terms.set('updated_at', { sql: '?', params: [hc.now] });
  const extra = hooksFor(table)?.updateSet?.(patch, { ...hc, schema }) ?? {};
  for (const [k, e] of Object.entries(extra)) terms.set(k, e);
  const sql: string[] = [];
  const params: SqlValue[] = [];
  for (const [k, e] of terms) {
    sql.push(`${ident(k)} = ${e.sql}`);
    params.push(...e.params);
  }
  return { sql: sql.join(', '), params };
}

/** The afterUpdate statements of a table for a patch (the same batch, right after the UPDATE); [] for most tables. */
export function updateAfter(table: string, patch: Record<string, unknown>, hc: HookContext, schema: SchemaMeta = SCHEMA): SqlStatement[] {
  return hooksFor(table)?.afterUpdate?.(patch, { ...hc, schema }) ?? [];
}

/**
 * An insert as the engine runs it: beforeInsert on the row (JSON values after defaults), the stored forms, and the
 * afterInsert statements for the same batch (callers must send them; they are [] for a table without the hook).
 */
export function hookedInsert(table: string, row: Record<string, unknown>, hc: HookContext, schema: SchemaMeta = SCHEMA): { values: Record<string, SqlValue>; after: SqlStatement[] } {
  const hooks = hooksFor(table);
  const hcs: HookContext = { ...hc, schema };
  const full = hooks?.beforeInsert ? hooks.beforeInsert(row, hcs) : row;
  const values: Record<string, SqlValue> = {};
  for (const [k, v] of Object.entries(full)) {
    if (v === undefined) continue;
    values[k] = encodeColumn(schema, table, k, v);
  }
  return { values, after: hooks?.afterInsert ? hooks.afterInsert(full, hcs) : [] };
}
