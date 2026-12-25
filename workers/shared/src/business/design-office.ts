// Design offices (roadmap WP 10.8): what the application form sends, the checks both sides run, and what the portal and
// staff see. Pure; used by the page, microns-site, microns-ops and the dashboard.
//
// Rules
//   - An application is a request to talk, nothing else: no right, no account, no mail. Staff decide.
//   - No commission, discount or price difference exists anywhere in this package (docs/roadmap/PLAN.md, D-17). What the owner
//     agrees with an office stands in terms_note, which only staff see (OfficeItem). Nothing calculates with it.
//   - Every text is untrusted: plain text for people only. No model, mail or message gets any of it.
//   - The names an office types for its clients belong to third parties: a name and a reference, nothing more is asked.

export const DESIGN_OFFICE_FLAG = 'portal.design_office' as const;
/** The application form (microns-site, then microns-ops). */
export const DESIGN_OFFICE_PATH = '/api/design-office';
/** The office's own pages in the customer portal. */
export const DESIGN_OFFICE_URL = '/functions/v1/design-office';
export const DESIGN_OFFICE_PORTAL_PATH = '/customer/clients';
/** Staff only. */
export const DESIGN_OFFICE_REVIEW_URL = '/functions/v1/design-office-review';
/** Turnstile action. */
export const DESIGN_OFFICE_ACTION = 'design_office';
export const DESIGN_OFFICE_BODY_MAX = 8 * 1024;
/** Months an application is kept after a "no", or after it arrived when nobody decided, and the projects of an office after
 *  its status ended. Also in the privacy draft. */
export const DESIGN_OFFICE_KEEP_MONTHS = 12;
export const OFFICE_PROJECTS_MAX = 200;

/** The countries of the quote form, by code. */
export const OFFICE_COUNTRIES = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO'] as const;
export const OFFICE_LIMITS = { company: 120, contact: 100, email: 254, website: 200, message: 1500, client_name: 120, reference: 60, terms_note: 2000 } as const;

export interface OfficeApplication {
  language: string;
  company: string;
  /** Two-letter code. */
  country: string;
  contact: string;
  email: string;
  website: string | null;
  message: string | null;
}
export type OfficeField = Exclude<keyof OfficeApplication, 'language'>;
/** In the order of the page; the first wrong one gets the focus. */
export const OFFICE_FIELDS: readonly OfficeField[] = ['company', 'country', 'contact', 'email', 'website', 'message'];
/** The field no person sees. Filled: the answer is the normal one and nothing is stored. */
export const OFFICE_TRAP = 'second_contact';

const EMAIL_RE = /^[a-z0-9._%+'-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/;
const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]{2,59})$/;

/** Without control, direction and invisible characters. */
const visible = (v: string, lines: boolean): string =>
  v.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\p{C}\u2028\u2029]/gu, (c) => (c === '\n' ? (lines ? c : ' ') : c === '\t' ? ' ' : '')).trim();

/** One line of text for a name, or null; without the characters a spreadsheet reads as the start of a formula. */
export function cleanOfficeName(v: unknown, max: number): string | null {
  if (typeof v !== 'string' || v.length > max * 4) return null;
  const text = visible(v, false).replace(/^[\s=+\-@|]+/, '').replace(/\s+/g, ' ');
  return text !== '' && text.length <= max && /[\p{L}\p{N}]/u.test(text) ? text : null;
}

export function cleanOfficeEmail(v: unknown): string | null {
  const email = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return email.length <= OFFICE_LIMITS.email && EMAIL_RE.test(email) ? email : null;
}

/** 'www.example.com/a?b' to 'https://www.example.com/a'; null for anything that is no web address. */
export function cleanOfficeWebsite(v: unknown): string | null {
  const text = typeof v === 'string' ? v.trim() : '';
  if (text === '' || text.length > OFFICE_LIMITS.website) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    if (url.username || url.password || !HOST_RE.test(url.hostname)) return null;
    return `${url.protocol}//${url.host}${url.pathname === '/' ? '' : url.pathname}`;
  } catch {
    return null;
  }
}

/** Longer text with line breaks: '' and nothing are null, too long is undefined. */
export function cleanOfficeText(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null || v === '') return null;
  return typeof v === 'string' && v.length <= max ? visible(v, true) || null : undefined;
}

export type OfficeCheck = { ok: true; value: OfficeApplication } | { ok: false; fields: OfficeField[] };

/** Checks what a visitor typed; the page and both Workers use the same rules. `languages`: those of the website. */
export function checkApplication(x: unknown, languages: readonly string[]): OfficeCheck {
  const b = typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
  const wrong = new Set<OfficeField>();
  const need = <T>(field: OfficeField, v: T | null): T => {
    if (v === null) wrong.add(field);
    return v as T;
  };
  const message = cleanOfficeText(b.message, OFFICE_LIMITS.message);
  if (message === undefined) wrong.add('message');
  const website = typeof b.website === 'string' ? b.website.trim() : b.website;
  const value: OfficeApplication = {
    language: typeof b.language === 'string' && languages.includes(b.language) ? b.language : 'en',
    company: need('company', cleanOfficeName(b.company, OFFICE_LIMITS.company)),
    country: need('country', (OFFICE_COUNTRIES as readonly unknown[]).includes(b.country) ? (b.country as string) : null),
    contact: need('contact', cleanOfficeName(b.contact, OFFICE_LIMITS.contact)),
    email: need('email', cleanOfficeEmail(b.email)),
    website: website === undefined || website === null || website === '' ? null : need('website', cleanOfficeWebsite(website)),
    message: message ?? null,
  };
  return wrong.size > 0 ? { ok: false, fields: OFFICE_FIELDS.filter((f) => wrong.has(f)) } : { ok: true, value };
}

// ----- limits -----

const whole = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : fallback);
/** From the value of the flag; a missing or broken entry is the default. */
export const officeLimits = (value: Readonly<Record<string, unknown>>): { per_visitor: number; per_day: number } =>
  ({ per_visitor: whole(value.max_per_visitor_per_day, 3), per_day: whole(value.max_per_day, 50) });

// ----- the office's own pages -----

export interface ProjectInput { client_name: string; reference: string | null }
export function projectInput(x: unknown): ProjectInput | null {
  const b = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
  const client_name = cleanOfficeName(b.client_name, OFFICE_LIMITS.client_name);
  const none = b.reference === undefined || b.reference === null || (typeof b.reference === 'string' && b.reference.trim() === '');
  const reference = none ? null : cleanOfficeName(b.reference, OFFICE_LIMITS.reference);
  return client_name === null || (!none && reference === null) ? null : { client_name, reference };
}

export interface OfficeRequest {
  id: string;
  number: string | null;
  title: string | null;
  created_at: string | null;
  /** The quote is open: it can be passed on as a PDF. */
  quote: boolean;
}
export interface OfficeProject extends ProjectInput { id: string; created_at: string; requests: OfficeRequest[] }
/** `office` null: this account is no approved office. Nothing else is said then, whatever the reason. */
export type OfficeState = { v: 1; office: null } | { v: 1; office: { company: string }; projects: OfficeProject[]; ungrouped: OfficeRequest[] };

// ----- the review screen, staff only -----

export type OfficeStatus = 'applied' | 'approved' | 'declined' | 'ended';
/** The next states staff may choose. */
export const OFFICE_STEPS: Readonly<Record<OfficeStatus, readonly OfficeStatus[]>> = {
  applied: ['approved', 'declined'], declined: ['approved'], approved: ['ended'], ended: ['approved'],
};
export interface OfficeItem extends OfficeApplication {
  id: string;
  status: OfficeStatus;
  /** What was agreed, in the owner's words. Staff only. */
  terms_note: string | null;
  /** The office has signed in with this address; the approval works from then on. */
  connected: boolean;
  projects: number;
  created_at: string;
  decided_at: string | null;
}
export interface OfficeList { v: 1; enabled: boolean; items: OfficeItem[]; more: boolean }
