// The price a customer hopes for (optional field of the quote form, flag quote.target_price, roadmap WP 9.4). Pure: the form,
// create_public_rfq, the new-request message and the request page load this file.
//
// Rules
//   - EUR without VAT, for one piece or for the whole request. With several parts only the whole request: "per piece" would
//     not say of which part.
//   - It is a wish. It lives in a table of its own (rfq_target_prices), which staff read and which only create_public_rfq
//     writes: pricing, quote drafts, questions, partners, customers and public pages never read it (a test names the files
//     that may). It must never become a price by itself.
//   - The server takes a number that isTargetPrice() accepts and drops anything else: a request is never lost over it. The
//     form says at the field what is wrong.
//   - Only the visitor fills it: no calculator, chat, mail or phone call sends it.

export const TARGET_PRICE_FLAG = 'quote.target_price' as const;
export const TARGET_PRICE_MAX = 10_000_000;

export type TargetBasis = 'piece' | 'total';
export interface TargetPrice { amount: number; basis: TargetBasis }

/** Above zero, at most four decimals (small parts cost less than a cent). */
export function isTargetAmount(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= TARGET_PRICE_MAX && Math.abs(n * 10_000 - Math.round(n * 10_000)) < 1e-3;
}

/** What a request with this many parts may store, or null. */
export function targetPriceOf(x: unknown, parts: number): TargetPrice | null {
  if (typeof x !== 'object' || x === null) return null;
  const { amount, basis } = x as Record<string, unknown>;
  if (!isTargetAmount(amount) || (basis !== 'piece' && basis !== 'total') || (basis === 'piece' && parts !== 1)) return null;
  return { amount, basis };
}

/** For staff: "EUR 12.50 per piece, without VAT". */
export function targetPriceText(t: TargetPrice): string {
  const amount = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(t.amount);
  return `EUR ${amount} ${t.basis === 'piece' ? 'per piece' : 'for the whole request'}, without VAT`;
}

/** Decimal sign of a language: ',' or '.'. */
function decimalSign(lang: string): string {
  try {
    return new Intl.NumberFormat(lang).formatToParts(1.5).find((p) => p.type === 'decimal')?.value === ',' ? ',' : '.';
  } catch {
    return '.';
  }
}

/** The amount a visitor typed, or null. Both signs work in every language; one sign before exactly three digits ("1.250") is
 *  read as the language of the page writes it. The form shows the amount it understood. */
export function parseAmount(typed: string, lang: string): number | null {
  const s = typed.replace(/[\s\u00a0\u202f'’]|€|EUR/gi, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const decimal = ((): string | null => {
    const [dots, commas] = [s.split('.').length - 1, s.split(',').length - 1];
    if (dots && commas) return s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    if (dots + commas !== 1) return null;
    const sign = dots ? '.' : ',';
    return /^[1-9]\d{0,2}[.,]\d{3}$/.test(s) && sign !== decimalSign(lang) ? null : sign;
  })();
  const at = decimal === null ? s.length : s.lastIndexOf(decimal);
  const [whole, fraction] = [s.slice(0, at), s.slice(at + 1)];
  // Before the decimal sign: digits, or groups of three with the other sign.
  if (!/^(?:\d+|\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*)$/.test(whole) || (decimal !== null && (whole.includes(decimal) || !/^\d{1,4}$/.test(fraction)))) return null;
  const n = Number(`${whole.replace(/[.,]/g, '')}.${fraction || '0'}`);
  return isTargetAmount(n) ? n : null;
}

/** The form's two values as they are sent, or null: nothing typed, not a number, or a basis these parts do not have. */
export function typedTarget(typed: string | undefined, basis: string | undefined, parts: number, lang: string): TargetPrice | null {
  const amount = typed ? parseAmount(typed, lang) : null;
  return amount === null ? null : targetPriceOf({ amount, basis: basis ?? 'total' }, parts);
}
