// Types of the agent layer for the dashboard (Phase 4): the /api/agent/* contract mirrored from
// workers/shared/src/agent-api.ts, and the rows the pages read from the agent tables
// (supabase/migrations/*_agent_layer.sql) until src/integrations/supabase/types.ts is regenerated.
//
// Rules
//   - The API types and guards below are a copy of workers/shared/src/agent-api.ts (the public
//     pages do not import Worker code; the switches page reads the flag list workers/shared/src/flags/registry.ts). tests/frontend-api/agentApi.test.ts runs every shared fixture of
//     workers/shared/test/fixtures/agent-api/ through both sets of guards and requires the same answer, so the two
//     stay in step.
//   - Row types list only the columns the pages read; columns added later are optional and read defensively.
//   - Nothing here carries a raw approval token: the dashboard decides with run_id + token_sha256 as read under
//     staff RLS.

import { isDocumentEdits, type DocumentEdit, type QualityDoc } from '../../workers/shared/src/business/quality-docs';
import { isLineOptionsEdit, PRICE_MAX, type LineOptions, type LineOptionsEdit } from '../../workers/shared/src/business/quote-options';
import type { LinePartnerCost, PartnerPrice } from '../../workers/shared/src/business/partner-cost';
import { isIntakeRoute, type IntakeRoute } from '../../workers/shared/src/business/intake-routes';

export const AGENT_API_VERSION = 1 as const;

export type CardKind = 'intake' | 'quote' | 'reply' | 'reply_pick' | 'handoff' | 'reorder' | 'order_status' | 'draft' | 'failure' | 'test';
export const CARD_KINDS: readonly CardKind[] = ['intake', 'quote', 'reply', 'reply_pick', 'handoff', 'reorder', 'order_status', 'draft', 'failure', 'test'];

export type AgentAction = 'decision' | 'status' | 'flag' | 'flags' | 'contacts' | 'calls' | 'chat-questions' | 'directories' | 'start' | 'file' | 'partner-cost' | 'radar-fairs';
export const AGENT_ACTIONS: readonly AgentAction[] = ['decision', 'status', 'flag', 'flags', 'contacts', 'calls', 'chat-questions', 'directories', 'start', 'file', 'partner-cost', 'radar-fairs'];

/** Verb -> Telegram code per card kind (null: dashboard only). */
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

/** Button labels of the verbs (same texts as the Telegram buttons). */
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

export const TOKEN_RE = /^[A-Z2-7]{26}$/;
export const CODE_RE = /^[a-z0-9]{1,4}$/;
export const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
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
  /** Choices of single lines (roadmap WP 2.4). */
  options?: LineOptionsEdit[];
  /** The quality documents of the quote, all of them (roadmap WP 4.5): one that is missing here comes off it. */
  documents?: DocumentEdit[];
  /** pricing.revision of the quote the editor showed. */
  revision?: number;
}

export interface DecisionBodyDashboard {
  v: 1;
  run_id: string;
  token_sha256: string;
  verb: string;
  edits?: QuoteEdits;
  note?: string;
}

/** The relay's body (never sent by the dashboard; listed for the fixture check). */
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
  label: string;
}

export interface AgentStatus {
  v: 1;
  ok: true;
  actions: AgentAction[];
  principal: 'STAFF' | 'ADMIN';
}

export type FlagMode = 'shadow' | 'assist' | 'auto';

export type FlagSettingValue = string | number | boolean | string[] | null;

export interface FlagEditBody {
  v: 1;
  key: string;
  expected_rev: number;
  enabled: boolean;
  mode?: FlagMode;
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

// ----- Guards (copy of the shared guards; exact shapes of untrusted JSON) -----

type Obj = Record<string, unknown>;

function isObj(x: unknown): x is Obj {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function has(x: Obj, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(x, key);
}

function hasOnlyKeys(x: Obj, required: readonly string[], optional: readonly string[] = []): boolean {
  for (const key of required) if (!has(x, key)) return false;
  for (const key of Object.keys(x)) if (!required.includes(key) && !optional.includes(key)) return false;
  return true;
}

const isStr = (x: unknown): x is string => typeof x === 'string';
const isFiniteNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isSafeInt = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x);

function optional<T>(x: Obj, key: string, check: (v: unknown) => v is T): boolean {
  return !has(x, key) || check(x[key]);
}

const isNote = (x: unknown): x is string => isStr(x) && x.length <= NOTE_MAX;

export function isQuoteEdits(x: unknown): x is QuoteEdits {
  if (!isObj(x) || !hasOnlyKeys(x, [], ['overrides', 'shipping', 'drafts', 'options', 'documents', 'revision'])) return false;
  if (has(x, 'options') && !(Array.isArray(x.options) && x.options.every(isLineOptionsEdit))) return false;
  if (has(x, 'documents') && !isDocumentEdits(x.documents, PRICE_MAX)) return false;
  if (has(x, 'overrides')) {
    if (!Array.isArray(x.overrides)) return false;
    for (const o of x.overrides) {
      if (!isObj(o) || !hasOnlyKeys(o, ['line_no', 'unit_price'], ['note'])) return false;
      if (!isSafeInt(o.line_no) || !isFiniteNumber(o.unit_price) || !optional(o, 'note', isStr)) return false;
    }
  }
  if (!optional(x, 'shipping', isFiniteNumber) || !optional(x, 'revision', isSafeInt)) return false;
  if (has(x, 'drafts')) {
    const d = x.drafts;
    if (!isObj(d) || !hasOnlyKeys(d, [], ['subject', 'body_text'])) return false;
    if (!optional(d, 'subject', isStr) || !optional(d, 'body_text', isStr)) return false;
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
    optional(x, 'mode', (m): m is FlagMode => m === 'shadow' || m === 'assist' || m === 'auto') &&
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

export function isAgentApiErrorBody(x: unknown): x is AgentApiErrorBody {
  if (!isObj(x) || !(AGENT_API_ERRORS as readonly unknown[]).includes(x.error)) return false;
  return hasOnlyKeys(x, ['error'], x.error === 'needs_first' ? ['needs'] : []) && optional(x, 'needs', (n): n is string[] => Array.isArray(n) && n.every(isStr));
}

/** Type name -> guard; the same names as AGENT_API_GUARDS of workers/shared/src/agent-api.ts. */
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

// ----- Rows of the agent tables (columns the pages read) -----

export type RunStatus = 'running' | 'waiting_human' | 'succeeded' | 'failed' | 'cancelled' | 'skipped';
export type ParkReason = 'flag_off' | 'budget' | 'llm_unavailable' | 'failed';

/** agent_runs.output.card: business fields only (RFQ number, company, country, totals, flags; no e-mail text). */
export interface AgentCard {
  v: 1;
  kind: CardKind;
  run_id: string;
  title: string;
  lines: Array<{ label: string; value: string }>;
  flags: string[];
  allowed_verbs: string[];
  /** Button texts of this card that differ from VERB_LABELS. */
  verb_labels?: Record<string, string>;
  /** A second address, e.g. the drawing beside the reading. */
  link?: { label: string; url: string };
  open_url: string;
}

/** The fields of agent_runs.output the dashboard reads; anything else is shown as compact JSON. */
export interface AgentRunOutput {
  card_kind?: CardKind;
  allowed_verbs?: string[];
  card?: AgentCard;
  telegram_message_id?: number | null;
  failed_step?: string | null;
  quote_workflow_id?: string;
  line_count?: number;
  /** draft cards: the row of the table drafts and its channel. */
  draft_id?: string;
  draft_channel?: string;
  /** The version of the text that this card's token approves. */
  draft_version?: number;
  /** 'send': approving sends the text; 'hand_over': the owner pastes it himself. */
  draft_mode?: 'send' | 'hand_over';
  [key: string]: unknown;
}

export interface AgentRunRow {
  id: string;
  agent: string;
  trigger?: string;
  status: RunStatus;
  parked_reason?: ParkReason | null;
  subject_type?: string | null;
  subject_id?: string | null;
  workflow_instance_id?: string | null;
  started_at?: string;
  updated_at?: string;
  finished_at?: string | null;
  cost_cents?: number | string;
  llm_calls?: number;
  error?: string | null;
  human_action?: Record<string, unknown> | null;
  output?: AgentRunOutput | null;
  approval_token_sha256?: string | null;
}

export type InboundStatus = 'received' | 'parsed' | 'needs_review' | 'rfq_created' | 'attached' | 'matched' | 'rejected' | 'duplicate' | 'spam' | 'failed';
export const INBOUND_STATUSES: readonly InboundStatus[] = ['received', 'parsed', 'needs_review', 'rfq_created', 'attached', 'matched', 'rejected', 'duplicate', 'spam', 'failed'];
/** Statuses from which the dashboard may start an intake again (POST /api/agent/start kind rfq_intake). */
export const RERUNNABLE_INBOUND: readonly InboundStatus[] = ['received', 'needs_review', 'failed'];
export type InboundMailbox = 'rfq' | 'replies' | 'gmail';
export const INBOUND_MAILBOXES: readonly InboundMailbox[] = ['rfq', 'replies', 'gmail'];
export type InboundKind = 'rfq' | 'techpilot' | 'reply' | 'auto_reply' | 'spam' | 'other';
export const INBOUND_KINDS: readonly InboundKind[] = ['rfq', 'techpilot', 'reply', 'auto_reply', 'spam', 'other'];

export interface InboundAttachment {
  n: number;
  r2_key: string;
  filename: string;
  content_type?: string;
  size_bytes?: number;
  kind?: string;
  inline?: boolean;
  flags?: string[];
}

export interface InboundAuthResults {
  trusted?: boolean;
  spf?: string;
  dkim?: string;
  dmarc?: string;
  dmarc_from_domain?: string | null;
}

export interface InboundEmailRow {
  id: string;
  received_at: string;
  mailbox: InboundMailbox;
  source?: string;
  from_name?: string | null;
  from_email?: string | null;
  subject?: string | null;
  kind?: InboundKind | null;
  status: InboundStatus;
  parse_confidence?: number | string | null;
  classification?: { process?: string; confidence?: number; route?: string; route_by?: string } | null;
  auth_results?: InboundAuthResults | null;
  attachments?: InboundAttachment[] | null;
  parsed?: Record<string, unknown> | null;
  raw_r2_key?: string | null;
  rfq_id?: string | null;
  agent_run_id?: string | null;
  error?: string | null;
}

/** The non-disclosure agreement accepted before a request (table nda_acceptances, roadmap WP 2.5). */
/** Answers of the page "Part no longer available?" (replacement_requests). */
export interface RfqReplacement {
  safety: string;
  urgency: string | null;
  can_post: boolean | null;
}

export interface RfqNda {
  id: string;
  text_version: string;
  name: string;
  company: string;
  /** As typed in; nobody checked it. */
  email: string;
  accepted_at: string;
  pdf_key: string | null;
  visitor_mail: string;
  owner_mail: string;
}

/** The reading of the files of a web request (agent_runs.output.suggestion, workers/ops/src/rfq-suggest/). */
export interface RfqSuggestion {
  open: Array<{ part: number; fields: Array<'material' | 'quantity' | 'tolerance'> }>;
  parts: Array<{ request_part: number | null; name: string } & Record<'quantity' | 'material' | 'thickness_mm' | 'finish' | 'tolerance', { value: string | number | null; confidence: number }>>;
  notes: string;
  injection_suspected: boolean;
  files_read: number;
  files_total: number;
}

export interface FeatureFlagRow {
  key: string;
  enabled: boolean;
  value: Record<string, unknown> | null;
  description?: string | null;
  updated_at?: string;
  updated_by?: string | null;
  rev: number;
  kv_synced_rev?: number | null;
  kv_seed_pending?: boolean;
}

/** One line of quote_workflows.pricing.lines (the deterministic calculator's output). */
export interface QuotePricingLine {
  line_no: number;
  part_id?: string | null;
  product_name?: string;
  description?: string;
  process?: string;
  qty?: number;
  material?: { text?: string; grade?: string | null; thickness_mm?: number | null } | null;
  suggested_unit_price?: number | null;
  unit_price?: number | null;
  line_total?: number | null;
  manual?: boolean;
  manual_reasons?: string[];
  /** What a production partner asks (roadmap WP 4.1). */
  partner_cost?: LinePartnerCost;
  /** The price the margin rule makes of it (roadmap WP 4.2). */
  partner_price?: PartnerPrice;
  /** Quantities and speeds the customer can choose from (roadmap WP 2.4). */
  options?: LineOptions;
  /** This line is a quality document, not a part (roadmap WP 4.5). */
  document?: QualityDoc;
}

/** A past quote line like one of this quote. */
export interface SimilarQuoteHit {
  quote_workflow_id: string;
  line_no: number;
  score: number;
  unit_price_eur: number;
  outcome: string;
  rfq_id?: string;
  qty?: number;
}

export interface QuotePricing {
  v?: number;
  currency?: string;
  lines?: QuotePricingLine[];
  manual_lines?: number[];
  subtotal?: number;
  min_order_surcharge?: number | null;
  shipping?: number | null;
  total_net?: number | null;
  complete?: boolean;
  similar?: Array<{ line_no: number; hits: SimilarQuoteHit[] }>;
  /** Counts how often a partner's cost changed the prices of this draft; absent = never. */
  revision?: number;
  /** The amounts the quote was calculated with; the minimum counts once per quote. */
  basis?: { min_order_value: number | null; shipping_flat: number | null };
  /** What can be put on the quote and what the customer asked for; absent without the flag quote.quality_docs. */
  documents?: { available: Array<{ kind: QualityDoc; unit_price: number | null; rule_id: string | null }>; requested: QualityDoc[] };
  notes?: { summary?: string; suggestions?: Array<{ line_no: number; reason?: string }> } | null;
}

export interface QuoteWorkflowRow {
  id: string;
  rfq_id: string;
  quote_version: number;
  status: string;
  pricing?: QuotePricing | null;
  total_amount?: number | string | null;
  currency?: string;
  quote_pdf_r2_key?: string | null;
  offer_date?: string | null;
  drafts?: {
    subject?: string;
    body_text?: string;
    language?: string;
    followups?: Array<{ subject?: string; body_text?: string }>;
    closing?: { subject?: string; body_text?: string };
  } | null;
  error?: string | null;
}

/** RFQs that can get a quote started from the dashboard. */
export interface RfqStartRow {
  id: string;
  rfq_number?: string | null;
  status?: string | null;
  company_name?: string | null;
  created_at?: string;
}

/** A row of the table drafts (roadmap WP 1.2), as the Approvals page reads it. */
export interface DraftCardRow {
  id: string;
  channel: string;
  status: string;
  title: string;
  subject: string | null;
  body: string;
  version: number;
  language: string | null;
  target: string | null;
  target_url: string | null;
  details: Array<{ label: string; value: string }>;
  expires_at: string;
}
