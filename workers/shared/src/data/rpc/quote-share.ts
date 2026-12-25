// The customer's read-only link to a quote for a colleague (flag portal.quote_share, roadmap WP 9.4). What the link shows and
// when: header of business/quote-share.ts.
//
// quote_share_state(p_rfq_id)               signed-in owner of the request: [{available, reason, last_day, active}]
//   available   a link can be made now; else reason 'nda' (the request has a non-disclosure agreement) or 'not_open' (no
//               price, not quoted, expired, answered)
//   active      a link works now, until the end of last_day (YYYY-MM-DD); else last_day is the day a new one would end
// quote_share_create(p_rfq_id, p_language)  owner: makes the link and ends the previous one: [{path, last_day}]. The path is
//               answered here once and never again: only its hash is stored. P0001 when none can be made.
// quote_share_revoke(p_rfq_id)              owner: ends the link, also while the flag is off: [{revoked}]
// quote_share_open(p_token_sha256)          service only (the page): the SharedAnswer, or null for everything that is a 404
//
// Rules
//   - Only the customer of the request makes or ends a link, also not staff: it is his decision who sees his prices.
//   - While the flag is off the first two answer [], and quote_share_open null, so existing links stop within the request.
//   - The language is only the one of the page; the page shows English for one it does not have.
//   - Of two links made at once one stays (one row per request). Nothing is logged but the function's name.

import type { RpcContext, RpcSpec } from './registry';
import { quoteMark, QUOTE_SHARE_FLAG, QUOTE_SHARE_PATH, sharedQuote, tokenHash, type SharedAnswer } from '../../business/quote-share';
import { OFFER_VALID_DAYS, offerDay, validUntilDay } from '../../business/quote-options';
import { partsTotal } from '../../business/quoted';
import { DEFAULT_TENANT_ID } from '../constants';
import type { SqlValue } from '../types';
import { loadOffer, publicOptions, type OfferOptions } from './quote-choice';
import { DAY_MS, isObject, nowText, raise, RpcError, runOne, uuidArg } from './util';

const day = (d: Date): string => d.toISOString().slice(0, 10);
const endOf = (lastDay: string): Date => new Date(Date.parse(`${lastDay}T00:00:00Z`) + DAY_MS);

async function flagOn(rc: RpcContext): Promise<boolean> {
  const row = (await runOne(rc.driver, { sql: 'SELECT "enabled" FROM "feature_flags" WHERE "key" = ? AND "tenant_id" = ?', params: [QUOTE_SHARE_FLAG, DEFAULT_TENANT_ID] })).rows[0];
  return Number(row?.enabled ?? 0) === 1;
}

/** The columns currentQuote() and sharedQuote() read. */
export const RFQ_SQL = 'SELECT r."id", r."status", r."customer_id", r."rfq_number", r."currency", r."shipping_cost", r."company_name", r."contact_first_name", '
  + 'r."contact_last_name", r."parts_details", EXISTS (SELECT 1 FROM "nda_requests" n WHERE n."rfq_id" = r."id") AS "nda" FROM "rfqs" r';

async function ownRfq(rc: RpcContext, id: string | null): Promise<Record<string, SqlValue>> {
  if (!id) raise('rfq id is required');
  const row = (await runOne(rc.driver, { sql: `${RFQ_SQL} WHERE r."id" = ?`, params: [id] })).rows[0];
  if (!row) raise('request not found');
  if (typeof row.customer_id !== 'string' || !rc.ctx.customerIds.includes(row.customer_id)) throw new RpcError('42501', 'permission denied', 403);
  return row;
}

export interface Current {
  reason: 'nda' | 'not_open' | null;
  parts: Array<Record<string, unknown>>;
  validUntil: string | null;
  options: OfferOptions | null;
  mark: string;
}

/** Also for the PDF a design office passes on (design-office.ts). The quote as it stands now, and why it cannot be shared (null: it can). */
export async function currentQuote(rc: RpcContext, rfq: Record<string, SqlValue>): Promise<Current> {
  let list: unknown = rfq.parts_details;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      list = [];
    }
  }
  const parts = Array.isArray(list) ? list.filter(isObject) : [];
  const offer = await loadOffer(rc, String(rfq.id), rfq.parts_details, rfq.shipping_cost);
  const offered = offer ? offerDay(offer.row) : null;
  const validUntil = offered ? validUntilDay(offered) : null;
  const open = rfq.status === 'sent' && partsTotal(rfq.parts_details) > 0 && (validUntil === null || validUntil >= day(rc.now));
  return {
    reason: Number(rfq.nda) === 1 ? 'nda' : open ? null : 'not_open',
    parts,
    validUntil,
    options: offer?.options ?? null,
    mark: await quoteMark(offer ? String(offer.row.id) : null, parts, rfq.shipping_cost),
  };
}

const lastDayOf = (rc: RpcContext, q: Current): string => q.validUntil ?? day(new Date(rc.now.getTime() + OFFER_VALID_DAYS * DAY_MS));

export const quoteShareState: RpcSpec = {
  name: 'quote_share_state',
  args: { p_rfq_id: { kind: 'uuid', required: true } },
  result: 'rows',
  callers: ['signed_in'],
  async run(args, rc) {
    const rfq = await ownRfq(rc, uuidArg(args.p_rfq_id));
    if (!(await flagOn(rc))) return [];
    const quote = await currentQuote(rc, rfq);
    const link = (await runOne(rc.driver, {
      sql: 'SELECT "expires_at" FROM "quote_shares" WHERE "rfq_id" = ? AND "quote_mark" = ? AND "expires_at" > ?',
      params: [rfq.id, quote.mark, nowText(rc.now)],
    })).rows[0];
    const active = quote.reason === null && link !== undefined;
    return [{
      available: quote.reason === null,
      reason: quote.reason,
      last_day: active ? day(new Date(Date.parse(String(link.expires_at)) - 1)) : lastDayOf(rc, quote),
      active,
    }];
  },
};

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const quoteShareCreate: RpcSpec = {
  name: 'quote_share_create',
  args: { p_rfq_id: { kind: 'uuid', required: true }, p_language: { kind: 'text', required: false } },
  result: 'rows',
  callers: ['signed_in'],
  async run(args, rc) {
    const rfq = await ownRfq(rc, uuidArg(args.p_rfq_id));
    if (!(await flagOn(rc))) return [];
    const quote = await currentQuote(rc, rfq);
    if (quote.reason !== null) raise('This quote cannot be shared.');
    const language = typeof args.p_language === 'string' && /^[a-z]{2}$/.test(args.p_language) ? args.p_language : 'en';
    const token = newToken();
    const lastDay = lastDayOf(rc, quote);
    await runOne(rc.driver, {
      sql: 'INSERT INTO "quote_shares" ("rfq_id", "token_sha256", "quote_mark", "language", "created_at", "expires_at") VALUES (?, ?, ?, ?, ?, ?) '
        + 'ON CONFLICT ("rfq_id") DO UPDATE SET "token_sha256" = excluded."token_sha256", "quote_mark" = excluded."quote_mark", '
        + '"language" = excluded."language", "created_at" = excluded."created_at", "expires_at" = excluded."expires_at"',
      params: [rfq.id, await tokenHash(token), quote.mark, language, nowText(rc.now), nowText(endOf(lastDay))],
    });
    return [{ path: `${QUOTE_SHARE_PATH}?lang=${language}#${token}`, last_day: lastDay }];
  },
};

export const quoteShareRevoke: RpcSpec = {
  name: 'quote_share_revoke',
  args: { p_rfq_id: { kind: 'uuid', required: true } },
  result: 'rows',
  callers: ['signed_in'],
  async run(args, rc) {
    const rfq = await ownRfq(rc, uuidArg(args.p_rfq_id));
    const gone = await runOne(rc.driver, { sql: 'DELETE FROM "quote_shares" WHERE "rfq_id" = ?', params: [rfq.id] });
    return [{ revoked: gone.changes > 0 }];
  },
};

export const quoteShareOpen: RpcSpec = {
  name: 'quote_share_open',
  args: { p_token_sha256: { kind: 'text', required: true } },
  result: 'json',
  callers: [],
  async run(args, rc): Promise<SharedAnswer | null> {
    const hash = typeof args.p_token_sha256 === 'string' && /^[0-9a-f]{64}$/.test(args.p_token_sha256) ? args.p_token_sha256 : null;
    if (hash === null || !(await flagOn(rc))) return null;
    const link = (await runOne(rc.driver, { sql: 'SELECT "rfq_id", "quote_mark" FROM "quote_shares" WHERE "token_sha256" = ? AND "expires_at" > ?', params: [hash, nowText(rc.now)] })).rows[0];
    if (!link) return null;
    const rfq = (await runOne(rc.driver, { sql: `${RFQ_SQL} WHERE r."id" = ?`, params: [link.rfq_id] })).rows[0];
    if (!rfq || Number(rfq.nda) === 1) return null;
    if (rfq.status === 'approved') return { state: 'accepted' };
    const quote = await currentQuote(rc, rfq);
    // A validity that is shorter now than when the link was made counts as well.
    if (quote.validUntil !== null && quote.validUntil < day(rc.now)) return null;
    if (quote.reason !== null || quote.mark !== link.quote_mark) return { state: 'closed' };
    const options = quote.options ? (publicOptions(quote.options) as { lines: OfferOptions['lines']; min_order_value: number | null }) : null;
    return sharedQuote(rfq, quote.parts, quote.validUntil, options);
  },
};
