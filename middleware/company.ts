// Confirmed company facts (docs/rebuild/FACTS.md, rule 8) and the one place where they are written: structured data,
// llms.txt, crawler HTML, the site footer, the page labels and every PDF (workers/ops/src/pdf/layout.ts) read them here.
// Only confirmed values belong here: legal identity, address, phone, e-mail and the direct-manufacturer
// positioning (owner, 13 Dec 2026). No lead times, certifications, customer names or response times.
//
// The bank account is not here: every visitor's browser loads this file, and the account is printed on quotes only. It stands
// in workers/ops/src/pdf/layout.ts.
//
// Copies that cannot import this file: the legal notice (table impressum_settings and src/locales, edited by the owner in
// the dashboard), public/llms.txt, workers/shared/src/mail/customer-messages.js, api/*.js and
// scripts/generate_offer_pdf.py. workers/ops/test/pdf/company-data.test.ts compares them.
export const COMPANY = {
  name: 'Microns Hub',
  /** As registered: the last two letters are Greek. */
  legalName: 'MICRONS HUB DV Ε.Ε.',
  /** The same name in Latin letters only, for PDFs: it can be typed, searched and copied into a bank transfer. */
  legalNameLatin: 'MICRONS HUB DV E.E.',
  vatId: 'EL803129638',
  gemi: '190254227000',
  streetAddress: 'Industrial Area, Street B 4',
  postalCode: '71601',
  locality: 'Heraklion',
  region: 'Crete',
  country: 'GR',
  countryName: 'Greece',
  telephone: '+30 697 007 7401',
  telephoneE164: '+306970077401',
  email: 'info@micronshub.eu',
} as const;

/** One-line legal identity for crawler HTML footers (no middle-dot joined strings). */
export function legalLine(): string {
  return `${COMPANY.legalName}, VAT ${COMPANY.vatId}, GEMI ${COMPANY.gemi}, ${COMPANY.streetAddress}, ${COMPANY.postalCode} ${COMPANY.locality}, ${COMPANY.region}, ${COMPANY.countryName}`;
}
