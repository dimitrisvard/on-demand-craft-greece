// The supplier enquiry form (roadmap WP 9.5, decision D-2 of docs/roadmap/PLAN.md): what the website sends, the checks
// both sides run, and what staff see. Pure; used by the page, microns-site, microns-ops and the review screen.
//
// Rules
//   - An enquiry is no partner. Its company is a row of production_partners with status 'applicant', never active; every
//     reader of partners asks for status 'partner' (list in docs/roadmap/PROGRESS.md, "Map").
//   - Every text is untrusted: plain text for people only. No model, mail, message or export gets any of it.
//   - `certificates` is what the company says about itself: "claimed, not checked", never shown on the website.
//   - Names never start with a character a spreadsheet reads as a formula (cleanName), because a company that becomes a
//     partner keeps its name in lists that may be exported.

import type { SameCompany } from './supplier-same';

export const SUPPLIER_FLAG = 'site.supplier_form' as const;
export const SUPPLIER_PATH = '/api/supplier-enquiry';
/** Turnstile action. */
export const SUPPLIER_ACTION = 'supplier_enquiry';
/** The whole body. */
export const SUPPLIER_BODY_MAX = 16 * 1024;
/** Months an enquiry is kept after the decision, or after it arrived when nobody decided. Also in the privacy draft. */
export const SUPPLIER_KEEP_MONTHS = 12;

/** The processes and material families of the quote form (src/components/quote-form/quoteOptions.ts, checked by a test). */
export const SUPPLIER_PROCESSES = ['cnc-milling', 'turning', 'sheet-metal', 'laser-cutting', '3d-printing', 'injection-molding'] as const;
export const SUPPLIER_MATERIALS = ['aluminum', 'stainless-steel', 'steel', 'copper', 'brass', 'titanium', 'plastic', 'pom', '3dp-plastic', '3dp-metal'] as const;
/** The countries of the quote form, by code; stored under the English name, as staff write it. */
export const SUPPLIER_COUNTRIES: Readonly<Record<string, string>> = {
  AT: 'Austria', BE: 'Belgium', BG: 'Bulgaria', HR: 'Croatia', CY: 'Cyprus', CZ: 'Czech Republic', DK: 'Denmark', EE: 'Estonia', FI: 'Finland', FR: 'France',
  DE: 'Germany', GR: 'Greece', HU: 'Hungary', IE: 'Ireland', IT: 'Italy', LV: 'Latvia', LT: 'Lithuania', LU: 'Luxembourg', MT: 'Malta', NL: 'Netherlands',
  PL: 'Poland', PT: 'Portugal', RO: 'Romania', SK: 'Slovakia', SI: 'Slovenia', ES: 'Spain', SE: 'Sweden', IS: 'Iceland', LI: 'Liechtenstein', NO: 'Norway',
};

export const SUPPLIER_LIMITS = { company: 120, contact: 100, email: 254, phone: 40, website: 200, machine_sizes: 600, capacity: 600, certificates: 400, message: 2000 } as const;

export interface SupplierEnquiry {
  language: string;
  company: string;
  /** Two-letter code. */
  country: string;
  contact: string;
  email: string;
  phone: string | null;
  website: string | null;
  processes: string[];
  materials: string[];
  machine_sizes: string | null;
  capacity: string | null;
  certificates: string | null;
  message: string | null;
}
export type SupplierField = Exclude<keyof SupplierEnquiry, 'language'>;
/** In the order of the page; the first wrong one gets the focus. */
export const SUPPLIER_FIELDS: readonly SupplierField[] = ['company', 'country', 'contact', 'email', 'phone', 'website', 'processes', 'materials', 'machine_sizes', 'capacity', 'certificates', 'message'];
/** The field no person sees. Filled: the answer is the normal one and nothing is stored. */
export const SUPPLIER_TRAP = 'extra_contact';

const EMAIL_RE = /^[a-z0-9._%+'-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/;
const PHONE_RE = /^\+?[\d\s()./-]{5,40}$/;
const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]{2,59})$/;

/** Without control, direction and invisible characters. */
const visible = (v: string, lines: boolean): string =>
  v.normalize('NFC').replace(/\r\n?/g, '\n').replace(lines ? /[^\P{C}\n\t]/gu : /[\p{C}\u2028\u2029]/gu, (c) => (c === '\n' || c === '\t' ? ' ' : '')).trim();

/** One line of text for a name, or null; without the characters a formula starts with. */
export function cleanName(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const text = visible(v, false).replace(/^[\s=+\-@|]+/, '').replace(/\s+/g, ' ');
  return text !== '' && text.length <= max && /[\p{L}\p{N}]/u.test(text) ? text : null;
}

export function cleanEmail(v: unknown): string | null {
  const email = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return email.length <= SUPPLIER_LIMITS.email && EMAIL_RE.test(email) ? email : null;
}

/** 'www.example.com/a?b' to 'https://www.example.com/a'; null for anything that is no web address. */
export function cleanWebsite(v: unknown): string | null {
  const text = typeof v === 'string' ? v.trim() : '';
  if (text === '' || text.length > SUPPLIER_LIMITS.website) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/]+:\d+(?:\/|$)/.test(text) ? text : `https://${text}`);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || !HOST_RE.test(url.hostname)) return null;
    return `${url.protocol}//${url.host}${url.pathname === '/' ? '' : url.pathname}`;
  } catch {
    return null;
  }
}

export type EnquiryCheck = { ok: true; value: SupplierEnquiry } | { ok: false; fields: SupplierField[] };

/** Checks what a visitor typed; the page and both Workers use the same rules. `languages`: those of the website. */
export function checkEnquiry(x: unknown, languages: readonly string[]): EnquiryCheck {
  const b = typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
  const wrong = new Set<SupplierField>();
  const need = <T>(field: SupplierField, v: T | null): T => {
    if (v === null) wrong.add(field);
    return v as T;
  };
  const given = (v: unknown): boolean => v !== undefined && v !== null && v !== '';
  const optional = <T>(field: SupplierField, clean: (v: unknown) => T | null): T | null => {
    const v = typeof b[field] === 'string' ? (b[field] as string).trim() : b[field];
    return given(v) ? need(field, clean(v)) : null;
  };
  const text = (field: 'machine_sizes' | 'capacity' | 'certificates' | 'message') =>
    optional(field, (v) => (typeof v === 'string' && v.length <= SUPPLIER_LIMITS[field] ? visible(v, true) : null)) || null;
  const list = (field: 'processes' | 'materials', all: readonly string[], min: number): string[] => {
    const v = given(b[field]) ? b[field] : [];
    if (!Array.isArray(v) || v.length > all.length || v.some((i) => !all.includes(i as string)) || v.length < min) wrong.add(field);
    return all.filter((i) => Array.isArray(v) && v.includes(i));
  };
  const value: SupplierEnquiry = {
    language: typeof b.language === 'string' && languages.includes(b.language) ? b.language : 'en',
    company: need('company', cleanName(b.company, SUPPLIER_LIMITS.company)),
    country: need('country', typeof b.country === 'string' && Object.prototype.hasOwnProperty.call(SUPPLIER_COUNTRIES, b.country) ? b.country : null),
    contact: need('contact', cleanName(b.contact, SUPPLIER_LIMITS.contact)),
    email: need('email', cleanEmail(b.email)),
    phone: optional('phone', (v) => (typeof v === 'string' && PHONE_RE.test(v) ? v : null)),
    website: optional('website', cleanWebsite),
    processes: list('processes', SUPPLIER_PROCESSES, 1),
    materials: list('materials', SUPPLIER_MATERIALS, 0),
    machine_sizes: text('machine_sizes'),
    capacity: text('capacity'),
    certificates: text('certificates'),
    message: text('message'),
  };
  return wrong.size > 0 ? { ok: false, fields: SUPPLIER_FIELDS.filter((f) => wrong.has(f)) } : { ok: true, value };
}

// ----- limits -----

export interface SupplierLimits { per_visitor: number; per_day: number }
const DEFAULTS: SupplierLimits = { per_visitor: 3, per_day: 50 };
const limit = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : fallback);
/** From the value of the flag; a missing or broken entry is the default. */
export const supplierLimits = (value: Readonly<Record<string, unknown>>): SupplierLimits => ({
  per_visitor: limit(value.max_per_visitor_per_day, DEFAULTS.per_visitor), per_day: limit(value.max_per_day, DEFAULTS.per_day),
});

// ----- the review screen (/functions/v1/supplier-enquiries, staff only) -----

export type SupplierState = 'new' | 'accepted' | 'rejected' | 'partner';
export interface SupplierItem {
  id: string;
  state: SupplierState;
  company: string;
  contact: string;
  email: string;
  phone: string | null;
  /** English name. */
  country: string | null;
  language: string;
  website: string | null;
  processes: string[];
  materials: string[];
  machine_sizes: string | null;
  capacity: string | null;
  /** Claimed, not checked. */
  certificates_claimed: string | null;
  message: string | null;
  created_at: string;
  decided_at: string | null;
  /** Partners and other enquiries with the same company domain, partners first; at most SAME_SHOWN, `same_count` counts all. */
  same: SameCompany[];
  same_count: number;
}
export const SAME_SHOWN = 5;
export interface SupplierList { v: 1; enabled: boolean; items: SupplierItem[]; more: boolean }

/** What staff confirm when an enquiry becomes a partner: the fields of "Add partner" without the password. */
export interface NewPartner {
  company_name: string;
  contact_name: string;
  email: string;
  phone: string | null;
  country: string | null;
  specializations: string[];
  active: boolean;
}
export function newPartner(x: unknown): NewPartner | null {
  const b = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
  const company_name = cleanName(b.company_name, SUPPLIER_LIMITS.company);
  const contact_name = cleanName(b.contact_name, SUPPLIER_LIMITS.contact);
  const email = cleanEmail(b.email);
  const phone = typeof b.phone === 'string' && b.phone.trim() !== '' ? b.phone.trim() : null;
  const country = typeof b.country === 'string' && b.country.trim() !== '' ? cleanName(b.country, 60) : null;
  const words = Array.isArray(b.specializations) ? b.specializations.map((s) => cleanName(s, 60)).filter((s): s is string => s !== null).slice(0, 20) : [];
  if (!company_name || !contact_name || !email || (phone !== null && !PHONE_RE.test(phone))) return null;
  return { company_name, contact_name, email, phone, country, specializations: words, active: b.active !== false };
}
