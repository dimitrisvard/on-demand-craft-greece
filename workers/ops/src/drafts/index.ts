// Drafts that wait for the owner (roadmap WP 1.2): the producer, the decisions on their cards, the send and the expiry.
//
//   createDraft()        the one function for producers: stores the text and puts its card on Telegram and the dashboard
//   reviseDraft()        the producer writes the text of a waiting draft again, because its facts have changed
//   reopenDraft()        the same for a draft that expired without a decision: it waits again, on a new card
//   decideDraft()        called by decide() for a claimed 'draft' card
//     approve            hand-over: the card turns into "Open and paste" (verbs posted, reject)
//                        send:      an agent-events 'decision' message; sendApprovedDraft() does the rest
//     edit               a new version of the text; the card stays open with a new token
//                        A draft made with handed_over starts there.
//     posted, reject     the draft and its run are closed
//   sendApprovedDraft()  the consumer's half: the channel's sender (senders.ts), then 'sent'; a failure brings the card
//                        back with a note
//   failDraftSend()      the consumer's last attempt threw: the card comes back
//   repairDrafts()       dispatcher job: closes the cards of deleted drafts and brings back what died on the way
//   withdrawDraft()      the producer no longer needs it: a draft nobody has decided is closed with its card
//   expireDrafts()       dispatcher job: no answer for 7 days (or meta.ttl_days) -> 'expired', without a reminder
//
// Rules
//   - Approval is for one text: the card carries the version it shows (output.draft_version). When the stored text has
//     moved on, the decision is not carried out and the card is shown again with the current text.
//   - The system sends only when the card said so (output.draft_mode) and the channel still has a sender; a hand-over
//     draft never reaches the queue. Nothing is sent from decide() itself.
//   - Once: the approval token is single use; a sender gets the same idempotency key on every attempt, and one that
//     cannot use it is started at most once (send_started_at).
//   - The text is in the drafts row and on Telegram only: never in agent_runs, a queue message or a log line.
//   - An expired draft comes back only through reopenDraft(), and only when nobody had decided it. One that lies in the
//     owner's mailbox (hand_over of the channel) never does: a new text here would not be the text there.
//   - A draft that is approved for sending is never 'expired': it ends 'sent' or its card comes back. send_started_at
//     stays set when the card comes back, so a repair knows that a sender had been started; an approval clears it.
//   - A deleted draft (its request was erased) takes its card along: title and lines leave agent_runs and Telegram.
//   - These functions change the Telegram card themselves; decide() leaves draft cards alone.

import {
  DRAFT_TITLE_MAX, draftChannelInfo, draftChannelLabel, draftTextProblem, isDraftChannel, OPEN_DRAFT_STATUSES, safeTargetUrl, type DraftChannel,
} from '../../../shared/src/business/drafts';
import type { QuoteEdits } from '../../../shared/src/agent-api';
import { formatLogLine } from '../../../shared/src/http/log';
import { replaceCard, request, retireCard } from '../agents/approval';
import { draftCard, type DraftDetail, type DraftMode } from '../agents/cards/draft';
import type { CardV1 } from '../agents/cards/index';
import { closeRun, EMPTY_USAGE, isFinal, openRun, type RunTrigger } from '../agents/runs';
import { getRun, type AgentRunRow, type WaitingRun } from '../db/repos/agent-runs';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import type { DecisionMessageV1 } from '../queues/messages';
import { DRAFT_SENDERS, readySenderFor, type SenderRegistry, type SendResult } from './senders';
import { draftByKey, getDraft, patchDraft, type DraftPatch, type DraftRow } from './store';

const DAY_MS = 86_400_000;
export const DRAFT_TTL_MS = 7 * DAY_MS;

/** When an unanswered draft closes: after 7 days, or after meta.ttl_days (1 to 7) of a producer that drafts often. */
function dueAt(now: Date, meta: Record<string, unknown> | undefined): string {
  const days = meta?.ttl_days;
  return new Date(now.getTime() + (typeof days === 'number' && days >= 1 && days <= 7 ? days * DAY_MS : DRAFT_TTL_MS)).toISOString();
}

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
  /** Further lines of the card: business fields only, or marked of_text. */
  details?: DraftDetail[];
  /** The row it belongs to. Drafts of a deleted request (subject_type 'rfq') are deleted with it. */
  subject_type?: string;
  subject_id?: string;
  /** Ids and codes the sender needs; ttl_days (1 to 7) = the card closes earlier than after 7 days. */
  meta?: Record<string, unknown>;
  /** Hand-over from the start: the text already lies where the owner sends it from (a draft in his mailbox), so there is
   *  nothing to approve and nothing to edit here. Only for hand-over-only channels. */
  handed_over?: true;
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
  if (d.handed_over && !draftChannelInfo(d.channel).hand_over_only) throw new Error('draft refused: not a hand-over channel');
  const now = ports.clock.now();
  const id = crypto.randomUUID();
  const subject = d.subject?.trim() || null;
  const inserted = await ports.db.insert('drafts', {
    id,
    channel: d.channel,
    source: d.source,
    dedupe_key: d.dedupe_key,
    status: d.handed_over ? 'approved' : 'pending',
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
    expires_at: dueAt(now, d.meta),
  }, { onConflict: ['channel', 'dedupe_key'], ignoreDuplicates: true, returning: 'id' });
  const draft = await draftByKey(ports.db, d.channel, d.dedupe_key);
  if (!draft) throw new Error('draft not stored');
  const opened = await openRun(ports.db, {
    agent: 'drafts', trigger: d.trigger ?? 'workflow', idempotency_key: `draft:${draft.id}`, subject_type: 'draft', subject_id: draft.id, parent_run_id: d.parent_run_id, tenant_id: d.tenant_id,
  });
  // A repeated call finishes what an interrupted one left: an open draft whose run never got its card. The time to
  // answer starts with the card, not with the row.
  if ((draft.status === 'pending' || (d.handed_over && draft.status === 'approved')) && opened.status === 'running' && (opened.created || !(await getRun(ports.db, opened.run_id))?.output)) {
    const patch: DraftPatch = { agent_run_id: opened.run_id, expires_at: dueAt(now, draft.meta) };
    await patchDraft(ports.db, draft.id, patch);
    await showCard(env, ports, opened.run_id, { ...draft, ...patch }, readySenderFor(env, draft.channel, o.senders ?? DRAFT_SENDERS) ? 'send' : 'hand_over');
  }
  const created = inserted.length > 0;
  log('draft', { draft_id: draft.id, channel: draft.channel, outcome: created ? 'created' : 'exists' });
  return { draft_id: draft.id, run_id: opened.run_id, created };
}

/** True for a draft that waits or has expired without anybody deciding it, and that never had a card to decide on. */
export async function neverShown(ports: Ports, draft: DraftRow): Promise<boolean> {
  if (draft.decided_at !== null || (draft.status !== 'pending' && draft.status !== 'expired')) return false;
  const run = draft.agent_run_id ? await getRun(ports.db, draft.agent_run_id) : null;
  return !run?.output?.card_kind;
}

export interface DraftRevision {
  subject: string | null;
  body: string;
  meta: Record<string, unknown>;
  details?: DraftRow['details'];
  by: string;
  note: string;
}

/** The columns of the next version, with a new time to decide. */
function revision(draft: DraftRow, next: DraftRevision, now: Date): DraftPatch {
  const version = draft.version + 1;
  return {
    subject: next.subject, body: next.body, meta: next.meta, version,
    ...(next.details ? { details: next.details } : {}),
    versions: [...draft.versions, { v: version, subject: next.subject, body: next.body, by: next.by, at: now.toISOString() }],
    expires_at: dueAt(now, next.meta),
  };
}

/** A new version of a draft that still waits, on a new card with a note. False: it no longer waits, or somebody changed
 *  it meanwhile. A decision taken on the old card shows the new text instead of being carried out (see the rules). */
export async function reviseDraft(env: OpsEnv, ports: Ports, draft: DraftRow, next: DraftRevision, o: DraftOptions = {}): Promise<boolean> {
  if (draft.status !== 'pending' || draftTextProblem(next)) return false;
  const patch = revision(draft, next, ports.clock.now());
  if (!(await patchDraft(ports.db, draft.id, patch, ['pending'], [['version', 'eq', draft.version]]))) return false;
  const revised: DraftRow = { ...draft, ...patch };
  const run = draft.agent_run_id ? await getRun(ports.db, draft.agent_run_id) : null;
  if (run) {
    const mode = modeOf(env, run.output ?? {}, revised, o.senders ?? DRAFT_SENDERS);
    await replaceCard(env, ports, run, draftCard({ run_id: run.id, site_origin: env.SITE_ORIGIN, mode, draft: revised, note: next.note }), { draft_version: revised.version }, 'Replaced by a new text');
  }
  log('draft', { draft_id: draft.id, channel: draft.channel, outcome: 'revised' });
  return true;
}

/** True when a pending draft has no card to decide on: reopenDraft() was interrupted after it had written the row. */
export async function cardIsMissing(ports: Ports, draft: DraftRow): Promise<boolean> {
  if (draft.status !== 'pending' || !draft.agent_run_id) return false;
  const run = await getRun(ports.db, draft.agent_run_id);
  return run?.status === 'running' && !run.output?.card_kind;
}

/** Shows a draft again that expired, or was withdrawn, before anybody decided it: a new version on a new card with a run
 *  of its own (the old run is closed). Also finishes an earlier call that got no card out. False: it was decided, still
 *  waits on its card, its text lies in the owner's mailbox, or somebody else was faster. */
export async function reopenDraft(env: OpsEnv, ports: Ports, draft: DraftRow, next: DraftRevision, o: DraftOptions & { tenant_id?: string } = {}): Promise<boolean> {
  if (isDraftChannel(draft.channel) && draftChannelInfo(draft.channel).hand_over) return false;
  const over = draft.status === 'expired' && draft.decided_at === null;
  const unfinished = !over && (await cardIsMissing(ports, draft)) ? draft.agent_run_id : null;
  if ((!over && !unfinished) || draftTextProblem(next)) return false;
  const patch = revision(draft, next, ports.clock.now());
  const runId = unfinished ?? (await openRun(ports.db, { agent: 'drafts', trigger: 'workflow', idempotency_key: `draft:${draft.id}:v${patch.version}`, subject_type: 'draft', subject_id: draft.id, tenant_id: o.tenant_id })).run_id;
  Object.assign(patch, { status: 'pending', finished_at: null, agent_run_id: runId });
  if (!(await patchDraft(ports.db, draft.id, patch, [draft.status], [['version', 'eq', draft.version]]))) return false;
  await showCard(env, ports, runId, { ...draft, ...patch }, readySenderFor(env, draft.channel, o.senders ?? DRAFT_SENDERS) ? 'send' : 'hand_over', { note: next.note });
  log('draft', { draft_id: draft.id, channel: draft.channel, outcome: 'reopened' });
  return true;
}

type Output = Record<string, unknown>;

function modeOf(env: OpsEnv, output: Output, draft: DraftRow, senders: SenderRegistry): DraftMode {
  return output.draft_mode === 'send' && readySenderFor(env, draft.channel, senders) ? 'send' : 'hand_over';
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

/** Closes the run of a draft that no longer exists; its card keeps nothing but the channel, here and on Telegram. */
async function closeDeleted(ports: Ports, runId: string, status: AgentRunRow['status'], output: Output, actor = 'system'): Promise<boolean> {
  const closed = await ports.db.update('agent_runs', {
    status: 'cancelled',
    error: 'draft_closed',
    finished_at: ports.clock.now().toISOString(),
    approval_token_sha256: null,
    parked_reason: null,
    output: { card_kind: 'draft', draft_id: output.draft_id ?? null, draft_channel: output.draft_channel ?? null },
  }, { filters: [['id', 'eq', runId], ['status', 'eq', status]], returning: 'id' });
  if (closed.length === 0) return false;
  const card = output.card as CardV1 | undefined;
  const bare = card && { ...card, title: `Draft \u00b7 ${draftChannelLabel(String(output.draft_channel ?? ''))}`, lines: [] };
  await retireCard(ports, runId, output.telegram_message_id, bare, 'Draft deleted', actor);
  return true;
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
  if (!draft) {
    await closeDeleted(ports, run.id, 'running', output, d.actor);
    return { outcome: 'dismissed', label: 'No longer open' };
  }
  if (!OPEN_DRAFT_STATUSES.includes(draft.status)) {
    await closeRun(db, run.id, { status: 'cancelled', error: 'draft_closed' }, EMPTY_USAGE);
    await retire('No longer open');
    return { outcome: 'dismissed', label: 'No longer open' };
  }
  const decided = { decided_by: d.actor, decided_at: now.toISOString() };

  if (d.verb === 'reject' || d.verb === 'posted') {
    const posted = d.verb === 'posted';
    await patchDraft(db, draft.id, { status: posted ? 'posted_by_owner' : 'rejected', finished_at: now.toISOString(), ...decided });
    await closeRun(db, run.id, { status: posted ? 'succeeded' : 'cancelled' }, EMPTY_USAGE);
    const info = isDraftChannel(draft.channel) ? draftChannelInfo(draft.channel) : undefined;
    const label = posted ? (info?.by_hand?.marked ?? (info?.hand_over ? 'Marked as sent' : 'Marked as posted')) : (info?.by_hand?.refused ?? 'Rejected');
    await retire(label);
    return { outcome: 'dismissed', label };
  }

  const mode = modeOf(env, output, draft, senders);
  if (output.draft_version !== draft.version) {
    await showCard(env, ports, run.id, draft, mode, { replace: message });
    return { outcome: 'event_sent', label: 'The text has changed; read it again' };
  }
  const patch: DraftPatch = { ...newVersion(draft, d.edits, d.actor, now), expires_at: dueAt(now, draft.meta) };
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

/** Shows the card of a draft that was not (or perhaps not) sent again, as a new message so that the owner is told. */
async function bringBack(env: OpsEnv, ports: Ports, runId: string, output: Output, draft: DraftRow, note: string, senders: SenderRegistry): Promise<void> {
  const again: DraftPatch = { status: 'pending', expires_at: dueAt(ports.clock.now(), draft.meta) };
  // First the row: while the database refuses writes, no message with dead buttons goes out.
  if (!(await patchDraft(ports.db, draft.id, again, OPEN_DRAFT_STATUSES, [['version', 'eq', draft.version]]))) return;
  await showCard(env, ports, runId, { ...draft, ...again }, modeOf(env, output, draft, senders), { note });
}

/** A claimed run that nothing carries on any more ('running' with a card): its card comes back or the run closes. */
async function recover(env: OpsEnv, ports: Ports, run: AgentRunRow, draft: DraftRow | null, senders: SenderRegistry): Promise<void> {
  const output = run.output ?? {};
  if (!draft) {
    await closeDeleted(ports, run.id, 'running', output);
    return;
  }
  if (!OPEN_DRAFT_STATUSES.includes(draft.status)) {
    const done = draft.status === 'sent' || draft.status === 'posted_by_owner';
    await closeRun(ports.db, run.id, done ? { status: 'succeeded' } : { status: 'cancelled', error: 'draft_closed' }, EMPTY_USAGE);
    await retireCard(ports, run.id, output.telegram_message_id, output.card, done ? 'Done' : 'No longer open');
    return;
  }
  if (draft.send_started_at) return bringBack(env, ports, run.id, output, draft, UNCLEAR, senders);
  if (draft.status === 'approved' && output.draft_mode === 'send') return bringBack(env, ports, run.id, output, draft, NOT_SENT('error'), senders);
  // The decision itself died: nothing was sent, the card is decidable again.
  await showCard(env, ports, run.id, draft, modeOf(env, output, draft, senders), { replace: output.telegram_message_id });
}

/** After the last failed attempt of a 'decision' message. When this throws too, repairDrafts() does it later. */
export async function failDraftSend(env: OpsEnv, ports: Ports, runId: string, o: DraftOptions = {}): Promise<void> {
  const run = await getRun(ports.db, runId);
  if (run?.status !== 'running' || typeof run.output?.draft_id !== 'string') return;
  await recover(env, ports, run, await getDraft(ports.db, run.output.draft_id), o.senders ?? DRAFT_SENDERS);
}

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
  const senders = o.senders ?? DRAFT_SENDERS;
  if (draft?.status === 'pending') {
    // A retry after the row was put back but its card was not shown; on a first delivery the owner is deciding.
    if (attempts > 1) await recover(env, ports, run, draft, senders);
    return 'not_approved';
  }
  if (draft?.status !== 'approved') {
    await recover(env, ports, run, draft, senders);
    return 'draft_closed';
  }
  const sender = output.draft_mode === 'send' ? readySenderFor(env, draft.channel, senders) : null;
  if (!sender) {
    // A new message: decideDraft() may still be changing the old one.
    await showCard(env, ports, run.id, draft, 'hand_over');
    return 'handed_over';
  }

  const back = async (note: string): Promise<string> => {
    await bringBack(env, ports, run.id, output, draft, note, senders);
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
  await retireCard(ports, run.id, output.telegram_message_id, output.card, (isDraftChannel(draft.channel) && draftChannelInfo(draft.channel).done) || 'Sent', 'system');
  return 'sent';
}

/** Closes a draft that still waits for its decision, because what it was for is over; `label` goes on the Telegram card.
 *  An approved draft (being sent, or posted by the owner) is left alone. */
export async function withdrawDraft(ports: Ports, channel: DraftChannel, dedupeKey: string, label: string): Promise<boolean> {
  const draft = await draftByKey(ports.db, channel, dedupeKey);
  if (draft?.status !== 'pending') return false;
  if (!(await patchDraft(ports.db, draft.id, { status: 'expired', finished_at: ports.clock.now().toISOString() }, ['pending']))) return false;
  const run = draft.agent_run_id ? await getRun(ports.db, draft.agent_run_id) : null;
  if (run && !isFinal(run.status)) {
    await closeRun(ports.db, run.id, { status: 'cancelled', error: 'draft_withdrawn' }, EMPTY_USAGE);
    await retireCard(ports, run.id, run.output?.telegram_message_id, run.output?.card, label, 'system');
  }
  log('draft', { draft_id: draft.id, channel, outcome: 'withdrawn' });
  return true;
}

const REPAIR_PAGE = 100;
const REPAIR_PAGES_MAX = 10;

/** Looks at every open run of a draft card: a run whose draft was deleted is closed, a claimed one that has not moved
 *  for CLAIM_STALE_MS is recovered. One that fails is logged and tried again on the next tick. */
export async function repairDrafts(env: OpsEnv, ports: Ports, now: Date, o: DraftOptions = {}): Promise<number> {
  const db = ports.db;
  const runs = new Map<string, AgentRunRow>();
  let since: string | null = null;
  for (let page = 0; page < REPAIR_PAGES_MAX; page++) {
    const rows: AgentRunRow[] = await db.select<AgentRunRow & Record<string, unknown>>('agent_runs', {
      filters: [['agent', 'eq', 'drafts'], ['status', 'in', ['waiting_human', 'running']], ...(since ? [['started_at', 'gte', since] as const] : [])],
      order: [{ column: 'started_at', ascending: true }, { column: 'id', ascending: true }],
      limit: REPAIR_PAGE,
    });
    for (const r of rows) runs.set(r.id, r);
    const last = rows.at(-1)?.started_at ?? null;
    if (rows.length < REPAIR_PAGE || last === since) break;
    since = last;
  }
  const all = [...runs.values()];
  let repaired = 0;
  for (let i = 0; i < all.length; i += REPAIR_PAGE) {
    const chunk = all.slice(i, i + REPAIR_PAGE);
    const ids = chunk.flatMap((r) => (r.subject_id ? [r.subject_id] : []));
    const present = new Map((await db.select<{ id: string; updated_at: string }>('drafts', { columns: 'id,updated_at', filters: [['id', 'in', ids]], limit: REPAIR_PAGE })).map((d) => [d.id, d.updated_at]));
    for (const run of chunk) {
      const touched = run.subject_id ? present.get(run.subject_id) : undefined;
      const moved = Math.max(Date.parse(run.updated_at), touched ? Date.parse(touched) : 0);
      const stale = run.status === 'running' && now.getTime() - moved >= CLAIM_STALE_MS;
      if (!stale && (touched || run.status === 'running')) continue;
      try {
        if (!touched) {
          if (await closeDeleted(ports, run.id, run.status, { draft_id: run.subject_id, ...run.output })) repaired++;
          continue;
        }
        const draft = await getDraft(db, run.subject_id as string);
        // Without a card the producer's next call finishes it; past its time expireDrafts() closes it.
        if (!run.output?.card_kind || (draft && Date.parse(draft.expires_at) < now.getTime() && !beingSent(draft.status, run) && OPEN_DRAFT_STATUSES.includes(draft.status))) continue;
        await recover(env, ports, run, draft, o.senders ?? DRAFT_SENDERS);
        repaired++;
      } catch {
        console.error(formatLogLine(LOG_PREFIX, 'draft repair failed', { run_id: run.id }));
      }
    }
  }
  return repaired;
}

/** Approved for sending and claimed: repairDrafts() brings it back, it never expires. */
function beingSent(status: DraftRow['status'], run: AgentRunRow): boolean {
  return status === 'approved' && run.status === 'running' && run.output?.draft_mode === 'send';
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
      if (beingSent(row.status, run)) continue;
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
