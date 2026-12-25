// /api/agent/* contract (Phase 4): request bodies, results, error codes and the verb/code table of approval cards.
// The site gate (microns-site), the ops handlers (microns-ops), the Telegram relay and the dashboard
// (src/types/agent.ts mirrors these shapes; shared JSON fixtures in workers/shared/test/fixtures/agent-api/ keep the
// two in step) all code against this file.
//
// Rules
//   - Every body and result carries v: 1; a breaking change adds a new version number.
//   - The dashboard decides with run_id + token_sha256 under a staff JWT; only the relay sends a raw token, with a
//     button code. The database stores token hashes only.
//   - A verb without a Telegram code (null) is dashboard-only; codes are unique per card kind, 1-4 characters of
//     [a-z0-9], so callback_data 'ap:<26-char token>:<code>' stays within 34 bytes (Telegram allows 1-64).
//   - A quote has no 'edit' verb: it is approved with optional edits (dashboard only). A draft card (roadmap WP 1.2)
//     has one: it stores edits.drafts and the card stays open; its approval may carry edits.drafts as well.
//   - The type guards check the exact shape of untrusted JSON: v === 1, no keys beyond the declared ones, the
//     declared JSON types, and the identifier formats (uuid, 64-hex hash, base32 token, code). Business limits on
//     edits (line numbers, amounts, text lengths) are checked by decide() in microns-ops, which knows the card.
//
// Fixtures (workers/shared/test/fixtures/agent-api/): '<TypeName>.<case>.json' holds one value its guard accepts,
// '<TypeName>.reject-<case>.json' one value its guard refuses. TypeName is one of the keys of AGENT_API_GUARDS.

import { isDocumentEdits, type DocumentEdit } from './business/quality-docs';
import { isLineOptionsEdit, PRICE_MAX, type LineOptionsEdit } from './business/quote-options';
import { isIntakeRoute, type IntakeRoute } from './business/intake-routes';

export const AGENT_API_VERSION = 1 as const;

export type CardKind = 'intake' | 'quote' | 'reply' | 'reply_pick' | 'handoff' | 'reorder' | 'order_status' | 'draft' | 'failure' | 'test';

export const CARD_KINDS: readonly CardKind[] = ['intake', 'quote', 'reply', 'reply_pick', 'handoff', 'reorder', 'order_status', 'draft', 'failure', 'test'];

/** Path segment after /api/agent/. */
export type AgentAction = 'decision' | 'status' | 'flag' | 'flags' | 'contacts' | 'calls' | 'chat-questions' | 'directories' | 'start' | 'file' | 'partner-cost' | 'radar-fairs';

export const AGENT_ACTIONS: readonly AgentAction[] = ['decision', 'status', 'flag', 'flags', 'contacts', 'calls', 'chat-questions', 'directories', 'start', 'file', 'partner-cost', 'radar-fairs'];

/** Verb -> Telegram code per card kind. A verb without a code is dashboard-only. */
export const VERB_CODES: Readonly<Record<CardKind, Readonly<Record<string, string | null>>>> = {
  intake: { confirm_sheet_metal: 'csm', confirm_cnc: 'cnc', confirm_mixed: 'mix', not_rfq: 'nrfq', add_items: 'add', ignore: 'ign' },
  quote: { approve: 'ok', reject: 'rej' },
  reply: { won: 'won', lost: 'lost', counter: 'ctr', ignore: 'ign' },
  reply_pick: { attach_1: 'a1', attach_2: 'a2', attach_3: 'a3', new_rfq: 'new', ignore: 'ign' },
  handoff: { send_partner: 'sp', hold: 'hold', change_partner: null },
  reorder: { approve_draft: 'apd', dismiss: 'dis' },
  order_status: { shipped: 'shp', delivered: 'dlv', dismiss: 'dis' },
  draft: { approve: 'ok', edit: null, posted: 'pst', reject: 'rej' },
  failure: { retry: 'rty', dismiss: 'dis' },
  test: { dismiss: 'dis' },
};

/** Button labels of the verbs (Telegram and dashboard). */
export const VERB_LABELS: Readonly<Record<string, string>> = {
  confirm_sheet_metal: 'Confirm sheet metal',
  confirm_cnc: 'Confirm CNC',
  confirm_mixed: 'Mixed',
  not_rfq: 'Not an RFQ',
  add_items: 'Add to the list',
  approve: 'Approve and send',
  reject: 'Reject',
  won: 'Won',
  lost: 'Lost',
  counter: 'Counter-offer',
  ignore: 'Ignore',
  attach_1: 'Attach to 1',
  attach_2: 'Attach to 2',
  attach_3: 'Attach to 3',
  new_rfq: 'New RFQ',
  send_partner: 'Send to partner',
  hold: 'Hold',
  change_partner: 'Change partner',
  approve_draft: 'Approve draft',
  shipped: 'Mark as shipped',
  delivered: 'Mark as delivered',
  edit: 'Save text',
  posted: 'Mark as posted',
  dismiss: 'Dismiss',
  retry: 'Retry',
};

/** Telegram callback_data of an approval button: 'ap:' + base32 token (26 chars) + ':' + code. */
export const CALLBACK_DATA_RE = /^ap:([A-Z2-7]{26}):([a-z0-9]{1,4})$/;

export const TOKEN_RE = /^[A-Z2-7]{26}$/;
export const CODE_RE = /^[a-z0-9]{1,4}$/;
export const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Verb names: lower-case words joined by '_' (the keys of VERB_CODES). */
export const VERB_RE = /^[a-z][a-z0-9_]{0,39}$/;
/** Shape of the keys /api/agent/flag takes (never seo.* or api.*). Which of them may be edited is decided by the
 *  explicit flag list (isEditableFlag, workers/shared/src/flags/registry.ts), not by this pattern. */
export const FLAG_EDIT_KEY_RE = /^(agent|mcp|quote|site|portal)(\.[a-z0-9_]+)+$/;
/** Shape of the field names in FlagEditBody.settings. */
export const FLAG_FIELD_RE = /^[a-z][a-z0-9_]{0,39}$/;

export const NOTE_MAX = 500;
export const LABEL_MAX = 200;

export interface QuoteEdits {
  overrides?: Array<{ line_no: number; unit_price: number; note?: string }>;
  shipping?: number;
  drafts?: { subject?: string; body_text?: string };
  /** Choices of single lines (roadmap WP 2.4): quantities, typed prices, express. */
  options?: LineOptionsEdit[];
  /** The quality documents of the quote, all of them (roadmap WP 4.5): one that is missing here comes off it. */
  documents?: DocumentEdit[];
  /** pricing.revision of the quote the editor showed. */
  revision?: number;
}

/** Dashboard decision (staff JWT): the page echoes agent_runs.approval_token_sha256 as read under staff RLS. */
export interface DecisionBodyDashboard {
  v: 1;
  run_id: string;
  token_sha256: string;
  verb: string;
  edits?: QuoteEdits;
  note?: string;
}

/** Relay decision (signed request of the Telegram relay): the raw token and the button code. */
export interface DecisionBodyRelay {
  v: 1;
  token: string;
  code: string;
  tg: { user_id: number; chat_id: number; message_id: number };
}

export type DecisionOutcome = 'event_sent' | 'terminated' | 'restarted' | 'dismissed';

export const DECISION_OUTCOMES: readonly DecisionOutcome[] = ['event_sent', 'terminated', 'restarted', 'dismissed'];

export interface DecisionResult {
  v: 1;
  ok: true;
  run_id: string;
  verb: string;
  outcome: DecisionOutcome;
  /** At most 200 characters, e.g. 'Approved'. */
  label: string;
}

export interface AgentStatus {
  v: 1;
  ok: true;
  actions: AgentAction[];
  principal: 'STAFF' | 'ADMIN';
}

export type FlagSettingValue = string | number | boolean | string[] | null;

export interface FlagEditBody {
  v: 1;
  key: string;
  /** feature_flags.rev as read (optimistic concurrency). */
  expected_rev: number;
  enabled: boolean;
  mode?: 'shadow' | 'assist' | 'auto';
  /** Only for 'mcp.remote'. */
  writes?: boolean;
  /** Fields of the flag's value to set (null removes one; for the monthly cap null means "no cap"). Only the settings
   *  the flag list names for this key are accepted. */
  settings?: Record<string, FlagSettingValue>;
}

export interface FlagEditResult {
  v: 1;
  ok: true;
  key: string;
  rev: number;
  kv: 'written' | 'pending';
}

/** What the server found for one editable flag (GET /api/agent/flags; staff). */
export interface FlagState {
  key: string;
  /** The "needs first" sentences that are not met yet; [] when the flag can be switched on. */
  missing: string[];
  /** AI cost of this calendar month (UTC), only for flags whose agent makes paid AI calls. */
  cost?: {
    /** US cents at AI list prices. */
    spent_cents: number;
    /** null: no cap. */
    cap_cents: number | null;
    /** Runs that called a model without a known price; spent_cents does not include them. */
    unpriced_runs: number;
  };
}

export interface FlagStates {
  v: 1;
  ok: true;
  /** YYYY-MM (UTC). */
  month: string;
  flags: FlagState[];
}

/** A visitor of the website assistant who asked to be contacted (GET /api/agent/contacts; staff). */
export interface ChatContact {
  id: string;
  email: string;
  at: string;
  language: string;
  /** Path of the page where the conversation started. */
  page: string | null;
  /** What the visitor asked, oldest first. */
  questions: string[];
}

export interface ChatContacts {
  v: 1;
  ok: true;
  /** Newest first. */
  contacts: ChatContact[];
  /** There are older ones that are not in the list. */
  more: boolean;
}

/** A call of the phone assistant (GET /api/agent/calls; staff). */
export interface PhoneCallItem {
  id: string;
  at: string;
  /** missed: nobody was served, or not fully. */
  state: 'open' | 'done' | 'missed';
  language: string;
  /** null: hidden. 'website': a call from the browser. */
  caller: string | null;
  name: string | null;
  company: string | null;
  part: string | null;
  quantity: string | null;
  email: string | null;
  link: 'sent' | 'not_sent' | null;
  seconds: number | null;
  summary: string | null;
  /** Stored files, for GET /api/agent/file. */
  recording: string | null;
  notes: string | null;
}

export interface PhoneCalls {
  v: 1;
  ok: true;
  /** Newest first. */
  calls: PhoneCallItem[];
  /** There are older ones that are not in the list. */
  more: boolean;
}

/** What visitors asked the website assistant (GET /api/agent/chat-questions; staff). Same words = one entry. */
export interface ChatQuestion {
  /** Without e-mail addresses and telephone numbers. */
  text: string;
  language: string;
  /** Page of the newest one. */
  page: string | null;
  count: number;
  last_at: string;
  /** How the newest answer came about that did not fail; 'failed' or null: every one failed. Meaning: business/chat-outcome.ts. */
  outcome: string | null;
  /** One of the questions suggested under the article. */
  suggested: boolean;
}

export interface ChatQuestions {
  v: 1;
  ok: true;
  /** Newest first. */
  questions: ChatQuestion[];
  /** There are older ones that are not in the list. */
  more: boolean;
}

/** What became of a directory of the curated list (roadmap WP 6.3). expired: its card closed without an answer. */
export type DirectoryStatus = 'proposed' | 'submitted' | 'declined' | 'listed' | 'expired';
export const DIRECTORY_STATUSES: readonly DirectoryStatus[] = ['proposed', 'submitted', 'declined', 'listed', 'expired'];

/** The last look at a listed entry. not_readable: refused, no answer or a failure; not_allowed: robots.txt. */
export type LinkState = 'linked' | 'named' | 'no_link' | 'gone' | 'not_readable' | 'not_allowed';

export interface DirectoryListing {
  id: string;
  name: string;
  country: string;
  language: string;
  status: DirectoryStatus;
  /** Registration page of the directory. */
  url: string;
  /** Address of our website for the entry. */
  site_url: string;
  text: string;
  submitted_at: string | null;
  /** Our entry, as staff typed it in. */
  listing_url: string | null;
  /** A LinkState, or null before the first look. */
  link_state: string | null;
  link_checked_at: string | null;
  created_at: string;
}

/** GET /api/agent/directories (staff); newest first. */
export interface DirectoryListings {
  v: 1;
  ok: true;
  listings: DirectoryListing[];
}

export type StartBody =
  | { v: 1; kind: 'quote'; rfq_id: string }
  /** route: staff choose where the mail goes; remember (ADMIN): the same for every later mail of this sender. */
  | { v: 1; kind: 'rfq_intake'; inbound_email_id: string; route?: IntakeRoute; remember?: true }
  | { v: 1; kind: 'test_card' }
  | { v: 1; kind: 'test_draft' }
  /** Makes a request of a marketplace card, so that partners can be asked for their cost. instance_id = its id. */
  | { v: 1; kind: 'marketplace_request'; draft_id: string }
  /** What became of an entry in a directory, said by staff. listing_url only with 'listed'. instance_id = the listing. */
  | { v: 1; kind: 'directory_listing'; listing_id: string; status: 'submitted' | 'declined' | 'listed'; listing_url?: string };

export interface StartResult {
  v: 1;
  ok: true;
  instance_id: string;
  created: boolean;
}

/** Value of {"error": …} in every /api/agent/* error answer. */
export type AgentApiError =
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'method_not_allowed'
  | 'payload_too_large'
  | 'already_decided'
  | 'stale'
  | 'verb_not_allowed'
  | 'flag_off'
  | 'needs_first'
  | 'active_quote_exists'
  | 'needs_person'
  | 'rate_limited';

/** Body of every error answer. */
export interface AgentApiErrorBody {
  error: AgentApiError;
  /** Only with needs_first: what must be done first, one sentence each (for the screen). */
  needs?: string[];
}

export const AGENT_API_ERRORS: readonly AgentApiError[] = [
  'bad_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'method_not_allowed',
  'payload_too_large',
  'already_decided',
  'stale',
  'verb_not_allowed',
  'flag_off',
  'needs_first',
  'active_quote_exists',
  'needs_person',
  'rate_limited',
];

/** The verb a Telegram code stands for on a card kind, or null when the code is unknown for that kind. */
export function verbForCode(kind: CardKind, code: string): string | null {
  const table = VERB_CODES[kind];
  if (!table) return null;
  for (const [verb, verbCode] of Object.entries(table)) {
    if (verbCode !== null && verbCode === code) return verb;
  }
  return null;
}

/** The Telegram code of a verb on a card kind, or null when the verb is dashboard-only or unknown. */
export function codeForVerb(kind: CardKind, verb: string): string | null {
  const table = VERB_CODES[kind];
  if (!table || !Object.prototype.hasOwnProperty.call(table, verb)) return null;
  return table[verb] ?? null;
}

/** callback_data for a button: 'ap:<token>:<code>'; throws when token or code has the wrong shape. */
export function callbackData(token: string, code: string): string {
  if (!TOKEN_RE.test(token)) throw new Error('callbackData: token must be 26 base32 characters');
  if (!CODE_RE.test(code)) throw new Error('callbackData: code must be 1-4 characters of [a-z0-9]');
  return `ap:${token}:${code}`;
}

/** Token and code of a callback_data value, or null when it is not an approval button. */
export function parseCallbackData(data: string): { token: string; code: string } | null {
  const match = CALLBACK_DATA_RE.exec(data);
  return match ? { token: match[1], code: match[2] } : null;
}

// ----- Type guards -----

type Obj = Record<string, unknown>;

function isObj(x: unknown): x is Obj {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** True when every key of x is one of the allowed keys and every required key is present. */
function hasOnlyKeys(x: Obj, required: readonly string[], optional: readonly string[] = []): boolean {
  for (const key of required) if (!Object.prototype.hasOwnProperty.call(x, key)) return false;
  for (const key of Object.keys(x)) if (!required.includes(key) && !optional.includes(key)) return false;
  return true;
}

function isFiniteNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

function isSafeInt(x: unknown): x is number {
  return typeof x === 'number' && Number.isSafeInteger(x);
}

function isStr(x: unknown): x is string {
  return typeof x === 'string';
}

function optional<T>(x: Obj, key: string, check: (v: unknown) => v is T): boolean {
  return !Object.prototype.hasOwnProperty.call(x, key) || check(x[key]);
}

function isNote(x: unknown): x is string {
  return isStr(x) && x.length <= NOTE_MAX;
}

export function isQuoteEdits(x: unknown): x is QuoteEdits {
  if (!isObj(x) || !hasOnlyKeys(x, [], ['overrides', 'shipping', 'drafts', 'options', 'documents', 'revision'])) return false;
  if (Object.prototype.hasOwnProperty.call(x, 'options') && !(Array.isArray(x.options) && x.options.every(isLineOptionsEdit))) return false;
  if (Object.prototype.hasOwnProperty.call(x, 'documents') && !isDocumentEdits(x.documents, PRICE_MAX)) return false;
  if (Object.prototype.hasOwnProperty.call(x, 'overrides')) {
    const overrides = x.overrides;
    if (!Array.isArray(overrides)) return false;
    for (const o of overrides) {
      if (!isObj(o) || !hasOnlyKeys(o, ['line_no', 'unit_price'], ['note'])) return false;
      if (!isSafeInt(o.line_no) || !isFiniteNumber(o.unit_price) || !optional(o, 'note', isStr)) return false;
    }
  }
  if (!optional(x, 'shipping', isFiniteNumber) || !optional(x, 'revision', isSafeInt)) return false;
  if (Object.prototype.hasOwnProperty.call(x, 'drafts')) {
    const drafts = x.drafts;
    if (!isObj(drafts) || !hasOnlyKeys(drafts, [], ['subject', 'body_text'])) return false;
    if (!optional(drafts, 'subject', isStr) || !optional(drafts, 'body_text', isStr)) return false;
  }
  return true;
}

export function isDecisionBodyDashboard(x: unknown): x is DecisionBodyDashboard {
  if (!isObj(x) || !hasOnlyKeys(x, ['v', 'run_id', 'token_sha256', 'verb'], ['edits', 'note'])) return false;
  return (
    x.v === 1 &&
    isStr(x.run_id) &&
    UUID_RE.test(x.run_id) &&
    isStr(x.token_sha256) &&
    SHA256_HEX_RE.test(x.token_sha256) &&
    isStr(x.verb) &&
    VERB_RE.test(x.verb) &&
    optional(x, 'edits', isQuoteEdits) &&
    optional(x, 'note', isNote)
  );
}

export function isDecisionBodyRelay(x: unknown): x is DecisionBodyRelay {
  if (!isObj(x) || !hasOnlyKeys(x, ['v', 'token', 'code', 'tg'])) return false;
  if (x.v !== 1 || !isStr(x.token) || !TOKEN_RE.test(x.token) || !isStr(x.code) || !CODE_RE.test(x.code)) return false;
  const tg = x.tg;
  return isObj(tg) && hasOnlyKeys(tg, ['user_id', 'chat_id', 'message_id']) && isSafeInt(tg.user_id) && isSafeInt(tg.chat_id) && isSafeInt(tg.message_id);
}

export function isDecisionResult(x: unknown): x is DecisionResult {
  if (!isObj(x) || !hasOnlyKeys(x, ['v', 'ok', 'run_id', 'verb', 'outcome', 'label'])) return false;
  return (
    x.v === 1 &&
    x.ok === true &&
    isStr(x.run_id) &&
    UUID_RE.test(x.run_id) &&
    isStr(x.verb) &&
    VERB_RE.test(x.verb) &&
    (DECISION_OUTCOMES as readonly unknown[]).includes(x.outcome) &&
    isStr(x.label) &&
    x.label.length <= LABEL_MAX
  );
}

export function isAgentStatus(x: unknown): x is AgentStatus {
  if (!isObj(x) || !hasOnlyKeys(x, ['v', 'ok', 'actions', 'principal'])) return false;
  if (x.v !== 1 || x.ok !== true || (x.principal !== 'STAFF' && x.principal !== 'ADMIN')) return false;
  const actions = x.actions;
  return Array.isArray(actions) && actions.every((a) => (AGENT_ACTIONS as readonly unknown[]).includes(a)) && new Set(actions).size === actions.length;
}

function isFlagSettings(x: unknown): x is Record<string, FlagSettingValue> {
  if (!isObj(x)) return false;
  const entries = Object.entries(x);
  return (
    entries.length >= 1 &&
    entries.length <= 20 &&
    entries.every(
      ([field, v]) =>
        FLAG_FIELD_RE.test(field) &&
        (v === null || typeof v === 'boolean' || isFiniteNumber(v) || (isStr(v) && v.length <= 2000) || (Array.isArray(v) && v.length <= 200 && v.every((e) => isStr(e) && e.length <= 200))),
    )
  );
}

/** Shape only: whether the key may be edited and the settings fit the flag is decided with the flag list. */
export function isFlagEditBody(x: unknown): x is FlagEditBody {
  if (!isObj(x) || !hasOnlyKeys(x, ['v', 'key', 'expected_rev', 'enabled'], ['mode', 'writes', 'settings'])) return false;
  return (
    x.v === 1 &&
    isStr(x.key) &&
    x.key.length <= 64 &&
    FLAG_EDIT_KEY_RE.test(x.key) &&
    isSafeInt(x.expected_rev) &&
    x.expected_rev >= 0 &&
    typeof x.enabled === 'boolean' &&
    optional(x, 'mode', (m): m is FlagEditBody['mode'] => m === 'shadow' || m === 'assist' || m === 'auto') &&
    optional(x, 'writes', (w): w is boolean => typeof w === 'boolean') &&
    optional(x, 'settings', isFlagSettings)
  );
}

export function isFlagEditResult(x: unknown): x is FlagEditResult {
  if (!isObj(x) || !hasOnlyKeys(x, ['v', 'ok', 'key', 'rev', 'kv'])) return false;
  return x.v === 1 && x.ok === true && isStr(x.key) && FLAG_EDIT_KEY_RE.test(x.key) && isSafeInt(x.rev) && x.rev >= 0 && (x.kv === 'written' || x.kv === 'pending');
}

function isFlagState(x: unknown): x is FlagState {
  if (!isObj(x) || !hasOnlyKeys(x, ['key', 'missing'], ['cost'])) return false;
  if (!isStr(x.key) || !FLAG_EDIT_KEY_RE.test(x.key) || !Array.isArray(x.missing) || !x.missing.every(isStr)) return false;
  return optional(x, 'cost', (c): c is NonNullable<FlagState['cost']> => {
    if (!isObj(c) || !hasOnlyKeys(c, ['spent_cents', 'cap_cents', 'unpriced_runs'])) return false;
    return isFiniteNumber(c.spent_cents) && c.spent_cents >= 0 && (c.cap_cents === null || (isFiniteNumber(c.cap_cents) && c.cap_cents >= 0)) && isSafeInt(c.unpriced_runs) && c.unpriced_runs >= 0;
  });
}

export function isFlagStates(x: unknown): x is FlagStates {
  if (!isObj(x) || !hasOnlyKeys(x, ['v', 'ok', 'month', 'flags'])) return false;
  return x.v === 1 && x.ok === true && isStr(x.month) && /^\d{4}-\d{2}$/.test(x.month) && Array.isArray(x.flags) && x.flags.every(isFlagState);
}

function isChatContact(x: unknown): x is ChatContact {
  if (!isObj(x) || !hasOnlyKeys(x, ['id', 'email', 'at', 'language', 'page', 'questions'])) return false;
  return isStr(x.id) && UUID_RE.test(x.id) && isStr(x.email) && isStr(x.at) && isStr(x.language) && (x.page === null || isStr(x.page)) && Array.isArray(x.questions) && x.questions.every(isStr);
}

export function isChatContacts(x: unknown): x is ChatContacts {
  if (!isObj(x) || !hasOnlyKeys(x, ['v', 'ok', 'contacts', 'more'])) return false;
  return x.v === 1 && x.ok === true && Array.isArray(x.contacts) && x.contacts.every(isChatContact) && typeof x.more === 'boolean';
}

function isPhoneCallItem(x: unknown): x is PhoneCallItem {
  if (!isObj(x) || !hasOnlyKeys(x, ['id', 'at', 'state', 'language', 'caller', 'name', 'company', 'part', 'quantity', 'email', 'link', 'seconds', 'summary', 'recording', 'notes'])) return false;
  const texts = [x.caller, x.name, x.company, x.part, x.quantity, x.email, x.summary, x.recording, x.notes];
  return isStr(x.id) && UUID_RE.test(x.id) && isStr(x.at) && (x.state === 'open' || x.state === 'done' || x.state === 'missed') && isStr(x.language) && texts.every((t) => t === null || isStr(t))
    && (x.link === null || x.link === 'sent' || x.link === 'not_sent') && (x.seconds === null || (isSafeInt(x.seconds) && x.seconds >= 0));
}

export function isPhoneCalls(x: unknown): x is PhoneCalls {
  if (!isObj(x) || !hasOnlyKeys(x, ['v', 'ok', 'calls', 'more'])) return false;
  return x.v === 1 && x.ok === true && Array.isArray(x.calls) && x.calls.every(isPhoneCallItem) && typeof x.more === 'boolean';
}

function isChatQuestion(x: unknown): x is ChatQuestion {
  if (!isObj(x) || !hasOnlyKeys(x, ['text', 'language', 'page', 'count', 'last_at', 'outcome', 'suggested'])) return false;
  return isStr(x.text) && isStr(x.language) && (x.page === null || isStr(x.page)) && typeof x.count === 'number' && Number.isInteger(x.count) && x.count > 0 && isStr(x.last_at) && (x.outcome === null || isStr(x.outcome)) && typeof x.suggested === 'boolean';
}

export function isChatQuestions(x: unknown): x is ChatQuestions {
  if (!isObj(x) || !hasOnlyKeys(x, ['v', 'ok', 'questions', 'more'])) return false;
  return x.v === 1 && x.ok === true && Array.isArray(x.questions) && x.questions.every(isChatQuestion) && typeof x.more === 'boolean';
}

const isStrOrNull = (x: unknown): x is string | null => x === null || isStr(x);

function isDirectoryListing(x: unknown): x is DirectoryListing {
  if (!isObj(x) || !hasOnlyKeys(x, ['id', 'name', 'country', 'language', 'status', 'url', 'site_url', 'text', 'submitted_at', 'listing_url', 'link_state', 'link_checked_at', 'created_at'])) return false;
  return (
    isStr(x.id) && UUID_RE.test(x.id) && [x.name, x.country, x.language, x.url, x.site_url, x.text, x.created_at].every(isStr) &&
    (DIRECTORY_STATUSES as readonly unknown[]).includes(x.status) && [x.submitted_at, x.listing_url, x.link_state, x.link_checked_at].every(isStrOrNull)
  );
}

export function isDirectoryListings(x: unknown): x is DirectoryListings {
  return isObj(x) && hasOnlyKeys(x, ['v', 'ok', 'listings']) && x.v === 1 && x.ok === true && Array.isArray(x.listings) && x.listings.every(isDirectoryListing);
}

export function isStartBody(x: unknown): x is StartBody {
  if (!isObj(x) || x.v !== 1) return false;
  switch (x.kind) {
    case 'quote':
      return hasOnlyKeys(x, ['v', 'kind', 'rfq_id']) && isStr(x.rfq_id) && UUID_RE.test(x.rfq_id);
    case 'rfq_intake':
      return (
        hasOnlyKeys(x, ['v', 'kind', 'inbound_email_id'], ['route', 'remember']) &&
        isStr(x.inbound_email_id) &&
        UUID_RE.test(x.inbound_email_id) &&
        optional(x, 'route', isIntakeRoute) &&
        optional(x, 'remember', (r): r is true => r === true && x.route !== undefined)
      );
    case 'marketplace_request':
      return hasOnlyKeys(x, ['v', 'kind', 'draft_id']) && isStr(x.draft_id) && UUID_RE.test(x.draft_id);
    case 'directory_listing':
      return (
        hasOnlyKeys(x, ['v', 'kind', 'listing_id', 'status'], ['listing_url']) && isStr(x.listing_id) && UUID_RE.test(x.listing_id) &&
        (x.status === 'listed' ? isStr(x.listing_url) && x.listing_url.length <= 500 : (x.status === 'submitted' || x.status === 'declined') && x.listing_url === undefined)
      );
    case 'test_card':
    case 'test_draft':
      return hasOnlyKeys(x, ['v', 'kind']);
    default:
      return false;
  }
}

export function isStartResult(x: unknown): x is StartResult {
  if (!isObj(x) || !hasOnlyKeys(x, ['v', 'ok', 'instance_id', 'created'])) return false;
  return x.v === 1 && x.ok === true && isStr(x.instance_id) && x.instance_id.length > 0 && x.instance_id.length <= 100 && typeof x.created === 'boolean';
}

/** {"error": <AgentApiError>}; needs_first may add `needs`, nothing else. */
export function isAgentApiErrorBody(x: unknown): x is AgentApiErrorBody {
  if (!isObj(x) || !(AGENT_API_ERRORS as readonly unknown[]).includes(x.error)) return false;
  return hasOnlyKeys(x, ['error'], x.error === 'needs_first' ? ['needs'] : []) && optional(x, 'needs', (n): n is string[] => Array.isArray(n) && n.every(isStr));
}

/** Type name -> guard, for the shared fixtures and the mirror in src/types/agent.ts. */
export const AGENT_API_GUARDS = {
  QuoteEdits: isQuoteEdits,
  DecisionBodyDashboard: isDecisionBodyDashboard,
  DecisionBodyRelay: isDecisionBodyRelay,
  DecisionResult: isDecisionResult,
  AgentStatus: isAgentStatus,
  FlagEditBody: isFlagEditBody,
  FlagEditResult: isFlagEditResult,
  FlagStates: isFlagStates,
  ChatContacts: isChatContacts,
  PhoneCalls: isPhoneCalls,
  ChatQuestions: isChatQuestions,
  DirectoryListings: isDirectoryListings,
  StartBody: isStartBody,
  StartResult: isStartResult,
  AgentApiErrorBody: isAgentApiErrorBody,
} as const;

export type AgentApiTypeName = keyof typeof AGENT_API_GUARDS;
