// Case studies (roadmap WP 7.4): states, what a customer can agree to, and the shape the order page reads. Pure and without
// imports, so the dashboard uses it as well. The code that asks, drafts and publishes is in workers/ops/src/case-studies/.
//
// Rules
//   - One row per order for ever (table case_studies): an order is asked about once, whatever the answer.
//   - The consent is a row in consents (purpose 'case_study'). Its text_version is the exact text, its source says who gave
//     or recorded it and what may be shown (consentSource). A withdrawal is a new row.
//   - Nothing beyond material and process is shown without a tick: name, logo, photos, quantity and lead time are five
//     separate permissions; no tick at the name means the study is anonymous.
//   - None of these lists is a CHECK in the database.

/** Pages of a customer: <path><token>; served by microns-site, built by microns-ops. */
export const CASE_STUDY_PATH = '/api/case-study/';
/** Photos of a published study: <path><photo id>. */
export const CASE_STUDY_PHOTO_PATH = '/case-study-photos/';

/** The form of the flag's text_id; the same as in its needs (flags/registry.ts). */
export const CASE_STUDY_TEXT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,55}$/;

/**
 * proposed    the card "ask this customer?" waits, or ended without a yes (the draft says which)
 * asked       the mail went out, no answer yet
 * agreed      written yes; photos or the draft are still missing
 * drafted     the article waits for its approval, or ended without one
 * published   online
 * declined    the customer said no
 * withdrawn   the customer took his consent back, or the order was erased; nothing is online
 * skipped     never asked because of what the system knows (reason)
 * blocked     staff said: do not ask about this order
 */
export type CaseStudyStatus = 'proposed' | 'asked' | 'agreed' | 'drafted' | 'published' | 'declined' | 'withdrawn' | 'skipped' | 'blocked';

export const CASE_STUDY_SCOPES = ['name', 'logo', 'photos', 'quantity', 'lead_time'] as const;
export type CaseStudyScope = (typeof CASE_STUDY_SCOPES)[number];
export type CaseStudyPermissions = Record<CaseStudyScope, boolean>;

export const CASE_STUDY_PHOTOS_MAX = 2;
/** One photo; the picture memory of a Worker (storage/picture-memory.ts) has room for a whole form. */
export const CASE_STUDY_PHOTO_BYTES = 8 * 1024 * 1024;
/** The size of a posted form, as the site Worker read it from the browser's Content-Length. */
export const CASE_STUDY_SIZE_HEADER = 'x-form-size';
/** Both photos and the fields of the form. */
export const CASE_STUDY_FORM_BYTES = CASE_STUDY_PHOTOS_MAX * CASE_STUDY_PHOTO_BYTES + 64 * 1024;

export const NO_PERMISSIONS: Readonly<CaseStudyPermissions> = Object.freeze({ name: false, logo: false, photos: false, quantity: false, lead_time: false });

/** consents.source: who gave or recorded it, and what may be shown. 'anonymous' when the name may not. */
export function consentSource(by: 'page' | 'staff', p: CaseStudyPermissions): string {
  return `case_study_${by}:${[p.name ? null : 'anonymous', ...CASE_STUDY_SCOPES.filter((s) => p[s])].filter(Boolean).join('.')}`;
}

/** What GET /functions/v1/case-study?order=<id> answers (staff only). */
export interface CaseStudyState {
  enabled: boolean;
  study: null | {
    status: CaseStudyStatus;
    reason: string | null;
    /** What became of the card of this state, when there is one. */
    draft: { status: string; run_id: string | null } | null;
    permissions: CaseStudyPermissions;
    customer_name: string | null;
    text_version: string | null;
    asked_at: string | null;
    answered_at: string | null;
    published_at: string | null;
    withdrawn_at: string | null;
    without_photos: boolean;
    photos: Array<{ id: string; created_at: string }>;
    article: { slug: string } | null;
  };
}
