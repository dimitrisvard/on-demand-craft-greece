// Actions of the agent dashboard pages (Phase 4) over the site's /api/agent/* endpoint (microns-site gate, then
// microns-ops). Contract: src/types/agent.ts (mirror of workers/shared/src/agent-api.ts).
//
// Rules
//   - Every request carries the signed-in user's Supabase session (fetchWithAuth, src/utils/apiAuth.ts).
//   - The pages ship before the Cloudflare API exists (Vercel answers unknown paths with the SPA shell), so no
//     action is sent before GET /api/agent/status answered 200 JSON with a valid AgentStatus: the action methods exist
//     only on the AgentApiClient that a successful probeAgentApi() returns. Any other answer (HTML, 404, 5xx, a
//     network error) means "absent"; 401 and 403 are reported as such.
//   - Request bodies are checked against the contract before they are sent; a body that fails the check is never
//     sent. Decisions use run_id + token_sha256 as read under staff RLS (never a raw token).
//   - Answers are accepted only in the contract's shapes; errors carry the endpoint's {"error": code}.
//   - Stored files are read through GET /api/agent/file?k=<key> with the key's slashes kept literally (the
//     endpoint refuses encoded slashes); keys outside the staff preview patterns, or containing '..' or a
//     backslash, are refused here too (the same rule as the site gate and microns-ops).
import { useQuery } from '@tanstack/react-query';
import { downloadWithAuth, fetchWithAuth, openInNewWindow } from '@/utils/apiAuth';
import {
  isAgentApiErrorBody,
  isAgentStatus,
  isChatContacts,
  isPhoneCalls,
  isChatQuestions,
  isDirectoryListings,
  isDecisionBodyDashboard,
  isDecisionResult,
  isFlagEditBody,
  isFlagEditResult,
  isFlagStates,
  isStartBody,
  isStartResult,
  NOTE_MAX,
  type AgentApiError,
  type AgentRunRow,
  type AgentStatus,
  type ChatContacts,
  type PhoneCalls,
  type ChatQuestions,
  type DirectoryListings,
  type DecisionBodyDashboard,
  type DecisionResult,
  type DraftCardRow,
  type FlagEditBody,
  type FlagEditResult,
  type FlagStates,
  type QuoteEdits,
  type StartBody,
  type StartResult,
} from '@/types/agent';

import {
  isMarginRulesState,
  isPartnerCostBody,
  isPartnerCostDone,
  isPartnerCostState,
  isPartnerSampleResult,
  type MarginRules,
  type MarginRulesState,
  type PartnerAskBody,
  type PartnerCostBody,
  type PartnerCostDone,
  type PartnerCostState,
} from '../../workers/shared/src/business/partner-cost';
import { isFairsAnswer, isFairsBody, type ExhibitorEntry, type FairInput, type FairsAnswer, type FairsBody } from '../../workers/shared/src/business/fairs';

export const AGENT_API_BASE = '/api/agent';

/** Keys the staff preview may read (quote and traveller PDFs, CAD outputs, stored e-mails and attachments). */
export const STAFF_FILE_KEY_RE =
  /^(quotes\/[0-9a-f-]{36}\/v\d+\/quote\.pdf|orders\/[0-9a-f-]{36}\/traveler\.pdf|nda\/[0-9a-f-]{36}\.pdf|phone-(?:recordings\/[0-9a-f-]{36}\.mp3|transcripts\/[0-9a-f-]{36}\.txt)|cad\/[0-9a-f-]{36}\/output\/[a-z_.]+|email\/[0-9a-f]{64}\/(raw\.eml|att\/[0-9]+-[A-Za-z0-9._-]{1,100}))$/;

/** Limits of approval edits (the same rules decide() applies in microns-ops). */
export const EDIT_LIMITS = Object.freeze({ priceMax: 10_000_000, noteMax: NOTE_MAX, subjectMax: 200, bodyMax: 10_000 });
const HTML_RE = /<\s*[a-zA-Z!/?]/;

export type AgentApiErrorCode = AgentApiError | 'network' | 'invalid_response' | 'invalid_body' | 'api_absent';

/** A refused or failed /api/agent/* request. */
export class AgentApiRequestError extends Error {
  constructor(
    readonly code: AgentApiErrorCode,
    readonly status: number,
    /** needs_first only: what must be done first, one sentence each. */
    readonly needs: readonly string[] = [],
  ) {
    super(`Agent API: ${code}${status ? ` (HTTP ${status})` : ''}`);
    this.name = 'AgentApiRequestError';
  }
}

export interface PreviewTarget {
  href: string;
  revoke: () => void;
}

/** The actions; obtained only from a successful probeAgentApi(). */
export interface AgentApiClient {
  readonly status: AgentStatus;
  /** True when the caller may edit agent switches (ADMIN). */
  readonly canEditFlags: boolean;
  decide(body: DecisionBodyDashboard): Promise<DecisionResult>;
  editFlag(body: FlagEditBody): Promise<FlagEditResult>;
  /** What each editable switch still needs, and this month's AI cost. */
  flagStates(): Promise<FlagStates>;
  /** Visitors of the website assistant who asked to be contacted. */
  chatContacts(): Promise<ChatContacts>;
  /** Calls of the phone assistant. */
  phoneCalls(): Promise<PhoneCalls>;
  /** What visitors asked the website assistant: topic input for articles. */
  chatQuestions(): Promise<ChatQuestions>;
  /** Our entries in supplier directories. */
  directories(): Promise<DirectoryListings>;
  start(body: StartBody): Promise<StartResult>;
  /** What can be asked from a production partner for a request, and what was asked and answered. */
  partnerCosts(rfqId: string): Promise<PartnerCostState>;
  /** Mails the partner. */
  askPartner(body: PartnerAskBody): Promise<PartnerCostDone>;
  /** Closes a partner's link. */
  cancelPartnerCost(id: string): Promise<PartnerCostDone>;
  /** The margin on a partner's cost and the minimum order value (ADMIN). */
  marginRules(): Promise<MarginRulesState>;
  saveMarginRules(rules: MarginRules): Promise<MarginRulesState>;
  /** Address of the partner page with invented data (ADMIN). */
  partnerSampleUrl(): Promise<string>;
  /** A trade fair of the radar; the same name and first day again is the same fair. Answers with its id. */
  saveFair(fair: FairInput): Promise<string>;
  /** One part of a list of exhibitors (batches() in business/fairs.ts). */
  importExhibitors(fairId: string, country: string, entries: ExhibitorEntry[]): Promise<FairsAnswer>;
  /** Saves a stored file (attachment, raw e-mail, PDF) as a download. */
  downloadFile(key: string, filename: string): Promise<void>;
  /** A stored PDF as an object URL for an in-page preview (revoke it when done). */
  previewFile(key: string, type?: string): Promise<PreviewTarget>;
  /** Opens a stored file in a new window (call from the click handler, before any await). */
  openFile(key: string, filename: string): Promise<boolean>;
}

export type AgentApiProbe =
  | { available: true; status: AgentStatus; client: AgentApiClient }
  | { available: false; reason: 'absent' | 'unauthorized' | 'forbidden' | 'error' };

function isJson(res: Response): boolean {
  return (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
}

/** True for a key the staff preview may read: no '..' or backslash, and one of the STAFF_FILE_KEY_RE patterns. */
export function isStaffFileKey(key: string): boolean {
  return !key.includes('..') && !key.includes('\\') && STAFF_FILE_KEY_RE.test(key);
}

/** GET /api/agent/file?k=<key>, slashes kept; throws for keys isStaffFileKey refuses. */
export function agentFileUrl(key: string): string {
  if (!isStaffFileKey(key)) throw new AgentApiRequestError('invalid_body', 0);
  return `${AGENT_API_BASE}/file?k=${encodeURIComponent(key).replace(/%2F/g, '/')}`;
}

async function getJson<T>(action: 'flags' | 'contacts' | 'calls' | 'chat-questions' | 'directories', accept: (x: unknown) => x is T): Promise<T> {
  return requestJson(action, { headers: { Accept: 'application/json' } }, accept);
}

async function postJson<T>(action: 'decision' | 'flag' | 'start' | 'partner-cost' | 'radar-fairs', body: unknown, accept: (x: unknown) => x is T): Promise<T> {
  return requestJson(action, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }, accept);
}

async function requestJson<T>(action: string, init: RequestInit, accept: (x: unknown) => x is T): Promise<T> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${AGENT_API_BASE}/${action}`, { ...init, cache: 'no-store' });
  } catch {
    throw new AgentApiRequestError('network', 0);
  }
  let parsed: unknown = null;
  if (isJson(res)) {
    try {
      parsed = await res.json();
    } catch {
      parsed = null;
    }
  }
  if (res.status === 200 && accept(parsed)) return parsed;
  if (res.status !== 200 && isAgentApiErrorBody(parsed)) throw new AgentApiRequestError(parsed.error, res.status, parsed.needs);
  throw new AgentApiRequestError('invalid_response', res.status);
}

async function partnerCost<T>(body: PartnerCostBody, accept: (x: unknown) => x is T): Promise<T> {
  if (!isPartnerCostBody(body)) throw new AgentApiRequestError('invalid_body', 0);
  return postJson('partner-cost', body, accept);
}

async function radarFairs(body: FairsBody): Promise<FairsAnswer> {
  if (!isFairsBody(body)) throw new AgentApiRequestError('invalid_body', 0);
  return postJson('radar-fairs', body, isFairsAnswer);
}

function createClient(status: AgentStatus): AgentApiClient {
  return {
    status,
    canEditFlags: status.principal === 'ADMIN' && status.actions.includes('flag'),
    async decide(body) {
      if (!isDecisionBodyDashboard(body)) throw new AgentApiRequestError('invalid_body', 0);
      return postJson('decision', body, isDecisionResult);
    },
    async editFlag(body) {
      if (!isFlagEditBody(body)) throw new AgentApiRequestError('invalid_body', 0);
      return postJson('flag', body, isFlagEditResult);
    },
    async flagStates() {
      return getJson('flags', isFlagStates);
    },
    async chatContacts() {
      return getJson('contacts', isChatContacts);
    },
    async phoneCalls() {
      return getJson('calls', isPhoneCalls);
    },
    async chatQuestions() {
      return getJson('chat-questions', isChatQuestions);
    },
    async directories() {
      return getJson('directories', isDirectoryListings);
    },
    async start(body) {
      if (!isStartBody(body)) throw new AgentApiRequestError('invalid_body', 0);
      return postJson('start', body, isStartResult);
    },
    partnerCosts: (rfqId) => partnerCost({ v: 1, op: 'load', rfq_id: rfqId }, isPartnerCostState),
    askPartner: (body) => partnerCost(body, isPartnerCostDone),
    cancelPartnerCost: (id) => partnerCost({ v: 1, op: 'cancel', id }, isPartnerCostDone),
    marginRules: () => partnerCost({ v: 1, op: 'margin' }, isMarginRulesState),
    saveMarginRules: (rules) => partnerCost({ v: 1, op: 'save_margin', ...rules }, isMarginRulesState),
    partnerSampleUrl: async () => (await partnerCost({ v: 1, op: 'sample' }, isPartnerSampleResult)).url,
    saveFair: async ({ name, place, country, starts_on, ends_on }) => (await radarFairs({ v: 1, op: 'create', name, place, country, starts_on, ends_on })).fair_id,
    importExhibitors: (fairId, country, entries) => radarFairs({ v: 1, op: 'import', fair_id: fairId, country, entries }),
    async downloadFile(key, filename) {
      await downloadWithAuth(agentFileUrl(key), filename);
    },
    async previewFile(key, type) {
      const url = agentFileUrl(key);
      const res = await fetchWithAuth(url, { cache: 'no-store' });
      if (!res.ok) throw new AgentApiRequestError('invalid_response', res.status);
      const loaded = await res.blob();
      const blob = type ? new Blob([loaded], { type }) : loaded;
      const href = URL.createObjectURL(blob);
      return { href, revoke: () => URL.revokeObjectURL(href) };
    },
    openFile(key, filename) {
      const url = agentFileUrl(key);
      return openInNewWindow(async () => {
        const res = await fetchWithAuth(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(`Request failed (HTTP ${res.status})`);
        const href = URL.createObjectURL(await res.blob());
        return { href, revoke: () => URL.revokeObjectURL(href) };
      }, filename);
    },
  };
}

/** GET /api/agent/status: the client when the Worker API answers as specified, else why not. */
export async function probeAgentApi(): Promise<AgentApiProbe> {
  let res: Response;
  try {
    res = await fetchWithAuth(`${AGENT_API_BASE}/status`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  } catch {
    return { available: false, reason: 'error' };
  }
  if (res.status === 401) return { available: false, reason: 'unauthorized' };
  if (res.status === 403) return { available: false, reason: 'forbidden' };
  if (res.status >= 500) return { available: false, reason: 'error' };
  if (res.status !== 200 || !isJson(res)) return { available: false, reason: 'absent' };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { available: false, reason: 'absent' };
  }
  if (!isAgentStatus(body)) return { available: false, reason: 'absent' };
  return { available: true, status: body, client: createClient(body) };
}

/** The dashboard decision body for a waiting run (no edits or note unless given and non-empty). */
export function dashboardDecision(run: Pick<AgentRunRow, 'id' | 'approval_token_sha256'>, verb: string, extra: { edits?: QuoteEdits; note?: string } = {}): DecisionBodyDashboard {
  const body: DecisionBodyDashboard = { v: 1, run_id: run.id, token_sha256: run.approval_token_sha256 ?? '', verb };
  const edits = extra.edits;
  if (edits && (edits.overrides?.length || edits.shipping !== undefined || edits.drafts || edits.options?.length || edits.documents || edits.revision !== undefined)) body.edits = edits;
  if (extra.note && extra.note.trim() !== '') body.note = extra.note.trim();
  return body;
}

/** The first edit that decide() would refuse, as a short reason, or null when every edit is acceptable. */
export function validateQuoteEdits(edits: QuoteEdits, lineCount: number): string | null {
  const seen = new Set<number>();
  for (const o of edits.overrides ?? []) {
    if (!Number.isInteger(o.line_no) || o.line_no < 1 || o.line_no > lineCount || seen.has(o.line_no)) return `Line ${o.line_no}: unknown line`;
    seen.add(o.line_no);
    if (!Number.isFinite(o.unit_price) || o.unit_price < 0 || o.unit_price > EDIT_LIMITS.priceMax) return `Line ${o.line_no}: price must be between 0 and 10,000,000`;
    if (o.note !== undefined && (o.note.length > EDIT_LIMITS.noteMax || HTML_RE.test(o.note))) return `Line ${o.line_no}: note must be plain text of at most 500 characters`;
  }
  if (edits.shipping !== undefined && (!Number.isFinite(edits.shipping) || edits.shipping < 0 || edits.shipping > EDIT_LIMITS.priceMax)) return 'Shipping must be between 0 and 10,000,000';
  const chosen = (edits.options ?? []).map((o) => o.line_no);
  if (new Set(chosen).size !== chosen.length || chosen.some((n) => n < 1 || n > lineCount)) return 'Choices: unknown line';
  const d = edits.drafts;
  if (d?.subject !== undefined && (d.subject.length > EDIT_LIMITS.subjectMax || HTML_RE.test(d.subject))) return 'Subject must be plain text of at most 200 characters';
  if (d?.body_text !== undefined && (d.body_text.length > EDIT_LIMITS.bodyMax || HTML_RE.test(d.body_text))) return 'Text must be plain text of at most 10,000 characters';
  return null;
}

/** The changed fields of a draft as edits, or undefined when nothing changed. */
export function draftEdits(draft: Pick<DraftCardRow, 'subject' | 'body'>, subject: string, body: string): QuoteEdits | undefined {
  const drafts: NonNullable<QuoteEdits['drafts']> = {};
  if (subject.trim() !== (draft.subject ?? '')) drafts.subject = subject;
  if (body !== draft.body) drafts.body_text = body;
  return Object.keys(drafts).length > 0 ? { drafts } : undefined;
}

/** True when a loaded text is at least as new as the one the card's token approves. After a change elsewhere the new
 *  token arrives before the new text; until then the old text must not be decided or copied. (A text newer than the
 *  card approves nothing: decide() shows the card again.) */
export function isCurrentText(run: Pick<AgentRunRow, 'output'>, draft: Pick<DraftCardRow, 'version'>): boolean {
  const version = run.output?.draft_version;
  return typeof version === 'number' && draft.version >= version;
}

export interface AgentErrorMessage {
  title: string;
  /** The page should reload its data (the card changed or was decided elsewhere). */
  refetch: boolean;
  /** The session expired: offer "Sign in again". */
  signIn: boolean;
}

/** The message a page shows for a failed action. */
export function describeAgentError(error: unknown): AgentErrorMessage {
  const code = error instanceof AgentApiRequestError ? error.code : 'network';
  switch (code) {
    case 'already_decided':
    case 'stale':
      return { title: 'Already decided', refetch: true, signIn: false };
    case 'verb_not_allowed':
      return { title: 'This card has changed; the list was reloaded', refetch: true, signIn: false };
    case 'not_found':
      return { title: 'Not found; it may have been decided already', refetch: true, signIn: false };
    case 'flag_off':
      return { title: 'The agent is switched off', refetch: false, signIn: false };
    case 'needs_first': {
      const needs = error instanceof AgentApiRequestError ? error.needs : [];
      return { title: `Needs first: ${needs.length > 0 ? needs.join(' ') : 'something is missing'}`, refetch: true, signIn: false };
    }
    case 'active_quote_exists':
      return { title: 'A quote is already running for this RFQ', refetch: true, signIn: false };
    case 'needs_person':
      return { title: 'This part needs a drawing and a person\'s check: quote it by hand', refetch: false, signIn: false };
    case 'unauthorized':
      return { title: 'Your session has expired. Sign in again.', refetch: false, signIn: true };
    case 'forbidden':
      return { title: 'Not allowed for your account', refetch: false, signIn: false };
    case 'rate_limited':
      return { title: 'Too many requests; try again in a minute', refetch: false, signIn: false };
    case 'invalid_body':
    case 'bad_request':
    case 'payload_too_large':
      return { title: 'The request was refused; check the values', refetch: false, signIn: false };
    case 'network':
      return { title: 'Could not reach the server', refetch: false, signIn: false };
    default:
      return { title: 'The action failed; try again', refetch: false, signIn: false };
  }
}

/** Query key of the status probe (one probe per page load, shared by the agent pages). */
export const AGENT_API_QUERY_KEY = ['agent-api-status'] as const;

/** The status probe as a query: never retried, kept for a minute, not refetched on focus. */
export function useAgentApi() {
  return useQuery({ queryKey: AGENT_API_QUERY_KEY, queryFn: probeAgentApi, retry: false, staleTime: 60_000, refetchOnWindowFocus: false });
}
