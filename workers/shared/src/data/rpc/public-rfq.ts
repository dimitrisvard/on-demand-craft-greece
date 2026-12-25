// create_public_rfq (PHASE7_SPEC.md §4.7.1, F7-11): the quote form's RPC, and the RFQ writer create_email_rfq shares.
//
// Numbering, title and parts are computed inside the RFQ INSERT, so D1's single writer serialises numbering: `RFQ` or
// `ORD` (is_order), the UTC date `DDMMYYYY`, and 1 + the largest n of today's numbers with that prefix (suffixes of
// at most 18 digits), stepped past any number another RFQ already carries and any RFQ id, so a new RFQ never shares
// its number (the file-path rule of §4.6.1 gives a shared number to no RFQ).
//
// Customer rules (F7-11): ownership is by account id, never by an unverified address, and the RPC never links or
// changes an existing customers row.
//   signed-in caller: its own oldest row (user_id = uid); else, when no row has the account's e-mail address, a new
//     row with user_id = uid and that address; else no customer (the contact fields stay on the RFQ).
//   anonymous caller: with a contact e-mail, the unlinked row (user_id IS NULL) of that address; a new unlinked row
//     when no row has that address; no customer when the row of that address belongs to an account; no customer
//     without an address.
//   e-mail intake (create_email_rfq, service only): the row of that address when it is unlinked (user_id IS NULL) or
//     linked to an account whose own e-mail address is the same (case-insensitive); a new unlinked row when no row has
//     that address; no customer when the row of that address is linked to an account with another address (the
//     contact fields stay on the RFQ). Nothing is linked.
//
// Source (roadmap WP 1.1): reportNewRfq() reports the attribution (payload.attribution, checked and cut in
// business/attribution.ts) and the event rfq_received once the RFQ is written; the host stores both afterwards.

import { DEFAULT_TENANT_ID, MAX_PUBLIC_RFQ_PARTS, MAX_PUBLIC_RFQ_PAYLOAD_BYTES } from '../constants';
import { hookedInsert, type HookContext } from '../hooks';
import type { RpcContext, RpcSpec } from './registry';
import { HANDOVER_PAIR_RE } from '../../business/addin-handover';
import { CHECK_TOKEN_RE } from '../../business/drawing-check';
import { UUID_RE } from '../../business/nda';
import { sha256Hex } from '../../sha256';
import { cleanLanguage, rfqAttribution, type LeadChannel } from '../../business/attribution';
import { eventKey } from '../../business/events';
import { confirmedDocs, QUALITY_DOCS_FLAG, requestedDocs, withoutAddedMark, type QualityDoc } from '../../business/quality-docs';
import { REPLACEMENT_FLAG, replacementOf, replacementPart, RIGHTS_VERSION, withoutSource, type Replacement } from '../../business/replacement-part';
import { TARGET_PRICE_FLAG, targetPriceOf } from '../../business/target-price';
import type { SqlStatement, SqlValue } from '../types';
import {
  boolText,
  ddmmyyyy,
  DAY_MS,
  encodeColumn,
  ident,
  isObject,
  jsonbOrder,
  nonEmpty,
  nowText,
  raise,
  RpcError,
  runBatch,
  runOne,
  timestampArg,
  txt,
  utf8Length,
} from './util';

/** How the customer of a new RFQ is found (see the header). */
export type CustomerMode =
  | { kind: 'user'; uid: string; accountEmail: string | null }
  | { kind: 'anon' }
  | { kind: 'email_intake' };

/** The statements that write one RFQ (and possibly a customers row) and how to read their result. */
export interface RfqWrite {
  id: string;
  /** Customer insert (or none), then the RFQ insert with `RETURNING id, rfq_number, customer_id`. */
  statements: SqlStatement[];
  /** Index of the RFQ insert in `statements`. */
  rfqIndex: number;
}

const ORDER_BY_OLDEST = 'ORDER BY ("created_at" IS NULL), "created_at", "id"';

/** SQL text of the number `<prefix>-<DDMMYYYY>-<n>` for today, computed from the rows present (one bound date prefix). */
export function dailyNumberSql(table: string, column: string): string {
  // Today's numbers of the prefix: '<prefix>-<date>-' followed by digits only (as the live regexp '^…-(\d+)$').
  // The range condition lets an index on the column serve the lookup ('.' sorts right after '-').
  const c = ident(column);
  return `(SELECT ?1 || (coalesce(max(CAST(substr(${c}, length(?1) + 1) AS INTEGER)), 0) + 1) FROM ${ident(table)} `
    + `WHERE ${c} >= ?1 AND ${c} < substr(?1, 1, length(?1) - 1) || '.' AND length(${c}) > length(?1) `
    + `AND substr(${c}, length(?1) + 1) NOT GLOB '*[^0-9]*')`;
}

/** Digits of a day's suffix that count for the next RFQ number: 1 + the largest such suffix stays a 64-bit integer. */
export const RFQ_SUFFIX_MAX_DIGITS = 18;

/**
 * The common table expressions (after `WITH RECURSIVE`) that end in `num(n)`, the RFQ number `<prefix>-<DDMMYYYY>-<k>`
 * for today. k starts at 1 + the largest suffix of today's numbers that is digits only and at most
 * RFQ_SUFFIX_MAX_DIGITS long, and steps up while `<prefix><k>` is the number of another RFQ (exact) or the id of an
 * RFQ (in any letter case), so the number is no other RFQ's number or id. One bound date prefix (`?1`); the lookups use
 * the rfq_number index and the primary key.
 */
export function freeRfqNumberCtes(): string {
  const c = ident('rfq_number');
  return `num_k(k) AS (SELECT coalesce(max(CAST(substr(${c}, length(?1) + 1) AS INTEGER)), 0) + 1 FROM "rfqs" `
    + `WHERE ${c} >= ?1 AND ${c} < substr(?1, 1, length(?1) - 1) || '.' AND length(${c}) > length(?1) `
    + `AND length(${c}) <= length(?1) + ${RFQ_SUFFIX_MAX_DIGITS} AND substr(${c}, length(?1) + 1) NOT GLOB '*[^0-9]*' `
    + 'UNION ALL SELECT num_k.k + 1 FROM num_k WHERE EXISTS (SELECT 1 FROM "rfqs" t '
    + `WHERE t.${c} = ?1 || num_k.k OR t."id" = lower(?1 || num_k.k))), `
    + 'num(n) AS (SELECT ?1 || max(k) FROM num_k)';
}

/**
 * Rewrites `?1` (the date prefix used several times) into positional `?` with the value repeated, because D1 binds
 * positional parameters only in the order they appear.
 */
export function bindPrefix(sql: string, prefix: string): SqlStatement {
  const params: SqlValue[] = [];
  const text = sql.replace(/\?1/g, () => {
    params.push(prefix);
    return '?';
  });
  return { sql: text, params };
}

/**
 * Validates the payload of the public RPC and returns it as an object (company_name required; at most 256 KB and 50
 * parts, each an object).
 */
function checkPublicPayload(payload: unknown): Record<string, unknown> {
  if (payload !== null && payload !== undefined && utf8Length(JSON.stringify(payload)) > MAX_PUBLIC_RFQ_PAYLOAD_BYTES) {
    raise('payload is too large');
  }
  const p = isObject(payload) ? payload : {};
  if (Array.isArray(p.parts) && p.parts.length > MAX_PUBLIC_RFQ_PARTS) raise(`at most ${MAX_PUBLIC_RFQ_PARTS} parts are accepted`);
  return p;
}

/**
 * Quote form v2 (rebuild Phase 5): the company is optional for the visitor. Without one, the request (title, company
 * column, a new customer row) carries the contact's name, or else the contact e-mail address. Only when all three are
 * missing does the payload still fail with "company_name is required". Used by create_public_rfq only; the e-mail
 * intake (buildRfqWrite through create_email_rfq) is unchanged.
 */
export function withCompanyFallback(payload: Record<string, unknown>): Record<string, unknown> {
  if (nonEmpty(txt(payload, 'company_name')) !== null) return payload;
  const name = [txt(payload, 'contact_first_name'), txt(payload, 'contact_last_name')]
    .filter((x): x is string => x !== null).join(' ').trim();
  const fallback = name !== '' ? name : nonEmpty(txt(payload, 'contact_email'));
  return fallback === null ? payload : { ...payload, company_name: fallback };
}

/** The parts of the payload as the live function stores them: each part without rfq_id/product_name, plus both. A part never
 *  arrives marked as one the quote added (business/quality-docs.ts): it would get no price. */
function partsOf(payload: Record<string, unknown>, rfqId: string): unknown[] {
  // COALESCE(p_payload->'parts', '[]'): only a missing key falls back; a JSON null or scalar fails as in SQL.
  const parts = payload.parts === undefined ? [] : payload.parts;
  if (!Array.isArray(parts)) {
    throw new RpcError('22023', `cannot extract elements from ${isObject(parts) ? 'an object' : 'a scalar'}`);
  }
  return parts.map((part) => {
    if (!isObject(part)) throw new RpcError('22023', 'cannot delete from scalar');
    const rest: Record<string, unknown> = { ...withoutAddedMark(part) };
    delete rest.rfq_id;
    delete rest.product_name;
    // product_name is a placeholder here; the INSERT sets 'Part <i> <number>-<i>' at its position (json_set keeps it).
    return jsonbOrder({ ...rest, rfq_id: rfqId, product_name: '' });
  });
}

/**
 * Builds the writes of one RFQ. `guard` (optional) is a SQL condition with its parameters that every statement
 * also requires (the e-mail intake's "e-mail not linked yet").
 */
export function buildRfqWrite(
  payloadIn: unknown,
  mode: CustomerMode,
  rc: RpcContext,
  extra: { source?: string; inboundEmailId?: string; qualityDocs?: readonly QualityDoc[]; guard?: SqlStatement } = {},
): RfqWrite {
  const schema = rc.engine.schema;
  const payload = isObject(payloadIn) ? payloadIn : {};
  const company = nonEmpty(txt(payload, 'company_name'));
  if (company === null) raise('company_name is required');
  const isOrder = boolText(txt(payload, 'is_order')) ?? false;
  const contactEmail = nonEmpty(txt(payload, 'contact_email'));
  const now = nowText(rc.now);
  const id = rc.uuid();
  const parts = partsOf(payload, id);
  const due = nonEmpty(txt(payload, 'due_date'));
  const dueDate = due === null ? nowText(new Date(rc.now.getTime() + 7 * DAY_MS)) : (timestampArg(due) as string);
  const hc: HookContext = { now, uuid: rc.uuid, principal: rc.ctx.principal };
  const guardSql = extra.guard ? ` AND (${extra.guard.sql})` : '';
  const guardParams = extra.guard ? extra.guard.params : [];

  const statements: SqlStatement[] = [];
  // ---- customer ----
  let customerSql = 'NULL';
  let customerParams: SqlValue[] = [];
  const matchEmail = mode.kind === 'user' ? mode.accountEmail : contactEmail;
  const newCustomer = (userId: string | null): void => {
    const first = txt(payload, 'contact_first_name');
    const last = txt(payload, 'contact_last_name');
    const joined = [first, last].filter((x): x is string => x !== null).join(' ').trim();
    const { values, after } = hookedInsert('customers', {
      id: rc.uuid(), user_id: userId, email: matchEmail, first_name: first, last_name: last,
      contact_name: joined === '' ? null : joined, company_name: company, phone: txt(payload, 'contact_phone'),
      mobile: txt(payload, 'mobile'), vat_tax_id: txt(payload, 'vat_id'), address: txt(payload, 'address'),
      city: txt(payload, 'city'), zip_code: txt(payload, 'zip_code'), country: txt(payload, 'country'),
      status: 'active', created_at: now, updated_at: now,
    }, hc, schema);
    // The customer insert below is conditional (it may insert nothing), so an afterInsert statement could not simply
    // follow it in the batch; customers has none (H-contact works before the insert). Fail loudly if one is added.
    if (after.length > 0) throw new Error('create_public_rfq: customers afterInsert statements are not supported by the conditional insert');
    const cols = Object.keys(values);
    const conds = ['NOT EXISTS (SELECT 1 FROM "customers" c WHERE c."email" IS NOT NULL AND lower(c."email") = lower(?))'];
    const condParams: SqlValue[] = [matchEmail];
    if (userId !== null) {
      conds.push('NOT EXISTS (SELECT 1 FROM "customers" c WHERE c."user_id" = ?)');
      condParams.push(userId);
    }
    statements.push({
      sql: `INSERT INTO "customers" (${cols.map(ident).join(', ')}) SELECT ${cols.map(() => '?').join(', ')} `
        + `WHERE ${conds.join(' AND ')}${guardSql} ON CONFLICT DO NOTHING`,
      params: [...cols.map((c) => values[c]), ...condParams, ...guardParams],
    });
  };
  if (mode.kind === 'user') {
    if (matchEmail !== null) newCustomer(mode.uid);
    customerSql = `(SELECT c."id" FROM "customers" c WHERE c."user_id" = ? ${ORDER_BY_OLDEST.replace(/"(created_at|id)"/g, 'c."$1"')} LIMIT 1)`;
    customerParams = [mode.uid];
  } else if (contactEmail !== null) {
    newCustomer(null);
    // Mail from an address reaches only a row of that address that no account holds, or one held by the account of
    // that same address: a row an account links to another person's address never receives that person's mail.
    const owner = mode.kind === 'anon'
      ? ' AND c."user_id" IS NULL'
      : ' AND (c."user_id" IS NULL OR EXISTS (SELECT 1 FROM "auth_users" u WHERE u."id" = c."user_id"'
        + ' AND u."email" IS NOT NULL AND lower(u."email") = lower(c."email")))';
    customerSql = `(SELECT c."id" FROM "customers" c WHERE c."email" IS NOT NULL AND lower(c."email") = lower(?)${owner} `
      + `${ORDER_BY_OLDEST.replace(/"(created_at|id)"/g, 'c."$1"')} LIMIT 1)`;
    customerParams = [contactEmail];
  }

  // ---- RFQ ----
  const prefix = `${isOrder ? 'ORD' : 'RFQ'}-${ddmmyyyy(rc.now)}-`;
  const number = bindPrefix(freeRfqNumberCtes(), prefix);
  const enc = (col: string, v: unknown): SqlValue => encodeColumn(schema, 'rfqs', col, v);
  const fixed: Array<[string, SqlValue]> = [
    ['id', id],
    ['company_name', enc('company_name', company)],
    ['vat_id', enc('vat_id', txt(payload, 'vat_id'))],
    ['address', enc('address', txt(payload, 'address'))],
    ['city', enc('city', txt(payload, 'city'))],
    ['zip_code', enc('zip_code', txt(payload, 'zip_code'))],
    ['country', enc('country', txt(payload, 'country'))],
    ['contact_first_name', enc('contact_first_name', txt(payload, 'contact_first_name'))],
    ['contact_last_name', enc('contact_last_name', txt(payload, 'contact_last_name'))],
    ['contact_position', enc('contact_position', txt(payload, 'contact_position'))],
    ['contact_email', enc('contact_email', txt(payload, 'contact_email'))],
    ['contact_phone', enc('contact_phone', txt(payload, 'contact_phone'))],
    ['mobile', enc('mobile', txt(payload, 'mobile'))],
    ['status', isOrder ? 'approved' : 'draft'],
    ['currency', 'EUR'],
    ['due_date', dueDate],
    ['version', 1],
    ['description', enc('description', txt(payload, 'description'))],
    // Rebuild Phase 1 (docs/rebuild/PLAN.md 1.6): the delivery choices and the consent are kept with the request.
    ['delivery_speed', enc('delivery_speed', txt(payload, 'delivery_speed'))],
    ['max_delivery_date', enc('max_delivery_date', txt(payload, 'max_delivery_date'))],
    ['latest_offer_date', enc('latest_offer_date', txt(payload, 'latest_offer_date'))],
    ['terms_accepted', enc('terms_accepted', boolText(txt(payload, 'terms_accepted')))],
    ['internal_request_number', enc('internal_request_number', txt(payload, 'internal_request_number'))],
    ['created_at', now],
    ['updated_at', now],
  ];
  if (extra.source !== undefined) fixed.push(['source', enc('source', extra.source)]);
  if (extra.inboundEmailId !== undefined) fixed.push(['inbound_email_id', extra.inboundEmailId]);
  if (extra.qualityDocs?.length) fixed.push(['quality_docs', enc('quality_docs', extra.qualityDocs)]);
  const cols = [...fixed.map(([c]) => c), 'title', 'parts_details', 'rfq_number', 'customer_id'];
  // Parts: json_set keeps each key's position; the array is rebuilt in payload order.
  const partsSql = `(SELECT coalesce(json_group_array(json(x.part)), '[]') FROM (SELECT json_set(p."value", '$.product_name', `
    + `'Part ' || (p."key" + 1) || ' ' || num.n || '-' || (p."key" + 1)) AS part FROM json_each(?) p ORDER BY p."key") x)`;
  const sql = `WITH RECURSIVE ${number.sql} `
    + `INSERT INTO "rfqs" (${cols.map(ident).join(', ')}) `
    + `SELECT ${fixed.map(() => '?').join(', ')}, num.n || ' - ' || ?, ${partsSql}, num.n, ${customerSql} FROM num `
    + `WHERE 1${guardSql} RETURNING "id", "rfq_number", "customer_id"`;
  statements.push({
    sql,
    params: [...number.params, ...fixed.map(([, v]) => v), company, JSON.stringify(parts), ...customerParams, ...guardParams],
  });
  return { id, statements, rfqIndex: statements.length - 1 };
}

/** The e-mail address of an account (auth_users), or null. */
async function accountEmail(rc: RpcContext, uid: string): Promise<string | null> {
  const r = await runOne(rc.driver, { sql: 'SELECT "email" FROM "auth_users" WHERE "id" = ?', params: [uid] });
  const email = r.rows[0]?.email;
  return typeof email === 'string' && email !== '' ? email : null;
}

/**
 * Reports the source and the arrival of a new RFQ. A browser may name only a public channel; a server-side caller
 * (service principal: chat, phone, e-mail intake) any known one. Never throws: the RFQ is already written.
 */
export function reportNewRfq(rc: RpcContext, rfqId: string, payload: unknown, fallback: LeadChannel): void {
  try {
    const attribution = rfqAttribution(rfqId, payload, { fallback, trusted: rc.ctx.principal.kind === 'service', now: rc.now });
    const parts = isObject(payload) && Array.isArray(payload.parts) ? payload.parts.length : 0;
    rc.effect?.({ kind: 'attribution', attribution });
    rc.effect?.({
      kind: 'event',
      event: { type: 'rfq_received', subject_type: 'rfq', subject_id: rfqId, payload: { channel: attribution.channel, parts }, key: eventKey('rfq_received', rfqId) },
    });
  } catch {
    // the request itself is stored; its source is only a statistic
  }
}

/** A flag of this tenant as stored; null = off, missing or unreadable. */
async function flagValue(rc: RpcContext, key: string): Promise<{ value: unknown } | null> {
  const row = (await runOne(rc.driver, { sql: 'SELECT "enabled", "value" FROM "feature_flags" WHERE "key" = ? AND "tenant_id" = ?', params: [key, DEFAULT_TENANT_ID] })).rows[0];
  if (Number(row?.enabled ?? 0) !== 1) return null;
  try {
    return { value: typeof row?.value === 'string' ? JSON.parse(row.value) : row?.value };
  } catch {
    return null;
  }
}

/** The payload of the page "Part no longer available?" (roadmap WP 10.7) as an ordinary one, built from checked answers
 *  only: one part, never an order, no delivery promise. Refused while its flag is off, without an answer to the safety
 *  question, without the confirmation, or without an e-mail address to answer to. */
async function replacementPayload(rc: RpcContext, payload: Record<string, unknown>): Promise<{ payload: Record<string, unknown>; replacement: Replacement }> {
  if (!(await flagValue(rc, REPLACEMENT_FLAG))) raise('replacement part requests are not available');
  const r = replacementOf(payload.replacement);
  if (!r.ok) return raise(r.error);
  const email = nonEmpty(txt(payload, 'contact_email'))?.trim() ?? '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) raise('contact_email is required');
  const raw = isObject(payload.replacement) ? payload.replacement : {};
  const partId = typeof raw.part_id === 'string' && UUID_RE.test(raw.part_id) ? raw.part_id : rc.uuid();
  const language = cleanLanguage(payload.language);
  return {
    replacement: r.value,
    payload: {
      company_name: email,
      contact_email: email,
      language,
      attribution: payload.attribution,
      nda_acceptance: payload.nda_acceptance,
      parts: [replacementPart(r.value, { id: partId, language, now: rc.now.toISOString() })],
    },
  };
}

/** The quality documents the visitor ticked, as far as the owner confirmed them (flag quote.quality_docs, roadmap WP 4.5);
 *  anything else in payload.quality_docs is ignored: a request is never refused because of it. */
async function askedDocs(rc: RpcContext, payload: Record<string, unknown>): Promise<QualityDoc[]> {
  if (!Array.isArray(payload.quality_docs) || payload.quality_docs.length === 0) return [];
  const flag = await flagValue(rc, QUALITY_DOCS_FLAG);
  return flag ? requestedDocs(payload.quality_docs, confirmedDocs(flag.value)) : [];
}

/**
 * create_public_rfq(p_payload jsonb) → rows [{id, rfq_number}], for a signed-in caller also customer_id. A visitor who is
 * not signed in gets the same answer for every address: customer_id would tell whether we know the address and whether
 * it has an account (roadmap WP 2.1).
 */
export const createPublicRfq: RpcSpec = {
  name: 'create_public_rfq',
  args: { p_payload: { kind: 'json_object', required: true } },
  result: 'rows',
  callers: ['anon', 'signed_in'],
  async run(args, rc) {
    const sent = checkPublicPayload(args.p_payload);
    const old = sent.replacement === undefined ? null : await replacementPayload(rc, sent);
    const payload = old ? old.payload : withCompanyFallback({ ...sent, ...(sent.parts === undefined ? {} : { parts: withoutSource(sent.parts) }) });
    const p = rc.ctx.principal;
    const mode: CustomerMode = p.kind === 'user'
      ? { kind: 'user', uid: p.uid, accountEmail: await accountEmail(rc, p.uid) }
      : { kind: 'anon' };
    const w = buildRfqWrite(payload, mode, rc, { qualityDocs: await askedDocs(rc, payload) });
    // The non-disclosure agreement accepted in the same visit (roadmap WP 2.5); an unknown id links nothing.
    if (typeof payload.nda_acceptance === 'string' && UUID_RE.test(payload.nda_acceptance)) {
      w.statements.push({
        sql: 'INSERT INTO "nda_requests" ("rfq_id", "acceptance_id", "created_at") SELECT ?, "id", ? FROM "nda_acceptances" WHERE "id" = ?',
        params: [w.id, nowText(rc.now), payload.nda_acceptance],
      });
    }
    if (old) {
      w.statements.push({
        sql: 'INSERT INTO "replacement_requests" ("rfq_id", "safety", "urgency", "can_post", "rights_version", "created_at") VALUES (?, ?, ?, ?, ?, ?)',
        params: [w.id, old.replacement.safety, old.replacement.urgency, old.replacement.can_post === null ? null : Number(old.replacement.can_post), RIGHTS_VERSION, nowText(rc.now)],
      });
    }
    // The price the customer hopes for (roadmap WP 9.4), read by staff only: into a table of its own, never into the request
    // or its parts, so nothing that prices, quotes or shows a request meets it. Anything unexpected is dropped.
    const target = payload.target_price === undefined ? null : targetPriceOf(payload.target_price, Array.isArray(payload.parts) ? payload.parts.length : 0);
    if (target !== null) {
      w.statements.push({
        sql: 'INSERT INTO "rfq_target_prices" ("rfq_id", "amount", "basis", "created_at") SELECT ?, ?, ?, ? '
          + 'WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE "key" = ? AND "tenant_id" = ? AND "enabled" = 1)',
        params: [w.id, target.amount, target.basis, nowText(rc.now), TARGET_PRICE_FLAG, DEFAULT_TENANT_ID],
      });
    }
    // Sent through the quote tool for AI assistants (roadmap WP 9.2): its claim gets the request in the same batch, so
    // the request never exists without the link. Only microns-ops itself may name a claim.
    if (p.kind === 'service' && typeof payload.assistant_request === 'string') {
      w.statements.push({
        sql: 'UPDATE "assistant_requests" SET "rfq_id" = ? WHERE "id" = ? AND "rfq_id" IS NULL',
        params: [w.id, payload.assistant_request],
      });
    }
    // Sent from the result page of the free drawing check (roadmap WP 10.1); an unknown or expired token links nothing.
    const check = typeof payload.drawing_check === 'string' && CHECK_TOKEN_RE.test(payload.drawing_check) ? payload.drawing_check : null;
    const checkIndex = check === null ? -1 : w.statements.length;
    if (check !== null) {
      w.statements.push({
        sql: 'UPDATE "drawing_checks" SET "rfq_id" = ? WHERE "token_sha256" = ? AND "rfq_id" IS NULL AND "expires_at" > ? RETURNING "id"',
        params: [w.id, await sha256Hex(check), nowText(rc.now)],
      });
    }
    // Sent with the files of the Fusion add-in (roadmap WP 10.6): token and key of the tab that fetched them. The token's
    // hour does not matter here: the visitor has the files and may take longer to fill the form.
    const addin = typeof payload.addin_handover === 'string' ? HANDOVER_PAIR_RE.exec(payload.addin_handover) : null;
    const addinIndex = addin === null ? -1 : w.statements.length;
    if (addin !== null) {
      w.statements.push({
        sql: 'UPDATE "addin_handovers" SET "rfq_id" = ? WHERE "token_sha256" = ? AND "visit_sha256" = ? AND "rfq_id" IS NULL AND "delete_at" > ? RETURNING "id"',
        params: [w.id, await sha256Hex(addin[1]), await sha256Hex(addin[2]), nowText(rc.now)],
      });
    }
    const results = await runBatch(rc.driver, w.statements);
    const row = results[w.rfqIndex].rows[0];
    if (!row) throw new Error('create_public_rfq: the RFQ insert returned no row');
    const linked = (statement: number): boolean => statement >= 0 && results[statement].rows.length > 0;
    reportNewRfq(rc, String(row.id), payload, old ? 'replacement_part' : linked(addinIndex) ? 'fusion_addin' : linked(checkIndex) ? 'drawing_check' : 'web_form');
    const answer = { id: row.id, rfq_number: row.rfq_number };
    return [p.kind === 'anon' ? answer : { ...answer, customer_id: row.customer_id ?? null }];
  },
};
