// Drafts that wait for the owner (roadmap WP 1.2): the producer, the decisions on their cards, the send and the expiry.
//
//   createDraft()        the one function for producers: stores the text and puts its card on Telegram and the dashboard
//   decideDraft()        called by decide() for a claimed 'draft' card
//     approve            hand-over: the card turns into "Open and paste" (verbs posted, reject)
//                        send:      an agent-events 'decision' message; sendApprovedDraft() does the rest
//     edit               a new version of the text; the card stays open with a new token
//     posted, reject     the draft and its run are closed
//   sendApprovedDraft()  the consumer's half: the channel's sender (senders.ts), then 'sent'; a failure brings the card
//                        back with a note
//   expireDrafts()       dispatcher job: no answer for 7 days -> 'expired', without a reminder
//
// Rules
//   - Approval is for one text: the card carries the version it shows (output.draft_version). When the stored text has
//     moved on, the decision is not carried out and the card is shown again with the current text.
//   - The system sends only when the card said so (output.draft_mode) and the channel still has a sender; a hand-over
//     draft never reaches the queue. Nothing is sent from decide() itself.
//   - Once: the approval token is single use; a sender gets the same idempotency key on every attempt, and one that
//     cannot use it is started at most once (send_started_at).
//   - The text is in the drafts row and on Telegram only: never in agent_runs, a queue message or a log line.
//   - These functions change the Telegram card themselves; decide() leaves draft cards alone.

import {
  DRAFT_TITLE_MAX, draftTextProblem, isDraftChannel, OPEN_DRAFT_STATUSES, safeTargetUrl, type DraftChannel,
} from '../../../shared/src/business/drafts';
import type { QuoteEdits } from '../../../shared/src/agent-api';
import { formatLogLine } from '../../../shared/src/http/log';
import { request, retireCard } from '../agents/approval';
import { draftCard, type DraftMode } from '../agents/cards/draft';
import { closeRun, EMPTY_USAGE, isFinal, openRun, type RunTrigger } from '../agents/runs';
import { getRun, type AgentRunRow, type WaitingRun } from '../db/repos/agent-runs';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import type { DecisionMessageV1 } from '../queues/messages';
import { DRAFT_SENDERS, senderFor, type SenderRegistry, type SendResult } from './senders';
import { draftByKey, getDraft, patchDraft, type DraftPatch, type DraftRow } from './store';

export const DRAFT_TTL_MS = 7 * 86_400_000;
/** Attempts of one send (MAX_ATTEMPTS of the agent-events consumer). */
export const SEND_ATTEMPTS = 4;
const CLAIM_STALE_MS = 3_600_000;
const CODE_RE = /^[a-z0-9_]{1,40}$/;

export interface NewDraft {
  channel: DraftChannel;
  /** Who drafted it, e.g. 'growth.reddit'. */
  source: string;
  /** One draft per channel and key, for ever: a repeated step or job never asks twice (e.g. the lead or article id). */
  dedupe_key: string;
  /** What it is about, at most 120 characters. */
  title: string;
  body: string;
  /** E-mail subject. */
  subject?: string;
  /** For whom or where: a company, a thread title, a masked address (maskEmail). Never a full address. */
  target?: string;
  /** Where the owner posts it (http or https). */
  target_url?: string;
  /** Language of the text. */
  language?: string;
  /** Further lines of the card: business fields only. */
  details?: Array<{ label: string; value: string }>;
  /** The row it belongs to. Drafts of a deleted request (subject_type 'rfq') are deleted with it. */
  subject_type?: string;
  subject_id?: string;
  /** Ids and codes the sender needs. */
  meta?: Record<string, unknown>;
  /** The producer's run. */
  parent_run_id?: string;
  trigger?: RunTrigger;
  tenant_id?: string;
}

export interface DraftOptions {
  senders?: SenderRegistry;
}

function log(event: string, fields: Record<string, string | number>): void {
  console.log(formatLogLine(LOG_PREFIX, event, fields));
}

/** Puts the draft's current text on the run's card with a new token. */
async function showCard(env: OpsEnv, ports: Ports, runId: string, draft: DraftRow, mode: DraftMode, o: { note?: string; replace?: unknown } = {}): Promise<void> {
  await request(env, ports, { run_id: runId, card: draftCard({ run_id: runId, site_origin: env.SITE_ORIGIN, mode, draft, note: o.note }) }, {
    output: { draft_id: draft.id, draft_channel: draft.channel, draft_version: draft.version, draft_mode: mode },
    replace_message_id: typeof o.replace === 'number' ? o.replace : null,
  });
}

/** created: false when the channel already had a draft with this key (whatever became of it). Throws on input that
 *  cannot be shown or sent; the message never contains the text. */
export async function createDraft(env: OpsEnv, ports: Ports, d: NewDraft, o: DraftOptions = {}): Promise<{ draft_id: string; run_id: string; created: boolean }> {
  if (!isDraftChannel(d.channel)) throw new Error('draft refused: unknown channel');
  if (!d.dedupe_key || !d.source || !d.title.trim()) throw new Error('draft refused: dedupe_key, source and title are required');
  if (draftTextProblem(d)) throw new Error('draft refused: text empty or too long');
  if (d.target_url !== undefined && !safeTargetUrl(d.target_url)) throw new Error('draft refused: target_url');
  const now = ports.clock.now();
  const id = crypto.randomUUID();
  const subject = d.subject?.trim() || null;
  const inserted = await ports.db.insert('drafts', {
    id,
    channel: d.channel,
    source: d.source,
    dedupe_key: d.dedupe_key,
    status: 'pending',
    title: d.title.trim().slice(0, DRAFT_TITLE_MAX),
    subject,
    body: d.body,
    version: 1,
    versions: [{ v: 1, subject, body: d.body, by: d.source, at: now.toISOString() }],
    language: d.language ?? null,
    target: d.target ?? null,
    target_url: d.target_url ?? null,
    details: d.details ?? [],
    meta: d.meta ?? {},
    subject_type: d.subject_type ?? null,
    subject_id: d.subject_id ?? null,
    expires_at: new Date(now.getTime() + DRAFT_TTL_MS).toISOString(),
  }, { onConflict: ['channel', 'dedupe_key'], ignoreDuplicates: true, returning: 'id' });
  const draft = await draftByKey(ports.db, d.channel, d.dedupe_key);
  if (!draft) throw new Error('draft not stored');
  const opened = await openRun(ports.db, {
    agent: 'drafts', trigger: d.trigger ?? 'workflow', idempotency_key: `draft:${draft.id}`, subject_type: 'draft', subject_id: draft.id, parent_run_id: d.parent_run_id, tenant_id: d.tenant_id,
  });
  // A repeated call finishes what an interrupted one left: a pending draft whose run never got its card.
  if (draft.status === 'pending' && opened.status === 'running' && (opened.created || !(await getRun(ports.db, opened.run_id))?.output)) {
    await patchDraft(ports.db, draft.id, { agent_run_id: opened.run_id });
    await showCard(env, ports, opened.run_id, draft, senderFor(draft.channel, o.senders ?? DRAFT_SENDERS) ? 'send' : 'hand_over');
  }
  const created = inserted.length > 0;
  log('draft', { draft_id: draft.id, channel: draft.channel, outcome: created ? 'created' : 'exists' });
  return { draft_id: draft.id, run_id: opened.run_id, created };
}

type Output = Record<string, unknown>;

function modeOf(output: Output, draft: DraftRow, senders: SenderRegistry): DraftMode {
  return output.draft_mode === 'send' && senderFor(draft.channel, senders) ? 'send' : 'hand_over';
}

/** The columns of a new version, or null when the text is the stored one. */
function newVersion(draft: DraftRow, edits: QuoteEdits | undefined, by: string, now: Date): Pick<DraftRow, 'subject' | 'body' | 'version' | 'versions'> | null {
  const e = edits?.drafts;
  const subject = e?.subject === undefined ? draft.subject : e.subject.trim() || null;
  const body = e?.body_text ?? draft.body;
  if (subject === draft.subject && body === draft.body) return null;
  const version = draft.version + 1;
  return { subject, body, version, versions: [...draft.versions, { v: version, subject, body, by, at: now.toISOString() }] };
}

/** Carries out a decision on a draft card whose token decide() has claimed. An error leaves the card decidable. */
export async function decideDraft(
  env: OpsEnv,
  ports: Ports,
  run: Pick<WaitingRun, 'id'>,
  output: Output,
  d: { verb: string; actor: string; channel: DecisionMessageV1['channel']; edits?: QuoteEdits },
  o: DraftOptions = {},
): Promise<{ outcome: 'event_sent' | 'dismissed'; label: string }> {
  const db = ports.db;
  const senders = o.senders ?? DRAFT_SENDERS;
  const now = ports.clock.now();
  const message = output.telegram_message_id;
  const retire = (label: string) => retireCard(ports, run.id, message, output.card, label, d.actor);
  const draft = typeof output.draft_id === 'string' ? await getDraft(db, output.draft_id) : null;
  if (!draft || !OPEN_DRAFT_STATUSES.includes(draft.status)) {
    await closeRun(db, run.id, { status: 'cancelled', error: 'draft_closed' }, EMPTY_USAGE);
    await retire('No longer open');
    return { outcome: 'dismissed', label: 'No longer open' };
  }
  const decided = { decided_by: d.actor, decided_at: now.toISOString() };

  if (d.verb === 'reject' || d.verb === 'posted') {
    const posted = d.verb === 'posted';
    await patchDraft(db, draft.id, { status: posted ? 'posted_by_owner' : 'rejected', finished_at: now.toISOString(), ...decided });
    await closeRun(db, run.id, { status: posted ? 'succeeded' : 'cancelled' }, EMPTY_USAGE);
    const label = posted ? 'Marked as posted' : 'Rejected';
    await retire(label);
    return { outcome: 'dismissed', label };
  }

  const mode = modeOf(output, draft, senders);
  if (output.draft_version !== draft.version) {
    await showCard(env, ports, run.id, draft, mode, { replace: message });
    return { outcome: 'event_sent', label: 'The text has changed; read it again' };
  }
  const patch: DraftPatch = { ...newVersion(draft, d.edits, d.actor, now), expires_at: new Date(now.getTime() + DRAFT_TTL_MS).toISOString() };
  if (d.verb === 'approve') Object.assign(patch, { status: 'approved', send_started_at: null, ...decided });
  if (!(await patchDraft(db, draft.id, patch, OPEN_DRAFT_STATUSES, [['version', 'eq', draft.version]]))) throw new Error('draft changed meanwhile');
  const next: DraftRow = { ...draft, ...patch };

  if (d.verb === 'edit') {
    await showCard(env, ports, run.id, next, mode, { replace: message });
    return { outcome: 'event_sent', label: 'Text saved' };
  }
  if (mode === 'hand_over') {
    await showCard(env, ports, run.id, next, mode, { replace: message });
    return { outcome: 'event_sent', label: 'Approved: open and paste' };
  }
  try {
    if (!env.AGENT_EVENTS) throw new Error('AGENT_EVENTS binding missing');
    const m: DecisionMessageV1 = { v: 1, type: 'decision', run_id: run.id, card_kind: 'draft', verb: 'approve', actor: d.actor, channel: d.channel };
    await env.AGENT_EVENTS.send(m, { contentType: 'json' });
  } catch (error) {
    await patchDraft(db, draft.id, { status: 'pending' });
    throw error;
  }
  // Only now: after a queue outage the buttons on Telegram still work.
  await retire('Approved');
  return { outcome: 'event_sent', label: 'Approved' };
}

const NOT_SENT = (code: string): string => `Not sent (${code}). Approve to try again`;
const UNCLEAR = 'It is not clear whether this was sent. Check before you approve again';

/** The approved draft of a 'decision' message (at most one send; see the rules). A thrown error is a retry. */
export async function sendApprovedDraft(env: OpsEnv, ports: Ports, run: AgentRunRow, attempts: number, o: DraftOptions = {}): Promise<string> {
  const db = ports.db;
  if (run.status !== 'running') return 'exists';
  const output = run.output ?? {};
  const draft = typeof output.draft_id === 'string' ? await getDraft(db, output.draft_id) : null;
  if (draft?.status === 'sent') {
    await closeRun(db, run.id, { status: 'succeeded' }, EMPTY_USAGE);
    return 'sent_before';
  }
  if (draft?.status !== 'approved') {
    await closeRun(db, run.id, { status: 'cancelled', error: 'draft_closed' }, EMPTY_USAGE);
    return 'draft_closed';
  }
  const sender = output.draft_mode === 'send' ? senderFor(draft.channel, o.senders ?? DRAFT_SENDERS) : null;
  if (!sender) {
    // A new message: decideDraft() may still be changing the old one.
    await showCard(env, ports, run.id, draft, 'hand_over');
    return 'handed_over';
  }

  const back = async (note: string): Promise<string> => {
    const again: DraftPatch = { status: 'pending', send_started_at: null, expires_at: new Date(ports.clock.now().getTime() + DRAFT_TTL_MS).toISOString() };
    await patchDraft(db, draft.id, again, ['approved']);
    // A new message, so the owner is told.
    await showCard(env, ports, run.id, { ...draft, ...again }, 'send', { note });
    return 'send_failed';
  };
  const started = await patchDraft(db, draft.id, { send_started_at: ports.clock.now().toISOString() }, ['approved'], sender.idempotent ? [] : [['send_started_at', 'is', null]]);
  if (!started) return back(UNCLEAR);
  let result: SendResult;
  let threw = false;
  try {
    result = await sender.send({ env, ports, draft, idempotency_key: `draft:${draft.id}:v${draft.version}` });
  } catch {
    threw = true;
    result = { ok: false, code: 'error', retryable: true };
  }
  if (!result.ok) {
    const code = CODE_RE.test(result.code) ? result.code : 'error';
    if (sender.idempotent && result.retryable && attempts < SEND_ATTEMPTS) throw new Error(`draft not sent: ${code}`);
    log('draft send', { draft_id: draft.id, channel: draft.channel, code });
    return back(threw ? UNCLEAR : NOT_SENT(code));
  }
  await patchDraft(db, draft.id, { status: 'sent', sent_ref: result.ref?.slice(0, 200) ?? null, finished_at: ports.clock.now().toISOString() }, ['approved']);
  await closeRun(db, run.id, { status: 'succeeded' }, EMPTY_USAGE);
  await retireCard(ports, run.id, output.telegram_message_id, output.card, 'Sent', 'system');
  return 'sent';
}

/** Closes the drafts whose time is over (a decision that is being carried out wins); the number of closed drafts. */
export async function expireDrafts(ports: Ports, now: Date, limit = 100): Promise<number> {
  const db = ports.db;
  const rows = await db.select<{ id: string; status: DraftRow['status']; agent_run_id: string | null }>('drafts', {
    columns: 'id,status,agent_run_id',
    filters: [['status', 'in', [...OPEN_DRAFT_STATUSES]], ['expires_at', 'lt', now.toISOString()]],
    order: [{ column: 'expires_at', ascending: true }],
    limit,
  });
  let expired = 0;
  for (const row of rows) {
    const run = row.agent_run_id ? await getRun(db, row.agent_run_id) : null;
    if (run && !isFinal(run.status)) {
      const carded = Boolean(run.output?.card_kind);
      // Claimed: being decided or sent, unless nothing has moved for an hour (then the attempt has died).
      if (run.status === 'running' && carded && now.getTime() - Date.parse(run.updated_at) < CLAIM_STALE_MS) continue;
      const closed = await db.update('agent_runs', { status: 'cancelled', error: 'expired', finished_at: now.toISOString(), approval_token_sha256: null, parked_reason: null }, {
        filters: [['id', 'eq', run.id], ['status', 'eq', run.status]],
        returning: 'id',
      });
      if (closed.length === 0) continue;
      await retireCard(ports, run.id, run.output?.telegram_message_id, run.output?.card, 'Expired without an answer', 'system');
    }
    if (await patchDraft(db, row.id, { status: 'expired', finished_at: now.toISOString() }, [row.status])) expired++;
  }
  return expired;
}
