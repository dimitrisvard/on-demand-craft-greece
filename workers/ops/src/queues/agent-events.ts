// Consumer of the queue "agent-events": inbound replies, order-created, resume-parked and cards; each message is
// acked or retried on its own.
//
//   inbound-reply   reply attribution (src/replies/inbound.ts); agent.quote off -> acked, nothing changes
//   order-created   agent.post_order on -> POST_ORDER.create(id 'post-order-<order_id>'); "already exists" counts as
//                   success; off -> acked (the 10-minute dispatcher sends portal and quote orders again)
//   resume-parked   a run parked on flag_off, budget or llm_unavailable: event 'agent-resumed' to its Workflow
//                   instance; an instance that has ended (or that the runtime reports as not found) closes the run
//                   'cancelled' (instance_ended); any other Workflows error is retried
//   rfq-suggest     the files of a web request are read for a suggestion (src/rfq-suggest/); agent.rfq_suggest off or
//                   the monthly cap reached -> acked, the dispatcher sends it again while the request is new
//   reddit-reply    a reply to a Reddit lead is drafted for the owner (src/reddit-replies/); switched off or the monthly
//                   cap reached -> acked, the dispatcher sends it again while the lead is new
//   case-study      the article of a case study a customer agreed to is drafted (src/case-studies/draft.ts); switched off or
//                   the monthly cap reached -> acked, the dispatcher sends it again
//   card            a notice card of a consumer or cron unit, without buttons, through notify(); a passing failure is
//                   retried, any other or the last one is acked, logged and counted in the daily digest
//   decision        a decision on a card of a run without a Workflow instance (decide() sends it): reply_pick cards
//                   are handled by src/replies/inbound.ts, an approved draft is sent by src/drafts/; for any other kind no consumer acts on the decision, so a
//                   claimed run of that kind without a Workflow instance closes 'cancelled' (error
//                   'unhandled_decision') instead of staying 'running'
//   business-event  a row of business_events was written (src/business/events.ts); businessEvent() hands it to the
//                   consumers that care: the notification rules (src/notify/digest.ts announceEvent; a
//                   passing failure is retried like a card's), and the lead score (src/enrichment/leads.ts), which
//                   runs on the queue "scrapes" so that no message here waits for an outside service;
//                   a new request also goes to src/missing-info/; one from an AI assistant to none of the last two
//   missing-info    the same look at a request whose files were still being uploaded, a few minutes later (sent by this
//                   consumer to itself with a delay until the files are there or the wait is over)
//   rfq-notice      the mails about a new request whose files did not all arrive in time, or that the mail provider did not
//                   take at the first try (src/data-plane/rfq-notify-wait.ts; sent with a delay by the data plane when the
//                   request came in, and by this consumer to itself while files are still arriving or the provider is busy)
// Rules
//   - Messages are handled one at a time; a thrown error retries that message only (queue max_retries 3, then the
//     DLQ agent-events-dlq). An inbound reply that fails on its last attempt is closed: run 'failed' with the error
//     code, row 'failed' (the dispatcher no longer sends it). A reply_pick decision that fails on its last attempt
//     is closed the same way (error 'reply_pick_failed'), so no claimed run stays 'running'. An approved draft
//     comes back as a card; when even that fails, the dispatcher's draft_repair job does it later.
//   - The rfq-suggest, reddit-reply and case-study messages of a batch come last: a model call can take minutes, and a decision, a reply or a card must
//     not wait for it.
//   - A message of an unknown shape is acked and logged (retrying cannot fix it).
//   - Log lines carry the message type, ids and outcome only.

import { UUID_RE } from '../../../shared/src/agent-api';
import { d1Driver } from '../../../shared/src/data/driver';
import { ASSISTANT_CHANNEL } from '../../../shared/src/business/assistant-quote';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import { failCaseStudy, handleCaseStudy } from '../case-studies/draft';
import type { DataPlaneEnv } from '../data-plane/env';
import { lookAtFiles, type NoticeMessage } from '../data-plane/rfq-notify-wait';
import { failDraftSend, sendApprovedDraft } from '../drafts/index';
import type { SenderRegistry } from '../drafts/senders';
import { isAlreadyExists, postOrderInstanceId } from '../agents/ids';
import { closeRun, usageFromRow } from '../agents/runs';
import { getRun } from '../db/repos/agent-runs';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { makePorts, type Ports } from '../ports/index';
import { handleOrderEvent } from '../orders/index';
import { onOrderCreated } from '../vat/index';
import { applyStatusDecision } from '../orders/status-card';
import { failInboundReply, failReplyPick, handleInboundReply, handleReplyPick, type ReplyDeps } from '../replies/inbound';
import type { CardV1 } from '../agents/cards/index';
import { queueLeadScore } from '../enrichment/leads';
import { askForMissing, FILES_CHECK_S } from '../missing-info/index';
import { announceEvent } from '../notify/digest';
import { isTransient, notifyVia, type Notice } from '../notify/index';
import type { NotifyType } from '../notify/rules';
import { failRedditReply, handleRedditReply } from '../reddit-replies/index';
import { failRfqSuggest, handleRfqSuggest } from '../rfq-suggest/index';
import type { AgentEventV1, BusinessEventMessageV1, DecisionMessageV1 } from './messages';

/** Attempts of one message (first delivery + max_retries 3 of wrangler.jsonc). */
export const MAX_ATTEMPTS = 4;

const PARK_REASONS = new Set(['flag_off', 'budget', 'llm_unavailable']);
const ENDED = new Set(['complete', 'errored', 'terminated']);

export interface AgentEventsDeps {
  ports?: Ports;
  /** Reply attribution override (tests). */
  match?: ReplyDeps['match'];
  /** Draft senders override (tests). */
  senders?: SenderRegistry;
}

function log(type: string, fields: Record<string, string | number | boolean>): void {
  console.log(formatLogLine(LOG_PREFIX, 'agent-events', { type, ...fields }));
}

/** True for the Workflows error of a get() whose instance does not exist ('instance.not_found'). */
export function isInstanceNotFound(e: unknown): boolean {
  const text = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return text.includes('instance.not_found');
}

/** The Workflow binding of an instance id (by its prefix). */
export function workflowFor(env: OpsEnv, instanceId: string): Workflow | undefined {
  if (instanceId.startsWith('rfq-intake-')) return env.RFQ_INTAKE as Workflow | undefined;
  if (instanceId.startsWith('quote-')) return env.QUOTE as Workflow | undefined;
  if (instanceId.startsWith('post-order-')) return env.POST_ORDER as Workflow | undefined;
  return undefined;
}

async function orderCreated(env: OpsEnv, m: Extract<AgentEventV1, { type: 'order-created' }>): Promise<string> {
  if (!UUID_RE.test(m.order_id ?? '') || !UUID_RE.test(m.tenant_id ?? '') || !['quote', 'portal', 'dashboard'].includes(m.source)) return 'bad_input';
  const flag = await readFlag(env, 'agent.post_order', m.tenant_id);
  if (!flag.enabled) return 'flag_off';
  if (!env.POST_ORDER) throw new Error('POST_ORDER binding missing');
  const id = postOrderInstanceId(m.order_id);
  try {
    await env.POST_ORDER.create({ id, params: { v: 1, order_id: m.order_id, tenant_id: m.tenant_id, source: m.source } });
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
    return 'exists';
  }
  return 'started';
}

async function resumeParked(env: OpsEnv, ports: Ports, m: Extract<AgentEventV1, { type: 'resume-parked' }>): Promise<string> {
  if (!UUID_RE.test(m.run_id ?? '')) return 'bad_input';
  const run = await getRun(ports.db, m.run_id);
  if (!run || run.status !== 'waiting_human' || !PARK_REASONS.has(run.parked_reason ?? '')) return 'not_parked';
  const instanceId = run.workflow_instance_id;
  const workflow = instanceId ? workflowFor(env, instanceId) : undefined;
  if (!instanceId || !workflow) return 'no_instance';
  let instance: WorkflowInstance;
  try {
    instance = await workflow.get(instanceId);
  } catch (error) {
    if (!isInstanceNotFound(error)) throw error;
    await closeRun(ports.db, run.id, { status: 'cancelled', error: 'instance_ended' }, usageFromRow(run));
    return 'instance_ended';
  }
  const status = (await instance.status()).status;
  if (ENDED.has(status)) {
    await closeRun(ports.db, run.id, { status: 'cancelled', error: 'instance_ended' }, usageFromRow(run));
    return 'instance_ended';
  }
  await instance.sendEvent({ type: 'agent-resumed', payload: { run_id: run.id } });
  return 'resumed';
}

/** The notification rule of a card that names none (src/notify/rules.ts). */
const CARD_NOTICE: Partial<Record<CardV1['kind'], NotifyType>> = { reorder: 'stock_notice', reply: 'customer_reply', failure: 'run_failed', handoff: 'order_update', quote: 'quote_update' };

async function sendCard(env: OpsEnv, ports: Ports, m: Extract<AgentEventV1, { type: 'card' }>, attempts: number): Promise<string> {
  const card = m.card as CardV1 | undefined;
  if (!card || typeof card !== 'object' || card.v !== 1 || !Array.isArray(card.lines)) return 'bad_input';
  // Notices travel without a token: the card renders with its "Open" button only.
  const again = attempts < MAX_ATTEMPTS;
  const notice: Notice = { type: m.notice ?? CARD_NOTICE[card.kind] ?? 'mail_notice', content: { card }, subject: { type: 'run', id: String(m.run_id) } };
  const sent = await notifyVia(env, ports, { ...notice, retried: again });
  if (sent.outcome !== 'failed') return sent.outcome;
  if (again && isTransient(sent.error)) throw new Error(`card not delivered: ${sent.error}`);
  return 'failed';
}

async function decision(d: ReplyDeps, m: DecisionMessageV1, attempts: number, senders?: SenderRegistry): Promise<string> {
  if (!UUID_RE.test(m.run_id ?? '')) return 'bad_input';
  if (m.card_kind === 'reply_pick') return handleReplyPick(m, d);
  // decide() claimed the run (status 'running'); nothing else will close it.
  const run = await getRun(d.ports.db, m.run_id);
  if (run && m.card_kind === 'draft' && m.verb === 'approve') return sendApprovedDraft(d.env, d.ports, run, attempts, { senders });
  if (run && m.card_kind === 'order_status') return applyStatusDecision(d.env, d.ports, run, m);
  if (run && run.status === 'running' && !run.workflow_instance_id) {
    await closeRun(d.ports.db, run.id, { status: 'cancelled', error: 'unhandled_decision' }, usageFromRow(run));
    return 'closed_unhandled';
  }
  return 'unhandled_kind';
}

/** The place where consumers of business events hook in (mails about orders, notification rules). A handler must be safe
 *  to run twice: a thrown error retries the message. */
async function businessEvent(env: OpsEnv, ports: Ports, m: BusinessEventMessageV1, attempts: number): Promise<string> {
  const again = attempts < MAX_ATTEMPTS;
  const order = await handleOrderEvent(env, ports, m, again);
  const vat = await onOrderCreated(env, ports, m, again);
  const announced = await announceEvent(env, ports, m, again);
  // A request of the quote tool for AI assistants waits for a person: no company look-up and no reading (roadmap WP 9.2).
  if (m.event === 'rfq_received' && m.payload?.channel === ASSISTANT_CHANNEL) return order === null ? announced : `${order},${announced}`;
  await queueLeadScore(env, m);
  const said = [order, vat, announced].filter((x) => x !== null).join(',');
  if (m.event !== 'rfq_received') return said;
  return `${said}, ${await missingInfo(env, ports, m.subject_id, attempts)}`;
}

/** Asks for what is missing, or comes back to it while files are on the way. */
async function missingInfo(env: OpsEnv, ports: Ports, rfqId: string, attempts: number): Promise<string> {
  const outcome = await askForMissing(env, ports, rfqId, { last: attempts >= MAX_ATTEMPTS });
  if (outcome === 'files_pending') {
    if (!env.AGENT_EVENTS) throw new Error('AGENT_EVENTS binding missing');
    await env.AGENT_EVENTS.send({ v: 1, type: 'missing-info', rfq_id: rfqId }, { contentType: 'json', delaySeconds: FILES_CHECK_S });
  }
  return outcome;
}

/** The mails about a request whose files did not all arrive. */
async function rfqNotice(env: DataPlaneEnv, ports: Ports, m: NoticeMessage, attempts: number): Promise<string> {
  if (!env.DB) throw new Error('DB binding missing');
  return lookAtFiles({ env, driver: d1Driver(env.DB), db: ports.db, mailer: ports.mailer, now: () => ports.clock.now() }, m, attempts >= MAX_ATTEMPTS);
}

async function handle(env: OpsEnv, ports: Ports, deps: AgentEventsDeps, body: AgentEventV1, attempts: number): Promise<string> {
  const d: ReplyDeps = { env, ports, match: deps.match };
  switch (body?.type) {
    case 'inbound-reply':
      try {
        return await handleInboundReply(body, d);
      } catch (error) {
        if (attempts < MAX_ATTEMPTS) throw error;
        await failInboundReply(body, d, 'reply_failed');
        return 'failed';
      }
    case 'order-created':
      return orderCreated(env, body);
    case 'resume-parked':
      return resumeParked(env, ports, body);
    case 'rfq-suggest':
      try {
        return await handleRfqSuggest(env, ports, body, attempts);
      } catch (error) {
        if (attempts < MAX_ATTEMPTS) throw error;
        await failRfqSuggest(ports, body);
        return 'failed';
      }
    case 'reddit-reply':
      try {
        return await handleRedditReply(env, ports, body, attempts);
      } catch (error) {
        if (attempts < MAX_ATTEMPTS) throw error;
        await failRedditReply(ports, body);
        return 'failed';
      }
    case 'case-study':
      try {
        return await handleCaseStudy(env, ports, body, attempts);
      } catch (error) {
        if (attempts < MAX_ATTEMPTS) throw error;
        await failCaseStudy(ports, body);
        return 'failed';
      }
    case 'card':
      return sendCard(env, ports, body, attempts);
    case 'decision':
      try {
        return await decision(d, body, attempts, deps.senders);
      } catch (error) {
        if (attempts < MAX_ATTEMPTS) throw error;
        if (body.card_kind === 'draft') {
          await failDraftSend(env, ports, body.run_id, { senders: deps.senders });
          return 'failed';
        }
        if (body.card_kind === 'order_status') {
          const run = await getRun(ports.db, body.run_id);
          if (run?.status === 'running') await closeRun(ports.db, run.id, { status: 'failed', error: 'order_status_not_set' }, usageFromRow(run));
          return 'failed';
        }
        if (body.card_kind !== 'reply_pick') throw error;
        await failReplyPick(body, d, 'reply_pick_failed');
        return 'failed';
      }
    case 'business-event':
      return businessEvent(env, ports, body, attempts);
    case 'missing-info':
      return missingInfo(env, ports, body.rfq_id, attempts);
    case 'rfq-notice':
      return rfqNotice(env, ports, body, attempts);
    default:
      return 'unknown';
  }
}

const isReading = (m: { body: AgentEventV1 }): boolean => m.body?.type === 'rfq-suggest' || m.body?.type === 'reddit-reply' || m.body?.type === 'case-study';

export async function agentEventsConsumer(batch: MessageBatch<AgentEventV1>, env: OpsEnv, ctx: ExecutionContext, deps: AgentEventsDeps = {}): Promise<void> {
  void ctx;
  let ports: Ports | undefined = deps.ports;
  const messages = [...batch.messages.filter((m) => !isReading(m)), ...batch.messages.filter(isReading)];
  for (const message of messages) {
    const body = message.body;
    const type = typeof body === 'object' && body !== null && typeof (body as { type?: unknown }).type === 'string' ? String((body as { type: string }).type) : 'unknown';
    try {
      ports ??= makePorts(env);
      const outcome = await handle(env, ports, deps, body, message.attempts ?? 1);
      log(type, { id: message.id, outcome });
      message.ack();
    } catch (error) {
      console.error(formatLogLine(LOG_PREFIX, 'agent-events retry', { type, id: message.id, attempts: message.attempts ?? 1 }), describeError(error));
      message.retry();
    }
  }
}
