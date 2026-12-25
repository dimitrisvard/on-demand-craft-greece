// Business events (table business_events, roadmap WP 1.1): the activity log of requests, quotes, orders, mail and
// calls. Pure: types, checks and the effects an RPC reports; the writer is emitEvent() in
// workers/ops/src/business/events.ts.
//
// Rules
//   - payload holds ids, numbers, booleans and short codes only: cleanPayload() drops everything else, so no name,
//     address or text can get in.
//   - key makes a report idempotent: the same fact reported twice (a retried Workflow step, the portal and the quote
//     Workflow) is one row. Without a key every call writes a row.
//   - type has no CHECK in the database; a new type = one entry in BUSINESS_EVENT_TYPES.

import type { Attribution } from './attribution';

export const BUSINESS_EVENT_TYPES = [
  'rfq_received',
  'quote_sent',
  'quote_won',
  'quote_lost',
  'quote_expired',
  'quote_counter_offer',
  'order_created',
  'order_status_changed',
  'review_received',
  'mail_bounced',
  'mail_complained',
  'call_received',
  'call_missed',
  'chat_lead',
] as const;
export type BusinessEventType = (typeof BUSINESS_EVENT_TYPES)[number];

export type EventPayload = Record<string, string | number | boolean>;

export interface BusinessEvent {
  type: BusinessEventType;
  /** rfq, order, lead, customer, mail, call, chat, ... */
  subject_type: string;
  subject_id: string;
  payload?: Record<string, unknown>;
  /** Idempotency key; build it with eventKey(). */
  key?: string;
}

/** What an RPC reports after its write is committed; the host (ops) stores it without holding up the answer. */
export type RpcEffect = { kind: 'attribution'; attribution: Attribution } | { kind: 'event'; event: BusinessEvent };

export const PAYLOAD_MAX_KEYS = 20;
const CODE_RE = /^[A-Za-z0-9._:-]{1,64}$/;
const SUBJECT_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const SUBJECT_TYPE_RE = /^[a-z][a-z_]{0,39}$/;
const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

/** `<type>:<id>[:<part>]`: one key per fact. */
export function eventKey(type: BusinessEventType, ...parts: Array<string | number>): string {
  return [type, ...parts].join(':');
}

/** Ids, finite numbers, booleans and short codes; other values and odd keys are dropped. */
export function cleanPayload(p: Record<string, unknown> | undefined): EventPayload {
  const out: EventPayload = {};
  for (const [k, v] of Object.entries(p ?? {})) {
    if (Object.keys(out).length >= PAYLOAD_MAX_KEYS) break;
    if (!KEY_RE.test(k)) continue;
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && CODE_RE.test(v))) out[k] = v;
  }
  return out;
}

/** Known type, a subject that is an id, a key of sane length. */
export function isBusinessEvent(e: BusinessEvent): boolean {
  return (BUSINESS_EVENT_TYPES as readonly string[]).includes(e.type) && SUBJECT_TYPE_RE.test(String(e.subject_type)) && SUBJECT_ID_RE.test(String(e.subject_id))
    && (e.key === undefined || (typeof e.key === 'string' && e.key.length > 0 && e.key.length <= 256));
}

/** The winning of a quote is one fact per request, whoever reports it (portal, dashboard, quote Workflow). */
export function quoteWonEvent(rfqId: string, payload: Record<string, unknown> = {}): BusinessEvent {
  return { type: 'quote_won', subject_type: 'rfq', subject_id: rfqId, payload, key: eventKey('quote_won', rfqId) };
}

/** As quoteWonEvent, for a declined quote. */
export function quoteLostEvent(rfqId: string, payload: Record<string, unknown> = {}): BusinessEvent {
  return { type: 'quote_lost', subject_type: 'rfq', subject_id: rfqId, payload, key: eventKey('quote_lost', rfqId) };
}

export function orderCreatedEvent(orderId: string, rfqId: string | null): BusinessEvent {
  return { type: 'order_created', subject_type: 'order', subject_id: orderId, payload: rfqId ? { rfq_id: rfqId } : {}, key: eventKey('order_created', orderId) };
}
