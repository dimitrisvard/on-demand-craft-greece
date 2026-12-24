// The buttons "Mark as shipped" and "Mark as delivered" on Telegram and on the Approvals page (roadmap WP 4.4). A card
// of kind order_status without a Workflow: decide() claims it and the agent-events consumer carries it out.
//
// Rules
//   - One card per order and step, for ever; a run of the agent 'order_status' with the order as its subject.
//   - The button only moves an order forward. Carrier and tracking number are entered on the order page, before it.
//   - When the status was set elsewhere, or nobody pressed for EXPIRES_MS, the card loses its buttons.

import type { ShippingStatus } from '../../../shared/src/business/order-mails';
import { UUID_RE } from '../../../shared/src/agent-api';
import { request, retireCard } from '../agents/approval';
import type { CardV1 } from '../agents/cards/index';
import { closeRun, openRun, usageFromRow } from '../agents/runs';
import { getRun, type AgentRunRow } from '../db/repos/agent-runs';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import type { DecisionMessageV1 } from '../queues/messages';
import { orderFacts } from './facts';
import { setShipping } from './shipping';

export const STATUS_AGENT = 'order_status' as const;
export const EXPIRES_MS = 45 * 86_400_000;

const runKey = (orderId: string, step: ShippingStatus): string => `${step}:${orderId}`;

function statusCard(env: OpsEnv, runId: string, orderId: string, step: ShippingStatus, o: { number: string; company: string; carrier: string | null; tracking_number: string | null }): CardV1 {
  const way = [o.carrier, o.tracking_number].filter(Boolean).join(' ');
  return {
    v: 1,
    kind: 'order_status',
    run_id: runId,
    title: `${step === 'shipped' ? 'Ready to ship' : 'On its way'} \u00b7 ${[o.number, o.company].filter(Boolean).join(' \u00b7 ')}`,
    lines: [
      { label: 'Carrier and tracking number', value: way || 'not entered yet' },
      { label: 'Button', value: step === 'shipped' ? 'marks the order as shipped; enter the carrier on the order page first' : 'marks the order as delivered' },
    ],
    flags: [],
    allowed_verbs: [step, 'dismiss'],
    open_url: `${env.SITE_ORIGIN.replace(/\/+$/, '')}/dashboard/orders/${orderId}`,
  };
}

export async function sendStatusCard(env: OpsEnv, ports: Ports, orderId: string, step: ShippingStatus): Promise<void> {
  const o = await orderFacts(ports.db, orderId);
  if (!o || o.status === 'cancelled' || o.shipping_status !== (step === 'shipped' ? null : 'shipped')) return;
  const run = await openRun(ports.db, { agent: STATUS_AGENT, trigger: 'queue', idempotency_key: runKey(orderId, step), subject_type: 'order', subject_id: orderId });
  // A repeated message finishes a card that an interrupted one left without its text.
  if (!run.created && (run.status !== 'running' || (await getRun(ports.db, run.run_id))?.output)) return;
  await request(env, ports, { run_id: run.run_id, card: statusCard(env, run.run_id, orderId, step, o) });
}

/** Only while it still waits; a decision taken meanwhile wins. */
async function close(ports: Ports, run: Pick<AgentRunRow, 'id' | 'output'>, label: string): Promise<boolean> {
  const closed = await ports.db.update('agent_runs', { status: 'cancelled', finished_at: ports.clock.now().toISOString(), approval_token_sha256: null, parked_reason: null }, {
    filters: [['id', 'eq', run.id], ['status', 'eq', 'waiting_human']], returning: 'id',
  });
  if (closed.length === 0) return false;
  await retireCard(ports, run.id, run.output?.telegram_message_id, run.output?.card, label);
  return true;
}

/** The status was set elsewhere. */
export async function closeStatusCard(ports: Ports, orderId: string, step: ShippingStatus): Promise<void> {
  const [run] = await ports.db.select<Pick<AgentRunRow, 'id' | 'output'> & Record<string, unknown>>('agent_runs', {
    columns: 'id,output', filters: [['agent', 'eq', STATUS_AGENT], ['idempotency_key', 'eq', runKey(orderId, step)], ['status', 'eq', 'waiting_human']], limit: 1,
  });
  if (run) await close(ports, run, `Already ${step}`);
}

export async function expireStatusCards(ports: Ports, now: Date): Promise<number> {
  const runs = await ports.db.select<Pick<AgentRunRow, 'id' | 'output'> & Record<string, unknown>>('agent_runs', {
    columns: 'id,output', filters: [['agent', 'eq', STATUS_AGENT], ['status', 'eq', 'waiting_human'], ['updated_at', 'lt', new Date(now.getTime() - EXPIRES_MS).toISOString()]], limit: 50,
  });
  let n = 0;
  for (const run of runs) if (await close(ports, run, 'Closed without an answer')) n++;
  return n;
}

/** The consumer's half of a pressed button. */
export async function applyStatusDecision(env: OpsEnv, ports: Ports, run: AgentRunRow, m: Pick<DecisionMessageV1, 'verb'>): Promise<string> {
  const id = String(run.subject_id ?? '');
  if (run.status !== 'running') return 'already';
  const result = (m.verb === 'shipped' || m.verb === 'delivered') && UUID_RE.test(id)
    ? await setShipping(env, ports.db, id, { status: m.verb, forward_only: true }, ports.clock.now())
    : 'bad_input';
  if (result === 'conflict') throw new Error('order status changed meanwhile');
  const done = result === 'changed' || result === 'unchanged' || result === 'not_forward';
  await closeRun(ports.db, run.id, { status: done ? 'succeeded' : 'failed', ...(done ? {} : { error: `order_${result}` }) }, usageFromRow(run));
  return result;
}
