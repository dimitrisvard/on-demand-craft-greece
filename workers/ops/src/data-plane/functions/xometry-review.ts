// xometry-review of the function router (PHASE7_SPEC.md §4.11 row 34): the backend of /dashboard/xometry
// (src/pages/dashboard/XometryQueuePage.tsx) with the request and answer JSON of supabase/functions/xometry-review,
// on D1. Errors are {detail} (the page reads error.context.json().detail).
//
// Caller: POST only (405 {detail: 'POST only'}); a bearer token (401 {detail: 'Missing bearer token'}); a signed-in
// user (401 {detail: 'Invalid session'}) holding a role of ADMIN_FN (403 {detail: 'Admin role required'}).
//
// Actions (body {action, ...})
//   pending           the queue: the review columns (never `raw`) ordered by publication_end, nulls last, at most
//                     MAX_ROWS rows -> 200 [rows]
//   skip {code}       one guarded update (status 'skipped' where code = <code> and status in SKIP_FROM, returning the
//                     code); no row -> 409 {detail: 'row not found or already terminal'}; else 200 {code, status:
//                     'skipped'}
//   submit {code, price?, leadtime?, comment?, accept_review_row?}
//                     the only action that sends anything to Xometry:
//                     1 review box configured (XOMETRY_REVIEW_API_URL, an https: URL, and XOMETRY_REVIEW_API_TOKEN):
//                       proxied to <url>/submit/<code> unchanged (the box owns its guard and claim);
//                     2 direct (XOMETRY_PARTNER_AUTH_TOKEN and XOMETRY_COUNTEROFFER_MUTATION): price and lead time
//                       from the body or the row's suggestions (422 when neither), the price a positive number and
//                       the lead time a date, the submit guard of xometry/pricing.ts (409 {detail: {blocked:
//                       [reasons]}}), then the claim: ONE update (status 'submitting' where code = <code> and status
//                       in <allowed>, returning offer_id and flags; the engine sends it as one UPDATE ... RETURNING
//                       statement for the service principal), so of two concurrent submits only one gets the row
//                       (the other answers 409); the counteroffer mutation (operation name and query text are
//                       secrets, never in code) is posted to the partner GraphQL API; a failure parks the claimed
//                       row in 'error' with a submit_failed flag (502 {detail}) and is never retried automatically;
//                       success records final_price, final_leadtime and submitted_at on the claimed row;
//                     3 neither configured: 501 {detail} naming what to set.
//   other             404 {detail: 'unknown action'}
// Rules
//   - Writes go through the data engine as the service principal (fc.engine with the service context, F7-13), so
//     updated_at and any other xometry_offers hook come from the engine and are never written here; reads are plain
//     SELECTs on fc.driver.
//   - Database failures answer 503 {detail: 'Temporarily unavailable'} (never 500).
//   - Log lines carry the action and the outcome only: never a token, a cookie, a price or an offer code.

import { decodeValue } from '../../../../shared/src/data/codec';
import { MAX_ROWS } from '../../../../shared/src/data/constants';
import { SCHEMA } from '../../../../shared/src/data/schema.generated';
import type { AuthContext, ColumnMeta, Condition, DataPrincipal, SqlValue, WriteOptions } from '../../../../shared/src/data/types';
import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import { LOG_PREFIX } from '../../env';
import { makeP5Ports } from '../../ports/p5';
import { PARTNER_GRAPHQL_PATH } from '../../xometry/config';
import { PARTNER_TIMEOUT_MS } from '../../xometry/partner-client';
import { submitGuard } from '../../xometry/pricing';
import { roleGate } from './auth-gate';
import type { FnContext } from './registry';

export const MAX_BODY_BYTES = 64 * 1024;
/** The review box runs a browser form; its answer may take long. */
export const BOX_TIMEOUT_MS = 110_000;

/** The review columns (`raw`, the full offer dump, stays server-side). */
export const OFFER_COLUMNS: readonly string[] = Object.freeze([
  'code', 'offer_id', 'is_urgent', 'process_type', 'material', 'quantity', 'dimensions', 'tags',
  'tolerance', 'roughness', 'finish', 'threads_present', 'inspection_needed', 'excluded_reason',
  'part_files', 'local_files', 'production_remark', 'partner_cost', 'allow_counter_from',
  'buyer_price', 'buyer_quote_id', 'suggested_price', 'xo_leadtime', 'publication_end',
  'suggested_leadtime', 'status', 'flags', 'final_price', 'final_leadtime', 'submitted_at',
]);

/** Statuses a counteroffer may be claimed from: the trusted path ('ready' only) or the operator override. */
export const SUBMIT_FROM_TRUSTED: readonly string[] = Object.freeze(['ready']);
export const SUBMIT_FROM_OVERRIDE: readonly string[] = Object.freeze(['new', 'priced', 'ready', 'needs_manual', 'needs_review', 'error']);
/** Skip may claim any non-terminal, non-transient row. */
export const SKIP_FROM: readonly string[] = Object.freeze(['new', 'priced', 'ready', 'needs_manual', 'needs_review', 'excluded_secondary_ops', 'error']);

export const XOMETRY_REVIEW_DETAIL = Object.freeze({
  postOnly: 'POST only',
  missingBearer: 'Missing bearer token',
  invalidSession: 'Invalid session',
  adminRequired: 'Admin role required',
  unknownAction: 'unknown action',
  missingCode: 'missing code',
  skipConflict: 'row not found or already terminal',
  notConfigured:
    'submit backend not configured \u2014 set XOMETRY_PARTNER_AUTH_TOKEN + XOMETRY_COUNTEROFFER_MUTATION (direct GraphQL) or XOMETRY_REVIEW_API_URL + XOMETRY_REVIEW_API_TOKEN (review-API box). See xometry-bot/README.md.',
  noPrice: 'no price/lead time available \u2014 row was never priced; pass both explicitly',
  badPrice: 'price must be a positive number',
  badLeadtime: 'lead time must be a date (YYYY-MM-DD)',
  tooLarge: 'Request body too large',
  unavailable: 'Temporarily unavailable',
});

const ROLE_BODIES = Object.freeze({
  unauthenticated: { detail: XOMETRY_REVIEW_DETAIL.invalidSession },
  forbidden: { detail: XOMETRY_REVIEW_DETAIL.adminRequired },
});

export interface XometryReviewDeps {
  /** fetch of the review box and the partner API (default the global fetch). */
  fetch?: typeof fetch;
}

const TABLE = 'xometry_offers';
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function detail(status: number, text: unknown): Response {
  return jsonResponse(status, { detail: text });
}

function log(event: string, fields: Record<string, string | number | boolean | undefined>): void {
  console.log(formatLogLine(LOG_PREFIX, event, fields));
}

const COLUMNS: ReadonlyMap<string, ColumnMeta> = new Map((SCHEMA.tables[TABLE]?.columns ?? []).map((c) => [c.name, c]));

/** A stored xometry_offers row as JSON (booleans, arrays and JSON values decoded per column). */
function decodeRow(row: Record<string, SqlValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    const col = COLUMNS.get(key);
    out[key] = col ? decodeValue(col, value) : value;
  }
  return out;
}

function quoted(name: string): string {
  return `"${name}"`;
}

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** True for a real calendar date YYYY-MM-DD. */
export function isIsoDate(v: string): boolean {
  const m = DATE_RE.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

function present(v: string | undefined): v is string {
  return typeof v === 'string' && v !== '';
}

function boxBase(fc: FnContext): string | null {
  const url = fc.env.XOMETRY_REVIEW_API_URL;
  if (!present(url) || !present(fc.env.XOMETRY_REVIEW_API_TOKEN)) return null;
  try {
    if (new URL(url).protocol !== 'https:') {
      log('fn xometry-review config refused', { names: 'XOMETRY_REVIEW_API_URL', reason: 'not_https' });
      return null;
    }
  } catch {
    log('fn xometry-review config refused', { names: 'XOMETRY_REVIEW_API_URL', reason: 'not_a_url' });
    return null;
  }
  return url.replace(/\/+$/, '');
}

function directConfigured(fc: FnContext): boolean {
  return present(fc.env.XOMETRY_PARTNER_AUTH_TOKEN) && present(fc.env.XOMETRY_COUNTEROFFER_MUTATION);
}

// ----- Writes (service principal through the engine) -----

const SERVICE: DataPrincipal = Object.freeze({ kind: 'service' });

function writeOptions(returning: readonly string[] | null): WriteOptions {
  return {
    onConflict: null,
    resolution: null,
    returning: returning ? returning.map((name) => ({ kind: 'column' as const, name })) : null,
    missingDefault: false,
    columns: null,
    single: false,
  };
}

function eq(column: string, value: string): Condition {
  return { kind: 'cond', column, op: 'eq', negate: false, value };
}

function within(column: string, values: readonly string[]): Condition {
  return { kind: 'cond', column, op: 'in', negate: false, value: values };
}

/** One update of xometry_offers rows matching `where`; the returned rows (JSON values) when `returning` is given. */
async function updateOffers(fc: FnContext, ctx: AuthContext, patch: Record<string, unknown>, where: Condition[], returning: readonly string[] | null = null): Promise<Array<Record<string, unknown>>> {
  const result = await fc.engine.update(TABLE, patch, where, writeOptions(returning), ctx);
  return (result.rows ?? []) as Array<Record<string, unknown>>;
}

// ----- Actions -----

async function pending(fc: FnContext): Promise<Response> {
  const result = await fc.driver.all({
    sql: `SELECT ${OFFER_COLUMNS.map(quoted).join(', ')} FROM ${TABLE} ORDER BY (publication_end IS NULL), publication_end, id LIMIT ?`,
    params: [MAX_ROWS],
  });
  return jsonResponse(200, result.rows.map(decodeRow));
}

async function skip(fc: FnContext, code: string): Promise<Response> {
  const ctx = await fc.engine.context(SERVICE);
  const skipped = await updateOffers(fc, ctx, { status: 'skipped' }, [eq('code', code), within('status', SKIP_FROM)], ['code']);
  if (skipped.length === 0) return detail(409, XOMETRY_REVIEW_DETAIL.skipConflict);
  log('fn xometry-review', { action: 'skip', outcome: 'skipped' });
  return jsonResponse(200, { code, status: 'skipped' });
}

async function proxyToBox(fc: FnContext, deps: XometryReviewDeps, base: string, code: string, payload: unknown): Promise<Response> {
  const fetchImpl = deps.fetch ?? ((input, init) => fetch(input, init));
  let upstream: Response;
  try {
    upstream = await fetchImpl(`${base}/submit/${encodeURIComponent(code)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${fc.env.XOMETRY_REVIEW_API_TOKEN}` },
      body: JSON.stringify(payload ?? {}),
      signal: AbortSignal.timeout(BOX_TIMEOUT_MS),
    });
  } catch {
    log('fn xometry-review box', { outcome: 'unreachable' });
    return detail(502, 'review API unreachable');
  }
  const body: unknown = await upstream.json().catch(() => ({}));
  log('fn xometry-review box', { status: upstream.status });
  return jsonResponse(upstream.status >= 500 ? 502 : upstream.status, body);
}

/** Posts the counteroffer mutation; throws with a reason on anything but a clean success. */
async function sendCounteroffer(fc: FnContext, deps: XometryReviewDeps, offerId: string, value: number, leadtime: string, comment: string): Promise<void> {
  const fetchImpl = deps.fetch ?? ((input, init) => fetch(input, init));
  const headers: Record<string, string> = {
    accept: 'application/json',
    'content-type': 'application/json',
    authorization: `Bearer ${fc.env.XOMETRY_PARTNER_AUTH_TOKEN}`,
  };
  if (present(fc.env.XOMETRY_PARTNER_COOKIE)) headers.cookie = fc.env.XOMETRY_PARTNER_COOKIE;
  const url = `${makeP5Ports(fc.env).sources.base('xometry')}${PARTNER_GRAPHQL_PATH}`;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers,
      // Variable contract of the captured mutation: $offerId, $value, $leadtime, $comment. The operation name is sent
      // only when configured (a document with one operation needs none).
      body: JSON.stringify({
        ...(present(fc.env.XOMETRY_COUNTEROFFER_OPERATION_NAME) ? { operationName: fc.env.XOMETRY_COUNTEROFFER_OPERATION_NAME } : {}),
        query: fc.env.XOMETRY_COUNTEROFFER_MUTATION,
        variables: { offerId, value, leadtime, comment },
      }),
      signal: AbortSignal.timeout(PARTNER_TIMEOUT_MS),
    });
  } catch (error) {
    const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new Error(timeout ? 'partner API did not answer in time' : 'partner API unreachable');
  }
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`partner API returned ${res.status} \u2014 XOMETRY_PARTNER_AUTH_TOKEN expired/invalid (re-capture localStorage authToken on partner.xometry.eu)`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`partner API HTTP ${res.status}: ${text.slice(0, 500)}`);
  }
  const payload = (await res.json().catch(() => ({}))) as { errors?: unknown };
  if (payload?.errors) throw new Error(`counteroffer mutation errors: ${JSON.stringify(payload.errors).slice(0, 800)}`);
}

/**
 * A bookkeeping write on the claimed row after the send, at the time of this write (it matches only while the row is
 * still 'submitting', the state this call claimed): a failure is logged, never answered (the send's outcome is the
 * answer).
 */
async function record(fc: FnContext, code: string, patch: (now: string) => Record<string, unknown>): Promise<void> {
  try {
    const ctx = await fc.engine.context(SERVICE);
    const written = await updateOffers(fc, ctx, patch(ctx.now), [eq('code', code), eq('status', 'submitting')], ['code']);
    if (written.length === 0) log('fn xometry-review record skipped', { reason: 'not_submitting' });
  } catch (error) {
    log('fn xometry-review record failed', { error: error instanceof Error ? error.name : 'error' });
  }
}

async function submit(fc: FnContext, deps: XometryReviewDeps, body: Record<string, unknown>, code: string): Promise<Response> {
  const comment = typeof body.comment === 'string' ? body.comment : '';
  const acceptReviewRow = body.accept_review_row === true;
  const box = boxBase(fc);
  if (box) {
    return proxyToBox(fc, deps, box, code, { price: body.price ?? null, leadtime: body.leadtime ?? null, comment, accept_review_row: acceptReviewRow });
  }
  if (!directConfigured(fc)) return detail(501, XOMETRY_REVIEW_DETAIL.notConfigured);

  const found = await fc.driver.all({ sql: `SELECT * FROM ${TABLE} WHERE code = ? LIMIT 1`, params: [code] });
  if (found.rows.length === 0) return detail(404, `unknown offer ${code}`);
  const row = decodeRow(found.rows[0]);

  const finalPrice = num(body.price) ?? num(row.suggested_price);
  const finalLeadtime =
    (typeof body.leadtime === 'string' && body.leadtime) || (typeof row.suggested_leadtime === 'string' && row.suggested_leadtime) || null;
  if (finalPrice === null || !finalLeadtime) return detail(422, XOMETRY_REVIEW_DETAIL.noPrice);
  if (!(finalPrice > 0)) return detail(422, XOMETRY_REVIEW_DETAIL.badPrice);
  if (!isIsoDate(finalLeadtime)) return detail(422, XOMETRY_REVIEW_DETAIL.badLeadtime);

  const today = fc.now().toISOString().slice(0, 10);
  const reasons = submitGuard({ final_price: finalPrice, final_leadtime: finalLeadtime, allow_counter_from: num(row.allow_counter_from), your_cost: num(row.partner_cost), today });
  if (reasons.length > 0) {
    log('fn xometry-review', { action: 'submit', outcome: 'blocked' });
    return detail(409, { blocked: reasons });
  }

  // The claim: one guarded statement, so a double click (or two operators) can never submit twice.
  const allowed = acceptReviewRow ? SUBMIT_FROM_OVERRIDE : SUBMIT_FROM_TRUSTED;
  const ctx = await fc.engine.context(SERVICE);
  const [claimedRow] = await updateOffers(fc, ctx, { status: 'submitting' }, [eq('code', code), within('status', allowed)], ['offer_id', 'flags']);
  if (!claimedRow) {
    log('fn xometry-review', { action: 'submit', outcome: 'not_claimable' });
    return detail(409, `row not submittable from status '${String(row.status)}' (allowed: ${allowed.join(', ')}; submitted rows stay submitted)`);
  }

  try {
    await sendCounteroffer(fc, deps, String(claimedRow.offer_id), finalPrice, finalLeadtime, comment);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const flags = [...(Array.isArray(claimedRow.flags) ? (claimedRow.flags as unknown[]).map(String) : []), `submit_failed:${message}`.slice(0, 200)];
    await record(fc, code, () => ({ status: 'error', flags }));
    log('fn xometry-review', { action: 'submit', outcome: 'failed' });
    return detail(502, message);
  }

  // The counteroffer has gone out: the answer reports it even when recording it fails (the row then stays
  // 'submitting', which no later submit can claim).
  await record(fc, code, (now) => ({ status: 'submitted', final_price: finalPrice, final_leadtime: finalLeadtime, submitted_at: now }));
  log('fn xometry-review', { action: 'submit', outcome: 'submitted' });
  return jsonResponse(200, { code, status: 'submitted', final_price: finalPrice, final_leadtime: finalLeadtime });
}

export async function handleXometryReview(request: Request, fc: FnContext, deps: XometryReviewDeps = {}): Promise<Response> {
  if (request.method !== 'POST') return detail(405, XOMETRY_REVIEW_DETAIL.postOnly);
  if (!/^bearer\s+\S/i.test(request.headers.get('authorization') ?? '')) return detail(401, XOMETRY_REVIEW_DETAIL.missingBearer);
  const refused = roleGate(fc, 'ADMIN_FN', ROLE_BODIES);
  if (refused) return refused;

  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return detail(413, XOMETRY_REVIEW_DETAIL.tooLarge);
  const text = await request.text().catch(() => '');
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) return detail(413, XOMETRY_REVIEW_DETAIL.tooLarge);
  let body: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
  } catch {
    body = null;
  }
  const action = body?.action;

  try {
    if (action === 'pending') return await pending(fc);
    const code = typeof body?.code === 'string' && body.code !== '' ? body.code : null;
    if (action === 'skip') return code ? await skip(fc, code) : detail(422, XOMETRY_REVIEW_DETAIL.missingCode);
    if (action === 'submit') return code && body ? await submit(fc, deps, body, code) : detail(422, XOMETRY_REVIEW_DETAIL.missingCode);
    return detail(404, XOMETRY_REVIEW_DETAIL.unknownAction);
  } catch (error) {
    log('fn xometry-review failed', { action: typeof action === 'string' ? action.slice(0, 20) : undefined, error: error instanceof Error ? error.name : 'error' });
    return detail(503, XOMETRY_REVIEW_DETAIL.unavailable);
  }
}

/** /functions/v1/xometry-review (ADMIN_FN). */
export async function xometryReview(request: Request, rest: string, fc: FnContext): Promise<Response> {
  void rest;
  return handleXometryReview(request, fc);
}
