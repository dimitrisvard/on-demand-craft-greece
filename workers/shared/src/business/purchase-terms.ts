// Payment by invoice against a customer's purchase order (roadmap WP 8.2, flag portal.po_terms). Pure; used by the
// server, which decides, and by the portal, which only shows.
//
// Rules
//   - Who may: a customer staff allowed (table customer_po_terms) who has an order that is not cancelled; a first order is
//     paid as usual. Nothing in the database says that an order was paid.
//   - po_number is the customer's own number and goes on the order, the order mail and the order PDF. It is the customer's
//     free text, so it is short, one line, and only of letters, digits, spaces and . / _ # -; it never holds a web address.
//     Every page still escapes it.
//   - payment_days is the term the customer saw. The server refuses another one than the current one, so nobody accepts a
//     term he did not read; the order keeps the one it was accepted with.

import type { VatState } from './vat-number';
import { hasWebAddress } from './web-address';

export const PO_NUMBER_MAX = 40;
export const PAYMENT_DAYS_MAX = 180;
/** A purchase order as a file: PDF or picture. */
export const PO_FILE_MAX_BYTES = 10 * 1024 * 1024;
/** Files a customer can leave for one request. */
export const PO_FILES_PER_REQUEST = 5;

const PO_NUMBER_RE = /^[\p{L}\p{N}#](?:[\p{L}\p{N} ./_#-]*[\p{L}\p{N}])?$/u;

/** The number as it is stored, or null when it is none. */
export function poNumberOf(v: unknown): string | null {
  const s = typeof v === 'string' ? v.normalize('NFKC').replace(/\s+/g, ' ').trim() : '';
  return s.length <= PO_NUMBER_MAX && PO_NUMBER_RE.test(s) && /[\p{L}\p{N}]/u.test(s) && !hasWebAddress(s) ? s : null;
}

/** The name staff see: the customer's, without a path, control or direction characters; the ending follows the content. */
export function poFileName(v: unknown, extension: string): string {
  const base = (typeof v === 'string' ? v : '').normalize('NFC').split(/[\\/]/).pop()?.replace(/[\p{C}<>"'`&]/gu, '').replace(/\.[A-Za-z0-9]{1,5}$/, '').trim().slice(0, 80) ?? '';
  return `${base || 'purchase-order'}.${extension}`;
}

/** The term of the flag, or null when the owner has not entered one. */
export function paymentDays(value: Readonly<Record<string, unknown>> | null | undefined): number | null {
  const v = value?.payment_days;
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= PAYMENT_DAYS_MAX ? v : null;
}

/** What quote_accept takes as p_terms. */
export interface PurchaseTerms { po_number: string; payment_days: number; file_id?: string }

/** The answer of GET /functions/v1/purchase-terms?rfq=<id> to the customer of the request. */
export interface PurchaseOffer {
  /** null: this customer pays as usual. */
  po: { payment_days: number } | null;
}

export interface StaffPurchase {
  vat_check: boolean;
  po_terms: boolean;
  /** The order these belong to; null while there is none. */
  order_id: string | null;
  vat: {
    state: VatState;
    given: string | null;
    number: string | null;
    country: string | null;
    checked_at: string | null;
    consultation_number: string | null;
    /** Questions to the register so far, for vatFlagged(). */
    attempts: number;
    reviewed_at: string | null;
    /** What the register returned, while it is kept. */
    register: { name: string | null; address: string | null } | null;
  } | null;
  terms: { po_number: string; payment_days: number; accepted_at: string; file: { id: string; name: string } | null } | null;
  /** orders: those not cancelled. Without one the customer cannot be allowed. */
  customer: { id: string; allowed: boolean; changed_at: string | null; orders: number } | null;
  /** After "Check again": the register did not answer. */
  no_answer?: boolean;
}
