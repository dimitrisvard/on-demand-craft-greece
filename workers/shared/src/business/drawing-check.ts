// The free drawing check (roadmap WP 10.1): what goes between the page (src/pages/DrawingCheckPage.tsx), the site Worker
// (workers/site/src/api/drawing-check.ts) and microns-ops (workers/ops/src/drawing-check/). Types and constants only, so
// the bundle of a visitor stays small; cleaning and rules are in ./drawing-check-rules.ts, on the server only.
//
//   POST /api/drawing-check?lang=xx   body = the bytes of one file, header Content-Type its kind
//        200 CheckAnswer | {error: CheckError}
//   POST /api/drawing-check/mail      CheckMailBody -> 200 {ok: true}
//
// Every value in `read` has passed a fixed shape (see the rules file). The page knows points only by their code and has
// its own sentence for each, so no text of a drawing can become a judgement.

/** Kinds that are read, as the bytes say it. HEIC is not: the browser turns it into a JPEG where it can. */
export const CHECK_KINDS = ['pdf', 'jpeg', 'png', 'webp'] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];
export const CHECK_MAX_BYTES = 10_000_000;
/** One set of drawings: a file with more pages is refused, because a part of it would give wrong "missing" points. */
export const CHECK_MAX_PAGES = 5;
/** base64 of a random token of 32 bytes, without padding. */
export const CHECK_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** What was read and shown again, in this order. */
export const READ_FIELDS = ['material', 'general_tolerance', 'tightest_tolerance', 'threads', 'surface_finish', 'coating', 'units', 'scale', 'projection', 'quantity', 'revision', 'views'] as const;
export type ReadFieldId = (typeof READ_FIELDS)[number];

export const MISSING_CODES = ['material', 'material_grade', 'general_tolerance', 'units', 'scale', 'projection', 'surface_finish', 'quantity', 'revision', 'views', 'thread_size', 'thread_depth'] as const;
export const PRICE_CODES = ['tight_tolerance', 'deep_hole', 'small_radius', 'many_setups', 'special_material'] as const;
export type MissingCode = (typeof MISSING_CODES)[number];
export type PriceCode = (typeof PRICE_CODES)[number];

/** sure: the drawing clearly shows it (or clearly does not). check: read with low confidence, so only "please check". */
export type PointState = 'sure' | 'check';
export interface Point<C extends string> {
  code: C;
  state: PointState;
}

/** Codes of the coatings the page has a word for. */
export const COATINGS = ['none', 'anodised', 'hard_anodised', 'powder_coated', 'painted', 'zinc_plated', 'hot_dip_galvanised', 'nickel_plated', 'chrome_plated', 'black_oxide', 'passivated', 'other'] as const;
export type Coating = (typeof COATINGS)[number];

/** A read value: `text` as it is shown (material, "ISO 2768-m", "±0.02 mm", "M6", "Ra 1.6", "1:2", "B", "12"), or `code`
 *  for one that the page words itself (coating; units mm, inch; projection first, third). */
export interface ReadValue {
  id: ReadFieldId;
  text?: string;
  code?: string;
  state: PointState;
}

/** Values that may go into the quote form as suggestions; only ones that were read with confidence. */
export interface CheckPrefill {
  material: string | null;
  quantity: number | null;
  thickness_mm: number | null;
  /** The general tolerance names a class the form offers. */
  tolerance: 'iso2768-m' | 'iso2768-f' | null;
}

export interface CheckResult {
  /** false: the file shows no part drawing; both lists are empty then. */
  is_drawing: boolean;
  read: ReadValue[];
  missing: Point<MissingCode>[];
  price: Point<PriceCode>[];
  prefill: CheckPrefill;
}

export interface CheckAnswer {
  v: 1;
  /** Opens the result once more (mail, quote request) until it is deleted. */
  token: string;
  result: CheckResult;
}

export const CHECK_ERRORS = [
  'invalid_request', 'forbidden', 'method_not_allowed', 'turnstile_failed', 'turnstile_unavailable', 'rate_limited', 'unavailable',
  'payload_too_large', 'content_not_accepted', 'too_many_pages', 'unreadable', 'encrypted',
  'busy', 'ip_limit', 'day_limit', 'month_cap', 'expired',
] as const;
export type CheckError = (typeof CHECK_ERRORS)[number];

export interface CheckMailBody {
  token: string;
  email: string;
  /** The separate box; never ticked for the visitor. */
  marketing: boolean;
}

/**
 * The news box of the page: the version of its text, key ui.marketing of middleware/drawing-check/i18n/<lang>.json. A
 * changed text needs a new version (a test compares the texts with this one).
 */
export const CHECK_MARKETING_VERSION = 'drawing_check_marketing_v1';
