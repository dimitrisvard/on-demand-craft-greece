// The check of EU VAT numbers for orders (roadmap WP 8.2, flag portal.vat_check).
//
//   checkForCustomer()  while a quote is being accepted: 'check' = ask him to look at the number again, 'ok', or 'skip'
//                       (nothing to say: no EU number, or the register does not answer)
//   onOrderCreated()    consumer of the event order_created: one row in order_vat_checks per order, for staff
//   sweepVat()          dispatcher job: orders whose event got lost, and numbers the register has not answered for yet
//   checkAgain()        staff: read the number again and ask the register now
//   flaggedOrders()     orders whose number somebody should look at (daily digest)
//
// Rules
//   - It never blocks an order and never changes a price or a VAT rate: whether an invoice is written without VAT is the
//     decision of the owner and his accountant. Nothing reads order_vat_checks but the staff pages and the digest.
//   - The form is checked first (shared/src/business/vat-number.ts); only a number of a member state is looked up.
//   - An answer is used again for a day when it was "valid" and for an hour when it was not (vat_checks). Name and address
//     of the register stay there for staff to compare, 30 days at most; the order keeps result, date and consultation number.
//   - The queue consumer asks nobody: it takes the answer the acceptance left behind, else the row waits for the next tick
//     of the dispatcher (at most ten minutes), so the mails about the order never wait for the register.
//   - No answer: marked for staff on the order and in the report from the first silence on (vatFlagged), asked again after
//     RETRY_MINUTES, then 'unanswered' and the owner gets a message. An answer clears the mark, or sets it anew when the number
//     is wrong, also after somebody has looked at the order meanwhile.
//   - An answer an order has is replaced by a newer answer only, never by silence.
//   - The number is the one on the customer record, where the invoice address is; without one there, that of the request.
//   - Log lines: order id, state and code.

import type { VatNumber, VatState } from '../../../shared/src/business/vat-number';
import { readVatNumber, VAT_FLAGGED } from '../../../shared/src/business/vat-number';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { DEFAULT_TENANT_ID, readFlag } from '../agents/flags';
import type { Db, Filter, Row } from '../db/postgrest';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { notifyVia } from '../notify/index';
import type { Ports } from '../ports/index';
import type { BusinessEventMessageV1 } from '../queues/messages';
import { askVies, type ViesNumber } from './vies';

export const VAT_FLAG = 'portal.vat_check' as const;
const MINUTE = 60_000;
export const VALID_MS = 24 * 60 * MINUTE;
export const INVALID_MS = 60 * MINUTE;
/** Pauses after a question without an answer; after the last one nobody asks any more (about four days). */
export const RETRY_MINUTES: readonly number[] = [10, 30, 120, 360, 720, 1440, 1440, 1440];
const DUE_PER_TICK = 10;
const MISSED_AFTER_MS = 15 * MINUTE;
const MISSED_WINDOW_MS = 24 * 60 * MINUTE;

export interface VatDeps { fetch?: typeof fetch }

export interface OrderVatRow extends Row {
  order_id: string;
  rfq_id: string | null;
  given: string | null;
  country: string | null;
  number: string | null;
  state: VatState;
  checked_at: string | null;
  consultation_number: string | null;
  attempts: number;
  reviewed_at: string | null;
}

export interface RegisterRow extends Row {
  number: string;
  result: 'valid' | 'invalid';
  checked_at: string;
  expires_at: string;
  consultation_number: string | null;
  name: string | null;
  address: string | null;
}

const split = (number: string): ViesNumber => ({ country: number.slice(0, 2), rest: number.slice(2) });
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

export async function registerRow(db: Db, number: string): Promise<RegisterRow | null> {
  return (await db.select<RegisterRow>('vat_checks', { filters: [['number', 'eq', number]], limit: 1 }))[0] ?? null;
}

const usable = (row: RegisterRow | null, now: Date): RegisterRow | null => (row && Date.parse(row.expires_at) > now.getTime() ? row : null);

/** The answer of the register, from the store or asked now; null when there is none. */
async function lookUp(env: OpsEnv, db: Db, number: string, now: Date, d: VatDeps, fresh = false): Promise<RegisterRow | null> {
  const known = fresh ? null : usable(await registerRow(db, number), now);
  if (known) return known;
  const own = readVatNumber((await readFlag(env, VAT_FLAG)).value.own_vat_number, '');
  const a = await askVies(split(number), own.kind === 'eu' ? split(own.number) : null, d.fetch);
  if (a.kind === 'unavailable') {
    console.warn(formatLogLine(LOG_PREFIX, 'vat register', { outcome: 'unavailable', code: a.code, country: number.slice(0, 2) }));
    return null;
  }
  const row: RegisterRow = {
    number, result: a.kind, checked_at: now.toISOString(), expires_at: new Date(now.getTime() + (a.kind === 'valid' ? VALID_MS : INVALID_MS)).toISOString(),
    consultation_number: a.consultation_number, name: a.name, address: a.address,
  };
  await db.insert('vat_checks', row, { onConflict: ['number'], ignoreDuplicates: false });
  return row;
}

/** Never throws and never takes much longer than the question to the register (vies.ts). */
export async function checkForCustomer(env: OpsEnv, db: Db, given: unknown, country: unknown, now: Date, d: VatDeps = {}): Promise<'ok' | 'check' | 'skip'> {
  try {
    const n = readVatNumber(given, country);
    if (n.kind === 'bad_form') return 'check';
    if (n.kind !== 'eu') return 'skip';
    const answer = await lookUp(env, db, n.number, now, d);
    return answer === null ? 'skip' : answer.result === 'valid' ? 'ok' : 'check';
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'vat check failed', { step: 'customer' }), describeError(error));
    return 'skip';
  }
}

export interface KnownVat { given: string | null; country: string | null; rfq_id: string | null; number: VatNumber }

/** The VAT number of a customer or his request, with the country that goes with it. */
export async function knownVat(db: Db, customerId: unknown, rfqId: unknown): Promise<KnownVat> {
  const one = async (table: string, columns: string, id: unknown): Promise<Row | undefined> =>
    (typeof id === 'string' ? (await db.select(table, { columns, filters: [['id', 'eq', id]], limit: 1 }))[0] : undefined);
  const customer = await one('customers', 'vat_tax_id,country', customerId);
  const rfq = await one('rfqs', 'vat_id,country', rfqId);
  const has = (v: unknown): string | null => (readVatNumber(v, '').kind === 'missing' ? null : str(v));
  const given = has(customer?.vat_tax_id) ?? has(rfq?.vat_id);
  const country = str(customer?.country) ?? str(rfq?.country);
  return { given: given?.slice(0, 200) ?? null, country, rfq_id: typeof rfqId === 'string' ? rfqId : null, number: readVatNumber(given, country) };
}

const orderOf = async (db: Db, id: string): Promise<Row | undefined> =>
  (await db.select('orders', { columns: 'id,po_number,rfq_id,customer_id,status', filters: [['id', 'eq', id]], limit: 1 }))[0];

/** What a row says before the register is asked, or with an answer that is still good. */
async function firstState(db: Db, k: KnownVat, now: Date): Promise<Partial<OrderVatRow>> {
  const n = k.number;
  const base = { rfq_id: k.rfq_id, given: k.given, country: n.kind === 'missing' ? null : n.country, number: n.kind === 'eu' ? n.number : null, attempts: 0, checked_at: null, consultation_number: null, next_attempt_at: null };
  if (n.kind !== 'eu') return { ...base, state: n.kind };
  const answer = usable(await registerRow(db, n.number), now);
  if (!answer) return { ...base, state: 'pending', next_attempt_at: now.toISOString() };
  return { ...base, state: answer.result, checked_at: answer.checked_at, consultation_number: answer.consultation_number };
}

async function tell(env: OpsEnv, ports: Ports, orderId: string, state: VatState): Promise<void> {
  if (!VAT_FLAGGED.includes(state)) return;
  const order = await orderOf(ports.db, orderId);
  const what = state === 'invalid' ? 'is not valid in the EU register (VIES)' : state === 'bad_form' ? 'cannot be right: it does not have the form of its country' : 'could not be checked, the EU register did not answer for days';
  await notifyVia(env, ports, {
    type: 'order_update',
    content: { text: `The VAT number of order ${str(order?.po_number) ?? orderId.slice(0, 8)} ${what}. Please look at it before the invoice is written. The order goes on.\n${env.SITE_ORIGIN.replace(/\/+$/, '')}/dashboard/orders/${orderId}` },
    subject: { type: 'order', id: orderId },
    key: `order-vat:${orderId}:${state}`,
  });
}

/** One row per order, once. */
async function record(env: OpsEnv, ports: Ports, orderId: string): Promise<VatState | null> {
  const now = ports.clock.now();
  const order = await orderOf(ports.db, orderId);
  if (!order) return null;
  const row = await firstState(ports.db, await knownVat(ports.db, order.customer_id, order.rfq_id), now);
  const written = await ports.db.insert('order_vat_checks', { order_id: orderId, ...row, created_at: now.toISOString() }, { onConflict: ['order_id'], ignoreDuplicates: true, returning: 'order_id' });
  if (written.length === 0) return null;
  await tell(env, ports, orderId, row.state as VatState);
  return row.state as VatState;
}

/** null: nothing to do. An error retries the message; the order itself is long written. */
export async function onOrderCreated(env: OpsEnv, ports: Ports, m: BusinessEventMessageV1, again: boolean): Promise<string | null> {
  if (m.event !== 'order_created' || !(await readFlag(env, VAT_FLAG)).enabled) return null;
  try {
    const state = await record(env, ports, m.subject_id);
    return state === null ? null : `vat_${state}`;
  } catch (error) {
    if (again) throw error;
    console.error(formatLogLine(LOG_PREFIX, 'vat check failed', { step: 'order', order_id: m.subject_id }), describeError(error));
    return 'vat_failed';
  }
}

async function askFor(env: OpsEnv, ports: Ports, row: OrderVatRow, d: VatDeps): Promise<boolean> {
  const now = ports.clock.now();
  const answer = await lookUp(env, ports.db, String(row.number), now, d);
  const attempts = Number(row.attempts) + 1;
  const pause = RETRY_MINUTES[attempts - 1];
  const patch: Row = answer
    ? { state: answer.result, checked_at: answer.checked_at, consultation_number: answer.consultation_number, attempts, next_attempt_at: null, reviewed_at: null, reviewed_by: null }
    : pause === undefined
      ? { state: 'unanswered', attempts, next_attempt_at: null }
      : { attempts, next_attempt_at: new Date(now.getTime() + pause * MINUTE).toISOString() };
  const changed = await ports.db.update('order_vat_checks', patch, { filters: [['order_id', 'eq', row.order_id], ['state', 'eq', 'pending'], ['number', 'eq', String(row.number)]], returning: 'order_id,reviewed_at' });
  // Somebody who has looked at the order meanwhile knows that there was no answer.
  if (changed.length > 0 && patch.state && !changed[0].reviewed_at) await tell(env, ports, row.order_id, patch.state as VatState);
  return answer !== null;
}

/** Returns how many orders got an answer or a row. */
export async function sweepVat(env: OpsEnv, ports: Ports, now: Date, d: VatDeps = {}): Promise<number> {
  if (!(await readFlag(env, VAT_FLAG)).enabled) return 0;
  const db = ports.db;
  let done = 0;
  // Orders from before the switch was set are not looked at.
  const [flag] = await db.select<{ updated_at: string }>('feature_flags', { columns: 'updated_at', filters: [['key', 'eq', VAT_FLAG], ['tenant_id', 'eq', DEFAULT_TENANT_ID]], limit: 1 });
  const since = new Date(Math.max(now.getTime() - MISSED_WINDOW_MS, flag ? Date.parse(flag.updated_at) : now.getTime()));
  const events = await db.select<{ subject_id: string }>('business_events', {
    columns: 'subject_id',
    filters: [['type', 'eq', 'order_created'], ['created_at', 'gte', since.toISOString()], ['created_at', 'lt', new Date(now.getTime() - MISSED_AFTER_MS).toISOString()]],
    order: [{ column: 'created_at', ascending: true }],
    limit: 200,
  });
  const ids = [...new Set(events.map((e) => e.subject_id))];
  const have = ids.length > 0 ? new Set((await db.select<{ order_id: string }>('order_vat_checks', { columns: 'order_id', filters: [['order_id', 'in', ids]], limit: ids.length })).map((r) => r.order_id)) : new Set<string>();
  for (const id of ids.filter((x) => !have.has(x))) if ((await record(env, ports, id)) !== null) done++;

  const due = await db.select<OrderVatRow>('order_vat_checks', {
    filters: [['state', 'eq', 'pending'], ['next_attempt_at', 'lt', new Date(now.getTime() + 1).toISOString()]],
    order: [{ column: 'next_attempt_at', ascending: true }],
    limit: DUE_PER_TICK,
  });
  for (const row of due) if (await askFor(env, ports, row, d)) done++;
  return done;
}

/**
 * Staff wait for this one. The number may have been corrected since: then the row starts again and the old review no longer
 * counts. While the register is silent about the number the row is about, the row stays as it is, review included: date and
 * consultation number of an earlier answer are the proof that belongs to the order.
 */
export async function checkAgain(env: OpsEnv, db: Db, orderId: string, now: Date, d: VatDeps = {}): Promise<'done' | 'no_answer' | 'not_found'> {
  const order = await orderOf(db, orderId);
  if (!order) return 'not_found';
  const known = await knownVat(db, order.customer_id, order.rfq_id);
  const number = known.number.kind === 'eu' ? known.number.number : null;
  const silent = number !== null && (await lookUp(env, db, number, now, d, true)) === null;
  const row = await firstState(db, known, now);
  if (silent) {
    const [old] = await db.select<OrderVatRow>('order_vat_checks', { filters: [['order_id', 'eq', orderId]], limit: 1 });
    if (old?.number === number && (old.checked_at !== null || row.state === 'pending')) return 'no_answer';
  }
  const next = row.state === 'pending' ? { next_attempt_at: new Date(now.getTime() + RETRY_MINUTES[0] * MINUTE).toISOString(), attempts: 1 } : {};
  await db.insert('order_vat_checks', { order_id: orderId, ...row, ...next, reviewed_at: null, reviewed_by: null, created_at: now.toISOString() }, { onConflict: ['order_id'], ignoreDuplicates: false });
  return silent && row.state === 'pending' ? 'no_answer' : 'done';
}

/** Wrong numbers first, then those the register has not answered for (vatFlagged). */
export async function flaggedOrders(db: Db): Promise<Array<{ order_id: string }>> {
  const open = (filters: Filter[]) => db.select<{ order_id: string }>('order_vat_checks', { columns: 'order_id', filters: [...filters, ['reviewed_at', 'is', null]], order: [{ column: 'created_at', ascending: true }], limit: 100 });
  const rows = [...(await open([['state', 'in', [...VAT_FLAGGED]]])), ...(await open([['state', 'eq', 'pending'], ['attempts', 'gte', 1]]))].slice(0, 100);
  if (rows.length === 0) return [];
  const live = new Set((await db.select<{ id: string; status: string | null }>('orders', { columns: 'id,status', filters: [['id', 'in', rows.map((r) => r.order_id)]], limit: rows.length })).filter((o) => o.status !== 'cancelled').map((o) => o.id));
  return rows.filter((r) => live.has(r.order_id));
}
