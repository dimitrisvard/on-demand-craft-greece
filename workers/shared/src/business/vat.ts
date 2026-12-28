// VAT of a quote and of the order made from it: one rule for the customer portal, the order and the PDFs. Pure.
//
//   country of the request                              rule             on the order
//   Greece                                              greek            24% of (parts + delivery), the standard rate
//   other EU member state with a VAT number of that     reverse_charge   0; the customer accounts for the VAT
//   form (another member state than Greece)
//   anything else (no VAT number, a number that cannot  on_invoice       no amount: VAT is settled on the invoice
//   be one, a country outside the EU, no country)
//
// Rules
//   - Only the form of a number is checked here (vat-number.ts). Whether it is valid is the question for the EU register
//     (order_vat_checks), which staff see on the order before the invoice is written.
//   - The tax rules themselves are for the owner's accountant to confirm (docs/reports/2026-12-28-qa-fixes.md).

import { roundMoney } from './quote-options';
import { readVatNumber } from './vat-number';

const EU_MEMBERS: ReadonlySet<string> = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
]);

/** English names (the stored value of the quote form) and common spellings of the EU member states. */
/* i18n-ignore-start (lookup table of stored values, never shown) */
const EU_NAMES: Readonly<Record<string, string>> = {
  austria: 'AT', belgium: 'BE', bulgaria: 'BG', croatia: 'HR', cyprus: 'CY', 'czech republic': 'CZ', czechia: 'CZ',
  denmark: 'DK', estonia: 'EE', finland: 'FI', france: 'FR', germany: 'DE', greece: 'GR', hellas: 'GR', ellada: 'GR',
  'ελλαδα': 'GR', 'ελλας': 'GR', hungary: 'HU', ireland: 'IE', italy: 'IT', latvia: 'LV', lithuania: 'LT', luxembourg: 'LU',
  malta: 'MT', netherlands: 'NL', 'the netherlands': 'NL', poland: 'PL', portugal: 'PT', romania: 'RO', slovakia: 'SK',
  slovenia: 'SI', spain: 'ES', sweden: 'SE',
};
/* i18n-ignore-end */

/** ISO code of an EU member state from a stored country (code or name), or null. Greece also as EL / GRC. */
export function euCountryCode(country: string | null | undefined): string | null {
  const raw = String(country ?? '').trim();
  if (!raw) return null;
  const folded = raw.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (folded === 'el' || folded === 'grc') return 'GR';
  const upper = raw.toUpperCase();
  if (upper.length === 2 && EU_MEMBERS.has(upper)) return upper;
  return EU_NAMES[folded] ?? null;
}

export const GREEK_VAT_RATE = 0.24;

export type VatTreatment =
  | { kind: 'greek'; rate: number }
  | { kind: 'reverse_charge' }
  | { kind: 'on_invoice' };

export function vatTreatment(country: string | null | undefined, vatId: string | null | undefined): VatTreatment {
  const code = euCountryCode(country);
  if (code === 'GR') return { kind: 'greek', rate: GREEK_VAT_RATE };
  const number = code ? readVatNumber(vatId, code) : null;
  if (number?.kind === 'eu' && number.country !== 'EL') return { kind: 'reverse_charge' };
  return { kind: 'on_invoice' };
}

/** VAT of a net amount; null when it is only known on the invoice. */
export function vatAmountOf(net: number, vat: VatTreatment): number | null {
  return vat.kind === 'greek' ? roundMoney(net * vat.rate) : vat.kind === 'reverse_charge' ? 0 : null;
}
