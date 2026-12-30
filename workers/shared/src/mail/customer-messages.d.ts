// Types of customer-messages.js (the catalogue is plain JavaScript so that api/emails.js can import it too).

export type CustomerLanguage = 'cs' | 'da' | 'de' | 'en' | 'es' | 'fi' | 'fr' | 'hu' | 'it' | 'nb' | 'nl' | 'pl' | 'pt' | 'sv';

export interface CustomerCatalogue {
  common: { hello: string; hello_anon: string; regards: string };
  rfq_received: {
    subject: string; thanks: string; sent_heading: string; quantity: string; files: string; files_line: string; files_missing: string;
    next_heading: string; step1: string; step2: string; step3: string; add: string;
    portal: string; portal_button: string;
  };
  rfq_received_email: { subject: string; thanks: string; files_count: string; add: string };
  missing_info: {
    subject: string; intro: string; files: string; drawing: string; material: string; thickness: string; quantity: string;
    country: string; outro: string;
  };
  contact_reply: {
    subject: string; heading: string; body: string; your_message: string; next_heading: string;
    next1: string; next2: string; next3: string;
  };
  quote_sent: {
    subject: string; intro: string; accept: string; portal: string; portal_button: string; questions: string; details: string; ref: string;
    company: string; contact: string; date: string;
  };
  password_reset: { subject: string; intro: string; action: string; button: string; outro: string };
  portal_link: { subject: string; intro: string; action: string; button: string; outro: string };
  access_page: {
    title: string; open: string; open_button: string; first_link: string; missing: string; used: string; signed_in: string; expired: string; email: string; send: string; sent: string; busy: string; script: string;
  };
  verify_page: { title: string; recovery_open: string; link_open: string; used: string; recovery_expired: string; link_expired: string; again: string; sign_in: string };
  drawing_check: { subject: string; intro: string; first_check: string; next: string; not_you: string };
  nda_accepted: { subject: string; intro: string; attached: string; next: string; not_you: string };
  nda_pdf: { version: string; party1: string; party2: string; unverified: string; accepted: string; how: string; reference: string };
  account_link: { subject: string; intro: string; action: string; next: string; button: string; outro: string };
  quote_options: { choose: string };
  quote_share: {
    title: string; intro: string; valid_until: string; quantity: string; unit_price: string; amount: string; choices: string; choices_note: string;
    part: string; total: string; loading: string; accepted: string; closed: string; invalid: string; retry: string;
  };
  quote_reason: {
    price: string; delivery_time: string; went_elsewhere: string; project_stopped: string; title: string; answer: string;
    button: string; thanks_title: string; thanks: string; already: string; invalid_title: string; invalid: string; retry: string;
  };
  order: { number: string; parts: string; account: string; questions: string };
  order_confirmed: { subject: string; intro: string; purchase_order: string; purchase_terms: string };
  order_in_production: { subject: string; intro: string; photo: string };
  order_shipped: { subject: string; intro: string; carrier: string; tracking: string };
  order_delivered: { subject: string; intro: string; problem: string };
  order_review: { subject: string; intro: string; rate: string; public: string; once: string };
  order_review_page: { title: string; lead: string; stars: string; button: string; choose: string; thanks: string; public: string; low: string; comment: string; comment_button: string; comment_thanks: string; invalid: string };
  order_reorder: { subject: string; intro: string; action: string; changes: string };
  case_study_mail: { subject: string; intro: string; ask: string; choose: string; action: string; free: string };
  case_study_page: { title: string; lead: string; choose: string; always: string; name: string; logo: string; photos: string; quantity: string; lead_time: string; files: string; yes: string; no: string; agreed_title: string; agreed: string; received: string; add_photos: string; withdraw_info: string; withdraw: string; declined_title: string; declined: string; withdrawn_title: string; withdrawn: string; bad_photo: string; rights_missing: string; too_many: string; invalid_title: string; invalid: string; retry: string };
  outreach: { hello: string; subject: string; who: string; source: string; follow_up: string; /** Reason of the radar (WP 10.2). */ won_contract: string; /** Reasons of the radar (WP 10.3). */ eu_project: string; exhibits: string };
}

export type CustomerGroup = keyof CustomerCatalogue;
export type CustomerKey<G extends CustomerGroup> = keyof CustomerCatalogue[G] & string;
export type TemplateVars = Record<string, string | number | null | undefined>;

export const CUSTOMER_LANGUAGES: readonly CustomerLanguage[];
export const DEFAULT_CUSTOMER_LANGUAGE: 'en';
export const CONTACT_PHONE: string;
export const CUSTOMER_MESSAGES: Readonly<Record<CustomerLanguage, CustomerCatalogue>>;

export function isCustomerLanguage(value: unknown): value is CustomerLanguage;
export function languageOf(value: unknown): CustomerLanguage | null;
export function customerLanguage(value: unknown): CustomerLanguage;
export function fillTemplate(template: string, vars?: TemplateVars, escape?: (s: string) => string): string;
export function customerTemplate<G extends CustomerGroup>(lang: unknown, group: G, key: CustomerKey<G>): string;
export function customerText<G extends CustomerGroup>(lang: unknown, group: G, key: CustomerKey<G>, vars?: TemplateVars): string;
export function greeting(lang: unknown, name: string | null | undefined): string;
export function languageOfParts(partsDetails: unknown): CustomerLanguage | null;
export function languageOfCountry(country: unknown): CustomerLanguage | null;
export function requestLanguage(input?: { language?: unknown; partsDetails?: unknown; country?: unknown }): CustomerLanguage;
