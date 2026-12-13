// Confirmed company facts for structured data, llms.txt and crawler HTML (docs/rebuild/FACTS.md, rule 8).
// Only confirmed values belong here: legal identity, address, phone, e-mail and the direct-manufacturer
// positioning (owner, 13 Dec 2026). No lead times, certifications, customer names or response times.
export const COMPANY = {
  name: 'Microns Hub',
  legalName: 'MICRONS HUB DV Ε.Ε.',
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
