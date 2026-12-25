// Payment by invoice against a purchase order at acceptance (roadmap WP 8.2), and what is deleted after its time.
//
//   checkTerms(rc, rfq, p_terms)       the terms quote_accept stores with the order, or a refusal with a plain message; null
//                                      when the customer chose nothing (he then pays as usual)
//   termsStatement(terms, ...)         the row of order_po_terms, for the batch that writes the order
//   sameTermsOrRaise(rc, order, terms) an order that exists already: the same purchase order again, or a refusal
//   purchase_cleanup(p_now, p_files)   no outside caller (the 10-minute dispatcher): deletes answers of the VAT register
//                                      after 30 days and names files no order uses after 7 days; the caller deletes those
//                                      objects and hands their names back, then their rows go
//
// Rules
//   - Everything is read here, when the quote is accepted: the flag portal.po_terms, the owner's payment term, the switch of
//     the customer (customer_po_terms), and that he has an order which is not cancelled: a first order is paid as usual.
//     What the browser says counts for nothing but the number and the file.
//   - The file must have been uploaded for this very request, and a day before its deletion at the latest.
//   - The portal matches the texts (src/components/customer-portal/portalQuote.ts portalErrorText).

import { paymentDays, poNumberOf } from '../../business/purchase-terms';
import { DEFAULT_TENANT_ID } from '../constants';
import type { SqlStatement, SqlValue } from '../types';
import type { RpcContext, RpcSpec } from './registry';
import { DAY_MS, isObject, nowText, raise, RpcError, runBatch, runOne, timestampArg, uuidArg } from './util';

export const TERMS_NOT_ALLOWED = 'Payment by purchase order is not available for this account.';
export const TERMS_NUMBER = 'Please enter a valid purchase order number.';
export const TERMS_FILE = 'The purchase order file is no longer there. Please upload it again.';
export const TERMS_CHANGED = 'The payment term has changed. Please check it again.';
export const TERMS_OTHER = 'This quote is already accepted with other payment terms.';

export const PO_FILE_DAYS = 7;
export const VAT_ANSWER_DAYS = 30;
const FILES_PER_CALL = 100;

export interface AcceptedTerms { po_number: string; payment_days: number; file_id: string | null }

const json = (v: unknown): Record<string, unknown> => {
  try {
    const x: unknown = typeof v === 'string' ? JSON.parse(v) : v;
    return isObject(x) ? x : {};
  } catch {
    return {};
  }
};

/** The term a customer is offered now, or null: the flag is off, no term is entered, staff have not allowed him, or
 *  this would be his first order. */
export async function offeredDays(rc: Pick<RpcContext, 'driver'>, customerId: unknown): Promise<number | null> {
  if (typeof customerId !== 'string') return null;
  const row = (await runOne(rc.driver, {
    sql: 'SELECT f."value" FROM "feature_flags" f WHERE f."key" = \'portal.po_terms\' AND f."tenant_id" = ? AND f."enabled" = 1 '
      + 'AND EXISTS (SELECT 1 FROM "customer_po_terms" c WHERE c."customer_id" = ? AND c."allowed" = 1) '
      + 'AND EXISTS (SELECT 1 FROM "orders" o WHERE o."customer_id" = ? AND coalesce(o."status", \'\') <> \'cancelled\')',
    params: [DEFAULT_TENANT_ID, customerId, customerId],
  })).rows[0];
  return row ? paymentDays(json(row.value)) : null;
}

export async function checkTerms(rc: RpcContext, rfq: { id: SqlValue; customer_id: SqlValue }, given: unknown): Promise<AcceptedTerms | null> {
  if (given === undefined || given === null) return null;
  const days = await offeredDays(rc, rfq.customer_id);
  if (days === null || !isObject(given)) raise(TERMS_NOT_ALLOWED);
  const number = poNumberOf(given.po_number);
  if (!number) raise(TERMS_NUMBER);
  if (given.payment_days !== days) raise(TERMS_CHANGED);
  if (given.file_id === undefined || given.file_id === null) return { po_number: number, payment_days: days, file_id: null };
  if (typeof given.file_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(given.file_id)) raise(TERMS_FILE);
  const fileId = uuidArg(given.file_id);
  const file = (await runOne(rc.driver, {
    sql: 'SELECT "id" FROM "po_files" WHERE "id" = ? AND "rfq_id" = ? AND "created_at" > ?',
    params: [fileId, rfq.id, nowText(new Date(rc.now.getTime() - (PO_FILE_DAYS - 1) * DAY_MS))],
  })).rows[0];
  if (!file) raise(TERMS_FILE);
  return { po_number: number, payment_days: days, file_id: fileId };
}

export function termsStatement(t: AcceptedTerms, orderId: string, rfqId: string, by: string | null, now: string): SqlStatement {
  return {
    sql: 'INSERT INTO "order_po_terms" ("order_id", "rfq_id", "po_number", "payment_days", "file_id", "accepted_by", "accepted_at") '
      + 'SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM "orders" o WHERE o."id" = ?)',
    params: [orderId, rfqId, t.po_number, t.payment_days, t.file_id, by, now, orderId],
  };
}

/** A repeated acceptance names the same purchase order, or none. */
export async function sameTermsOrRaise(rc: RpcContext, orderId: SqlValue, given: unknown): Promise<void> {
  if (given === undefined || given === null) return;
  const row = (await runOne(rc.driver, { sql: 'SELECT "po_number" FROM "order_po_terms" WHERE "order_id" = ?', params: [orderId] })).rows[0];
  if (!row || row.po_number !== poNumberOf(isObject(given) ? given.po_number : null)) raise(TERMS_OTHER);
}

export const purchaseCleanup: RpcSpec = {
  name: 'purchase_cleanup',
  args: { p_now: { kind: 'timestamptz', required: false }, p_files: { kind: 'json', required: false } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const now = args.p_now === undefined ? nowText(rc.now) : timestampArg(args.p_now);
    const gone = args.p_files === undefined || args.p_files === null ? [] : args.p_files;
    if (now === null || !Array.isArray(gone) || !gone.every((f) => typeof f === 'string')) throw new RpcError('22023', 'purchase_cleanup: invalid argument');
    const before = (days: number): string => nowText(new Date(Date.parse(now) - days * DAY_MS));
    const unused = 'NOT EXISTS (SELECT 1 FROM "order_po_terms" t WHERE t."file_id" = "po_files"."id")';
    const [files, answers, open] = await runBatch(rc.driver, [
      { sql: `DELETE FROM "po_files" WHERE "object_name" IN (SELECT "value" FROM json_each(?)) AND ${unused}`, params: [JSON.stringify(gone)] },
      { sql: 'DELETE FROM "vat_checks" WHERE "checked_at" <= ?', params: [before(VAT_ANSWER_DAYS)] },
      { sql: `SELECT "object_name" FROM "po_files" WHERE "created_at" <= ? AND ${unused} ORDER BY "created_at" LIMIT ${FILES_PER_CALL}`, params: [before(PO_FILE_DAYS)] },
    ]);
    return { files: open.rows.map((r) => r.object_name), files_deleted: files.changes, answers_deleted: answers.changes };
  },
};
