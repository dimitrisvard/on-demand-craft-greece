// QuoteWorkflow ('quote'): one instance per RFQ and quote version (id 'quote-<rfq_id>-v<n>'): CAD results, price
// draft, notes and cover e-mail, PDF, human approval, send, follow-ups and the customer's reply (won -> order).
//
//   open-run            agent_runs row (agent quote, key '<rfq_id>:v<n>'); a final run exits; prompts pinned
//   daily-cap           above value.max_runs_per_day (daily_cap): run 'skipped', no LLM call
//                       a replacement part that needs a person's check: run 'skipped' (needs_person), no quote, no LLM call
//   flag-start          agent.quote off -> run parked (flag_off) until 'agent-resumed' (7 days, then cancelled); monthly AI
//                       cost cap reached -> parked (monthly_cap) for as long as it is reached, no LLM call before
//   supersede           version > 1: the active quote of the RFQ is cancelled and its instance terminated
//   load                quote_workflows row (on_conflict rfq_id,quote_version); RFQ parts and files (no address)
//   ensure-cad          'analyse' jobs for R2-stored CAD files that have none; RfqThread.expectCadJobs/bindQuote
//   await-cad           waitForEvent('cad-done', 2 hours); on timeout the lines without geometry are priced by hand
//   drawings            'drawing_pdf' jobs for sheet-metal STEP parts (not awaited); agent.quote re-read first,
//                       because the CAD wait can last 2 hours
//   lines               quote lines from parts, files and CAD results (pricing/lines.ts)
//   similar-quotes      bge-m3 embedding of each line + Vectorize quotes-v1 query (top 5, same process and family)
//   price               pricing_rules valid at that moment (not on the day of the row: a new rule switches the old one
//                       off) + catalog_materials -> PricingV1 (pricing/calc.ts); stored on the row, with the
//                       costs partners sent when quote.partner_cost_link is on (partner-cost/quote.ts) and the prices
//                       the rule margin_on_partner_cost makes of them (roadmap WP 4.2). With quote.options on, each
//                       line also gets further quantities and express delivery (roadmap WP 2.4)
//   price-notes         quote.price_notes@v1 (staff-only review; suggestions are never applied)
//   cover-email         quote.cover_email@v3 (cover text, three follow-ups and the closing question, no prices and no dates;
//                       value.prompts can pin v2, which writes the validity date of the day of the draft, or v1, with two
//                       follow-ups and no closing question); stored in drafts
//   draft-pdf           offer PDF -> R2 quotes/<rfq_id>/v<n>/quote.pdf, pdf_sha256, status awaiting_approval. The offer is
//                       dated the day of the card it is approved on (offer_date): every card of a later day renders it
//                       again, and its 14 days count from there
//   flag-approval       shadow mode: notice card only, quote cancelled ('shadow'), nothing is sent
//   request-approval    approval card (approve / reject; edits on the dashboard travel with 'approve'). A cost that came
//                       since the last render and changed the prices is on the card and in the PDF
//   wait-quote-approved 7 days, reminder (with the prices of that day, like request-approval), 7 days; then status
//                       expired. Reject: decide() terminates the instance
//   apply-edits         approved overrides and shipping repriced on the draft's own rule basis; PDF re-rendered;
//                       approved_by / approved_via / approved_at. A quote still missing prices gets another
//                       approval round (at most 3, then cancelled 'pricing_incomplete'). When a partner's cost changed the
//                       prices after the person saw them (pricing.revision), nothing is approved: the edits are kept
//                       and a new card shows the new prices, without a limit on these rounds. The same when the approval
//                       comes on the last valid day of the offer or later: the new card has an offer dated that day
//   write-rfq           approved prices back to rfqs.parts_details, total_amount, shipping_cost (flag gate first)
//   send                an offer whose last valid day has come meanwhile (a park, a late Retry) is not sent: a new
//                       approval round. Else Resend with Idempotency-Key quote/<qwid>/send, our Message-ID, Reply-To (flag gate first)
//   record-send         provider message id read back; outbound ids, sent_at, status sent; rfqs.status 'sent';
//                       RfqThread.registerOutbound
//   index-quote         one vector per line (outcome 'open'); the quote's run closes 'succeeded'
//   follow-ups          waits for 'customer-reply' (value.follow_up_days, default 2, 3, 5 days = day 2, 5 and 10); after
//                       each wait one follow-up in the same thread (mail-out/quote-send.ts). After the last one the quote
//                       waits until the offer is no longer valid, at least the last wait again, then: expired. No follow-up
//                       goes out after the offer's validity.
//                       A follow-up or expiry that was parked (flag off) is not simply continued: its run closes, replies
//                       of that time are waited for (1 hour) and handled, and only then it is due again, in a new run
//                       (fu<k>-2, expire-2). An offer that ran out while parked gets no follow-up any more
//                       The approval of the quote covers them; with value.follow_up_confirm each one is a draft (channel
//                       quote_follow_up) that is sent when the owner taps it, and is withdrawn once it is out of date.
//                       They stop for good as soon as the customer writes something a person has to answer: only an
//                       automatic reply, or 'Ignore' on the reply card, lets them go on.
//                       Before each follow-up and before the expiry the RFQ is read again: an order for the RFQ, or
//                       rfqs.status 'approved' (the portal's Accept Quote, the dashboard), ends the quote 'won'
//                       (reason rfq_approved) with that order; nothing more is sent and no second order is created.
//                       rfqs.status 'rejected' (declined there) ends it 'lost' (rfq_declined)
//   reply-<n>           reply-check (thread, sender, contact), then quote.classify_reply@v2. Applied without asking:
//                       'lost' at confidence >= 0.8 when the reply answers one of this quote's own Message-IDs
//                       (In-Reply-To or References), its sender passed DMARC (trusted Authentication-Results, header
//                       From aligned) and From is the RFQ contact; 'question' / 'other' at >= 0.8 get a notice;
//                       'auto_reply' is ignored. Everything else waits for a human on a reply card (won / lost /
//                       counter / ignore): every 'won' (an order is created only after a person chose it), every
//                       counter-offer, low confidence, a failed check (flag dmarc_fail when the sender is not
//                       authenticated) and a reply whose text carries a delimiter of the model's data blocks
//                       (flag injection_suspected)
//   outcome             won: order-<tag> (rpc/create_order_from_quote, its own step, so a retried event send never
//                       calls it again), then agent-events 'order-created'; won / lost / counter_offer / expired:
//                       row status, Vectorize outcome update; the reason a declining customer gave goes to
//                       quote_outcomes (source 'reply'). The chosen quantities and prices of a quote with choices
//                       (quote_workflows.choice) are what the notice names and Vectorize keeps
//   closing             a lost or expired quote gets one question, with four answer links (src/outcomes/), unless the
//                       reason is known, the customer wants no further mail (said in a reply, or recorded in consents), or the request was ordered after all.
//                       With value.follow_up_confirm, when a person was in contact with the customer, or when it was not the
//                       customer who declined on the portal but the team that rejected the request, or when a rating or
//                       a case study was asked for within a day (one question a day, WP 7.4 and 7.5), it waits for the
//                       owner's tap; with the flag off it is not sent. The outcome of the quote never depends on it
// Business events (src/business/events.ts): record-send reports quote_sent, outcome-<tag> quote_won, quote_lost,
// quote_expired or quote_counter_offer. They follow the step's own writes, never throw and never add a step.
// Runs: the quote run covers draft to send; each follow-up, reply and the final expiry has its own short run
// (keys '<rfq_id>:v<n>:fu<k>', ':reply:<inbound_email_id>', ':expire', ':closing'), so no run stays 'running' while the
// Workflow waits days for the customer. Every step runs inside one try/catch: a step that throws ends in step
// 'fail-run', which puts the run the step belongs to behind a failure card (Retry restarts the instance from that
// step) and marks the quote 'failed'; a step that opens a phase run belongs to that phase run, so the closed quote
// run is never reopened. When a retried run goes back to waiting for the customer, the quote returns from 'failed'
// to 'sent' / 'follow_up'. The wait times are computed from the clock reading of the step before each wait.
// LLM steps park the run as 'budget' (gateway 429) or 'llm_unavailable' (retries used up).
// Flag: every side-effecting step re-reads agent.quote first and parks its run while the flag is off (flag-<step>):
// before CAD jobs, drawings, each model call, the PDF, the approval, write-rfq, each send and each outcome.
// Model input: untrusted text (reply, RFQ notes) only inside its delimited block with tag-like sequences
// neutralised; JSON blocks escape '<', so no value can close or open a block.
// Step results carry ids, numbers and short business fields only: e-mail texts and addresses are read by the step
// that needs them (recipient, buyer block, reply text) and never returned. A partner's note stays on the row too: a
// step that writes the pricing starts from the stored one, never from the instance's copy. Nothing here logs an
// address or a token.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig, type WorkflowTimeoutDuration } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { formatLogLine } from '../../../shared/src/http/log';
import { isWaitTimeout, request, waitWithReminder } from '../agents/approval';
import { choiceLines, quoteCard, quoteNotice, quoteReplyCard, REPLY_VERB_OUTCOME, type QuoteCardInput } from '../agents/cards/quote';
import { maskEmail, type CardV1 } from '../agents/cards/index';
import { isConfigMissing, need } from '../agents/config';
import type { DecisionEventPayload } from '../agents/decision';
import { readFlag, type AgentFlag } from '../agents/flags';
import { quoteInstanceId } from '../agents/ids';
import { loadPrompt, registerPromptSource, selectPrompt, type PromptId } from '../agents/prompts/registry';
import { MONTHLY_CAP, monthlyCapReached } from '../agents/monthly-cap';
import { addUsage, applyDailyCap, checkpointRun, closeRun, EMPTY_USAGE, failRun, isFinal, openRun, parkRun, resumeRun, type OpenRun, type UsageAcc } from '../agents/runs';
import { eventKey, quoteLostEvent, quoteWonEvent } from '../../../shared/src/business/events';
import { confirmedDocs, docOfPart, QUALITY_DOCS_FLAG, qualityDocsOf } from '../../../shared/src/business/quality-docs';
import { withoutOwnFlatPatterns } from '../../../shared/src/business/request-facts';
import { hasChoices, QUOTE_OPTIONS_FLAG, validUntilDay, type StoredChoice } from '../../../shared/src/business/quote-options';
import { isLostReason, type LostReason } from '../../../shared/src/business/quote-outcomes';
import { isPersonOnly } from '../business/replacement';
import { companyName } from '../business/company';
import { emitEvent, quoteWon } from '../business/events';
import { cadKindOf, isFinalCadStatus } from '../cad/types';
import { DbError, type Db } from '../db/postgrest';
import { cadJobsOf, enqueueCadJob, type CadJobRow } from '../db/repos/cad-jobs';
import { loadCatalog } from '../db/repos/catalog';
import { loadActiveRules } from '../db/repos/pricing';
import {
  activeQuotesOf,
  ensureQuoteWorkflow,
  getQuoteWorkflow,
  patchQuoteWorkflow,
  quotePdfKey,
  LIVE_QUOTE_STATUSES,
  QUOTE_ACTIVE_STATUSES,
  setRfqStatus,
  writeApprovedPrices,
  type QuoteStatus,
} from '../db/repos/quote-workflows';
import { createDraft, withdrawDraft } from '../drafts/index';
import { followUpDraftKey, QUOTE_FOLLOW_UP_CHANNEL } from '../drafts/quote-follow-up';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { dmarcPass, type AuthResults } from '../mail-in/auth-results';
import { parseMime } from '../mail-in/parse';
import { stripQuoted } from '../mail-in/quote-strip';
import { uuidV5 } from '../mail-in/safe-name';
import { Sha256 } from '../mail-in/sha256';
import { CLOSING_NO, isMailAddress, quoteMailText, readContact, recordQuoteMail, sendQuoteMail, type FollowUpNo, type MailText, type QuoteDrafts, type QuoteMailNo, type QuoteRef } from '../mail-out/quote-send';
import { cleanSubject } from '../mail-out/templates';
import { withdrawn } from '../orders/consent';
import { declinedOnPortal, requestState, type RequestState } from '../outcomes/request-state';
import { hasOutcome, recordOutcome } from '../outcomes/store';
import { languageOfParts, requestLanguage } from '../../../shared/src/mail/customer-messages.js';
import { DEFAULT_CONDITIONS, offerNumber, pdfLines, pdfOptions, renderQuotePdf, isoDate } from '../pdf/quote-pdf';
import { addPartnerCosts, partnerCostsFor, refreshOpenQuote, withoutPartnerNotes } from '../partner-cost/quote';
import { calculateQuote, reprice } from '../pricing/calc';
import { analysableFiles, buildLines, lineEmbeddingText, partProcess, type FileRow, type JobRow, type PartRow } from '../pricing/lines';
import { recogniseMaterial, unfoldMaterial } from '../pricing/materials';
import { rulesVersion } from '../pricing/rules';
import type { LineInput, PriceNotes, PricingV1, QuoteProcess, SimilarLine } from '../pricing/types';
import { notifyVia } from '../notify/index';
import { makePorts, type JsonSchemaObject, type LlmContent, type LlmUsage, type Ports, type QuoteVectorMeta } from '../ports/index';
import type { AgentEventV1 } from '../queues/messages';
import { normaliseMessageId } from '../replies/match';
import { DB, EMBED, LLM_CLASSIFY, LLM_EXTRACT, NOTIFY, PDF, SEND } from './steps';
import notesPrompt from '../agents/prompts/quote/price_notes.v1.md';
import notesSchema from '../agents/prompts/quote/price_notes.v1.schema.json';
import coverPrompt from '../agents/prompts/quote/cover_email.v1.md';
import coverSchema from '../agents/prompts/quote/cover_email.v1.schema.json';
import coverPromptV2 from '../agents/prompts/quote/cover_email.v2.md';
import coverSchemaV2 from '../agents/prompts/quote/cover_email.v2.schema.json';
import coverPromptV3 from '../agents/prompts/quote/cover_email.v3.md';
import coverSchemaV3 from '../agents/prompts/quote/cover_email.v3.schema.json';
import replyPrompt from '../agents/prompts/quote/classify_reply.v1.md';
import replySchema from '../agents/prompts/quote/classify_reply.v1.schema.json';
import replyPromptV2 from '../agents/prompts/quote/classify_reply.v2.md';
import replySchemaV2 from '../agents/prompts/quote/classify_reply.v2.schema.json';
import { questionRecently } from '../case-studies/eligible';

registerPromptSource('quote.price_notes@v1', notesPrompt, notesSchema as Record<string, unknown>);
registerPromptSource('quote.cover_email@v1', coverPrompt, coverSchema as Record<string, unknown>);
registerPromptSource('quote.classify_reply@v1', replyPrompt, replySchema as Record<string, unknown>);
registerPromptSource('quote.cover_email@v2', coverPromptV2, coverSchemaV2 as Record<string, unknown>);
registerPromptSource('quote.cover_email@v3', coverPromptV3, coverSchemaV3 as Record<string, unknown>);
registerPromptSource('quote.classify_reply@v2', replyPromptV2, replySchemaV2 as Record<string, unknown>);

export type { QuoteDrafts } from '../mail-out/quote-send';

export interface QuoteParams {
  v: 1;
  rfq_id: string;
  quote_version: number;
  tenant_id: string;
  trigger: 'intake' | 'dashboard' | 'revision';
  requested_by?: string;
}

export type QuoteOutcome = 'exists' | 'daily_cap' | 'cancelled' | 'shadow' | 'expired' | 'pricing_incomplete' | 'won' | 'lost' | 'counter_offer' | 'failed';

/** Return value of an instance (kept by Workflows for 30 days): ids and the outcome only. */
export interface QuoteResult {
  outcome: QuoteOutcome;
  run_id: string;
  quote_workflow_id?: string;
  order_id?: string;
  failed_step?: string;
}

export interface QuoteDeps {
  env: OpsEnv;
  ports: Ports;
  step: WorkflowStep;
}

/** Output of quote.cover_email@v1; v2 adds the third follow-up and the closing question. */
export interface CoverEmailV1 {
  language: string;
  subject: string;
  body_text: string;
  followup_1: { subject: string; body_text: string };
  followup_2: { subject: string; body_text: string };
  followup_3?: { subject: string; body_text: string };
  closing?: { subject: string; body_text: string };
}

/** Output of quote.classify_reply@v1; v2 adds the reason and the wish not to be contacted again. */
export interface ClassifyReplyV1 {
  outcome: 'won' | 'lost' | 'counter_offer' | 'question' | 'auto_reply' | 'other';
  confidence: number;
  summary: string;
  lost_reason?: string | null;
  no_further_contact?: boolean;
}

/** Thread and sender checks of a customer reply (booleans only: the sender is read when a card is made). */
export interface ReplyChecks {
  /** In-Reply-To or References names one of this quote's outbound Message-IDs. */
  in_thread: boolean;
  /** Trusted DMARC pass whose header.from is the domain of From (mail-in/auth-results.ts dmarcPass). */
  sender_authenticated: boolean;
  /** From is the RFQ's contact address (case-insensitive). */
  sender_is_contact: boolean;
}

/** What happens with a classified reply: applied directly, a notice, nothing, or a person decides on a card. */
export type ReplyRoute = 'apply' | 'notice' | 'ignore' | 'card';

/**
 * The route of a classified reply (rules in the header): only 'lost' is ever applied without a person, and only from
 * the authenticated RFQ contact in this quote's thread; 'won' and counter-offers always go to the reply card.
 */
export function replyRoute(c: { outcome: ClassifyReplyV1['outcome']; confidence: number }, checks: ReplyChecks, injectionSuspected: boolean): ReplyRoute {
  if (injectionSuspected) return 'card';
  if (c.outcome === 'won' || c.outcome === 'counter_offer') return 'card';
  if (!(c.confidence >= DIRECT_CONFIDENCE)) return 'card';
  if (c.outcome === 'lost') return checks.in_thread && checks.sender_authenticated && checks.sender_is_contact ? 'apply' : 'card';
  if (c.outcome === 'question' || c.outcome === 'other') return 'notice';
  return 'ignore';
}

const AGENT = 'quote' as const;
const FLAG = 'agent.quote' as const;
export const CAD_WAIT: WorkflowTimeoutDuration = '2 hours';
export const APPROVAL_FIRST: WorkflowTimeoutDuration = '7 days';
export const APPROVAL_SECOND: WorkflowTimeoutDuration = '7 days';
export const REPLY_CONFIRM_FIRST: WorkflowTimeoutDuration = '7 days';
export const REPLY_CONFIRM_SECOND: WorkflowTimeoutDuration = '7 days';
export const PARK_TIMEOUT: WorkflowTimeoutDuration = '7 days';
/** Days of the waits before follow-up 1, 2 and 3 (flag value.follow_up_days): day 2, 5 and 10. */
export const DEFAULT_FOLLOW_UP_DAYS: readonly number[] = Object.freeze([2, 3, 5]);
/** The version of the cover prompt that writes two follow-ups and no closing question. */
const COVER_V1 = 'quote.cover_email@v1';
/** The versions that name the validity date (from v3 on only the PDF does: its date moves with the approval card). */
const COVER_WITH_DATES: readonly string[] = [COVER_V1, 'quote.cover_email@v2'];
export const MAX_APPROVAL_ROUNDS = 3;
/** A classified reply at or above this confidence is applied without asking (counter-offers always ask). */
export const DIRECT_CONFIDENCE = 0.8;
export const REPLY_TEXT_CHARS = 6000;
export const NOTES_TEXT_CHARS = 6000;
const DAY_MS = 86_400_000;
/** After a park the customer's replies of that time come first: the dispatcher hands them over again every 10 minutes. */
const PARKED_REPLY_WAIT_MS = 3_600_000;
const BODY_MAX = 10_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const LIVE_STATUSES = LIVE_QUOTE_STATUSES;

export function isQuoteParams(p: unknown): p is QuoteParams {
  const x = p as Record<string, unknown> | null;
  return (
    typeof x === 'object' &&
    x !== null &&
    x.v === 1 &&
    typeof x.rfq_id === 'string' &&
    UUID.test(x.rfq_id) &&
    typeof x.quote_version === 'number' &&
    Number.isSafeInteger(x.quote_version) &&
    x.quote_version >= 1 &&
    typeof x.tenant_id === 'string' &&
    UUID.test(x.tenant_id) &&
    (x.trigger === 'intake' || x.trigger === 'dashboard' || x.trigger === 'revision')
  );
}

/** value.follow_up_days when it is a list of three positive numbers of days, else the default. */
export function followUpDays(value: Record<string, unknown>): number[] {
  const d = value.follow_up_days;
  if (Array.isArray(d) && d.length >= 3 && d.slice(0, 3).every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= 60)) return (d as number[]).slice(0, 3);
  return [...DEFAULT_FOLLOW_UP_DAYS];
}

/** Language of the customer texts: the intake's (or, for web requests, the form's) language when known, else from
 *  the customer's country, else 'en'. */
export function quoteLanguage(country: string | null, intakeLanguage: string | null): string {
  const hint = String(intakeLanguage ?? '').trim().toLowerCase();
  if (/^[a-z]{2}$/.test(hint)) return hint;
  const c = String(country ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const table: Array<[RegExp, string]> = [
    [/^(de|at|ch|li|germany|deutschland|austria|osterreich|switzerland|schweiz)$/, 'de'],
    [/^(gr|cy|greece|hellas|ελλαδα|cyprus)$/, 'el'],
    [/^(pl|poland|polska)$/, 'pl'],
    [/^(fr|france|be|lu)$/, 'fr'],
    [/^(it|italy|italia)$/, 'it'],
    [/^(es|spain|espana)$/, 'es'],
    [/^(nl|netherlands|nederland)$/, 'nl'],
  ];
  for (const [re, lang] of table) if (re.test(c)) return lang;
  return 'en';
}

/** Language of the cover e-mail: the offer PDF's language (customer e-mails' resolver, 14 site languages); only when
 *  that resolves to English and the intake or country names another language (e.g. Greek) is that one used. */
export function coverLanguage(country: string | null, intake: string | null, parts: unknown): string {
  const site = requestLanguage({ language: intake, partsDetails: parts, country });
  if (site !== 'en') return site;
  return quoteLanguage(country, intake ?? languageOfParts(parts));
}

/** Ends the run early with a result (not an error: the top-level catch passes it through). */
class Halt {
  constructor(readonly result: QuoteResult) {}
}

/** Error code written to the run and the quote: fixed codes and names only, never message text from elsewhere. */
export function errorCode(e: unknown): string {
  if (isConfigMissing(e)) return `config_missing: ${e.names.join(', ')}`.slice(0, 200);
  if (e instanceof DbError) return `db_error ${e.status}${e.code ? ` ${e.code}` : ''}`;
  const message = e instanceof Error ? e.message : String(e);
  const known = /^(config_missing: [A-Z0-9_, ]+|llm_[a-z0-9_]+(?:: [a-z0-9_]+)?|send_[a-z_]+(?: [0-9]+)?|[a-z_]+_missing|invalid_params|db_error [0-9]+(?: [A-Z0-9]+)?)$/.exec(message.trim());
  if (known) return known[1].slice(0, 200);
  const name = e instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(e.name) ? e.name : 'Error';
  return name === 'Error' ? 'error' : name;
}

function isLlmUnavailable(e: unknown): boolean {
  return (e instanceof Error ? e.message : String(e)).startsWith('llm_unavailable');
}

function clean(text: unknown, max: number): string {
  return String(text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

// ----- data read by the steps -----

/** RFQ columns the quote reads (no address: contact data is read by the steps that need it). */
interface RfqRow {
  id: string;
  rfq_number: string | null;
  company_name: string | null;
  country: string | null;
  customer_id: string | null;
  created_at: string | null;
  description: string | null;
  parts_details: PartRow[] | null;
  inbound_email_id: string | null;
  tenant_id: string;
  /** What the customer asked for on the quote form (roadmap WP 4.5). */
  quality_docs?: unknown;
}

async function readRfq(db: Db, rfqId: string): Promise<RfqRow> {
  const rows = await db.select<RfqRow & Record<string, unknown>>('rfqs', {
    columns: 'id,rfq_number,company_name,country,customer_id,created_at,description,parts_details,inbound_email_id,tenant_id,quality_docs',
    filters: [['id', 'eq', rfqId]],
    limit: 1,
  });
  if (!rows[0]) throw new NonRetryableError('rfq_missing');
  return rows[0];
}

/** The language the intake recorded for the RFQ's e-mail (inbound_emails.parsed.language), if any. */
async function intakeLanguage(db: Db, inboundEmailId: string | null): Promise<string | null> {
  if (!inboundEmailId) return null;
  const row = (await db.select<{ parsed: Record<string, unknown> | null }>('inbound_emails', { columns: 'parsed', filters: [['id', 'eq', inboundEmailId]], limit: 1 }))[0];
  const lang = row?.parsed?.language;
  return typeof lang === 'string' && /^[a-z]{2}$/.test(lang) ? lang : null;
}

function jobRows(jobs: readonly CadJobRow[]): JobRow[] {
  return jobs.map((j) => ({ id: j.id, rfq_file_id: j.rfq_file_id, job_type: j.job_type, status: j.status, result: j.result, error: j.error }));
}

/** SHA-256 of an R2 object, streamed (null when the object is missing). */
async function hashObject(ports: Ports, key: string): Promise<{ sha256: string; size: number } | null> {
  const object = await ports.blob.get(key);
  if (!object) return null;
  const h = new Sha256();
  let size = 0;
  const reader = object.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    h.update(value);
  }
  return { sha256: h.hex(), size };
}

// ----- model inputs (pure: the same data always gives the same content, and so the same fixture hash) -----

/** Untrusted text for a delimited block: every tag-like sequence ('<', optional '/', then a letter, '_', '!' or
 *  '?') starts with '‹' instead, so the text can neither close its own block nor open another one. */
export function neutralise(text: string): string {
  return String(text ?? '').replace(/<(?=\s*\/?\s*[A-Za-z_!?])/g, '‹');
}

/** JSON for a delimited block, '<' written as the JSON escape u+003c (same JSON value), so no string in it can
 *  close the block. */
export function blockJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** True when untrusted text carries a delimiter of the model's data blocks (the reply is then flagged
 *  injection_suspected and always decided by a person). */
export function hasBlockDelimiter(text: string): boolean {
  return /<\s*\/?\s*(untrusted_[a-z_]+|quote_lines|similar_quotes|quote|attachments?)\b/i.test(String(text ?? ''));
}

/** User content of quote.price_notes@v1. */
export function notesContent(lines: readonly LineInput[], pricing: PricingV1, notesText: string, similar: readonly SimilarLine[]): LlmContent[] {
  const table = pricing.lines.filter((l) => !l.document).map((l, i) => {
    const g = lines[i]?.geometry ?? null;
    return {
      line_no: l.line_no,
      process: l.process,
      material: l.material.grade ?? l.material.family ?? (l.material.text || null),
      thickness_mm: l.material.thickness_mm,
      qty: l.qty,
      finish: lines[i]?.finish_code ?? null,
      tolerance: lines[i]?.tolerance ?? null,
      geometry: g
        ? { flat_mm: g.flat ? [g.flat.width_mm, g.flat.height_mm] : null, bends: g.bends?.count ?? null, cut_length_mm: g.flat?.cut_length_mm ?? null, bbox_mm: g.bbox_mm ? [g.bbox_mm.x, g.bbox_mm.y, g.bbox_mm.z] : null }
        : null,
      unit_price_eur: l.unit_price,
      manual_reasons: l.manual_reasons,
    };
  });
  const hits = similar.map((s) => ({ line_no: s.line_no, hits: s.hits.map((h) => ({ unit_price_eur: h.unit_price_eur, outcome: h.outcome, score: h.score })) }));
  return [
    {
      type: 'text',
      text: [
        `<quote_lines>\n${blockJson(table)}\n</quote_lines>`,
        `<untrusted_rfq_notes>\n${neutralise(notesText.slice(0, NOTES_TEXT_CHARS))}\n</untrusted_rfq_notes>`,
        `<similar_quotes>\n${blockJson(hits)}\n</similar_quotes>`,
      ].join('\n'),
    },
  ];
}

/** Customer notes of an RFQ for the price review: the RFQ description and each part's comments. */
export function rfqNotesText(description: string | null, parts: readonly PartRow[]): string {
  const out: string[] = [];
  if (description?.trim()) out.push(clean(description, NOTES_TEXT_CHARS));
  parts.forEach((p, i) => {
    const comments = (p.original_values ?? {})['comments'];
    if (typeof comments === 'string' && comments.trim()) out.push(`Part ${i + 1}: ${clean(comments, 1000)}`);
  });
  return out.join('\n');
}

/** User content of quote.cover_email; the dates only for the versions that name them. */
export function coverContent(d: { language: string; offer_no: string; company: string | null; first_name: string | null; last_name: string | null; parts: number; dates?: { offer_date: string; valid_until: string } }): LlmContent[] {
  const quote = {
    language: d.language,
    offer_no: d.offer_no,
    company: d.company,
    contact_first_name: d.first_name,
    contact_last_name: d.last_name,
    parts: d.parts,
    ...(d.dates ?? {}),
    delivery_time: DEFAULT_CONDITIONS.delivery_time,
  };
  return [{ type: 'text', text: `<quote>\n${blockJson(quote)}\n</quote>` }];
}

/** User content of quote.classify_reply@v1. */
export function replyContent(subject: string | null, text: string): LlmContent[] {
  return [{ type: 'text', text: `<untrusted_email>\nSubject: ${neutralise(clean(subject, 300))}\n\n${neutralise(clean(text, REPLY_TEXT_CHARS))}\n</untrusted_email>` }];
}

const mailText = (f: MailText): MailText => ({ subject: cleanSubject(f.subject), body_text: clean(f.body_text, BODY_MAX) });

/** The stored drafts of a cover-email answer (one-line subjects, bounded bodies). */
export function draftsOf(v: CoverEmailV1, prompt: string): QuoteDrafts {
  return {
    language: /^[a-z]{2}$/.test(String(v.language ?? '').toLowerCase()) ? v.language.toLowerCase() : 'en',
    subject: cleanSubject(v.subject),
    body_text: clean(v.body_text, BODY_MAX),
    followups: [v.followup_1, v.followup_2, v.followup_3].flatMap((f) => (f ? [mailText(f)] : [])),
    ...(v.closing ? { closing: mailText(v.closing) } : {}),
    prompt,
  };
}

/** Vector metadata of a priced line. */
export function vectorMeta(qwid: string, rfqId: string, l: PricingV1['lines'][number], outcome: QuoteVectorMeta['outcome'], sentAtUnix: number, rulesVersion: string): QuoteVectorMeta {
  return {
    quote_workflow_id: qwid,
    rfq_id: rfqId,
    line_no: l.line_no,
    process: l.process,
    material_family: l.material.family ?? 'unknown',
    material_grade: l.material.grade ?? '',
    thickness_mm: l.material.thickness_mm ?? 0,
    qty: l.qty,
    unit_price_eur: l.unit_price ?? 0,
    line_total_eur: l.line_total ?? 0,
    outcome,
    sent_at_unix: sentAtUnix,
    rules_version: rulesVersion,
  };
}

type LlmStepResult<R> = { ok: true; value: R; usage: LlmUsage } | { ok: false; park: 'budget'; usage: LlmUsage | null };

interface RunCtx {
  id: string;
  acc: UsageAcc;
}

/** The order of a won quote. */
type ExistingOrder = Pick<RequestState, 'order_id' | 'po_number'>;

/** A phase run being opened: its key suffix and subject (a failure of the opening step goes on this run). */
interface PhaseRef {
  phase: string;
  subject?: { type: string; id: string };
}

interface Snapshot {
  qwid: string;
  /** The row was already final (cancelled, rejected, ...): the instance ends. */
  final: boolean;
  quote_date: string;
  rfq_number: string;
  company: string | null;
  country: string | null;
  inquiry_date: string;
  process: QuoteProcess | null;
  description: string | null;
  inbound_email_id: string | null;
  parts: PartRow[];
  files: FileRow[];
}

/** The production entry point: ports from the environment, then runQuote(). */
export class QuoteWorkflow extends WorkflowEntrypoint<OpsEnv, QuoteParams> {
  async run(event: Readonly<WorkflowEvent<QuoteParams>>, step: WorkflowStep): Promise<QuoteResult> {
    return runQuote(event.payload, event.instanceId, { env: this.env, ports: makePorts(this.env), step });
  }
}

export async function runQuote(p: QuoteParams, instanceId: string, d: QuoteDeps): Promise<QuoteResult> {
  if (!isQuoteParams(p) || instanceId !== quoteInstanceId(p.rfq_id, p.quote_version)) throw new NonRetryableError('invalid_params');
  const { env, ports, step } = d;
  const db = ports.db;
  const rfqId = p.rfq_id;
  const version = p.quote_version;
  const tenant = p.tenant_id;
  let current = 'open-run';
  let qwid: string | null = null;
  /** The current run (the quote run, then each phase run while it is open); the quote run once open-run returned. */
  let cur: RunCtx = { id: '', acc: { ...EMPTY_USAGE, by_step: {} } };
  /** The run the current step belongs to: a run context, or the phase run a '<phase>-run' step is opening. */
  let owner = null as RunCtx | PhaseRef | null;
  /** Follow-ups recorded so far (the waiting status of the quote is 'follow_up' once one was sent). */
  let followUps = 0;

  const run = <T>(name: string, cfg: WorkflowStepConfig, fn: () => Promise<T>, stepOwner?: RunCtx | PhaseRef): Promise<T> => {
    current = name;
    owner = stepOwner ?? cur;
    return step.do(name, cfg, fn as () => Promise<Rpc.Serializable<T>>) as Promise<T>;
  };
  const log = (outcome: string) => console.log(formatLogLine(LOG_PREFIX, 'quote', { rfq_id: rfqId, version, outcome }));

  // 0 open-run
  const opened = await run('open-run', DB, async () => {
    const flag = await readFlag(env, FLAG, tenant);
    const prompts = {
      notes: selectPrompt('quote.price_notes', flag),
      cover: selectPrompt('quote.cover_email', flag),
      reply: selectPrompt('quote.classify_reply', flag),
    };
    const r = await openRun(db, {
      agent: AGENT,
      trigger: p.trigger === 'intake' ? 'workflow' : 'dashboard',
      idempotency_key: `${rfqId}:v${version}`,
      workflow_name: 'quote',
      workflow_instance_id: instanceId,
      subject_type: 'rfq',
      subject_id: rfqId,
      prompt_version: `${prompts.notes},${prompts.cover}`,
      tenant_id: tenant,
    });
    return { run_id: r.run_id, final: isFinal(r.status), prompts, follow_up_days: followUpDays(flag.value) };
  });
  const main: RunCtx = { id: opened.run_id, acc: { ...EMPTY_USAGE, by_step: {} } };
  cur = main;
  if (opened.final) {
    log('exists');
    return { outcome: 'exists', run_id: main.id };
  }
  const prompts = opened.prompts as { notes: PromptId; cover: PromptId; reply: PromptId };

  // 0b daily-cap
  const capped = await run<boolean | 'needs_person'>('daily-cap', DB, async () => {
    // The start refuses such a request already (routes/agent-admin.ts); this holds for every other way in.
    if (await isPersonOnly(db, rfqId)) {
      await closeRun(db, main.id, { status: 'skipped', error: 'needs_person' }, main.acc);
      return 'needs_person';
    }
    return applyDailyCap(env, ports, { run_id: main.id, agent: AGENT, flag: await readFlag(env, FLAG, tenant) });
  });
  if (capped === 'needs_person') {
    log('needs_person');
    return { outcome: 'cancelled', run_id: main.id };
  }
  if (capped) {
    log('daily_cap');
    return { outcome: 'daily_cap', run_id: main.id };
  }

  // ----- helpers that need the run -----

  const patchQuote = async (patch: Parameters<typeof patchQuoteWorkflow>[2], onlyIf?: readonly QuoteStatus[]): Promise<boolean> => {
    if (!qwid) return false;
    return patchQuoteWorkflow(db, qwid, { ...patch, last_event_at: ports.clock.now().toISOString() }, onlyIf);
  };

  const sendNotice = async (card: CardV1): Promise<void> => {
    const sent = await notifyVia(env, ports, { type: card.kind === 'reply' ? 'customer_reply' : 'quote_update', content: { card }, subject: { type: 'run', id: card.run_id } });
    if (sent.outcome === 'failed') console.error(formatLogLine(LOG_PREFIX, 'notice card failed', { run_id: card.run_id }));
  };

  /** Parks the current run, waits for 'agent-resumed' and resumes it; on timeout the run is cancelled (Halt), except
   *  behind the monthly cap: there the caller checks the cap again and the run may wait on. */
  const parkAndWait = async (name: string, reason: 'flag_off' | 'budget' | 'llm_unavailable' | typeof MONTHLY_CAP): Promise<void> => {
    const ctx = cur;
    await run(`park-${name}`, DB, async () => {
      await checkpointRun(db, ctx.id, ctx.acc);
      await parkRun(db, ctx.id, reason);
      return true;
    });
    try {
      await step.waitForEvent(`resume-${name}`, { type: 'agent-resumed', timeout: PARK_TIMEOUT });
    } catch (error) {
      if (!isWaitTimeout(error)) throw error;
      if (reason !== MONTHLY_CAP) {
        await run(`park-expired-${name}`, DB, async () => {
          await closeRun(db, ctx.id, { status: 'cancelled', error: reason }, ctx.acc);
          await patchQuote({ status: 'cancelled', outcome_reason: reason }, LIVE_STATUSES);
          return true;
        });
        log('cancelled');
        throw new Halt({ outcome: 'cancelled', run_id: ctx.id, ...(qwid ? { quote_workflow_id: qwid } : {}) });
      }
    }
    await run(`resumed-${name}`, DB, async () => {
      await resumeRun(db, ctx.id, ctx.acc, ports.clock.now());
      return true;
    });
  };

  /** Re-reads agent.quote; while it is off the current run is parked (flag_off). 'start' also waits while the monthly
   *  AI cost cap is reached. Returns the mode, whether each follow-up waits for a tap, whether the run was parked, and
   *  the clock reading of the last check. */
  const flagGate = async (name: string): Promise<{ mode: AgentFlag['mode']; confirm: boolean; parked: boolean; at: number }> => {
    for (let k = 1; ; k++) {
      // '-on<k>', not '-<k>': 'flag-approval-2' and 'flag-fu1-2' are the gates of a second round, and Retry restarts by name
      const stepName = k === 1 ? `flag-${name}` : `flag-${name}-on${k}`;
      const r = await run(stepName, DB, async () => {
        const flag = await readFlag(env, FLAG, tenant);
        const over = name === 'start' && flag.enabled && (await monthlyCapReached(env, ports, FLAG, flag));
        return { enabled: flag.enabled, mode: flag.mode, confirm: flag.value.follow_up_confirm === true, over, at: ports.clock.now().getTime() };
      });
      if (r.enabled && !r.over) return { mode: r.mode, confirm: r.confirm, parked: k > 1, at: r.at };
      await parkAndWait(stepName, r.enabled ? MONTHLY_CAP : 'flag_off');
    }
  };

  /** One LLM step with the park rules of the header; `after` turns the model value into the step result. */
  const llmStep = async <V, R>(base: string, metaStep: string, cfg: WorkflowStepConfig, prompt: PromptId, input: () => Promise<LlmContent[]>, after: (value: V) => Promise<R>): Promise<R> => {
    for (let k = 1; ; k++) {
      const name = k === 1 ? base : `${base}-${k}`;
      // each model call is a side effect (cost, data to the provider): the flag is read again before every attempt
      await flagGate(k === 1 ? base : `${base}-r${k}`);
      const ctx = cur;
      let reason: 'budget' | 'llm_unavailable';
      try {
        const res = await run<LlmStepResult<R>>(name, cfg, async () => {
          const loaded = await loadPrompt(prompt);
          const user = await input();
          const r = await ports.llm.call<V>({
            prompt,
            route: loaded.entry.route,
            system: loaded.system,
            user,
            schema: loaded.schema as unknown as JsonSchemaObject,
            maxTokens: loaded.entry.max_tokens,
            meta: { agent: AGENT, run_id: ctx.id, tenant_id: tenant, step: metaStep },
          });
          if (r.ok) return { ok: true, value: await after(r.value), usage: r.usage };
          if (r.code === 'budget') return { ok: false, park: 'budget', usage: r.usage ?? null };
          if (r.retryable) throw new Error(`llm_unavailable: ${r.code}`);
          throw new NonRetryableError(`llm_${r.code}`);
        });
        if (res.usage) ctx.acc = addUsage(ctx.acc, res.usage, metaStep);
        if (res.ok) return res.value;
        reason = res.park;
      } catch (error) {
        if (!isLlmUnavailable(error)) throw error;
        reason = 'llm_unavailable';
      }
      await parkAndWait(name, reason);
    }
  };

  /** A quote that a failure marked 'failed' goes back to its waiting status once its retried run continues. */
  const restoreWaiting = async (): Promise<void> => {
    if (!qwid) return;
    await patchQuoteWorkflow(db, qwid, { status: followUps > 0 ? 'follow_up' : 'sent', error: null }, ['failed']);
  };

  /** agent_runs fields of a phase run (child of the quote run). */
  const phaseRunFields = (ref: PhaseRef): OpenRun => ({
    agent: AGENT,
    trigger: 'workflow',
    idempotency_key: `${rfqId}:v${version}:${ref.phase}`,
    workflow_name: 'quote',
    workflow_instance_id: instanceId,
    parent_run_id: main.id,
    subject_type: ref.subject?.type ?? 'quote_workflow',
    subject_id: ref.subject?.id ?? (qwid as string),
    prompt_version: prompts.reply,
    tenant_id: tenant,
  });

  /** Opens a short run of the post-send phase (follow-up, reply, expiry) and makes it current. The opening step
   *  belongs to that phase run (a failure there goes on it, never on the closed quote run); `at` is its clock
   *  reading, the base of the next wait when the phase was already over. */
  const openPhaseRun = async (name: string, key: string, subject?: { type: string; id: string }): Promise<{ ctx: RunCtx; final: boolean; at: number }> => {
    const ref: PhaseRef = { phase: key, ...(subject ? { subject } : {}) };
    const r = await run(
      `${name}-run`,
      DB,
      async () => {
        const o = await openRun(db, phaseRunFields(ref));
        const final = isFinal(o.status);
        if (!final) await restoreWaiting();
        return { run_id: o.run_id, final, at: ports.clock.now().getTime() };
      },
      ref,
    );
    const ctx: RunCtx = { id: r.run_id, acc: { ...EMPTY_USAGE, by_step: {} } };
    cur = ctx;
    return { ctx, final: r.final, at: r.at };
  };

  try {
    await flagGate('start');

    // 1 supersede (a new version replaces the active one)
    if (version > 1) {
      await run('supersede', DB, async () => {
        const active = await activeQuotesOf(db, rfqId, version);
        for (const q of active) {
          await patchQuoteWorkflow(db, q.id, { status: 'cancelled', outcome_reason: `superseded_by_v${version}`, last_event_at: ports.clock.now().toISOString() }, LIVE_STATUSES);
          try {
            if (env.QUOTE) await (await env.QUOTE.get(q.workflow_instance_id)).terminate();
          } catch {
            // the earlier instance has already ended
          }
        }
        return { cancelled: active.map((q) => q.id) };
      });
    }

    // 2 load
    const snap = await run<Snapshot>('load', DB, async () => {
      const row = await ensureQuoteWorkflow(db, { tenant_id: tenant, rfq_id: rfqId, quote_version: version, workflow_instance_id: instanceId });
      const rfq = await readRfq(db, rfqId);
      const stored = await db.select<FileRow & { source: string | null; file_path: string } & Record<string, unknown>>('rfq_files', {
        columns: 'id,file_name,file_path,part_id,r2_key,sha256,content_type,file_type,file_size,source',
        filters: [['rfq_id', 'eq', rfqId]],
        order: [{ column: 'created_at', ascending: true }],
        limit: 200,
      });
      // Until December 2026 a reorder copied the patterns of our own old nesting too. Some are wrong: no price comes from them.
      const files = withoutOwnFlatPatterns(stored, Array.isArray(rfq.parts_details) ? rfq.parts_details : []);
      const final = !(LIVE_STATUSES as readonly string[]).includes(row.status);
      if (!final) await patchQuoteWorkflow(db, row.id, { current_step: 'load' });
      return {
        qwid: row.id,
        final,
        quote_date: row.created_at,
        rfq_number: rfq.rfq_number ?? `RFQ-${rfqId.slice(0, 8)}`,
        company: companyName(rfq.company_name),
        country: rfq.country,
        inquiry_date: rfq.created_at ?? row.created_at,
        process: row.process,
        description: rfq.description,
        inbound_email_id: rfq.inbound_email_id,
        // The documents of an earlier version are its own lines; this version starts from what was asked for.
        parts: (Array.isArray(rfq.parts_details) ? rfq.parts_details : []).filter((x) => docOfPart(x) === null),
        files: files.map((f) => ({ id: f.id, file_name: f.file_name, part_id: f.part_id, r2_key: f.r2_key, sha256: f.sha256, content_type: f.content_type, file_type: f.file_type ?? null, file_size: f.file_size ?? null })),
      };
    });
    qwid = snap.qwid;
    if (snap.final) {
      log('cancelled');
      return { outcome: 'cancelled', run_id: main.id, quote_workflow_id: qwid };
    }
    const offerNo = offerNumber(snap.rfq_number, version);
    /** The date on the offer PDF of the last card (YYYY-MM-DD); the validity counts from it. */
    let offerDate = isoDate(new Date(snap.quote_date));
    const today = (): string => isoDate(ports.clock.now());
    /** On its last valid day an offer is no longer sent: a new card with a new date asks again. */
    const ranOut = (): boolean => today() >= validUntilDay(offerDate);

    // 3 ensure-cad
    await flagGate('ensure-cad');
    const cad = await run('ensure-cad', DB, async () => {
      const jobs = await cadJobsOf(db, { rfq_id: rfqId });
      const covered = new Set(jobs.filter((j) => j.job_type === 'analyse' && j.rfq_file_id).map((j) => j.rfq_file_id as string));
      const created: string[] = [];
      for (const f of analysableFiles(snap.files).filter((x) => !covered.has(x.id))) {
        const object = f.sha256 && f.file_size ? { sha256: f.sha256, size: f.file_size } : await hashObject(ports, f.r2_key as string);
        if (!object) continue;
        const part = snap.parts.find((x) => x.id && x.id === f.part_id) ?? (snap.parts.length === 1 ? snap.parts[0] : undefined);
        const process = (part ? partProcess(part) : null) ?? snap.process ?? 'mixed';
        const material = recogniseMaterial(String((part?.original_values ?? {})['materialLabel'] ?? (part?.original_values ?? {})['material'] ?? ''));
        const thickness = Number(String((part?.original_values ?? {})['thickness'] ?? '').replace(',', '.'));
        const job = await enqueueCadJob(env, db, {
          tenant_id: tenant,
          rfq_id: rfqId,
          rfq_file_id: f.id,
          quote_workflow_id: snap.qwid,
          job_type: 'analyse',
          input: { r2_key: f.r2_key as string, sha256: object.sha256, content_type: f.content_type ?? f.file_type ?? 'application/octet-stream', size_bytes: object.size, file_name: f.file_name },
          params: { material: unfoldMaterial(material.family), thickness_override: Number.isFinite(thickness) && thickness > 0 ? thickness : 0, k_factor_override: 0, drawing_size: 'A3', process },
          requested_by_run_id: main.id,
        });
        created.push(job.job_id);
      }
      const all = await cadJobsOf(db, { rfq_id: rfqId });
      const pending = all.filter((j) => j.job_type === 'analyse' && !isFinalCadStatus(j.status)).map((j) => j.id);
      need(env, 'RFQ_THREAD');
      const thread = env.RFQ_THREAD.get(env.RFQ_THREAD.idFromName(rfqId)) as unknown as { expectCadJobs(ids: string[]): Promise<void>; bindQuote(i: string, q: string): Promise<void> };
      if (pending.length) await thread.expectCadJobs(pending);
      await thread.bindQuote(instanceId, snap.qwid);
      await patchQuoteWorkflow(db, snap.qwid, { status: pending.length ? 'cad_pending' : 'pricing', current_step: 'ensure-cad' }, LIVE_STATUSES);
      return { created, pending };
    });

    // 4 await-cad
    if (cad.pending.length) {
      try {
        await step.waitForEvent('await-cad', { type: 'cad-done', timeout: CAD_WAIT });
      } catch (error) {
        if (!isWaitTimeout(error)) throw error;
      }
    }

    // 5 drawings (not awaited); the CAD wait can last hours, so the flag is read again first
    await flagGate('drawings');
    await run('drawings', DB, async () => {
      const jobs = await cadJobsOf(db, { rfq_id: rfqId });
      const haveDrawing = new Set(jobs.filter((j) => j.job_type === 'drawing_pdf').map((j) => j.input_sha256));
      const out: string[] = [];
      for (const j of jobs) {
        const params = j.params as CadJobRow['params'] & { process?: string };
        if (j.job_type !== 'analyse' || j.status !== 'succeeded' || !j.result?.flat || haveDrawing.has(j.input_sha256)) continue;
        if (cadKindOf(j.input_r2_key) !== 'step' || !['sheet_metal', 'mixed'].includes(String(params.process))) continue;
        const file = snap.files.find((f) => f.id === j.rfq_file_id);
        const job = await enqueueCadJob(env, db, {
          tenant_id: tenant,
          rfq_id: rfqId,
          rfq_file_id: j.rfq_file_id,
          quote_workflow_id: snap.qwid,
          job_type: 'drawing_pdf',
          input: { r2_key: j.input_r2_key, sha256: j.input_sha256, content_type: file?.content_type ?? 'application/step', size_bytes: file?.file_size ?? 0, file_name: file?.file_name ?? 'part.step' },
          params: { ...(params as Record<string, unknown>), drawing_size: 'A3' } as never,
          requested_by_run_id: main.id,
        });
        haveDrawing.add(j.input_sha256);
        out.push(job.job_id);
      }
      return { job_ids: out };
    });

    // 6 lines
    const lines = await run<LineInput[]>('lines', DB, async () => buildLines({ parts: snap.parts, files: snap.files, jobs: jobRows(await cadJobsOf(db, { rfq_id: rfqId })), quoteProcess: snap.process }));

    // 7 similar-quotes
    const sim = await run('similar-quotes', EMBED, async () => {
      const eligible = lines.filter((l) => (l.process === 'sheet_metal' || l.process === 'cnc') && l.family);
      if (!eligible.length) return { similar: [] as SimilarLine[], usage: null };
      const { vectors, usage } = await ports.embed.embed(eligible.map(lineEmbeddingText), { agent: AGENT, run_id: main.id, tenant_id: tenant, step: 'similar-quotes' });
      const similar: SimilarLine[] = [];
      for (let i = 0; i < eligible.length; i++) {
        const l = eligible[i];
        const base: Record<string, unknown> = { process: { $eq: l.process }, material_family: { $eq: l.family } };
        const narrow = l.thickness_mm !== null ? { ...base, thickness_mm: { $gte: l.thickness_mm - 0.5, $lte: l.thickness_mm + 0.5 } } : base;
        let hits = await ports.vector.query(tenant, vectors[i], { topK: 5, filter: narrow });
        if (hits.length < 2 && narrow !== base) hits = await ports.vector.query(tenant, vectors[i], { topK: 5, filter: base });
        similar.push({
          line_no: l.line_no,
          hits: hits
            .filter((h) => h.metadata.quote_workflow_id !== snap.qwid)
            .map((h) => ({ quote_workflow_id: h.metadata.quote_workflow_id, line_no: h.metadata.line_no, score: Math.round(h.score * 10000) / 10000, unit_price_eur: h.metadata.unit_price_eur, outcome: h.metadata.outcome, rfq_id: h.metadata.rfq_id, qty: h.metadata.qty })),
        });
      }
      return { similar, usage };
    });
    if (sim.usage) main.acc = addUsage(main.acc, sim.usage, 'similar-quotes');

    // 8 price
    const draft = await run<PricingV1>('price', DB, async () => {
      const [rules, catalog, costs] = await Promise.all([loadActiveRules(db, tenant, ports.clock.now()), loadCatalog(db, tenant), partnerCostsFor(env, db, rfqId, tenant)]);
      const options = (await readFlag(env, QUOTE_OPTIONS_FLAG, tenant)).enabled;
      const docs = await readFlag(env, QUALITY_DOCS_FLAG, tenant);
      const documents = docs.enabled ? { confirmed: confirmedDocs(docs.value), requested: qualityDocsOf((await readRfq(db, rfqId)).quality_docs) } : undefined;
      const pricing = calculateQuote({ lines, rules, catalog, rules_version: await rulesVersion(rules), country: snap.country, partner_costs: costs ?? [], options, documents });
      pricing.similar = sim.similar;
      await patchQuoteWorkflow(db, snap.qwid, { pricing, total_amount: pricing.total_net, status: 'pricing', current_step: 'price' }, LIVE_STATUSES);
      return withoutPartnerNotes(pricing);
    });

    // 9 price-notes (staff only)
    const notes = await llmStep<PriceNotes, PriceNotes>('price-notes', 'price-notes', LLM_EXTRACT, prompts.notes, async () => notesContent(lines, draft, rfqNotesText(snap.description, snap.parts), sim.similar), async (v) => ({
      assumptions: v.assumptions.slice(0, 8).map((x) => clean(x, 300)),
      risks: v.risks.slice(0, 8).map((x) => clean(x, 300)),
      suggestions: v.suggestions.slice(0, 20).filter((s) => draft.lines.some((l) => l.line_no === s.line_no)).map((s) => ({ ...s, reason: clean(s.reason, 300) })),
      injection_suspected: v.injection_suspected === true,
    }));
    let pricing: PricingV1 = { ...draft, notes };

    // 10 cover-email (texts stored on the row, not in the step result)
    const cover = await llmStep<CoverEmailV1, { language: string }>(
      'cover-email',
      'cover-email',
      LLM_EXTRACT,
      prompts.cover,
      async () => {
        const contact = await readContact(db, rfqId);
        return coverContent({
          // Same language as the offer PDF (requestLanguage), so cover e-mail and PDF never differ. A language the site
          // does not have (Greek, from the intake or the country) still gets a cover e-mail in it; the PDF is English then.
          language: coverLanguage(snap.country, await intakeLanguage(db, snap.inbound_email_id), snap.parts),
          offer_no: offerNo,
          company: companyName(contact.company),
          first_name: contact.first_name,
          last_name: contact.last_name,
          parts: lines.length,
          ...(COVER_WITH_DATES.includes(prompts.cover) ? { dates: { offer_date: offerDate, valid_until: validUntilDay(offerDate) } } : {}),
        });
      },
      async (v) => {
        const drafts = draftsOf(v, prompts.cover);
        await patchQuoteWorkflow(db, snap.qwid, { drafts: drafts as unknown as Record<string, unknown> });
        return { language: drafts.language };
      },
    );

    // 11 draft-pdf
    const renderStore = async (pr: PricingV1, date: string): Promise<{ pdf_sha256: string; pages: number }> => {
      const contact = await readContact(db, rfqId);
      const name = [contact.first_name, contact.last_name].filter(Boolean).join(' ') || null;
      // The offer PDF is in the customer's language, by the customer e-mails' resolver: the intake language (e-mail
      // requests), the language the quote form stored with the parts, the country's, English (rebuild step fix-pdf).
      const language = requestLanguage({ language: await intakeLanguage(db, snap.inbound_email_id), partsDetails: snap.parts, country: snap.country ?? contact.country });
      const pdf = await renderQuotePdf({
        offer_no: offerNo,
        date: new Date(`${date}T00:00:00.000Z`),
        inquiry_date: new Date(snap.inquiry_date),
        buyer: { company: contact.company, name, address_lines: contact.address_lines, country: contact.country, phone: contact.phone, email: contact.email },
        lines: pdfLines(pr, language),
        options: pdfOptions(pr),
        subtotal: pr.subtotal + (pr.min_order_surcharge ?? 0),
        shipping: pr.shipping,
        total_net: pr.total_net,
        vat_mode: pr.vat.mode,
        language,
      });
      await ports.blob.put(quotePdfKey(rfqId, version), pdf.bytes.buffer.slice(pdf.bytes.byteOffset, pdf.bytes.byteOffset + pdf.bytes.byteLength) as ArrayBuffer, { contentType: 'application/pdf', sha256: pdf.sha256 });
      return { pdf_sha256: pdf.sha256, pages: pdf.pages };
    };
    /** The pricing on the row: attachToOpenQuote() may have changed it since this instance wrote it. */
    const storedPricing = async (): Promise<PricingV1> => {
      const stored = (await getQuoteWorkflow(db, snap.qwid))?.pricing;
      return stored && Array.isArray(stored.lines) ? stored : pricing;
    };

    await flagGate('draft-pdf');
    const firstPdf = await run('draft-pdf', PDF, async () => {
      // A cost that came since the step 'price' counts. The pricing is written before the render: a cost that comes
      // meanwhile changes the row, and request-approval sees that.
      const latest = await addPartnerCosts(env, db, rfqId, tenant, { ...(await storedPricing()), notes }, ports.clock.now());
      await patchQuoteWorkflow(db, snap.qwid, { pricing: latest, total_amount: latest.total_net }, LIVE_STATUSES);
      const offer_date = today();
      const r = await renderStore(latest, offer_date);
      await patchQuoteWorkflow(db, snap.qwid, { quote_pdf_r2_key: quotePdfKey(rfqId, version), pdf_sha256: r.pdf_sha256, offer_date, current_step: 'draft-pdf' }, LIVE_STATUSES);
      return { ...r, offer_date, pricing: withoutPartnerNotes(latest) };
    });
    pricing = firstPdf.pricing ?? pricing;
    let pages = firstPdf.pages;
    offerDate = firstPdf.offer_date ?? offerDate;

    const days = opened.follow_up_days as number[];
    const asksReason = prompts.cover !== COVER_V1;
    const followUpNos: readonly FollowUpNo[] = asksReason ? [1, 2, 3] : [1, 2];

    interface Shown {
      pricing: PricingV1;
      pages: number;
      offer_date: string;
    }

    /** What the next card shows: the draft on the row with every cost that came, and the PDF of its prices, dated today. The caller
     *  takes it over from the step's result, once the card is out. */
    const latestDraft = async (): Promise<Shown> => {
      await refreshOpenQuote(env, db, rfqId, tenant, ports.clock.now());
      const stored = await storedPricing();
      const offer_date = today();
      if ((stored.revision ?? 0) === (pricing.revision ?? 0) && offer_date === offerDate) return { pricing: withoutPartnerNotes(stored), pages, offer_date };
      const pdf = await renderStore(stored, offer_date);
      await patchQuote({ pdf_sha256: pdf.pdf_sha256, offer_date }, LIVE_STATUSES);
      return { pricing: withoutPartnerNotes(stored), pages: pdf.pages, offer_date };
    };

    const cardInput = (variant: QuoteCardInput['variant'], { pricing, pages, offer_date }: Shown, confirm: boolean): QuoteCardInput => {
      const hits = (pricing.similar ?? []).flatMap((s) => s.hits);
      return {
        run_id: main.id,
        site_origin: env.SITE_ORIGIN,
        rfq_number: snap.rfq_number,
        version,
        company: snap.company,
        country: snap.country,
        pricing,
        notes: pricing.notes ? { assumptions: pricing.notes.assumptions.length, risks: pricing.notes.risks.length, suggestions: pricing.notes.suggestions.length, injection_suspected: pricing.notes.injection_suspected } : null,
        similar: { lines: hits.length, won: hits.filter((h) => h.outcome === 'won').length, lost: hits.filter((h) => h.outcome === 'lost').length },
        pdf_pages: pages,
        valid_until: validUntilDay(offer_date),
        follow_ups: { days: followUpNos.map((k) => days.slice(0, k).reduce((sum, d) => sum + d, 0)), closing: asksReason, confirm },
        variant,
      };
    };

    const ref: QuoteRef = { rfq_id: rfqId, rfq_number: snap.rfq_number, version, quote_workflow_id: snap.qwid };

    /** Sends quote mail k (mail-out/quote-send.ts) and returns the provider id. */
    const sendMail = async (k: QuoteMailNo): Promise<{ provider_id: string }> => {
      const r = await sendQuoteMail({ env, ports }, ref, k);
      ports.events.point({ event: 'send', run_id: cur.id, agent: AGENT, step: k === 0 ? 'send' : k === CLOSING_NO ? 'closing' : `follow-up-${k}`, outcome: r.ok ? 'ok' : `error_${r.status}`, tenant_id: tenant, workflow_instance_id: instanceId });
      if (r.ok) return { provider_id: r.provider_id };
      if (r.retryable) throw new Error(`send_unavailable ${r.status}`);
      throw new NonRetryableError(`send_failed ${r.status}`);
    };

    // 12-15 approval rounds, each followed by write-rfq and send; an offer that ran out before the send starts another round
    let sendTry = 1;
    let sent: { provider_id: string };
    let incomplete = 0;
    let variant: QuoteCardInput['variant'] = 'first';
    for (let round = 1; ; round++) {
      const sfx = round === 1 ? '' : `-${round}`;
      const { mode, confirm } = await flagGate(`approval${sfx}`);
      if (mode === 'shadow') {
        await run('shadow-close', NOTIFY, async () => {
          await sendNotice(quoteNotice({ run_id: main.id, site_origin: env.SITE_ORIGIN, rfq_number: snap.rfq_number, version, company: snap.company, country: snap.country, text: 'Draft ready (shadow mode): nothing was sent', lines: [{ label: 'Total net', value: pricing.total_net === null ? 'open' : `EUR ${pricing.total_net.toFixed(2)}` }] }));
          await patchQuote({ status: 'cancelled', outcome_reason: 'shadow' }, LIVE_STATUSES);
          await closeRun(db, main.id, { status: 'succeeded', output: { quote_workflow_id: snap.qwid, mode: 'shadow', lines: pricing.lines.length, manual_lines: pricing.manual_lines.length } }, main.acc);
          return true;
        });
        log('shadow');
        return { outcome: 'shadow', run_id: main.id, quote_workflow_id: snap.qwid };
      }
      const asked = await run(`request-approval${sfx}`, NOTIFY, async () => {
        await checkpointRun(db, main.id, main.acc);
        const shown = await latestDraft();
        const r = await request(env, ports, { run_id: main.id, card: quoteCard(cardInput(variant, shown, confirm)) }, { output: { line_count: shown.pricing.lines.length, quote_workflow_id: snap.qwid } });
        await patchQuote({ status: 'awaiting_approval', current_step: 'request-approval' }, LIVE_STATUSES);
        return { telegram_message_id: r.telegram_message_id, ...shown };
      });
      const seen = (shown: Partial<Shown>): void => {
        pricing = shown.pricing ?? pricing;
        pages = shown.pages ?? pages;
        offerDate = shown.offer_date ?? offerDate;
      };
      seen(asked);
      const waited = await waitWithReminder<DecisionEventPayload, Shown>(
        step,
        {
          run_id: main.id,
          type: 'quote-approved',
          first: APPROVAL_FIRST,
          second: APPROVAL_SECOND,
          prepare: latestDraft,
          card: (shown) => quoteCard(cardInput('reminder', shown ?? { pricing, pages, offer_date: offerDate }, confirm)),
          onReminded: seen,
          onTimeout: async () => {
            await run(`approval-expired${sfx}`, DB, async () => {
              await patchQuote({ status: 'expired', outcome_reason: 'approval_timeout' }, LIVE_STATUSES);
              await closeRun(db, main.id, { status: 'cancelled', error: 'approval_timeout' }, main.acc);
              return true;
            });
          },
        },
        { env, ports },
      );
      if ('timedOut' in waited) {
        log('expired');
        return { outcome: 'expired', run_id: main.id, quote_workflow_id: snap.qwid };
      }
      const decision = waited.event;
      const applied = await run(`apply-edits${sfx}`, PDF, async () => {
        // The prices on the row, with every cost that came. An approval counts only for the prices the person saw:
        // those of the editor (which names its revision, none being the first), or of the card when he decided there.
        const stored = await storedPricing();
        const revision = stored.revision ?? 0;
        const unseen = revision !== (decision.revision ?? (decision.channel === 'dashboard' ? 0 : (pricing.revision ?? 0)));
        const outdated = ranOut();
        const edited = decision.overrides?.length || decision.shipping !== undefined || decision.options?.length || decision.documents ? reprice(stored, { overrides: decision.overrides, shipping: decision.shipping, options: decision.options, documents: decision.documents }) : stored;
        let rendered: { pdf_sha256: string; pages: number } | null = null;
        if (edited !== stored || revision !== (pricing.revision ?? 0)) rendered = await renderStore(edited, offerDate);
        if (decision.drafts && (decision.drafts.subject !== undefined || decision.drafts.body_text !== undefined)) {
          const row = await getQuoteWorkflow(db, snap.qwid);
          const stored = (row?.drafts ?? {}) as unknown as QuoteDrafts;
          const merged: QuoteDrafts = {
            ...stored,
            subject: decision.drafts.subject !== undefined ? cleanSubject(decision.drafts.subject) : stored.subject,
            body_text: decision.drafts.body_text !== undefined ? clean(decision.drafts.body_text, BODY_MAX) : stored.body_text,
            edited_by: decision.actor,
          };
          await patchQuoteWorkflow(db, snap.qwid, { drafts: merged as unknown as Record<string, unknown> });
        }
        const via = decision.channel === 'telegram' || decision.channel === 'dashboard' || decision.channel === 'mcp' ? decision.channel : null;
        await patchQuoteWorkflow(db, snap.qwid, {
          pricing: edited,
          total_amount: edited.total_net,
          ...(rendered ? { pdf_sha256: rendered.pdf_sha256 } : {}),
          status: edited.complete && !unseen && !outdated ? 'approved' : 'awaiting_approval',
          ...(unseen || outdated
            ? {}
            : {
                approved_by: /^(user:[0-9a-f-]{36}|telegram:-?[0-9]+)$/.test(decision.actor) ? decision.actor : null,
                approved_via: via,
                approved_at: ports.clock.now().toISOString(),
              }),
          current_step: 'apply-edits',
          last_event_at: ports.clock.now().toISOString(),
        }, LIVE_STATUSES);
        await checkpointRun(db, main.id, main.acc, { output: { quote_workflow_id: snap.qwid, approved: !unseen && !outdated, complete: edited.complete } });
        return { pricing: withoutPartnerNotes(edited), pages: rendered?.pages ?? pages, unseen, outdated };
      });
      pricing = applied.pricing;
      pages = applied.pages;
      if (applied.unseen) {
        variant = 'repriced';
        continue;
      }
      if (applied.outdated) {
        variant = 'outdated';
        continue;
      }
      if (pricing.complete) {
        const nth = sendTry === 1 ? '' : `-${sendTry}`;
        // 14 write-rfq
        await flagGate(`write-rfq${nth}`);
        await run(`write-rfq${nth}`, DB, async () => {
          const rfq = await readRfq(db, rfqId);
          await writeApprovedPrices(db, rfqId, Array.isArray(rfq.parts_details) ? rfq.parts_details : [], pricing, await uuidV5(rfqId, `quote-surcharge:v${version}`), ports.clock.now());
          return true;
        });
        // 15 send
        await flagGate(`send${nth}`);
        const mail = await run<{ provider_id: string; outdated?: undefined } | { outdated: true }>(`send${nth}`, SEND, async () => {
          if (!ranOut()) return sendMail(0);
          await patchQuote({ status: 'awaiting_approval', approved_by: null, approved_via: null, approved_at: null }, LIVE_STATUSES);
          return { outdated: true };
        });
        if (!mail.outdated) {
          sent = mail;
          break;
        }
        sendTry++;
        variant = 'outdated';
        continue;
      }
      variant = 'incomplete';
      if (++incomplete >= MAX_APPROVAL_ROUNDS) {
        await run('pricing-incomplete', DB, async () => {
          await patchQuote({ status: 'cancelled', outcome_reason: 'pricing_incomplete' }, LIVE_STATUSES);
          await closeRun(db, main.id, { status: 'cancelled', error: 'pricing_incomplete' }, main.acc);
          return true;
        });
        log('pricing_incomplete');
        return { outcome: 'pricing_incomplete', run_id: main.id, quote_workflow_id: snap.qwid };
      }
    }

    const recordMail = (k: QuoteMailNo, providerId: string): Promise<{ sent_at: string }> => recordQuoteMail({ env, ports }, ref, k, providerId);

    /** The follow-up or closing question that waits for the owner's tap (value.follow_up_confirm), if any. */
    let openDraft: FollowUpNo | null = null;

    /** Puts mail k before the owner instead of sending it. */
    const askOwner = async (k: FollowUpNo | typeof CLOSING_NO): Promise<{ draft_id: string }> => {
      const row = await getQuoteWorkflow(db, snap.qwid);
      const drafts = row?.drafts as unknown as QuoteDrafts | null;
      const text = quoteMailText(drafts, k);
      if (!text) throw new NonRetryableError('drafts_missing');
      const contact = await readContact(db, rfqId);
      const made = await createDraft(env, ports, {
        channel: QUOTE_FOLLOW_UP_CHANNEL,
        source: AGENT,
        dedupe_key: followUpDraftKey(snap.qwid, k),
        title: `${snap.rfq_number} v${version} · ${k === CLOSING_NO ? 'question after the quote' : `follow-up ${k}`}`,
        subject: text.subject,
        body: text.body_text,
        ...(contact.email ? { target: [snap.company, maskEmail(contact.email)].filter(Boolean).join(' · ') } : {}),
        language: drafts?.language,
        details: k === CLOSING_NO ? [{ label: 'Added below the text', value: 'four answer links (price, delivery time, other supplier, project stopped) and the closing line' }] : [],
        subject_type: 'rfq',
        subject_id: rfqId,
        meta: { quote_workflow_id: snap.qwid, k },
        parent_run_id: cur.id,
        tenant_id: tenant,
      });
      return { draft_id: made.draft_id };
    };

    /** Takes back the follow-up that still waits for a tap: the customer wrote, or the next step of the quote is due. */
    const withdrawOpenDraft = async (): Promise<void> => {
      if (openDraft === null) return;
      const k = openDraft;
      openDraft = null;
      await run(`fu${k}-withdraw`, DB, async () => withdrawDraft(ports, QUOTE_FOLLOW_UP_CHANNEL, followUpDraftKey(snap.qwid, k), 'No longer needed'));
    };

    // 16 record-send
    const recorded = await run('record-send', DB, async () => {
      const r = await recordMail(0, sent.provider_id);
      await setRfqStatus(db, rfqId, 'sent');
      await emitEvent(env, db, { type: 'quote_sent', subject_type: 'rfq', subject_id: rfqId, payload: { quote_workflow_id: snap.qwid, version, total_net: pricing.total_net }, key: eventKey('quote_sent', rfqId, version) });
      return r;
    });
    const sentAtUnix = Math.floor(Date.parse(recorded.sent_at) / 1000);

    /** What was ordered from a quote with choices. */
    const chosen = async (): Promise<StoredChoice | null> => (await getQuoteWorkflow(db, snap.qwid))?.choice ?? null;

    /** Upserts one vector per priced line with the outcome; returns the embedding usage. */
    const indexLines = async (outcome: QuoteVectorMeta['outcome'], ctx: RunCtx, stepName: string) => {
      const choice = outcome === 'won' ? await chosen() : null;
      const priced = pricing.lines.filter((l) => l.unit_price !== null && !l.document).map((l) => {
        const c = choice?.lines.find((x) => x.line_no === l.line_no);
        return c ? { ...l, qty: c.qty, unit_price: c.unit_price, line_total: c.line_total } : l;
      });
      if (!priced.length) return null;
      const texts = priced.map((l) => lineEmbeddingText(lines.find((x) => x.line_no === l.line_no) as LineInput));
      const { vectors, usage } = await ports.embed.embed(texts, { agent: AGENT, run_id: ctx.id, tenant_id: tenant, step: stepName });
      await ports.vector.upsert(
        tenant,
        priced.map((l, i) => ({ id: `${snap.qwid}:${l.line_no}`, values: vectors[i], metadata: vectorMeta(snap.qwid, rfqId, l, outcome, sentAtUnix, pricing.rules_version) })),
      );
      return usage;
    };

    // 17 index-quote, then the quote run closes (its clock reading is the time base of the first wait)
    const indexed = await run('index-quote', EMBED, async () => indexLines('open', main, 'index-quote'));
    if (indexed) main.acc = addUsage(main.acc, indexed, 'index-quote');
    const closedAt = await run('close-send', DB, async () => {
      await closeRun(db, main.id, { status: 'succeeded', output: { quote_workflow_id: snap.qwid, sent: true, lines: pricing.lines.length, total_net: pricing.total_net } }, main.acc);
      await restoreWaiting();
      return ports.clock.now().getTime();
    });

    /** The RFQ accepted or declined outside this quote's e-mails (the portal, the dashboard). */
    const decidedElsewhere = (name: string): Promise<RequestState> => run(name, DB, () => requestState(db, rfqId));

    /**
     * Final outcome of the quote under the current phase run: flag gate; for 'won' the order (order-<tag>, its own
     * step, so a retried outcome step never calls the RPC again) unless the RFQ was accepted elsewhere (`existing`:
     * that order is kept, none is created and no event is sent, the dispatcher starts post-order for it); row
     * status, notice, vectors, run closed.
     */
    const finalise = async (tag: string, outcome: 'won' | 'lost' | 'counter_offer' | 'expired', reason: string, o: { existing?: ExistingOrder; lost_reason?: LostReason | null } = {}): Promise<QuoteResult> => {
      const { existing } = o;
      await withdrawOpenDraft();
      await flagGate(`outcome-${tag}`);
      const ctx = cur;
      const created =
        outcome === 'won' && !existing
          ? await run(`order-${tag}`, DB, async () => {
              need(env, 'AGENT_EVENTS');
              const res = await db.rpc<unknown>('create_order_from_quote', { p_quote_workflow_id: snap.qwid });
              const row = (Array.isArray(res) ? res[0] : res) as { order_id?: string; po_number?: string | null } | undefined;
              if (!row?.order_id) throw new NonRetryableError('order_missing');
              return { order_id: row.order_id, po_number: row.po_number ?? null };
            })
          : null;
      const order: ExistingOrder | null = created ?? existing ?? null;
      await run(`outcome-${tag}`, DB, async () => {
        if (created) {
          need(env, 'AGENT_EVENTS');
          const message: AgentEventV1 = { v: 1, type: 'order-created', order_id: created.order_id, tenant_id: tenant, source: 'quote' };
          await env.AGENT_EVENTS.send(message, { contentType: 'json' });
        }
        const endedAt = ports.clock.now().toISOString();
        await patchQuoteWorkflow(db, snap.qwid, { status: outcome, outcome_reason: reason, current_step: `outcome-${tag}`, last_event_at: endedAt }, LIVE_STATUSES);
        if (o.lost_reason) await recordOutcome(db, { rfq_id: rfqId, quote_version: version, quote_workflow_id: snap.qwid, reason: o.lost_reason, source: 'reply', free_text: true, ended_at: endedAt });
        const facts = { quote_workflow_id: snap.qwid, version, reason, ...(o.lost_reason ? { lost_reason: o.lost_reason } : {}), ...(order?.order_id ? { order_id: order.order_id } : {}) };
        if (outcome === 'won') await quoteWon(env, db, quoteWonEvent(rfqId, facts));
        else if (outcome === 'lost') await emitEvent(env, db, quoteLostEvent(rfqId, facts));
        else await emitEvent(env, db, { type: outcome === 'expired' ? 'quote_expired' : 'quote_counter_offer', subject_type: 'rfq', subject_id: rfqId, payload: facts, key: eventKey(outcome === 'expired' ? 'quote_expired' : 'quote_counter_offer', rfqId, version) });
        if (outcome === 'won' || outcome === 'counter_offer') {
          const text =
            outcome === 'counter_offer'
              ? 'Customer asked for changes (counter-offer): revise the quote on the dashboard'
              : existing
                ? `RFQ accepted on the portal or dashboard${order?.po_number ? ` (order ${order.po_number})` : ''}: no further follow-ups`
                : `Customer accepted: order ${order?.po_number ?? ''} created`;
          await sendNotice(quoteNotice({ run_id: ctx.id, site_origin: env.SITE_ORIGIN, rfq_number: snap.rfq_number, version, company: snap.company, country: snap.country, text, ...(outcome === 'won' ? { lines: choiceLines(await chosen()) } : {}) }));
        }
        return true;
      });
      const usage = await run(`index-outcome-${tag}`, EMBED, async () => indexLines(outcome === 'counter_offer' ? 'counter_offer' : outcome, ctx, `index-outcome-${tag}`));
      if (usage) ctx.acc = addUsage(ctx.acc, usage, `index-outcome-${tag}`);
      await run(`close-${tag}`, DB, async () => {
        await closeRun(db, ctx.id, { status: 'succeeded', output: { quote_workflow_id: snap.qwid, outcome, reason, ...(order?.order_id ? { order_id: order.order_id } : {}) } }, ctx.acc);
        return true;
      });
      log(outcome);
      return { outcome, run_id: ctx.id, quote_workflow_id: snap.qwid, ...(order?.order_id ? { order_id: order.order_id } : {}) };
    };

    /** The customer wrote something that a person answers: no further follow-ups, and the closing question is asked first. */
    let inContact = false;
    /** The customer asked not to be contacted again. */
    let noContact = false;

    /**
     * The one question after a lost or expired quote (step closing, rules in the header). The outcome stands already, so
     * nothing here waits for the flag.
     */
    const askReason = async (): Promise<void> => {
      if (!asksReason || noContact) return;
      const { ctx, final } = await openPhaseRun('closing', 'closing');
      if (final) return;
      const how = await run<'send' | 'ask' | 'flag_off' | 'closed' | 'answered' | 'no_text' | 'no_recipient' | 'no_contact'>('closing-check', DB, async () => {
        const flag = await readFlag(env, FLAG, tenant);
        if (!flag.enabled) return 'flag_off';
        const row = await getQuoteWorkflow(db, snap.qwid);
        if ((row?.status !== 'lost' && row?.status !== 'expired') || (await requestState(db, rfqId)).state === 'accepted') return 'closed';
        if (await hasOutcome(db, row)) return 'answered';
        if (!quoteMailText(row.drafts as unknown as QuoteDrafts | null, CLOSING_NO)) return 'no_text';
        const { email } = await readContact(db, rfqId);
        if (!isMailAddress(email)) return 'no_recipient';
        if (await withdrawn(db, email)) return 'no_contact';
        if (inContact || flag.value.follow_up_confirm === true) return 'ask';
        // One question a day: a rating or a case study was asked for within a day.
        if (await questionRecently(db, email, ports.clock.now())) return 'ask';
        return row.outcome_reason === 'rfq_declined' && !(await declinedOnPortal(db, rfqId, row.sent_at)) ? 'ask' : 'send';
      });
      if (how === 'send') {
        const mail = await run('closing-send', SEND, async () => sendMail(CLOSING_NO));
        await run('closing-record', DB, async () => recordMail(CLOSING_NO, mail.provider_id));
      } else if (how === 'ask') {
        await run('closing-draft', NOTIFY, async () => askOwner(CLOSING_NO));
      }
      await run('closing-close', DB, async () => {
        await closeRun(db, ctx.id, { status: how === 'send' || how === 'ask' ? 'succeeded' : 'skipped', output: { quote_workflow_id: snap.qwid, closing_question: how } }, ctx.acc);
        return true;
      });
    };
    const ended = async (result: QuoteResult): Promise<QuoteResult> => {
      if (result.outcome === 'lost' || result.outcome === 'expired') await askReason();
      return result;
    };

    /** A customer reply: checks, classification, then a direct outcome, a notice or a person's decision (rules in
     *  the header). Returns the final result, or the clock reading after the reply when the quote keeps waiting. */
    const handleReply = async (inboundId: string, n: number): Promise<{ done: QuoteResult } | { at: number }> => {
      const { ctx, final, at } = await openPhaseRun(`reply-${n}`, `reply:${inboundId}`, UUID.test(inboundId) ? { type: 'inbound_email', id: inboundId } : undefined);
      if (final) return { at };
      const checks = await run<ReplyChecks>(`reply-check-${n}`, DB, async () => {
        const row = (
          await db.select<{ from_email: string | null; in_reply_to: string | null; references_ids: string[] | null; auth_results: AuthResults | null }>('inbound_emails', {
            columns: 'from_email,in_reply_to,references_ids,auth_results',
            filters: [['id', 'eq', inboundId]],
            limit: 1,
          })
        )[0];
        if (!row) throw new NonRetryableError('inbound_email_missing');
        const ours = new Set(((await getQuoteWorkflow(db, snap.qwid))?.outbound_message_ids ?? []).map(normaliseMessageId).filter(Boolean));
        const ids = [row.in_reply_to, ...(Array.isArray(row.references_ids) ? row.references_ids : [])].map((id) => normaliseMessageId(id ?? '')).filter(Boolean);
        const from = String(row.from_email ?? '').trim().toLowerCase();
        const contact = String((await readContact(db, rfqId)).email ?? '').trim().toLowerCase();
        return {
          in_thread: ids.some((id) => ours.has(id)),
          sender_authenticated: dmarcPass(row.auth_results, row.from_email),
          sender_is_contact: Boolean(from) && from === contact,
        };
      });
      // A reply can arrive weeks after the quote's own cap check. Above the monthly cap it is not read by the model: it
      // goes to a person's card unclassified, so no customer reply is lost. (Flag off: llmStep below parks the run.)
      const unread = await run(`reply-cap-${n}`, DB, async () => {
        const flag = await readFlag(env, FLAG, tenant);
        return flag.enabled && (await monthlyCapReached(env, ports, FLAG, flag));
      });
      // set by the classification step's input (same step, so the cached result carries it)
      let delimiter = false;
      type Classified = { outcome: ClassifyReplyV1['outcome']; confidence: number; injection_suspected: boolean; lost_reason: LostReason | null; no_further_contact: boolean };
      const cls: Classified = unread ? { outcome: 'other', confidence: 0, injection_suspected: false, lost_reason: null, no_further_contact: false } : await llmStep<ClassifyReplyV1, Classified>(
        `classify-reply-${n}`,
        'classify-reply',
        LLM_CLASSIFY,
        prompts.reply,
        async () => {
          const row = (await db.select<{ subject: string | null; raw_r2_key: string | null; body_excerpt: string | null }>('inbound_emails', { columns: 'subject,raw_r2_key,body_excerpt', filters: [['id', 'eq', inboundId]], limit: 1 }))[0];
          if (!row) throw new NonRetryableError('inbound_email_missing');
          let text = row.body_excerpt ?? '';
          if (row.raw_r2_key) {
            const raw = await ports.blob.get(row.raw_r2_key);
            if (raw) text = stripQuoted((await parseMime(await new Response(raw.body).arrayBuffer())).text);
          }
          delimiter = hasBlockDelimiter(`${row.subject ?? ''}\n${text}`);
          return replyContent(row.subject, text);
        },
        async (v) => {
          const confidence = Math.min(1, Math.max(0, Number(v.confidence) || 0));
          const lost_reason = v.outcome === 'lost' && isLostReason(v.lost_reason) ? v.lost_reason : null;
          const no_further_contact = v.no_further_contact === true;
          await db.update(
            'inbound_emails',
            { classification: { quote_reply: { outcome: v.outcome, confidence, summary: clean(v.summary, 300), lost_reason, no_further_contact, injection_suspected: delimiter, prompt: prompts.reply } }, quote_workflow_id: snap.qwid },
            { filters: [['id', 'eq', inboundId]] },
          );
          return { outcome: v.outcome, confidence, injection_suspected: delimiter, lost_reason, no_further_contact };
        },
      );
      const route = replyRoute(cls, checks, cls.injection_suspected);
      if (cls.no_further_contact) noContact = true;
      if (route !== 'ignore' || noContact) await withdrawOpenDraft();
      let result: 'won' | 'lost' | 'counter_offer' | 'ignore';
      if (route === 'apply') result = 'lost';
      else if (route === 'notice') {
        await run(`reply-notice-${n}`, NOTIFY, async () => {
          await sendNotice(quoteNotice({ run_id: ctx.id, site_origin: env.SITE_ORIGIN, rfq_number: snap.rfq_number, version, company: snap.company, country: snap.country, kind: 'reply', text: cls.outcome === 'question' ? 'Customer replied with a question: answer it from the mailbox. No further follow-ups are sent' : 'Customer replied (not an outcome): read it in the mailbox. No further follow-ups are sent' }));
          return true;
        });
        result = 'ignore';
        inContact = true;
      } else if (route === 'ignore') result = 'ignore';
      else {
        // The masked sender names the domain: read by the step that makes the card, in no step result (rule 12).
        const card = async (reminder: boolean): Promise<CardV1> => {
          const row = (await db.select<{ from_email: string | null }>('inbound_emails', { columns: 'from_email', filters: [['id', 'eq', inboundId]], limit: 1 }))[0];
          return quoteReplyCard({
            run_id: ctx.id,
            site_origin: env.SITE_ORIGIN,
            rfq_number: snap.rfq_number,
            version,
            sender_masked: row?.from_email ? maskEmail(row.from_email) : null,
            outcome: cls.outcome,
            confidence: cls.confidence,
            checks,
            injection_suspected: cls.injection_suspected,
            unread,
            reminder,
            choices: hasChoices(pricing),
          });
        };
        await run(`request-reply-${n}`, NOTIFY, async () => {
          await checkpointRun(db, ctx.id, ctx.acc);
          await restoreWaiting();
          await request(env, ports, { run_id: ctx.id, card: await card(false) }, { output: { quote_workflow_id: snap.qwid, inbound_email_id: inboundId } });
          return true;
        });
        const waited = await waitWithReminder<DecisionEventPayload>(
          step,
          { run_id: ctx.id, type: 'reply-confirmed', first: REPLY_CONFIRM_FIRST, second: REPLY_CONFIRM_SECOND, card: () => card(true), onTimeout: async () => {} },
          { env, ports },
        );
        result = 'timedOut' in waited ? 'ignore' : (REPLY_VERB_OUTCOME[waited.event.verb] ?? 'ignore');
        // 'Ignore' says that nothing needs an answer; no decision, or any other one, means that a person is needed
        if (result !== 'ignore' || 'timedOut' in waited) inContact = true;
      }
      if (result === 'ignore') {
        const closedReply = await run(`close-reply-${n}`, DB, async () => {
          await closeRun(db, ctx.id, { status: 'succeeded', output: { quote_workflow_id: snap.qwid, inbound_email_id: inboundId, outcome: 'ignore', classified: cls.outcome, route } }, ctx.acc);
          await restoreWaiting();
          return ports.clock.now().getTime();
        });
        return { at: closedReply };
      }
      return { done: await finalise(`reply-${n}`, result, result === 'won' ? 'customer_accepted' : result === 'lost' ? 'customer_declined' : 'customer_counter_offer', result === 'lost' ? { lost_reason: cls.lost_reason } : {}) };
    };

    /** Ends the quote when its request was accepted or declined elsewhere in the meantime; null while it is open. */
    const endedElsewhere = async (tag: string): Promise<QuoteResult | null> => {
      const { state, order_id, po_number } = await decidedElsewhere(`${tag}-accepted`);
      if (state === 'accepted') return finalise(tag, 'won', 'rfq_approved', { existing: { order_id, po_number } });
      if (state === 'declined') return ended(await finalise(tag, 'lost', 'rfq_declined'));
      return null;
    };

    // 18-21 follow-ups and replies; each wait's time base is the clock reading of the step before it
    const validUntil = Date.parse(`${validUntilDay(offerDate)}T00:00:00.000Z`) + DAY_MS; // to the end of that day
    let stageStart = Date.parse(recorded.sent_at);
    let now = closedAt;
    let replies = 0;

    /** Handles the customer's replies until `until` (later once a person or the customer took over: only the expiry is
     *  waited for then, with time for the conversation). The result of a quote that a reply ended, else null. */
    const readReplies = async (wait: string, until: number): Promise<QuoteResult | null> => {
      let deadline = until;
      for (;;) {
        let payload: { inbound_email_id?: unknown };
        try {
          const event = await step.waitForEvent<{ inbound_email_id: string }>(`wait-reply-${wait}-r${replies}`, { type: 'customer-reply', timeout: Math.max(deadline - now, 1000) });
          payload = (event.payload ?? {}) as { inbound_email_id?: unknown };
        } catch (error) {
          if (!isWaitTimeout(error)) throw error;
          return null;
        }
        replies++;
        const inboundId = typeof payload.inbound_email_id === 'string' ? payload.inbound_email_id : '';
        const handled = await handleReply(inboundId, replies);
        if ('done' in handled) return ended(handled.done);
        cur = main;
        now = handled.at;
        if (inContact || noContact) deadline = Math.max(deadline, validUntil, now + days[days.length - 1] * DAY_MS);
      }
    };

    /**
     * Opens the phase run `tag` and passes its flag gate. After a park that run closes and the replies of that time are
     * read before the phase is due again (rules in the header); `over` is the result of a quote that one of them ended.
     */
    const openGated = async (tag: string): Promise<{ over: QuoteResult } | { over: null; final: boolean; at: number; confirm: boolean; late: boolean }> => {
      for (let round = 1; ; round++) {
        const name = round === 1 ? tag : `${tag}-${round}`;
        const phase = await openPhaseRun(name, name);
        if (phase.final) return { over: null, final: true, at: phase.at, confirm: false, late: false };
        await withdrawOpenDraft();
        const gate = await flagGate(name);
        if (!gate.parked) return { over: null, final: false, at: gate.at, confirm: gate.confirm, late: round > 1 && gate.at > validUntil };
        now = await closePhase(`${name}-parked`, 'skipped', { parked: true });
        const over = await readReplies(`${name}-parked`, now + PARKED_REPLY_WAIT_MS);
        if (over) return { over };
      }
    };

    /** Closes the current phase run in step `name`; the clock reading is the base of the next wait. */
    const closePhase = async (name: string, status: 'succeeded' | 'skipped', output: Record<string, unknown>): Promise<number> => {
      const ctx = cur;
      const at = await run(name, DB, async () => {
        await closeRun(db, ctx.id, { status, output: { quote_workflow_id: snap.qwid, ...output } }, ctx.acc);
        await restoreWaiting();
        return ports.clock.now().getTime();
      });
      cur = main;
      return at;
    };

    for (let stage = 1; ; stage++) {
      const planned = stageStart + days[Math.min(stage, days.length) - 1] * DAY_MS;
      // an offer that has run out by then (approved late, or long waits) is not followed up
      const k = followUpNos.find((n) => n === stage && (!asksReason || planned <= validUntil));
      const over = await readReplies(`s${stage}`, k === undefined && asksReason ? Math.max(planned, validUntil) : planned);
      if (over) return over;
      if (k === undefined || inContact || noContact) break;
      const phase = await openGated(`fu${k}`);
      if (phase.over) return phase.over;
      if (phase.final) {
        // this follow-up's run was already closed (a replay): its mail was sent
        followUps = k;
        stageStart = planned;
        now = phase.at;
        cur = main;
        continue;
      }
      const elsewhere = await endedElsewhere(`fu${k}`);
      if (elsewhere) return elsewhere;
      if (phase.late || inContact || noContact) {
        now = await closePhase(`fu${k}-skip`, 'skipped', { follow_up: k, reason: phase.late ? 'offer_expired' : 'customer_replied' });
        break;
      }
      let sentAt: string | null = null;
      if (phase.confirm) {
        await run(`fu${k}-draft`, NOTIFY, async () => askOwner(k));
        openDraft = k;
      } else {
        const fu = await run(`fu${k}-send`, SEND, async () => sendMail(k));
        sentAt = (await run(`fu${k}-record`, DB, async () => recordMail(k, fu.provider_id))).sent_at;
        followUps = k;
      }
      now = await closePhase(`fu${k}-close`, 'succeeded', { follow_up: k, ...(phase.confirm ? { asked: true } : {}) });
      stageStart = sentAt ? Date.parse(sentAt) : now;
    }

    // 22 expiry, unless the RFQ was decided outside the quote e-mails in the meantime
    const last = await openGated('expire');
    if (last.over) return last.over;
    return (await endedElsewhere('expire')) ?? (await ended(await finalise('expire', 'expired', inContact || noContact ? 'no_decision' : 'no_reply')));
  } catch (error) {
    if (error instanceof Halt) return error.result;
    const code = errorCode(error);
    const failedStep = current;
    // the run the failed step belongs to (a phase run that was being opened is opened here, so it can carry the card)
    const failedOwner: RunCtx | PhaseRef = owner ?? cur;
    console.error(formatLogLine(LOG_PREFIX, 'quote step failed', { rfq_id: rfqId, version, step: failedStep, error: code }));
    const failed = await step.do('fail-run', DB, async () => {
      const ctx: RunCtx = 'phase' in failedOwner ? { id: (await openRun(db, phaseRunFields(failedOwner))).run_id, acc: { ...EMPTY_USAGE, by_step: {} } } : failedOwner;
      await failRun(env, ports, ctx.id, { error: code, failed_step: failedStep, restartable: true }, ctx.acc);
      if (qwid) await patchQuoteWorkflow(db, qwid, { status: 'failed', error: code, current_step: failedStep, last_event_at: ports.clock.now().toISOString() }, QUOTE_ACTIVE_STATUSES);
      return { run_id: ctx.id };
    });
    log('failed');
    return { outcome: 'failed', run_id: failed.run_id, ...(qwid ? { quote_workflow_id: qwid } : {}), failed_step: failedStep };
  }
}
