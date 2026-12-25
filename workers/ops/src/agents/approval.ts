// Approval requests and human waits of Workflow runs.
//
// Rules
//   - request(): a new single-use token (only its SHA-256 hex is stored). The card goes to Telegram first (callback
//     buttons only when AGENT_APPROVAL_SECRET is configured, since the relay's decisions are verified with it; else
//     the "Open" button only), then one PATCH sets status 'waiting_human', approval_token_sha256 and
//     output.{card_kind, allowed_verbs, card, telegram_message_id} beside the caller's own output fields. A Telegram
//     failure is logged and the run still waits with telegram_message_id null: the dashboard shows every waiting
//     card. The same holds for a card that notify() holds back during the quiet hours. The raw token goes only into the Telegram buttons and the return value, never into a log line, a step
//     result or agent_runs.
//   - waitWithReminder(): waitForEvent(type, first) in try/catch; on timeout a step 'remind-<type>' issues a new
//     token (the old hash is replaced, so a stale card answers 409; the old Telegram card loses its buttons) with a
//     reminder card, then a second wait; on the second timeout onTimeout() runs and { timedOut: true } is returned.
//     Step names: 'wait-<type>', 'remind-<type>', 'wait-<type>-reminded'. An error other than the wait timeout is
//     rethrown (the Workflow's fail-run step handles it).
//   - What the reminder shows can have changed since the first card: prepare() reads it inside 'remind-<type>', card()
//     gets it, and onReminded() gets it from the step's result, so also after a restart. onReminded() is not called when
//     no reminder was issued: the person decided on the first card then.
//   - The reminder replaces only the card fields of output: every other output field the request step stored
//     (line_count, quote_workflow_id, order_id, candidates, ...) is kept, so decide() applies the same limits to the
//     reminder card as to the first one.
//   - card.text (subject and text of a draft, roadmap WP 1.2) goes to Telegram and is never stored in output.
//   - The reminder is issued only while the run still waits on the token it had when the step started: the PATCH is
//     conditional on status 'waiting_human' and that token hash. A run decided in the meantime keeps its decision
//     (its event is already buffered for the second wait): no new token is stored and the reminder card that was
//     sent loses its buttons, so an approval stays single use.

import type { WorkflowStep, WorkflowTimeoutDuration } from 'cloudflare:workers';
import { formatLogLine } from '../../../shared/src/http/log';
import { getRun, patchRun, patchRunWhileWaiting, type AgentRunPatch, type AgentRunRow } from '../db/repos/agent-runs';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import { notifyVia } from '../notify/index';
import { NOTIFY } from '../workflows/steps';
import { clampCard, decidedCard, type CardV1 } from './cards/index';
import { newApprovalToken } from './ids';

export interface RequestExtra {
  /** Further columns of the same PATCH (e.g. parked_reason, error, usage columns). */
  patch?: AgentRunPatch;
  /** Further output fields stored beside the card fields (e.g. candidates of a reply_pick card). */
  output?: Record<string, unknown>;
  /** Turn this Telegram message into the new card instead of sending another one (a new one when that fails). */
  replace_message_id?: number | null;
}

/** Output fields request() writes for the card; every other output field belongs to the caller. */
export const CARD_OUTPUT_KEYS: readonly string[] = Object.freeze(['card_kind', 'allowed_verbs', 'card', 'telegram_message_id']);

/** The caller's own output fields of a run (everything except the card fields). */
export function callerOutput(output: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  if (!output || typeof output !== 'object') return kept;
  for (const [key, value] of Object.entries(output)) if (!CARD_OUTPUT_KEYS.includes(key)) kept[key] = value;
  return kept;
}

interface Issued {
  token: string;
  telegram_message_id: number | null;
  /** False when the PATCH was conditional and the run no longer waited on the expected token. */
  stored: boolean;
  card: CardV1;
}

/** Sends the card and writes the token hash and card fields; with whileTokenSha256 only while the run still waits on
 *  that token (else nothing is stored). */
async function issue(env: OpsEnv, ports: Ports, r: { run_id: string; card: CardV1 }, extra: RequestExtra, whileTokenSha256?: string): Promise<Issued> {
  const card = clampCard({ ...r.card, run_id: r.run_id });
  const { token, sha256 } = newApprovalToken();
  const tokenHash = await sha256;
  let telegram_message_id: number | null = null;
  const buttonToken = env.AGENT_APPROVAL_SECRET ? token : null;
  if (typeof extra.replace_message_id === 'number') {
    try {
      await ports.telegram.editCard(extra.replace_message_id, card, buttonToken);
      telegram_message_id = extra.replace_message_id;
    } catch {
      console.error(formatLogLine(LOG_PREFIX, 'card edit failed', { run_id: r.run_id }));
    }
  }
  if (telegram_message_id === null) {
    const type = card.kind === 'failure' ? 'run_failed' : card.kind === 'test' ? 'test' : 'approval_waiting';
    const sent = await notifyVia(env, ports, { type, content: { card, token: buttonToken }, subject: { type: 'run', id: r.run_id } });
    telegram_message_id = sent.message_id;
    if (sent.outcome === 'failed') console.error(formatLogLine(LOG_PREFIX, 'card send failed', { run_id: r.run_id, kind: card.kind }));
  }
  const { text: _text, ...storedCard } = card;
  const patch: AgentRunPatch = {
    ...extra.patch,
    status: 'waiting_human',
    finished_at: null,
    approval_token_sha256: tokenHash,
    output: {
      ...extra.output,
      card_kind: card.kind,
      allowed_verbs: card.allowed_verbs,
      card: storedCard,
      telegram_message_id,
    },
  };
  if (whileTokenSha256 === undefined) {
    await patchRun(ports.db, r.run_id, patch);
    return { token, telegram_message_id, stored: true, card };
  }
  const stored = await patchRunWhileWaiting(ports.db, r.run_id, whileTokenSha256, patch);
  return { token, telegram_message_id, stored, card };
}

export async function request(
  env: OpsEnv,
  ports: Ports,
  r: { run_id: string; card: CardV1 },
  extra: RequestExtra = {},
): Promise<{ token: string; telegram_message_id: number | null }> {
  const { token, telegram_message_id } = await issue(env, ports, r, extra);
  return { token, telegram_message_id };
}

/** A new card, as a new message, for a run that already waits (its text has changed): only while it still waits on the
 *  token it has now. False when it was decided meanwhile. */
export async function replaceCard(env: OpsEnv, ports: Ports, run: Pick<AgentRunRow, 'id' | 'status' | 'output' | 'approval_token_sha256'>, card: CardV1, output: Record<string, unknown>, label: string): Promise<boolean> {
  if (run.status !== 'waiting_human' || !run.approval_token_sha256) return false;
  const issued = await issue(env, ports, { run_id: run.id, card }, { output: { ...callerOutput(run.output), ...output } }, run.approval_token_sha256);
  if (!issued.stored) {
    await retireCard(ports, run.id, issued.telegram_message_id, issued.card, 'Already decided');
    return false;
  }
  await retireCard(ports, run.id, run.output?.telegram_message_id, run.output?.card, label);
  return true;
}

export interface WaitOptions<S = unknown> {
  run_id: string;
  /** Workflow event type, e.g. 'quote-approved'. */
  type: string;
  first: WorkflowTimeoutDuration;
  second: WorkflowTimeoutDuration;
  /** The reminder card (built when the first wait times out), from the result of prepare() when there is one. */
  card: (prepared?: S) => CardV1 | Promise<CardV1>;
  /** Reads what the reminder shows; the result is stored as a step result (no personal data). */
  prepare?: () => Promise<S>;
  /** The reminder went out with this. */
  onReminded?: (prepared: S) => void;
  onTimeout: () => Promise<void>;
}

/** True for the error a waitForEvent throws when its timeout passes ('Execution timed out after <ms>ms'). */
export function isWaitTimeout(e: unknown): boolean {
  const text = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /timed out|timeout/i.test(text);
}

/** Removes the buttons of a Telegram card (best effort; the stored hash decides what is accepted anyway). */
export async function retireCard(ports: Ports, runId: string, messageId: unknown, card: unknown, label: string, actor = 'system'): Promise<void> {
  if (typeof messageId !== 'number' || !card || typeof card !== 'object') return;
  try {
    await ports.telegram.editCard(messageId, decidedCard(card as CardV1, { label, actor, at: ports.clock.now() }));
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'card edit failed', { run_id: runId }));
  }
}

/** Step 'remind-<type>': a reminder card and a new token, only while the run still waits on its current token. */
async function remind<S>(deps: { env: OpsEnv; ports: Ports }, o: WaitOptions<S>): Promise<{ reminded: boolean; telegram_message_id: number | null; prepared?: S }> {
  const { env, ports } = deps;
  const run: AgentRunRow | null = await getRun(ports.db, o.run_id);
  const currentHash = run?.approval_token_sha256 ?? null;
  if (!run || run.status !== 'waiting_human' || !currentHash) {
    console.log(formatLogLine(LOG_PREFIX, 'reminder skipped', { run_id: o.run_id, type: o.type }));
    return { reminded: false, telegram_message_id: null };
  }
  const output = run.output ?? null;
  const prepared = o.prepare ? await o.prepare() : undefined;
  const issued = await issue(env, ports, { run_id: o.run_id, card: await o.card(prepared) }, { output: callerOutput(output) }, currentHash);
  if (!issued.stored) {
    // Decided between the read above and the PATCH: the reminder card that was just sent loses its buttons.
    await retireCard(ports, o.run_id, issued.telegram_message_id, issued.card, 'Already decided');
    console.log(formatLogLine(LOG_PREFIX, 'reminder skipped', { run_id: o.run_id, type: o.type }));
    return { reminded: false, telegram_message_id: null };
  }
  await retireCard(ports, o.run_id, output?.telegram_message_id, output?.card, 'Replaced by a reminder');
  return { reminded: true, telegram_message_id: issued.telegram_message_id, ...(prepared === undefined ? {} : { prepared }) };
}

/** env and ports issue the reminder (remind()) inside step 'remind-<type>'. */
export async function waitWithReminder<T, S = unknown>(
  step: WorkflowStep,
  o: WaitOptions<S>,
  deps: { env: OpsEnv; ports: Ports },
): Promise<{ event: T } | { timedOut: true }> {
  try {
    const event = await step.waitForEvent<Rpc.Serializable<T>>(`wait-${o.type}`, { type: o.type, timeout: o.first });
    return { event: event.payload as T };
  } catch (error) {
    if (!isWaitTimeout(error)) throw error;
  }
  const reminder = (await step.do(`remind-${o.type}`, NOTIFY, (async () => remind(deps, o)) as () => Promise<Rpc.Serializable<unknown>>)) as Awaited<ReturnType<typeof remind<S>>>;
  if (reminder.reminded && reminder.prepared !== undefined) o.onReminded?.(reminder.prepared);
  try {
    const event = await step.waitForEvent<Rpc.Serializable<T>>(`wait-${o.type}-reminded`, { type: o.type, timeout: o.second });
    return { event: event.payload as T };
  } catch (error) {
    if (!isWaitTimeout(error)) throw error;
  }
  await o.onTimeout();
  return { timedOut: true };
}
