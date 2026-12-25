// Company look-up and score of a lead (roadmap WP 6.4), after the lead itself is stored and announced.
//
//   scoreLead(env, ports, lead)      THE function for every kind of lead: looks the company up, scores, stores the row in
//                                    lead_scores, and sends the notice 'hot_lead' (src/notify/rules.ts) once per lead
//   LEAD_LOADERS                     business event -> the facts of its lead. rfq_received covers the form and e-mail,
//                                    chat_lead a visitor of the website assistant who asked to be contacted,
//                                    call_received a caller who gave an e-mail address
//   queueLeadScore(env, m)           consumer of business events: an event with a loader becomes a 'score-lead' message
//   scoreLeadConsumer()              the queue "scrapes" (slow outside calls); a failed look-up is tried again there
//
// A new channel: add one entry to LEAD_LOADERS for the event it already emits. Code that is itself a queue consumer or a Workflow step may call scoreLead() directly. Give null for a fact nobody asked
// about; false and 0 count against the lead.
//
// Rules
//   - Nothing here runs while a visitor, a chat or a call waits, and nothing here throws into those paths.
//   - Flag agent.enrichment off: no message, no row, no request, no notice.
//   - The score is stored before a second attempt: a provider that does not answer delays the company data only. A later
//     attempt adds them; the notice still goes out once (lead_scores.notified_at). A notice that failed in passing is
//     tried again after RETRY_DELAY_S, whatever wait the provider asked for.
//   - lead_scores keeps the points, never the provider's values or the domain: those live in company_profiles only and
//     go when that row expires.
//   - Messages carry ids. Log lines carry ids and states, never a domain, name or address.
//   - Leads from our own domains (tests) are not scored.

import { companyDomain, domainKind } from '../../../shared/src/business/company-domain';
import type { BusinessEventType } from '../../../shared/src/business/events';
import { docOfPart } from '../../../shared/src/business/quality-docs';
import { formatLogLine } from '../../../shared/src/http/log';
import { readFlag } from '../agents/flags';
import type { Db } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { isTransient, notifyVia } from '../notify/index';
import { DEFAULT_ORIGIN } from '../notify/digest';
import { makePorts, type Ports } from '../ports/index';
import type { BusinessEventMessageV1, ScoreLeadMessage, ScrapeMessage } from '../queues/messages';
import type { CompanyFields } from './apollo';
import { ENRICHMENT_FLAG, lookupCompany, type LookupState } from './companies';
import { NO_FACTS, scoreFacts, WEIGHTS_VERSION, type LeadFacts, type LeadScore } from './score';

export type LeadPorts = Pick<Ports, 'db' | 'telegram' | 'clock'>;

export interface LeadInput {
  subject: { type: 'rfq' | 'chat' | 'call'; id: string };
  /** The contact's address; only its domain is used. */
  email: string | null;
  facts: Partial<Omit<LeadFacts, 'employees' | 'industry'>>;
  /** For the message to the owner: what it is, for example the request number, and its dashboard page. */
  title: string;
  path: string;
}

export interface ScoreResult {
  outcome: 'scored' | 'off' | 'own' | 'failed';
  score: LeadScore | null;
  company: LookupState | null;
  /** Our own part failed (the notice, the database): another attempt can help. */
  again: boolean;
  /** The company look-up can be tried again, not before retry_after_s. */
  company_again: boolean;
  retry_after_s?: number;
}

/** Delays and attempts of the queue "scrapes" (max_retries 3 in wrangler.jsonc). */
export const RETRY_DELAY_S = 300;
export const RETRY_DELAY_MAX_S = 3_600;
export const MAX_ATTEMPTS = 4;

/** The provider's values, in words, are for the message only. */
const PROVIDER_FACTS: ReadonlyArray<keyof LeadFacts> = ['employees', 'industry'];
export const storedLines = (s: Pick<LeadScore, 'lines'>) => s.lines.map(({ fact, ...l }) => (PROVIDER_FACTS.includes(l.key) ? l : { ...l, fact }));

export function hotLeadText(lead: Pick<LeadInput, 'title' | 'path'>, s: LeadScore, company: CompanyFields | null, origin: string): string {
  const about = company ? [company.name, company.country, company.website].filter(Boolean).join(', ') : '';
  return [
    `Hot lead: ${lead.title}`,
    `Lead score ${s.score} of 100`,
    ...(about ? [about] : []),
    ...s.lines.map((l) => `${l.points} of ${l.max}: ${l.label}${l.fact === 'yes' || l.fact === 'no' ? '' : ` (${l.fact})`}`),
    ...(company ? [] : ['Company size and industry are not known and do not count.']),
    `${origin}${lead.path}`,
  ].join('\n');
}

async function score(env: OpsEnv, ports: LeadPorts, lead: LeadInput, fetchImpl?: typeof fetch): Promise<ScoreResult> {
  if (!(await readFlag(env, ENRICHMENT_FLAG)).enabled) return { outcome: 'off', score: null, company: null, again: false, company_again: false };
  const domain = companyDomain(lead.email);
  if (domain && domainKind(domain) === 'own') return { outcome: 'own', score: null, company: 'own', again: false, company_again: false };
  const { db } = ports;
  const found = await lookupCompany(env, { db, fetch: fetchImpl, now: () => ports.clock.now() }, { domain, purpose: 'lead' });
  const s = scoreFacts({ ...NO_FACTS, ...lead.facts, employees: found.company?.employees ?? null, industry: found.company?.industry ?? null });
  const subject = [['subject_type', 'eq', lead.subject.type], ['subject_id', 'eq', lead.subject.id]] as const;
  const row = {
    subject_type: lead.subject.type, subject_id: lead.subject.id, company_state: found.state,
    score: s.score, known: s.known, hot: s.hot, points: storedLines(s), weights: WEIGHTS_VERSION,
  };
  const [stored] = await db.insert('lead_scores', row, { onConflict: ['subject_type', 'subject_id'], ignoreDuplicates: false, returning: 'id,notified_at' });
  let again = false;
  if (s.hot && !stored?.notified_at) {
    const origin = (env.SITE_ORIGIN || DEFAULT_ORIGIN).replace(/\/+$/, '');
    const { type, id } = lead.subject;
    const sent = await notifyVia(env, ports, { type: 'hot_lead', content: { text: hotLeadText(lead, s, found.company, origin) }, subject: { type, id }, key: `hot_lead:${type}:${id}` });
    if (sent.outcome !== 'failed') await db.update('lead_scores', { notified_at: ports.clock.now().toISOString() }, { filters: subject });
    else again = isTransient(sent.error);
  }
  return { outcome: 'scored', score: s, company: found.state, again, company_again: found.again, ...(found.retry_after_s === undefined ? {} : { retry_after_s: found.retry_after_s }) };
}

/** Never throws. Safe to run twice for the same lead. */
export async function scoreLead(env: OpsEnv, ports: LeadPorts, lead: LeadInput, fetchImpl?: typeof fetch): Promise<ScoreResult> {
  let r: ScoreResult;
  try {
    r = await score(env, ports, lead, fetchImpl);
  } catch {
    r = { outcome: 'failed', score: null, company: null, again: true, company_again: false };
  }
  if (r.outcome !== 'off') {
    console.log(formatLogLine(LOG_PREFIX, 'lead score', { subject: `${lead.subject.type}:${lead.subject.id}`, outcome: r.outcome, ...(r.company ? { company: r.company } : {}), ...(r.score ? { score: r.score.score ?? 'none', hot: r.score.hot } : {}) }));
  }
  return r;
}

// ----- the facts of a request -----

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const filled = (v: unknown): boolean => typeof v === 'string' && v.trim() !== '';
/** Named by the customer; the form stores 'not-sure' for "Not sure, recommend one". */
const named = (v: unknown): boolean => filled(v) && !/^\s*not[- ]sure\b/i.test(v as string);

/**
 * The facts the stored parts hold. The form lists its files by name; an e-mailed request lists attachment numbers only
 * when the reader could assign them, so "no file" is not known there. A quantity the mail did not name is stored as 1
 * with confidence 0.
 */
export function factsOfParts(raw: unknown): Pick<LeadFacts, 'files' | 'quantity' | 'specified'> {
  const parts = Array.isArray(raw) ? raw.filter(isObject).filter((p) => docOfPart(p) === null) : [];
  if (parts.length === 0) return { files: null, quantity: null, specified: null };
  let files: boolean | null = null;
  let quantity: number | null = null;
  let specified = false;
  for (const p of parts) {
    const ov = isObject(p.original_values) ? p.original_values : {};
    if (Array.isArray(ov.files)) files = files === true || ov.files.length > 0;
    if (Array.isArray(ov.attachment_refs) && ov.attachment_refs.length > 0) files = true;
    const n = Number(p.quantity);
    const guessed = isObject(ov.confidence) && ov.confidence.quantity === 0;
    if (!guessed && p.quantity !== null && Number.isFinite(n) && n > 0) quantity = (quantity ?? 0) + n;
    if (named(ov.material) || named(ov.process)) specified = true;
  }
  return { files, quantity, specified };
}

async function loadRfq(db: Db, id: string): Promise<LeadInput | null> {
  const [rfq] = await db.select('rfqs', { columns: 'id,rfq_number,contact_email,contact_phone,mobile,customer_id,parts_details', filters: [['id', 'eq', id]], limit: 1 });
  if (!rfq) return null;
  const facts = factsOfParts(rfq.parts_details);
  if (facts.files !== true) {
    const stored = await db.select('rfq_files', { columns: 'id', filters: [['rfq_id', 'eq', id]], limit: 1 });
    if (stored.length > 0) facts.files = true;
  }
  const orders = rfq.customer_id ? await db.select('orders', { columns: 'id,rfq_id', filters: [['customer_id', 'eq', String(rfq.customer_id)]], limit: 5 }) : [];
  return {
    subject: { type: 'rfq', id },
    email: typeof rfq.contact_email === 'string' ? rfq.contact_email : null,
    facts: { ...facts, phone: filled(rfq.contact_phone) || filled(rfq.mobile), returning: orders.some((o) => o.rfq_id !== id) },
    title: String(rfq.rfq_number ?? 'quote request'),
    path: `/dashboard/requests/${id}`,
  };
}

async function hasOrders(db: Db, email: string): Promise<boolean> {
  const [customer] = await db.select('customers', { columns: 'id', filters: [['email', 'ilike', email]], limit: 1 });
  return customer !== undefined && (await db.select('orders', { columns: 'id', filters: [['customer_id', 'eq', String(customer.id)]], limit: 1 })).length > 0;
}

/** A contact from the chat: only the address is known. What the visitor wrote stays in the conversation. */
async function loadChat(db: Db, id: string): Promise<LeadInput | null> {
  const [session] = await db.select('chat_sessions', { columns: 'id,contact_email', filters: [['id', 'eq', id]], limit: 1 });
  const email = session?.contact_email;
  if (typeof email !== 'string' || email === '') return null;
  return { subject: { type: 'chat', id }, email, facts: { returning: await hasOrders(db, email) }, title: 'contact from the chat', path: '/dashboard/leads' };
}

/** A caller who gave and confirmed an e-mail address (roadmap WP 5.1). Without one there is nothing to look up. */
async function loadCall(db: Db, id: string): Promise<LeadInput | null> {
  const [call] = await db.select('phone_calls', { columns: 'id,email,caller', filters: [['id', 'eq', id]], limit: 1 });
  const email = call?.email;
  if (typeof email !== 'string' || email === '') return null;
  return { subject: { type: 'call', id }, email, facts: { phone: filled(call?.caller), returning: await hasOrders(db, email) }, title: 'caller of the phone assistant', path: '/dashboard/rfq-inbox' };
}

export type LeadLoader = (db: Db, subjectId: string) => Promise<LeadInput | null>;
export const LEAD_LOADERS: Readonly<Partial<Record<BusinessEventType, LeadLoader>>> = Object.freeze({ rfq_received: loadRfq, chat_lead: loadChat, call_received: loadCall });

const loaderOf = (event: unknown): LeadLoader | undefined =>
  (typeof event === 'string' && Object.prototype.hasOwnProperty.call(LEAD_LOADERS, event) ? LEAD_LOADERS[event as BusinessEventType] : undefined);

// ----- the queue -----

/** True when a message went out. */
export async function queueLeadScore(env: OpsEnv, m: Pick<BusinessEventMessageV1, 'event' | 'subject_id'>): Promise<boolean> {
  if (!loaderOf(m.event) || !(await readFlag(env, ENRICHMENT_FLAG)).enabled) return false;
  const message: ScoreLeadMessage = { v: 1, kind: 'score-lead', params: { event: m.event, subject_id: m.subject_id }, enqueued_at: new Date().toISOString() };
  // The binding is typed with the Phase 2 envelope; src/index.ts routes by kind.
  await env.SCRAPES.send(message as unknown as ScrapeMessage, { contentType: 'json' });
  return true;
}

export async function scoreLeadConsumer(batch: MessageBatch<ScoreLeadMessage>, env: OpsEnv, _ctx: ExecutionContext, deps: { ports?: LeadPorts; fetch?: typeof fetch } = {}): Promise<void> {
  for (const message of batch.messages) {
    const { event, subject_id } = message.body.params ?? {};
    let r: Pick<ScoreResult, 'again' | 'company_again' | 'retry_after_s'> = { again: false, company_again: false };
    try {
      const ports = deps.ports ?? makePorts(env);
      const load = loaderOf(event);
      // Read again: the switch may have gone off while the message waited.
      if (load && typeof subject_id === 'string' && (await readFlag(env, ENRICHMENT_FLAG)).enabled) {
        const lead = await load(ports.db, subject_id);
        if (lead) r = await scoreLead(env, ports, lead, deps.fetch);
      }
    } catch {
      console.error(formatLogLine(LOG_PREFIX, 'lead not scored', { event: String(event), id: message.id }));
      r = { again: true, company_again: false };
    }
    const companyWait = Math.max(r.retry_after_s ?? 0, RETRY_DELAY_S);
    // A limit that lasts longer than an hour is the day's: the score stands without the company.
    const wait = r.again ? RETRY_DELAY_S : r.company_again && companyWait <= RETRY_DELAY_MAX_S ? companyWait : null;
    if (wait !== null && (message.attempts ?? 1) < MAX_ATTEMPTS) message.retry({ delaySeconds: wait });
    else message.ack();
  }
}
