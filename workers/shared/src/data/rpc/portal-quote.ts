// Customer-portal quote RPCs (rebuild Phase 5, portal clean-up). The portal never writes a request's status or prices
// itself (column guards in policy/guards.ts); these functions do the two things it needs beyond quote_accept.
//
// quote_decline(p_rfq_id)     signed-in customer of the RFQ, or staff
//   - a quoted request (status 'sent') becomes 'rejected'; an already declined request answers again (idempotent);
//     anything else is refused with P0001 and a plain message. Answers [{rfq_id, status}]. Reports quote_lost.
// my_quote_offer(p_rfq_id)    signed-in customer of the RFQ, or staff
//   - the latest quote of the request that was e-mailed (quote_workflows with sent_at), read only:
//     [{quote_version, offer_date, valid_until, sent_at, pdf_emailed}] (a cancelled, e.g. superseded, quote is skipped)
//     or [] when no quote was e-mailed through the
//     quote workflow (a quote sent by hand from the dashboard has no row). valid_until = offer date + 14 days, the
//     validity printed on the offer PDF (workers/ops/src/pdf/quote-pdf.ts VALIDITY_DAYS). The PDF itself is the
//     e-mail attachment; no download URL is given here.

import type { RpcContext, RpcSpec } from './registry';
import { quoteLostEvent } from '../../business/events';
import { DAY_MS, nowText, raise, RpcError, runOne, uuidArg } from './util';

/** Days an offer is valid, as printed on the offer PDF (workers/ops/src/pdf/quote-pdf.ts VALIDITY_DAYS). */
export const OFFER_VALIDITY_DAYS = 14;

const forbidden = (): never => {
  throw new RpcError('42501', 'permission denied', 403);
};

async function ownedRfq(rc: RpcContext, id: string | null) {
  if (!id) raise('rfq id is required');
  const row = (await runOne(rc.driver, {
    sql: 'SELECT "id", "status", "customer_id" FROM "rfqs" WHERE "id" = ?',
    params: [id],
  })).rows[0];
  if (!row) raise('request not found');
  const owns = typeof row.customer_id === 'string' && rc.ctx.customerIds.includes(row.customer_id);
  if (!rc.ctx.staff && !owns) forbidden();
  return row;
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export const quoteDecline: RpcSpec = {
  name: 'quote_decline',
  args: { p_rfq_id: { kind: 'uuid', required: true } },
  result: 'rows',
  callers: ['signed_in'],
  async run(args, rc) {
    const rfq = await ownedRfq(rc, uuidArg(args.p_rfq_id));
    if (rfq.status === 'rejected') return [{ rfq_id: rfq.id, status: 'rejected' }];
    if (rfq.status !== 'sent') raise('This request has no quote to decline.');
    const changed = await runOne(rc.driver, {
      sql: 'UPDATE "rfqs" SET "status" = \'rejected\', "updated_at" = ? WHERE "id" = ? AND "status" = \'sent\'',
      params: [nowText(rc.now), rfq.id],
    });
    if (changed.changes > 0) rc.effect?.({ kind: 'event', event: quoteLostEvent(String(rfq.id), { via: rc.ctx.staff ? 'staff' : 'portal' }) });
    return [{ rfq_id: rfq.id, status: 'rejected' }];
  },
};

export const myQuoteOffer: RpcSpec = {
  name: 'my_quote_offer',
  args: { p_rfq_id: { kind: 'uuid', required: true } },
  result: 'rows',
  callers: ['signed_in'],
  async run(args, rc) {
    const rfq = await ownedRfq(rc, uuidArg(args.p_rfq_id));
    const row = (await runOne(rc.driver, {
      sql: 'SELECT "quote_version", "created_at", "sent_at", "quote_pdf_r2_key" FROM "quote_workflows"'
        + ' WHERE "rfq_id" = ? AND "sent_at" IS NOT NULL AND "status" <> \'cancelled\' ORDER BY "quote_version" DESC, "created_at" DESC LIMIT 1',
      params: [rfq.id],
    })).rows[0];
    if (!row) return [];
    const offered = Date.parse(String(row.created_at));
    if (!Number.isFinite(offered)) return [];
    return [{
      quote_version: Number(row.quote_version),
      offer_date: isoDay(offered),
      valid_until: isoDay(offered + OFFER_VALIDITY_DAYS * DAY_MS),
      sent_at: row.sent_at,
      pdf_emailed: typeof row.quote_pdf_r2_key === 'string' && row.quote_pdf_r2_key !== '',
    }];
  },
};
