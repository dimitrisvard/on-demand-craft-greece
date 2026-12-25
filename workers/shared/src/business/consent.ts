// Consents (table consents, roadmap WP 1.1): who agreed to what, with which text. Pure; the writer and the reader are
// recordConsent() and hasConsent() in workers/ops/src/business/records.ts.
//
// Rules
//   - Append-only: a withdrawal is a new row with granted = false; the newest row of an address and purpose counts.
//     The data engine refuses every update and delete (hooks.ts), for the service principal too.
//   - text_version names the exact text the person saw, e.g. 'quote_marketing_v1.de'. Never reuse a version for a
//     changed text.
//   - purpose has no CHECK in the database; a new purpose = one entry in CONSENT_PURPOSES.

export const CONSENT_PURPOSES = ['marketing_email', 'whatsapp', 'call_recording', 'nda', 'case_study'] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export interface ConsentInput {
  email: string;
  purpose: ConsentPurpose;
  granted: boolean;
  /** Where it was given: a short code such as quote_form, chat, phone, portal. */
  source: string;
  text_version: string;
  /** Two-letter country of the visitor's address (request.cf.country), never the address itself. */
  ip_country?: string | null;
}

export interface ConsentRow {
  email: string;
  purpose: ConsentPurpose;
  granted: boolean;
  source: string;
  text_version: string;
  ip_country: string | null;
}

/**
 * The news box of the quote form (roadmap WP 2.1): the version of its text in src/locales, key
 * mh_q_marketing. A changed text needs a new version (a test compares the texts with this one).
 */
export const QUOTE_MARKETING_VERSION = 'quote_marketing_v1';

const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

/** The address as consents store and look it up, or null when it is none. */
export function consentEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  // ASCII letters only are lowered, as SQLite's lower() in the table's CHECK does.
  const email = v.trim().replace(/[A-Z]/g, (c) => c.toLowerCase());
  return email.length <= 254 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) ? email : null;
}

/** The row to store, or null when a value is missing or malformed (a consent is never guessed or repaired). */
export function consentRow(c: ConsentInput): ConsentRow | null {
  const email = consentEmail(c.email);
  if (!email || !CONSENT_PURPOSES.includes(c.purpose) || typeof c.granted !== 'boolean') return null;
  if (!CODE_RE.test(String(c.source)) || !CODE_RE.test(String(c.text_version))) return null;
  const country = typeof c.ip_country === 'string' && /^[A-Za-z]{2}$/.test(c.ip_country) ? c.ip_country.toUpperCase() : null;
  return { email, purpose: c.purpose, granted: c.granted, source: c.source, text_version: c.text_version, ip_country: country };
}
