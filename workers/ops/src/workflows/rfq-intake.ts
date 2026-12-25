// RfqIntakeWorkflow ('rfq-intake'): one instance per inbound RFQ e-mail (id 'rfq-intake-<32 hex of
// message_id_sha256>', started by MailIngest.startIntake or the dispatcher). Params carry ids only.
//
//   open-run            agent_runs row (agent rfq_intake, key = message_id_sha256); a final run exits; prompts pinned.
//                       A run that starts over adds to the usage already on its row
//   daily-cap           above value.max_runs_per_day (daily_cap): run 'skipped', mail 'needs_review', no LLM call
//   flag-start          agent.rfq_intake off -> run parked (flag_off) until 'agent-resumed' (7 days, then cancelled);
//                       monthly AI cost cap reached (monthly_cap): run 'skipped', mail 'needs_review', no LLM call;
//                       every later flag-<name> step does the same, and a run that resumes from any other park reads
//                       the flag again (flag-resumed-<step>) before it goes on
//   parse-and-store     raw MIME from R2, attachments to email/<sha>/att/<n>-<safe> (ZIP entries streamed), the
//                       quote-stripped text to email/<sha>/body.txt, inbound_emails.attachments, body_excerpt
//                       (first 4,000 characters), status 'parsed'
//   route               roadmap WP 1.5, while value.routes is true: the sender rules (table intake_routes) or the choice
//                       of staff in the inbox; classification.route and route_by. No match: everything below as before.
//                       'request' and 'directory_enquiry' go on below; the others end in one of these ways:
//     route-ignore      mail 'rejected', no notice
//     route-switch      only for a handler with a switch of its own
//     route-store       no parser registered yet (src/intake-routes/handlers.ts) or its switch is off: mail 'parsed', run
//                       'skipped'
//     route-read        the handler reads the mail; not readable: mail 'needs_review' with a notice
//     route-message, route-close   a handler with a message for the owner (its text is in no step result)
//     request-route-confirmation, wait-route-confirmed, route-apply   a handler that writes rows. A human confirms unless
//                       the sender is authenticated and the mode is 'auto' or the handler `informs`: a route is no proof
//                       of the sender. shadow: notice only
//   triage-rules        auto replies, bounces and bulk mail decided without a model
//   triage              rfq_intake.triage@v1 when the rules did not decide; always for a routed request
//   end-non-rfq         spam / auto_reply / other: mail 'spam' or 'rejected', run 'skipped' (notice for 'other')
//   hand-to-replies     a reply: agent-events 'inbound-reply', run 'succeeded'; while agent.quote is off nothing would
//                       handle it, so the mail goes to 'needs_review' with a notice and the run is 'skipped'
//   thread-check        reply attribution rules 1-3 (In-Reply-To, References, RFQ number in the subject)
//   flag-attach         flag and mode re-read before the follow-up path writes anything
//   follow-up-decide    a human confirms unless mode 'auto', the match confidence reaches the threshold, the sender
//                       is authenticated and no injection is suspected; shadow: notice only (shadow-follow-up), then end
//   request-follow-up, wait-reply-confirmed (card kind reply_pick: attach_1 / new_rfq / ignore; 7 days, reminder,
//                       7 days, then mail 'needs_review', run cancelled); new_rfq goes on as a new RFQ (flag-extract)
//   attach-to-rfq       a follow-up of a known RFQ: RfqThread.appendInbound, files and CAD jobs added to it, mail
//                       'attached'
//   flag-extract        flag re-read before the extraction
//   extract             rfq_intake.extract@v1 (text, attachment list, one PDF trimmed to 5 pages, up to 3 images);
//                       the result is stored in inbound_emails.parsed, the step keeps a summary without addresses
//   classify-process    rfq_intake.classify_process@v1 plus process rules; combine-process merges them
//   dedupe-customer     existing customer by the contact address (exact, case-insensitive); suggestions only
//   decide              a human confirms unless mode 'auto' and every check passes; shadow: notice only, then end
//   request-confirmation, wait-intake-confirmed (7 days, reminder, 7 days, then mail 'needs_review', run cancelled)
//   flag-create         flag re-read before any business write
//   create-rfq          rpc/create_email_rfq (one RFQ per mail; source 'email' or 'techpilot')
//   copy-file-<n>, insert-files   RFQ files at rfq/<rfq_id>/<file_id>-<safe> and their rfq_files rows
//   enqueue-cad         one cad_jobs row + cad-jobs message per STEP/STL/DXF file; RfqThread.expectCadJobs
//   start-quote         QuoteWorkflow 'quote-<rfq_id>-v1' when agent.quote is on ("already exists" = success)
//   acknowledge         roadmap WP 2.2: one mail to the sender, only while value.ack is true and after a person confirmed
//                       in mode 'assist' (all rules: src/mail-out/rfq-ack.ts). It never fails the run; acknowledge-failed
//                       closes its record when every try failed
//   notify-and-close    run 'succeeded' with usage and cost; notice card with the RFQ link
// Every step after open-run runs inside one try/catch: a step that throws ends in step 'fail-run', which puts
// the run behind a failure card (Retry restarts the instance from that step; Dismiss closes it) and marks the
// mail 'failed'. LLM steps: a retryable provider failure is retried by the step; when the retries are used up the
// run parks as 'llm_unavailable', a gateway 429 parks it as 'budget', both until 'agent-resumed'. Refusals, schema
// failures and other provider 4xx are not retried (failure card).
// Step results and the return value carry ids, kinds, counts and short business fields only: no e-mail text and
// no address (the mail text is read from R2 and the row by each step that needs it). Nothing here logs an
// address, a subject or a token.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig, type WorkflowTimeoutDuration } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { cleanLanguage } from '../../../shared/src/business/attribution';
import { d1Driver } from '../../../shared/src/data/driver';
import type { SqlDriver } from '../../../shared/src/data/types';
import { formatLogLine } from '../../../shared/src/http/log';
import { request, isWaitTimeout, waitWithReminder } from '../agents/approval';
import { fitLinesOfMail } from '../agents/cards/fit';
import {
  attachedCard,
  createdCard,
  followUpCard,
  followUpShadowCard,
  intakeCard,
  notRfqCard,
  replyHeldCard,
  routedMailCard,
  routeItemsCard,
  shadowCard,
  READING_PARTS,
  VERB_PROCESS,
  type FollowUpCardInput,
  type IntakeCardInput,
  type PartReading,
  type ReadField,
  type RequestReading,
} from '../agents/cards/intake';
import { maskEmail, type CardV1 } from '../agents/cards/index';
import { isConfigMissing, need } from '../agents/config';
import type { DecisionEventPayload } from '../agents/decision';
import { readFlag } from '../agents/flags';
import { isAlreadyExists, quoteInstanceId } from '../agents/ids';
import { loadPrompt, registerPromptSource, selectPrompt, type PromptId } from '../agents/prompts/registry';
import { MONTHLY_CAP, monthlyCapReached } from '../agents/monthly-cap';
import { addUsage, applyDailyCap, checkpointRun, closeRun, EMPTY_USAGE, failRun, isFinal, openRun, parkRun, resumeRun, usageColumns, usageFromRow, type UsageAcc } from '../agents/runs';
import { DbError } from '../db/postgrest';
import { getRun } from '../db/repos/agent-runs';
import { enqueueCadJob } from '../db/repos/cad-jobs';
import { bodyExcerpt, getInboundEmail, updateInboundEmail, type InboundEmailRow, type InboundKind } from '../db/repos/inbound-emails';
import { agentFileRow, insertAgentFiles, type RfqFileRow } from '../db/repos/rfq-files';
import { createEmailRfq, customerCandidates, getRfq } from '../db/repos/rfqs';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { ROUTE_HANDLERS, type HandledRoute, type RouteHandlers, type RouteMail } from '../intake-routes/handlers';
import { routeOfMail, staffRoute, type RouteTag } from '../intake-routes/rules';
import type { AttachmentRecord } from '../mail-in/attachments';
import { storeAttachments } from '../mail-in/attachments';
import { authResultsOf, CF_AUTHSERV_ID } from '../mail-in/auth-results';
import {
  classifyContent,
  combineProcess,
  companyFallback,
  contactEmailFor,
  decideCard,
  decideFollowUp,
  extractConfidence,
  extractContent,
  EXTRACT_TEXT_CHARS,
  fileKinds,
  mailSignals,
  MAX_IMAGE_BASE64,
  MAX_IMAGES,
  MAX_REQUEST_BYTES,
  minConfidenceOf,
  partCount,
  processRules,
  rfqPayload,
  routedKind,
  triageRules,
  type CardReason,
  type ClassifyProcessV1,
  type DocumentForModel,
  type EmailForModel,
  type ImageForModel,
  type MailSignals,
  type Process,
  type ProcessDecision,
  type ProcessRuleResult,
  type RfqExtractV1,
  type TriageV1,
} from '../mail-in/intake';
import { parseMime } from '../mail-in/parse';
import { stripQuoted } from '../mail-in/quote-strip';
import { bodyTextKey, rawKey, uuidV5 } from '../mail-in/safe-name';
import { CAD_KINDS, RFQ_FILE_KINDS } from '../mail-in/sniff';
import { safeToOpen } from '../pdf/guard';
import { bytesToBase64, trimPdf } from '../pdf/trim';
import { notifyVia } from '../notify/index';
import { platformReading, UNREAD_REASONS } from '../../../shared/src/business/marketplaces';
import { abandonRfqAck, ackText, sendRfqAck, type AckInput, type AckOutcome } from '../mail-out/rfq-ack';
import { makePorts, type JsonSchemaObject, type LlmContent, type LlmUsage, type Ports } from '../ports/index';
import { matchReply, type ReplyHeaders, type ReplyMatch } from '../replies/match';
import { BLOB, DB, LLM_CLASSIFY, LLM_EXTRACT, PURE, SEND } from './steps';
import triagePrompt from '../agents/prompts/rfq_intake/triage.v1.md';
import triageSchema from '../agents/prompts/rfq_intake/triage.v1.schema.json';
import extractPrompt from '../agents/prompts/rfq_intake/extract.v1.md';
import extractSchema from '../agents/prompts/rfq_intake/extract.v1.schema.json';
import classifyPrompt from '../agents/prompts/rfq_intake/classify_process.v1.md';
import classifySchema from '../agents/prompts/rfq_intake/classify_process.v1.schema.json';

registerPromptSource('rfq_intake.triage@v1', triagePrompt, triageSchema as Record<string, unknown>);
registerPromptSource('rfq_intake.extract@v1', extractPrompt, extractSchema as Record<string, unknown>);
registerPromptSource('rfq_intake.classify_process@v1', classifyPrompt, classifySchema as Record<string, unknown>);

export interface RfqIntakeParams {
  v: 1;
  inbound_email_id: string;
  message_id_sha256: string;
  tenant_id: string;
}

export type IntakeOutcome =
  | 'exists'
  | 'daily_cap'
  | typeof MONTHLY_CAP
  | 'cancelled'
  | 'spam'
  | 'auto_reply'
  | 'other'
  | 'reply'
  | 'reply_held'
  | 'attached'
  | 'ignored'
  | 'routed'
  | 'shadow'
  | 'timed_out'
  | 'not_rfq'
  | 'rfq_created'
  | 'failed';

/** Return value of a run (kept by Workflows for 30 days): ids and the outcome only. */
export interface IntakeResult {
  outcome: IntakeOutcome;
  run_id: string;
  rfq_id?: string;
  failed_step?: string;
}

export interface IntakeDeps {
  env: OpsEnv;
  ports: Ports;
  step: WorkflowStep;
  /** Reply attribution (src/replies/match.ts); tests pass their own. */
  match?: (db: Ports['db'], h: ReplyHeaders, o: { tenant_id: string; rules?: ReadonlyArray<1 | 2 | 3 | 4> }) => Promise<ReplyMatch>;
  /** Trusted authserv-id of Authentication-Results (CF_AUTHSERV_ID); tests pass their own. */
  authserv?: string | null;
  /** For the sign-in link of the acknowledgement; tests pass their own. Default: D1. */
  driver?: SqlDriver | null;
  /** Handlers of the mail routes; tests pass their own. */
  handlers?: RouteHandlers;
}

const AGENT = 'rfq_intake' as const;
const FLAG = 'agent.rfq_intake' as const;
/** How long a parked run waits for 'agent-resumed' before it is cancelled. */
export const PARK_TIMEOUT: WorkflowTimeoutDuration = '7 days';
export const CONFIRM_FIRST: WorkflowTimeoutDuration = '7 days';
export const CONFIRM_SECOND: WorkflowTimeoutDuration = '7 days';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX64 = /^[0-9a-f]{64}$/;

export function isIntakeParams(p: unknown): p is RfqIntakeParams {
  const x = p as Record<string, unknown> | null;
  return (
    typeof x === 'object' &&
    x !== null &&
    x.v === 1 &&
    typeof x.inbound_email_id === 'string' &&
    UUID.test(x.inbound_email_id) &&
    typeof x.message_id_sha256 === 'string' &&
    HEX64.test(x.message_id_sha256) &&
    typeof x.tenant_id === 'string' &&
    UUID.test(x.tenant_id)
  );
}

/** Ends the run early with a result (not an error: the top-level catch passes it through). */
class Halt {
  constructor(readonly result: IntakeResult) {}
}

/**
 * Error code written to the run and the mail: a fixed code found in the error (the runtime wraps the message of an
 * error that leaves a step, e.g. 'Step threw a NonRetryableError with message "NonRetryableError: llm_refusal"'),
 * else the error's name. Never other message text.
 */
export function errorCode(e: unknown): string {
  if (isConfigMissing(e)) return `config_missing: ${e.names.join(', ')}`.slice(0, 200);
  if (e instanceof DbError) return `db_error ${e.status}${e.code ? ` ${e.code}` : ''}`;
  const message = e instanceof Error ? e.message : String(e);
  const known =
    /\b(config_missing: [A-Z0-9_]+(?:, [A-Z0-9_]+)*|llm_(?:refusal|max_tokens|schema|provider_4xx|provider_5xx|timeout|budget|unavailable)|(?:raw_mime|body_text|inbound_email|parsed)_missing|invalid_params)\b/.exec(message) ??
    /postgrest [a-z]+ [a-z_./]+: ([0-9]{3}(?: [A-Za-z0-9_]+)?)/.exec(message);
  if (known) return (known[0].startsWith('postgrest') ? `db_error ${known[1]}` : known[1]).slice(0, 200);
  const name = e instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(e.name) ? e.name : 'Error';
  return name === 'Error' ? 'error' : name;
}

/** True for the error an LLM step throws for a retryable provider failure. */
function isLlmUnavailable(e: unknown): boolean {
  const message = e instanceof Error ? e.message : String(e);
  return message.includes('llm_unavailable');
}

function strip(text: string | null | undefined, max: number): string | null {
  const v = String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return v ? v.slice(0, max) : null;
}

interface ParseResult {
  signals: MailSignals;
  attachments: AttachmentRecord[];
  text_chars: number;
  from_html: boolean;
}

interface ExtractSummary {
  company: string | null;
  country: string | null;
  language: string | null;
  confidence: number;
  injection_suspected: boolean;
  parts: Array<{ refs: number[]; material: string | null; thickness_mm: number | null; process_hint: string; reading?: PartReading }>;
  request?: RequestReading;
  unreadable: number;
}

type LlmStepResult<T> = { ok: true; value: T; usage: LlmUsage } | { ok: false; park: 'budget'; usage: LlmUsage | null };

/** The production entry point: ports from the environment, then runIntake(). */
export class RfqIntakeWorkflow extends WorkflowEntrypoint<OpsEnv, RfqIntakeParams> {
  async run(event: Readonly<WorkflowEvent<RfqIntakeParams>>, step: WorkflowStep): Promise<IntakeResult> {
    return runIntake(event.payload, event.instanceId, { env: this.env, ports: makePorts(this.env), step });
  }
}

export async function runIntake(p: RfqIntakeParams, instanceId: string, d: IntakeDeps): Promise<IntakeResult> {
  if (!isIntakeParams(p)) throw new NonRetryableError('invalid_params');
  const { env, ports, step } = d;
  const db = ports.db;
  const match = d.match ?? matchReply;
  const authserv = d.authserv === undefined ? CF_AUTHSERV_ID : d.authserv;
  const id = p.inbound_email_id;
  const sha = p.message_id_sha256;
  const tenant = p.tenant_id;
  let acc: UsageAcc = { ...EMPTY_USAGE, by_step: {} };
  let current = 'open-run';
  /** Attachment records of the mail (set by parse-and-store). */
  let records: AttachmentRecord[] = [];

  const run = <T>(name: string, cfg: WorkflowStepConfig, fn: () => Promise<T>): Promise<T> => {
    current = name;
    return step.do(name, cfg, fn as () => Promise<Rpc.Serializable<T>>) as Promise<T>;
  };
  const log = (outcome: string) => console.log(formatLogLine(LOG_PREFIX, 'rfq intake', { sha: sha.slice(0, 16), outcome }));

  // 0 open-run
  const opened = await run('open-run', DB, async () => {
    const flag = await readFlag(env, FLAG, tenant);
    const prompts = {
      triage: selectPrompt('rfq_intake.triage', flag),
      extract: selectPrompt('rfq_intake.extract', flag),
      classify: selectPrompt('rfq_intake.classify_process', flag),
    };
    const r = await openRun(db, {
      agent: AGENT,
      trigger: 'email',
      idempotency_key: sha,
      workflow_name: 'rfq-intake',
      workflow_instance_id: instanceId,
      subject_type: 'inbound_email',
      subject_id: id,
      prompt_version: `${prompts.triage},${prompts.extract},${prompts.classify}`,
      tenant_id: tenant,
    });
    if (!isFinal(r.status)) await updateInboundEmail(db, id, { agent_run_id: r.run_id });
    const row = r.created || isFinal(r.status) ? null : await getRun(db, r.run_id);
    return { run_id: r.run_id, final: isFinal(r.status), prompts, usage: row ? usageFromRow(row) : null };
  });
  const run_id = opened.run_id;
  if (opened.final) {
    log('exists');
    return { outcome: 'exists', run_id };
  }
  if (opened.usage) acc = opened.usage;
  const prompts = opened.prompts as { triage: PromptId; extract: PromptId; classify: PromptId };

  // ----- helpers that need the run -----

  const readBodyText = async (): Promise<string> => {
    const object = await ports.blob.get(bodyTextKey(sha));
    if (!object) throw new NonRetryableError('body_text_missing');
    return new Response(object.body).text();
  };

  const readRow = async (): Promise<InboundEmailRow> => {
    const row = await getInboundEmail(db, id);
    if (!row) throw new NonRetryableError('inbound_email_missing');
    return row;
  };

  /** The masked sender of a card, read by the step that makes the card: it names the domain, so it is in no step result (rule 12). */
  const readSender = async (): Promise<{ sender_masked: string | null }> => {
    const { from_email } = await readRow();
    return { sender_masked: from_email ? maskEmail(from_email) : null };
  };

  const emailForModel = async (): Promise<EmailForModel> => {
    const row = await readRow();
    return { subject: row.subject, from_name: row.from_name, from_email: row.from_email, text: await readBodyText() };
  };

  /** Mode and threshold of the latest flag read (every flag-<name> step updates it). */
  let latest: { mode: 'shadow' | 'assist' | 'auto'; min_confidence: number } = { mode: 'shadow', min_confidence: 1 };

  /**
   * Parks the run, waits for 'agent-resumed' and resumes it; on timeout the run is cancelled (Halt). A run resumed
   * from a budget or llm_unavailable park reads the flag again (flag-resumed-<name>) before the caller goes on, so a
   * switched-off agent parks again instead of calling the model or writing.
   */
  const parkAndWait = async (name: string, reason: 'flag_off' | 'budget' | 'llm_unavailable'): Promise<void> => {
    await run(`park-${name}`, DB, async () => {
      await checkpointRun(db, run_id, acc);
      await parkRun(db, run_id, reason);
      return true;
    });
    try {
      await step.waitForEvent(`resume-${name}`, { type: 'agent-resumed', timeout: PARK_TIMEOUT });
    } catch (error) {
      if (!isWaitTimeout(error)) throw error;
      await run(`park-expired-${name}`, DB, async () => {
        await closeRun(db, run_id, { status: 'cancelled', error: reason }, acc);
        await updateInboundEmail(db, id, { status: 'needs_review', error: reason });
        return true;
      });
      log('cancelled');
      throw new Halt({ outcome: 'cancelled', run_id });
    }
    await run(`resumed-${name}`, DB, async () => {
      await resumeRun(db, run_id, acc, ports.clock.now());
      return true;
    });
    // The flag_off park is resumed by flagGate's own loop, which reads the flag again.
    if (reason !== 'flag_off') await flagGate(`resumed-${name}`);
  };

  /** Re-reads agent.rfq_intake; while it is off the run is parked (flag_off). Returns mode and threshold. 'start' ends
   *  the run (Halt) when the monthly AI cost cap is reached: the mail waits for a person. */
  const flagGate = async (name: string): Promise<{ mode: 'shadow' | 'assist' | 'auto'; min_confidence: number }> => {
    for (let k = 1; ; k++) {
      // '-on<k>', not '-<k>': 'flag-resumed-triage-2' is the gate after the second park of triage, and a step name counts once
      const stepName = k === 1 ? `flag-${name}` : `flag-${name}-on${k}`;
      const r = await run(stepName, DB, async () => {
        const flag = await readFlag(env, FLAG, tenant);
        const over = name === 'start' && flag.enabled && (await monthlyCapReached(env, ports, FLAG, flag));
        if (over) {
          await closeRun(db, run_id, { status: 'skipped', error: MONTHLY_CAP, output: { reason: MONTHLY_CAP } }, acc);
          await updateInboundEmail(db, id, { status: 'needs_review', error: MONTHLY_CAP });
        }
        return { enabled: flag.enabled, mode: flag.mode, min_confidence: minConfidenceOf(flag.value), over };
      });
      if (r.over) {
        log(MONTHLY_CAP);
        throw new Halt({ outcome: MONTHLY_CAP, run_id });
      }
      if (r.enabled) {
        latest = { mode: r.mode, min_confidence: r.min_confidence };
        return latest;
      }
      await parkAndWait(stepName, 'flag_off');
    }
  };

  /** One LLM step with the park rules of the header; `after` turns the model value into the step result. */
  const llmStep = async <V, R>(base: string, cfg: WorkflowStepConfig, prompt: PromptId, input: () => Promise<LlmContent[]>, after: (value: V) => Promise<R>): Promise<R> => {
    for (let k = 1; ; k++) {
      const name = k === 1 ? base : `${base}-${k}`;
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
            meta: { agent: AGENT, run_id, tenant_id: tenant, step: base },
          });
          if (r.ok) return { ok: true, value: await after(r.value), usage: r.usage };
          if (r.code === 'budget') return { ok: false, park: 'budget', usage: r.usage ?? null };
          if (r.retryable) throw new Error(`llm_unavailable: ${r.code}`);
          throw new NonRetryableError(`llm_${r.code}`);
        });
        if (res.usage) acc = addUsage(acc, res.usage, base);
        if (res.ok) return res.value;
        reason = res.park;
      } catch (error) {
        if (!isLlmUnavailable(error)) throw error;
        reason = 'llm_unavailable';
      }
      await parkAndWait(name, reason);
    }
  };

  try {
    // 0b daily-cap (flood control, before any LLM call)
    const capped = await run('daily-cap', DB, async () => {
      const flag = await readFlag(env, FLAG, tenant);
      const stop = await applyDailyCap(env, ports, { run_id, agent: AGENT, flag });
      if (stop) await updateInboundEmail(db, id, { status: 'needs_review', error: 'daily_cap' });
      return stop;
    });
    if (capped) {
      log('daily_cap');
      return { outcome: 'daily_cap', run_id };
    }

    await flagGate('start');

    // 1 parse-and-store
    const parsed = await run<ParseResult>('parse-and-store', BLOB, async () => {
      const raw = await ports.blob.get(rawKey(sha));
      if (!raw) throw new NonRetryableError('raw_mime_missing');
      const mail = await parseMime(await new Response(raw.body).arrayBuffer());
      const records = await storeAttachments(ports.blob, sha, mail.attachments);
      const text = stripQuoted(mail.text);
      await ports.blob.put(bodyTextKey(sha), new TextEncoder().encode(text.slice(0, EXTRACT_TEXT_CHARS)).buffer as ArrayBuffer, { contentType: 'text/plain; charset=utf-8' });
      await updateInboundEmail(db, id, { attachments: records, body_excerpt: bodyExcerpt(text), status: 'parsed', error: null }, ['received', 'parsed', 'failed', 'needs_review']);
      const auth = authResultsOf(mail.headers.authentication_results ?? [], authserv);
      return { signals: mailSignals(mail, auth, records), attachments: records, text_chars: text.length, from_html: mail.from_html };
    });
    records = parsed.attachments;
    const signals = parsed.signals;

    // 1b route
    const routed = await run('route', DB, async (): Promise<(RouteTag & { platform: boolean }) | null> => {
      const row = await readRow();
      const chosen = staffRoute(row.classification);
      const flag = await readFlag(env, FLAG, tenant);
      const byRule = flag.value.routes === true ? await routeOfMail(db, row.from_email, row.subject) : null;
      const route = chosen ?? (byRule === 'request' ? null : byRule);
      if (!route) return null;
      const tag: RouteTag = { route, route_by: chosen ? 'staff' : 'rule' };
      await updateInboundEmail(db, id, { classification: { ...tag } });
      return { ...tag, platform: byRule === 'techpilot' };
    });
    const tag: Partial<RouteTag> = routed ? { route: routed.route, route_by: routed.route_by } : {};
    if (routed && routed.route !== 'request' && routed.route !== 'directory_enquiry') return await handleRoute(routed.route, signals.dmarc_pass);
    const forced = routed ? { route: routed.route as 'request' | 'directory_enquiry', by: routed.route_by, platform: routed.platform } : null;
    const directory = forced?.route === 'directory_enquiry';

    // 2 triage-rules, 3 triage
    const rules = await run('triage-rules', PURE, async () => (forced ? { kind: null, reason: 'routed' } : triageRules(signals)));
    const triaged: TriageV1 = rules.kind
      ? { kind: rules.kind, language: 'und', injection_suspected: false, confidence: 1 }
      : await llmStep<TriageV1, TriageV1>('triage', LLM_CLASSIFY, prompts.triage, async () => classifyContent(await emailForModel(), records), async (v) => ({
          kind: v.kind,
          language: strip(v.language, 8) ?? 'und',
          injection_suspected: v.injection_suspected === true,
          confidence: v.confidence,
        }));
    const triage: TriageV1 = forced ? { ...triaged, kind: routedKind(triaged.kind, forced) } : triaged;

    // 3a end-non-rfq
    if (triage.kind === 'spam' || triage.kind === 'auto_reply' || triage.kind === 'other') {
      const kind = triage.kind;
      await run('end-non-rfq', DB, async () => {
        await updateInboundEmail(db, id, { kind, status: kind === 'spam' ? 'spam' : 'rejected', classification: { ...tag, triage: rules.kind ? 'rules' : 'model', reason: rules.reason, confidence: triage.confidence } });
        await closeRun(db, run_id, { status: 'skipped', output: { kind, reason: rules.kind ? rules.reason : 'model' } }, acc);
        if (kind === 'other') {
          const row = await readRow();
          await sendNotice(env, ports, 'mail_notice', notRfqCard({ run_id, site_origin: env.SITE_ORIGIN, inbound_email_id: id, sender_email: row.from_email, language: triage.language, file_kinds: fileKinds(records) }), run_id);
        }
        return true;
      });
      log(kind);
      return { outcome: kind, run_id };
    }

    // 3b hand-to-replies (the reply consumer acts only while agent.quote is on)
    if (triage.kind === 'reply') {
      const handed = await run('hand-to-replies', DB, async () => {
        const quoteFlag = await readFlag(env, 'agent.quote', tenant);
        if (!quoteFlag.enabled) {
          await updateInboundEmail(db, id, { kind: 'reply', status: 'needs_review', error: 'quote_agent_off' });
          await closeRun(db, run_id, { status: 'skipped', error: 'quote_agent_off', output: { kind: 'reply' } }, acc);
          const row = await readRow();
          await sendNotice(env, ports, 'customer_reply', replyHeldCard({ run_id, site_origin: env.SITE_ORIGIN, inbound_email_id: id, sender_email: row.from_email }), run_id);
          return { queued: false };
        }
        need(env, 'AGENT_EVENTS');
        await updateInboundEmail(db, id, { kind: 'reply' });
        await env.AGENT_EVENTS.send({ v: 1, type: 'inbound-reply', inbound_email_id: id, tenant_id: tenant }, { contentType: 'json' });
        await closeRun(db, run_id, { status: 'succeeded', output: { kind: 'reply' } }, acc);
        return { queued: true };
      });
      log(handed.queued ? 'reply' : 'reply_held');
      return { outcome: handed.queued ? 'reply' : 'reply_held', run_id };
    }

    const kind: 'rfq' | 'techpilot' = triage.kind === 'techpilot' ? 'techpilot' : 'rfq';
    /** The mail comes from a platform: the customer is the contact in its text, not the sender. */
    const contactKind = directory ? 'techpilot' : kind;
    const source: 'email' | 'techpilot' = kind === 'techpilot' ? 'techpilot' : 'email';

    // 4 thread-check
    const thread = await run('thread-check', DB, async () => {
      if (!signals.in_reply_to && signals.references === 0 && !signals.rfq_number) return { matched: false as const };
      const row = await readRow();
      const m = await match(db, { message_id: row.message_id, in_reply_to: row.in_reply_to, references: row.references_ids ?? [], subject: row.subject, from_email: row.from_email }, { tenant_id: tenant, rules: [1, 2, 3] });
      if (m.rule === 1 || m.rule === 2 || m.rule === 3) return { matched: true as const, rule: m.rule, confidence: m.confidence, rfq_id: m.rfq_id, quote_workflow_id: m.quote_workflow_id };
      return { matched: false as const };
    });

    // 4a follow-up of a known RFQ: flag and mode first, then a human confirms unless every check passes
    let attach = thread.matched;
    if (thread.matched) {
      const follow = await flagGate('attach');
      const check = await run('follow-up-decide', DB, async () => {
        const d4 = decideFollowUp({ mode: follow.mode, match_confidence: thread.confidence, min_confidence: follow.min_confidence, dmarc_pass: signals.dmarc_pass, forwarded: signals.forwarded === true, injection_suspected: triage.injection_suspected });
        const rfq = await getRfq(db, thread.rfq_id);
        const card: Omit<FollowUpCardInput, 'sender_masked'> = {
          run_id,
          site_origin: env.SITE_ORIGIN,
          inbound_email_id: id,
          rfq_number: rfq?.rfq_number ?? null,
          rule: thread.rule,
          file_kinds: fileKinds(records),
          files: records.filter((r) => RFQ_FILE_KINDS.has(r.kind) && !r.inline).length,
          reasons: d4.reasons,
          dmarc_pass: signals.dmarc_pass,
          injection_suspected: triage.injection_suspected,
        };
        return { mode: follow.mode, needs_card: d4.needs_card, reasons: d4.reasons as CardReason[], card };
      });

      if (check.mode === 'shadow') {
        await run('shadow-follow-up', DB, async () => {
          await updateInboundEmail(db, id, { kind, classification: { ...tag, triage: 'model', follow_up_rule: thread.rule, confidence: thread.confidence } });
          await closeRun(db, run_id, { status: 'succeeded', output: { mode: 'shadow', follow_up: true, rule: thread.rule, rfq_id: thread.rfq_id, needs_card: check.needs_card, reasons: check.reasons } }, acc);
          await sendNotice(env, ports, 'mail_notice', followUpShadowCard({ ...check.card, ...(await readSender()) }, check.needs_card), run_id);
          return true;
        });
        log('shadow');
        return { outcome: 'shadow', run_id };
      }

      if (check.needs_card) {
        await run('request-follow-up', DB, async () => {
          const { price_missing: _ignored, ...usage } = usageColumns(acc);
          const { telegram_message_id } = await request(env, ports, { run_id, card: followUpCard({ ...check.card, ...(await readSender()) }) }, { patch: usage, output: { inbound_email_id: id, rule: thread.rule, candidates: [{ rfq_id: thread.rfq_id, quote_workflow_id: thread.quote_workflow_id ?? null }] } });
          return { telegram_message_id };
        });
        current = 'request-follow-up';
        const waited = await waitWithReminder<DecisionEventPayload>(
          step,
          {
            run_id,
            type: 'reply-confirmed',
            first: CONFIRM_FIRST,
            second: CONFIRM_SECOND,
            card: async () => followUpCard({ ...check.card, ...(await readSender()) }, { reminder: true }),
            onTimeout: async () => {
              await run('follow-up-timeout', DB, async () => {
                await updateInboundEmail(db, id, { status: 'needs_review' });
                await closeRun(db, run_id, { status: 'cancelled', error: 'confirmation_timeout' }, acc);
                return true;
              });
            },
          },
          { env, ports },
        );
        if ('timedOut' in waited) {
          log('timed_out');
          return { outcome: 'timed_out', run_id };
        }
        const verb = String(waited.event.verb);
        if (verb === 'new_rfq') attach = false;
        else if (verb !== 'attach_1') {
          await run('follow-up-ignored', DB, async () => {
            await updateInboundEmail(db, id, { status: 'rejected' });
            await closeRun(db, run_id, { status: 'cancelled', output: { verb: verb.slice(0, 40), follow_up: true } }, acc);
            return true;
          });
          log('ignored');
          return { outcome: 'ignored', run_id };
        } else await flagGate('attach-confirmed');
      }
    }

    // 4b attach-to-rfq
    if (thread.matched && attach) {
      const rfqId = thread.rfq_id;
      const attached = await run('attach-to-rfq', DB, async () => {
        need(env, 'RFQ_THREAD');
        const row = await readRow();
        const rfq = await getRfq(db, rfqId);
        await env.RFQ_THREAD.get(env.RFQ_THREAD.idFromName(rfqId)).appendInbound(id, row.message_id);
        await updateInboundEmail(db, id, { kind, status: 'attached', rfq_id: rfqId, quote_workflow_id: thread.quote_workflow_id ?? null });
        return { rfq_number: rfq?.rfq_number ?? null };
      });
      const files = await copyFiles(rfqId, source, []);
      const signalsOfText = await run('attach-process', BLOB, async () => processRules(await readBodyText(), fileKinds(records)));
      const jobs = await enqueueCad(rfqId, files, signalsOfText.process ?? 'other', []);
      await run('attach-close', DB, async () => {
        await closeRun(db, run_id, { status: 'succeeded', output: { kind, attached_to: rfqId, rule: thread.rule, files: files.length, cad_jobs: jobs.length } }, acc);
        const row = await readRow();
        await sendNotice(env, ports, 'customer_reply', attachedCard({ run_id, site_origin: env.SITE_ORIGIN, inbound_email_id: id, rfq_number: attached.rfq_number, sender_email: row.from_email, files: files.length, cad_jobs: jobs.length }), run_id);
        return true;
      });
      log('attached');
      return { outcome: 'attached', run_id, rfq_id: rfqId };
    }

    // 5 extract
    await flagGate('extract');
    let unreadable = 0;
    const extract = await llmStep<RfqExtractV1, ExtractSummary>(
      'extract',
      LLM_EXTRACT,
      prompts.extract,
      async () => {
        const input = await extractInput(ports, records, await emailForModel());
        unreadable = input.unreadable;
        return input.user;
      },
      async (value) => {
        const confidence = extractConfidence(value);
        await updateInboundEmail(db, id, { kind, parsed: boundedParsed(value), parse_confidence: confidence });
        return summaryOf(value, confidence, unreadable);
      },
    );

    // 6 classify-process (+ rules), combine-process
    const classified = await llmStep<ClassifyProcessV1, { model: ClassifyProcessV1; rules: ProcessRuleResult }>(
      'classify-process',
      LLM_CLASSIFY,
      prompts.classify,
      async () => classifyContent(await emailForModel(), records),
      async (value) => ({
        model: { process: value.process, confidence: value.confidence, signals: (value.signals ?? []).slice(0, 5).map((s) => String(s).slice(0, 60)) },
        rules: processRules(await readBodyText(), fileKinds(records)),
      }),
    );
    const proc = await run<ProcessDecision>('combine-process', PURE, async () => combineProcess(classified.rules, classified.model));

    // 7 dedupe-customer
    const customer = await run('dedupe-customer', DB, async () => {
      const row = await readRow();
      const x = row.parsed as unknown as RfqExtractV1 | null;
      const contact = contactEmailFor(contactKind, row.from_email, x?.contact_email?.value ?? null, await readBodyText());
      const c = await customerCandidates(db, tenant, contact, x?.vat_id?.value ?? null);
      await updateInboundEmail(db, id, { classification: { ...tag, process: proc.process, confidence: proc.confidence, signals: proc.signals, source: proc.source } });
      const fit = await fitLinesOfMail(env, tenant, row.parsed, records, proc.process);
      return { customer_id: c.customer_id, suggestions: c.suggestions.length, fit };
    });

    // 8 decide
    const decision = await run('decide', PURE, async () => {
      const d8 = decideCard({
        mode: latest.mode,
        confidence: extract.confidence,
        process_confidence: proc.confidence,
        min_confidence: latest.min_confidence,
        dmarc_pass: signals.dmarc_pass,
        forwarded: signals.forwarded === true,
        injection_suspected: triage.injection_suspected || extract.injection_suspected,
        customer_id: customer.customer_id,
        company: extract.company,
      });
      const card: Omit<IntakeCardInput, 'sender_masked'> = {
        run_id,
        site_origin: env.SITE_ORIGIN,
        inbound_email_id: id,
        kind,
        directory,
        company: extract.company,
        country: extract.country,
        language: extract.language ?? triage.language,
        parts: partCount({ parts: extract.parts } as unknown as RfqExtractV1, records.filter((r) => CAD_KINDS.has(r.kind) && !r.inline).length),
        file_kinds: fileKinds(records),
        process: proc.process,
        process_confidence: proc.confidence,
        confidence: extract.confidence,
        customer: customer.customer_id ? 'existing' : customer.suggestions > 0 ? 'suggested' : 'new',
        reasons: d8.reasons,
        dmarc_pass: signals.dmarc_pass,
        injection_suspected: triage.injection_suspected || extract.injection_suspected,
        unreadable: extract.unreadable,
        reading: extract.parts.flatMap((part) => part.reading ?? []),
        ...(extract.request ? { request: extract.request } : {}),
        min_confidence: latest.min_confidence,
        drawing: drawingOf(records, extract.parts),
        fit: customer.fit,
      };
      return { mode: latest.mode, needs_card: d8.needs_card, reasons: d8.reasons as CardReason[], card };
    });

    if (decision.mode === 'shadow') {
      await run('shadow-notice', DB, async () => {
        await closeRun(db, run_id, { status: 'succeeded', output: { mode: 'shadow', needs_card: decision.needs_card, reasons: decision.reasons, process: proc.process, confidence: extract.confidence, parts: decision.card.parts } }, acc);
        await sendNotice(env, ports, 'mail_notice', shadowCard({ ...decision.card, ...(await readSender()) }, decision.needs_card), run_id);
        return true;
      });
      log('shadow');
      return { outcome: 'shadow', run_id };
    }

    // 9 request-confirmation, 10 wait-confirmation
    let process: Process = proc.process;
    let confirmedBy: string | null = null;
    if (decision.needs_card) {
      await run('request-confirmation', DB, async () => {
        const { price_missing: _ignored, ...usage } = usageColumns(acc);
        const { telegram_message_id } = await request(env, ports, { run_id, card: intakeCard({ ...decision.card, ...(await readSender()) }) }, { patch: usage });
        return { telegram_message_id };
      });
      current = 'request-confirmation';
      const waited = await waitWithReminder<DecisionEventPayload>(
        step,
        {
          run_id,
          type: 'intake-confirmed',
          first: CONFIRM_FIRST,
          second: CONFIRM_SECOND,
          card: async () => intakeCard({ ...decision.card, ...(await readSender()) }, { reminder: true }),
          onTimeout: async () => {
            await run('confirmation-timeout', DB, async () => {
              await updateInboundEmail(db, id, { status: 'needs_review' });
              await closeRun(db, run_id, { status: 'cancelled', error: 'confirmation_timeout' }, acc);
              return true;
            });
          },
        },
        { env, ports },
      );
      if ('timedOut' in waited) {
        log('timed_out');
        return { outcome: 'timed_out', run_id };
      }
      const verb = waited.event.verb;
      confirmedBy = typeof waited.event.actor === 'string' ? waited.event.actor : null;
      if (!VERB_PROCESS[verb]) {
        // not_rfq is decided by decide() (the instance is terminated); any other verb ends the run the same way.
        await run('not-rfq', DB, async () => {
          await updateInboundEmail(db, id, { status: 'rejected' });
          await closeRun(db, run_id, { status: 'cancelled', output: { verb: String(verb).slice(0, 40) } }, acc);
          return true;
        });
        log('not_rfq');
        return { outcome: 'not_rfq', run_id };
      }
      process = VERB_PROCESS[verb];
    }

    // 11 create-rfq
    await flagGate('create');
    const cadFiles = records.filter((r) => CAD_KINDS.has(r.kind) && !r.inline);
    const created = await run('create-rfq', DB, async () => {
      const row = await readRow();
      const x = row.parsed as unknown as RfqExtractV1 | null;
      if (!x || !Array.isArray(x.parts)) throw new NonRetryableError('parsed_missing');
      const n = partCount(x, cadFiles.length);
      const partIds: string[] = [];
      for (let i = 0; i < n; i++) partIds.push(await uuidV5(id, `part-${i + 1}`));
      const payload = rfqPayload({
        extract: x,
        process,
        source,
        contact_email: contactEmailFor(contactKind, row.from_email, x.contact_email?.value ?? null, await readBodyText()),
        company_fallback: companyFallback(contactKind, row.from_email),
        now: ports.clock.now().toISOString(),
        part_ids: partIds,
        cad_files: cadFiles.map((f) => ({ n: f.n, filename: f.filename })),
      });
      const language = cleanLanguage(x.language) ?? cleanLanguage(triage.language);
      if (language) payload.language = language;
      if (directory) payload.attribution = { channel: 'directory' };
      const r = await createEmailRfq(db, id, payload, source);
      return {
        rfq_id: r.rfq_id,
        rfq_number: r.rfq_number,
        customer_id: r.customer_id,
        parts: payload.parts.map((part) => ({ id: part.id, refs: (part.original_values.attachment_refs as number[]) ?? [] })),
        company_fallback: !x.company?.value,
        language: language ?? null,
      };
    });

    // 12 copy-files
    const files = await copyFiles(created.rfq_id, source, created.parts);

    // 13 enqueue-cad
    const jobs = await enqueueCad(created.rfq_id, files, process, extract.parts);

    // 14 start-quote
    const quote = await run('start-quote', DB, async () => {
      const flag = await readFlag(env, 'agent.quote', tenant);
      if (!flag.enabled) return { started: false, instance_id: null };
      need(env, 'QUOTE');
      const instance_id = quoteInstanceId(created.rfq_id, 1);
      try {
        await env.QUOTE.create({ id: instance_id, params: { v: 1, rfq_id: created.rfq_id, quote_version: 1, tenant_id: tenant, trigger: 'intake' } });
      } catch (error) {
        if (!isAlreadyExists(error)) throw error;
      }
      return { started: true, instance_id };
    });

    // 15 acknowledge (only a card a person confirmed in mode 'assist' gets here)
    const acknowledged = decision.mode === 'assist' && decision.needs_card ? await acknowledge(created, files.length, signals.automatic ?? null, contactKind === 'techpilot') : null;

    // 16 notify-and-close
    await run('notify-and-close', DB, async () => {
      await closeRun(
        db,
        run_id,
        {
          status: 'succeeded',
          output: {
            rfq_id: created.rfq_id,
            rfq_number: created.rfq_number,
            process,
            confidence: extract.confidence,
            parts: created.parts.length,
            files: files.length,
            cad_jobs: jobs.length,
            quote_instance_id: quote.instance_id,
            confirmed: decision.needs_card,
            confirmed_by: confirmedBy,
            company_fallback: created.company_fallback,
            ...(acknowledged ? { acknowledgement: acknowledged.outcome === 'not_sent' ? acknowledged.reason : acknowledged.outcome } : {}),
          },
        },
        acc,
      );
      await sendNotice(
        env,
        ports,
        'rfq_received',
        createdCard({ run_id, site_origin: env.SITE_ORIGIN, rfq_id: created.rfq_id, rfq_number: created.rfq_number, company: extract.company, country: extract.country, parts: created.parts.length, files: files.length, cad_jobs: jobs.length, quote_started: quote.started, ...(acknowledged && !(acknowledged.outcome === 'not_sent' && acknowledged.reason === 'switched_off') ? { acknowledgement: ackText(acknowledged) } : {}) }),
        run_id,
      );
      return true;
    });
    log('rfq_created');
    return { outcome: 'rfq_created', run_id, rfq_id: created.rfq_id };
  } catch (error) {
    if (error instanceof Halt) return error.result;
    const failedStep = current;
    const code = errorCode(error);
    await step.do('fail-run', DB, async () => {
      await failRun(env, ports, run_id, { error: code, failed_step: failedStep, restartable: true }, acc);
      await updateInboundEmail(db, id, { status: 'failed', error: code });
      return true;
    });
    log('failed');
    return { outcome: 'failed', run_id, failed_step: failedStep };
  }

  // ----- mail with its own route -----

  async function handleRoute(route: HandledRoute | 'ignore', dmarcPass: boolean): Promise<IntakeResult> {
    const registered = route === 'ignore' ? null : (d.handlers ?? ROUTE_HANDLERS)[route];
    const switchedOff = registered?.enabled ? !(await run('route-switch', DB, async () => registered.enabled!(env, tenant))) : false;
    const handler = switchedOff ? null : registered;
    const done = (outcome: IntakeOutcome = 'routed'): IntakeResult => {
      log(outcome === 'routed' ? `route_${route}` : outcome);
      return { outcome, run_id };
    };
    const kind: InboundKind = route === 'techpilot' ? 'techpilot' : 'other';
    const notice = async (next: string): Promise<void> => {
      const row = await readRow();
      await sendNotice(env, ports, 'mail_notice', routedMailCard({ run_id, site_origin: env.SITE_ORIGIN, inbound_email_id: id, route, sender_email: row.from_email, next }), run_id);
    };

    if (!handler) {
      await run(route === 'ignore' ? 'route-ignore' : 'route-store', DB, async () => {
        await updateInboundEmail(db, id, { kind, status: route === 'ignore' ? 'rejected' : 'parsed' });
        await closeRun(db, run_id, { status: 'skipped', output: { route, reason: route === 'ignore' ? 'ignored' : switchedOff ? 'switched_off' : 'no_parser' } }, acc);
        if (route === 'techpilot') await notice('stored; choose "Quote request" in the inbox to handle it as one');
        return true;
      });
      return done();
    }

    const readMail = async (): Promise<RouteMail> => {
      const raw = await ports.blob.get(rawKey(sha));
      if (!raw) throw new NonRetryableError('raw_mime_missing');
      const mail = await parseMime(await new Response(raw.body).arrayBuffer(), { links: true });
      const row = await readRow();
      return { id, from_email: row.from_email, subject: row.subject, text: mail.text, links: mail.links };
    };

    const reading = await run('route-read', BLOB, async () => {
      const r = handler.parse(await readMail());
      if (!r) {
        await updateInboundEmail(db, id, { kind, status: 'needs_review', error: 'route_not_readable' });
        await closeRun(db, run_id, { status: 'skipped', output: { route, reason: 'not_readable' } }, acc);
        await notice('the mail does not look as expected; check it in the inbox');
        return null;
      }
      const problem = platformReading(r.parsed)?.problem;
      if (problem) {
        await updateInboundEmail(db, id, { kind, parsed: r.parsed, status: 'needs_review', error: 'route_not_readable' });
        await closeRun(db, run_id, { status: 'skipped', output: { route, reason: 'not_readable', problem } }, acc);
        await notice(`not readable: ${UNREAD_REASONS[problem]}. Look at the mail in the inbox`);
        return null;
      }
      await updateInboundEmail(db, id, { kind, parsed: r.parsed });
      return { count: r.count, what: r.what ?? 'entries', unread: r.unread ?? 0, message: Boolean(r.message) };
    });
    if (!reading) return done();

    if (reading.message) {
      const outcome = await run('route-message', DB, async () => {
        const m = handler.parse(await readMail())?.message;
        return m ? (await notifyVia(env, ports, { type: m.type, content: { text: m.text, preview_off: true }, subject: { type: 'run', id: run_id } })).outcome : 'failed';
      });
      if (!handler.apply) {
        await run('route-close', DB, async () => {
          // Not on the owner's phone (failed, or held by the quiet hours): the inbox row asks for a look.
          await updateInboundEmail(db, id, outcome === 'sent' ? { status: 'parsed' } : { status: 'needs_review', error: `message_${outcome}` });
          await closeRun(db, run_id, { status: 'succeeded', output: { route, message: outcome } }, acc);
          return true;
        });
        return done();
      }
    }

    const apply = handler.apply;
    if (!apply) {
      await run('route-close', DB, async () => {
        await updateInboundEmail(db, id, { status: 'parsed' });
        await closeRun(db, run_id, { status: 'succeeded', output: { route, count: reading.count } }, acc);
        return true;
      });
      return done();
    }

    // The latest flag decides, not the one of the start.
    const { mode } = await flagGate('route');
    const cardInput = async () => ({
      run_id, site_origin: env.SITE_ORIGIN, inbound_email_id: id, route, sender_masked: (await readSender()).sender_masked ?? '***', count: reading.count, what: reading.what, dmarc_pass: dmarcPass,
    });
    if (mode === 'shadow') {
      await run('route-shadow', DB, async () => {
        await updateInboundEmail(db, id, { status: 'parsed' });
        await closeRun(db, run_id, { status: 'succeeded', output: { mode: 'shadow', route, count: reading.count } }, acc);
        await sendNotice(env, ports, 'mail_notice', routeItemsCard({ ...(await cardInput()), shadow: true }), run_id);
        return true;
      });
      return done('shadow');
    }
    if (!dmarcPass || (mode !== 'auto' && !handler.informs)) {
      await run('request-route-confirmation', DB, async () => {
        const { telegram_message_id } = await request(env, ports, { run_id, card: routeItemsCard(await cardInput()) });
        return { telegram_message_id };
      });
      current = 'request-route-confirmation';
      const waited = await waitWithReminder<DecisionEventPayload>(
        step,
        {
          run_id,
          type: 'intake-confirmed',
          first: CONFIRM_FIRST,
          second: CONFIRM_SECOND,
          card: async () => routeItemsCard(await cardInput(), { reminder: true }),
          onTimeout: async () => {
            await run('route-timeout', DB, async () => {
              await updateInboundEmail(db, id, { status: 'needs_review' });
              await closeRun(db, run_id, { status: 'cancelled', error: 'confirmation_timeout' }, acc);
              return true;
            });
          },
        },
        { env, ports },
      );
      if ('timedOut' in waited) return done('timed_out');
      if (waited.event.verb !== 'add_items') {
        await run('route-declined', DB, async () => {
          await updateInboundEmail(db, id, { status: 'rejected' });
          await closeRun(db, run_id, { status: 'cancelled', output: { route, verb: String(waited.event.verb).slice(0, 40) } }, acc);
          return true;
        });
        return done('ignored');
      }
      await flagGate('route-confirmed');
    }
    await run('route-apply', DB, async () => {
      const r = await apply(db, (await readRow()).parsed ?? {});
      await updateInboundEmail(db, id, reading.unread > 0 ? { status: 'needs_review', error: 'route_partly_read' } : { status: 'matched' });
      await closeRun(db, run_id, { status: 'succeeded', output: { route, created: r.created, known: r.known, ...(reading.unread > 0 ? { unread: reading.unread } : {}) } }, acc);
      // Without a card nobody has seen the count of what could not be read.
      if (reading.unread > 0 && mode === 'auto' && dmarcPass && !handler.informs) await notice(`${reading.unread} of its entries could not be read; look at the mail in the inbox`);
      return true;
    });
    return done();
  }

  // ----- the acknowledgement of a confirmed request -----

  /** Never throws: the request exists, and a mail that could not be sent must not put its run behind a failure card. */
  async function acknowledge(rfq: { rfq_id: string; rfq_number: string; language: string | null }, fileCount: number, automatic: string | null, platform: boolean): Promise<AckOutcome | null> {
    const input = async (): Promise<AckInput> => {
      const row = await readRow();
      // A sender rule counts here also while value.routes is off: a mail from a platform is never answered.
      const byRule = await routeOfMail(db, row.from_email, row.subject);
      return { rfq_id: rfq.rfq_id, rfq_number: rfq.rfq_number, files: fileCount, language: rfq.language, from_email: row.from_email, message_id: row.message_id, automatic, platform: platform || (byRule !== null && byRule !== 'request'), tenant_id: tenant, parent_run_id: run_id };
    };
    const d1 = (env as { DB?: D1Database }).DB;
    const driver = d.driver !== undefined ? d.driver : d1 ? d1Driver(d1) : null;
    try {
      return await run('acknowledge', SEND, async () => sendRfqAck({ env, ports, driver }, await input()));
    } catch {
      try {
        return await run('acknowledge-failed', DB, async () => abandonRfqAck({ ports }, { rfq_id: rfq.rfq_id, tenant_id: tenant }));
      } catch {
        return null;
      }
    }
  }

  // ----- steps shared by the new-RFQ and the follow-up paths -----

  /** copy-file-<n> per RFQ file kind, then insert-files: rfq_files rows (one per sha256). */
  async function copyFiles(rfqId: string, src: 'email' | 'techpilot', parts: ReadonlyArray<{ id: string; refs: number[] }>): Promise<CopiedFile[]> {
    const wanted = records.filter((r) => RFQ_FILE_KINDS.has(r.kind) && !r.inline);
    const rows: RfqFileRow[] = [];
    for (const r of wanted) {
      const partId = parts.find((pt) => pt.refs.includes(r.n))?.id ?? null;
      const row = await agentFileRow({ rfq_id: rfqId, name: r.filename, sha256: r.sha256, size_bytes: r.size_bytes, content_type: r.content_type, source: src, part_id: partId, tenant_id: tenant });
      rows.push(row);
      await run(`copy-file-${r.n}`, BLOB, async () => {
        const target = row.r2_key as string;
        if (!(await ports.blob.head(target))) await ports.blob.copy(r.r2_key, target);
        return true;
      });
    }
    if (rows.length === 0) return [];
    return run('insert-files', DB, async () => {
      const stored = await insertAgentFiles(db, rfqId, rows);
      const bySha = new Map(stored.map((s) => [s.sha256, s]));
      const out: CopiedFile[] = [];
      for (const r of wanted) {
        const s = bySha.get(r.sha256);
        if (!s || out.some((o) => o.id === s.id)) continue;
        out.push({ id: s.id, n: r.n, kind: r.kind, r2_key: s.r2_key as string, sha256: r.sha256, size_bytes: r.size_bytes, content_type: r.content_type, file_name: s.file_name });
      }
      return out;
    });
  }

  /** enqueue-cad: one analyse job per CAD file, then RfqThread.expectCadJobs (also with no job, so cad-done fires). */
  async function enqueueCad(rfqId: string, files: readonly CopiedFile[], process: Process, parts: ExtractSummary['parts']): Promise<string[]> {
    const result = await run('enqueue-cad', DB, async () => {
      need(env, 'RFQ_THREAD');
      const ids: string[] = [];
      for (const f of files.filter((x) => CAD_KINDS.has(x.kind))) {
        const part = parts.find((pt) => pt.refs.includes(f.n)) ?? (parts.length === 1 ? parts[0] : undefined);
        const r = await enqueueCadJob(env, db, {
          tenant_id: tenant,
          rfq_id: rfqId,
          rfq_file_id: f.id,
          quote_workflow_id: null,
          job_type: 'analyse',
          input: { r2_key: f.r2_key, sha256: f.sha256, content_type: f.content_type, size_bytes: f.size_bytes, file_name: f.file_name },
          params: { material: cadMaterial(part?.material ?? null), thickness_override: part?.thickness_mm ?? 0, k_factor_override: 0, drawing_size: 'A4', process },
          requested_by_run_id: run_id,
        });
        ids.push(r.job_id);
      }
      await env.RFQ_THREAD.get(env.RFQ_THREAD.idFromName(rfqId)).expectCadJobs(ids);
      return { job_ids: ids };
    });
    return result.job_ids;
  }
}

interface CopiedFile {
  id: string;
  n: number;
  kind: AttachmentRecord['kind'];
  r2_key: string;
  sha256: string;
  size_bytes: number;
  content_type: string;
  file_name: string;
}

/** A material name as a CAD job parameter (letters, digits and ._+-/() only), else '' (the backend default). */
export function cadMaterial(material: string | null): string {
  const value = String(material ?? '').trim();
  return /^[A-Za-z0-9 ._+\-/()]{1,60}$/.test(value) ? value : '';
}

/** inbound_emails.parsed: the extract as returned, replaced by a marker above 32 KB. */
function boundedParsed(value: RfqExtractV1): Record<string, unknown> {
  const json = JSON.stringify(value);
  return json.length <= 32_768 ? (value as unknown as Record<string, unknown>) : { truncated: true, bytes: json.length };
}

/** The attachment to look at beside the reading: the first PDF or image, one a part names first. */
function drawingOf(records: readonly AttachmentRecord[], parts: ReadonlyArray<{ refs: number[] }>): number | null {
  const drawings = records.filter((r) => !r.inline && (r.kind === 'pdf' || r.kind === 'image')).map((r) => r.n);
  const named = new Set(parts.flatMap((p) => p.refs));
  return drawings.find((n) => named.has(n)) ?? drawings[0] ?? null;
}

function readField(field: { value: unknown; confidence: unknown } | null | undefined, unit = ''): ReadField {
  const v = field?.value;
  const text = typeof v === 'number' ? (Number.isFinite(v) && v > 0 ? `${v}${unit}` : null) : typeof v === 'string' ? strip(v, 120) : null;
  const c = field?.confidence;
  return { value: text && /@|:\/\//.test(text) ? 'see the inbox' : text, confidence: typeof c === 'number' && Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0 };
}

/** The contact fields and the VAT number leave the step without their values. */
function requestReading(x: RfqExtractV1): RequestReading {
  const others = ([['first name', x.contact_first_name], ['last name', x.contact_last_name], ['e-mail', x.contact_email], ['phone', x.phone], ['VAT number', x.vat_id]] as const)
    .map(([label, field]) => ({ label, ...readField(field) }))
    .filter((f) => f.value !== null)
    .map(({ label, confidence }) => ({ label, confidence }));
  return { company: readField(x.company), country: readField(x.country), deadline: readField(x.deadline), others };
}

function summaryOf(x: RfqExtractV1, confidence: number, unreadable: number): ExtractSummary {
  const country = typeof x.country?.value === 'string' && /^[A-Za-z]{2}$/.test(x.country.value.trim()) ? x.country.value.trim().toUpperCase() : null;
  return {
    company: strip(x.company?.value ?? null, 120),
    country,
    language: strip(x.language, 8),
    confidence,
    injection_suspected: x.injection_suspected === true,
    parts: (x.parts ?? []).slice(0, 100).map((p, index) => ({
      refs: (p.attachment_refs ?? []).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 50),
      material: strip(p.material?.value ?? null, 60),
      thickness_mm: typeof p.thickness_mm?.value === 'number' && Number.isFinite(p.thickness_mm.value) && p.thickness_mm.value > 0 ? p.thickness_mm.value : null,
      process_hint: p.process_hint,
      // The card shows a few parts only; the inbox has all of them.
      ...(index <= READING_PARTS ? { reading: { quantity: readField(p.quantity), material: readField(p.material), thickness: readField(p.thickness_mm, ' mm'), finish: readField(p.finish), tolerance: readField(p.tolerance) } } : {}),
    })),
    request: requestReading(x),
    unreadable,
  };
}

/** A notice card without buttons; a Telegram failure is logged and ignored (the dashboard lists the run). */
async function sendNotice(env: OpsEnv, ports: Ports, type: 'mail_notice' | 'customer_reply' | 'rfq_received', card: CardV1, runId: string): Promise<void> {
  const sent = await notifyVia(env, ports, { type, content: { card }, subject: { type: 'run', id: runId } });
  if (sent.outcome === 'failed') console.error(formatLogLine(LOG_PREFIX, 'card send failed', { run_id: runId, kind: card.kind }));
}

/**
 * User content of the extract call: one PDF (the first readable one, trimmed to 5 pages) and up to 3 PNG/JPEG
 * images of at most 3.75 MB as base64, within a 20 MB request; unreadable = PDFs that do not load, are encrypted or
 * would unpack to far more than their size (src/pdf/guard.ts), plus archives with entries or problems that were not extracted.
 */
export async function extractInput(
  ports: Pick<Ports, 'blob'>,
  records: readonly AttachmentRecord[],
  email: EmailForModel,
): Promise<{ user: LlmContent[]; unreadable: number }> {
  let unreadable = records.filter((r) => (r.skipped_entries ?? 0) > 0 || (r.flags ?? []).some((f) => f.startsWith('zip_') && !f.startsWith('zip_entry_'))).length;
  let pdf: DocumentForModel | null = null;
  const images: ImageForModel[] = [];
  let budget = MAX_REQUEST_BYTES - (email.text.length + 8192);
  const readBytes = async (key: string): Promise<Uint8Array | null> => {
    const object = await ports.blob.get(key);
    return object ? new Uint8Array(await new Response(object.body).arrayBuffer()) : null;
  };
  for (const r of records) {
    if (r.inline) continue;
    if (r.kind === 'pdf') {
      if (pdf) continue;
      const bytes = await readBytes(r.r2_key);
      const trimmed = bytes && (await safeToOpen(bytes)) ? await trimPdf(bytes) : null;
      if (!trimmed || !trimmed.ok) {
        unreadable++;
        continue;
      }
      const base64 = bytesToBase64(trimmed.bytes);
      if (base64.length > budget) continue;
      budget -= base64.length;
      pdf = { n: r.n, name: r.filename, base64, note: trimmed.truncated ? `pages 1-${trimmed.pages} of ${trimmed.total_pages}` : `${trimmed.pages} page${trimmed.pages === 1 ? '' : 's'}` };
    } else if (r.kind === 'image' && images.length < MAX_IMAGES && (r.content_type === 'image/png' || r.content_type === 'image/jpeg')) {
      if (Math.ceil(r.size_bytes / 3) * 4 > MAX_IMAGE_BASE64) continue;
      const bytes = await readBytes(r.r2_key);
      if (!bytes) continue;
      const base64 = bytesToBase64(bytes);
      if (base64.length > budget) continue;
      budget -= base64.length;
      images.push({ n: r.n, name: r.filename, mediaType: r.content_type, base64 });
    }
  }
  return { user: extractContent(email, records, pdf, images), unreadable };
}

export type { InboundKind };
