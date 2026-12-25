// Shared by the tests of src/orders/: the migrated schema, the real queue consumer, the real data plane (accounts,
// policies, the function router) and one order. Synthetic data only.

import { signAccessToken } from '../../../shared/src/auth/session-token';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { handleDataPlane } from '../../src/data-plane/app';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { dbFromEnv } from '../../src/db/factory';
import type { Db } from '../../src/db/postgrest';
import { orderSettings } from '../../src/orders/facts';
import { agentEventsConsumer } from '../../src/queues/agent-events';
import type { AgentEventV1 } from '../../src/queues/messages';
import { agentBindings, agentPorts, FakeClock, FakeQueue, type AgentTestPorts, type FakeKV } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';
import { batch, ctx, message } from '../replies/helpers';

export const ORDER = '50000000-0000-4000-8000-000000000001';
export const RFQ = '30000000-0000-4000-8000-000000000001';
export const CUSTOMER = '20000000-0000-4000-8000-000000000001';
export const PARTNER = '60000000-0000-4000-8000-000000000001';
export const OTHER_PARTNER = '60000000-0000-4000-8000-000000000002';
export const UID = { staff: '5a000000-0000-4000-8000-000000000001', partner: '5a000000-0000-4000-8000-000000000002', other: '5a000000-0000-4000-8000-000000000003', customer: '5a000000-0000-4000-8000-000000000004', stranger: '5a000000-0000-4000-8000-000000000005' } as const;
export type Who = keyof typeof UID;
const SECRET = ['ops', 'orders', 'test', 'signing', 'value'].join('-');
export const BASE = 'https://www.micronshub.eu';
export const DAY = 86_400_000;

export interface World {
  sqlite: SqliteD1;
  env: DataPlaneEnv;
  db: Db;
  ports: AgentTestPorts;
  clock: FakeClock;
  queue: FakeQueue<AgentEventV1>;
}

export async function world(): Promise<World> {
  const sqlite = createSqliteDriver();
  const queue = new FakeQueue<AgentEventV1>();
  const bindings = agentBindings();
  const env = { ...opsEnv({ ...bindings, AGENT_APPROVAL_SECRET: 'approval-test-value', AGENT_EVENTS: queue as never, SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) } as never), DB: sqlite.d1, AUTH_JWT_SECRET: SECRET, SITE_ORIGIN: BASE } as unknown as DataPlaneEnv;
  const db = dbFromEnv(env);
  const clock = new FakeClock(Date.now());
  const ports = agentPorts({ db: db as never, clock, bucket: bindings.PRIVATE_FILES as never });
  for (const [who, id] of Object.entries(UID)) sqlite.exec(`INSERT INTO auth_users (id, email, encrypted_password) VALUES ('${id}', '${who}@example.test', 'x')`);
  sqlite.exec(`INSERT INTO user_roles (user_id, role) VALUES ('${UID.staff}', 'sales_rep'), ('${UID.partner}', 'partner_seller'), ('${UID.other}', 'partner_seller')`);
  sqlite.exec(`INSERT INTO production_partners (id, company_name, contact_name, email) VALUES ('${PARTNER}', 'Partner A', 'P', 'partner@example.test'), ('${OTHER_PARTNER}', 'Partner B', 'O', 'other@example.test')`);
  await db.insert('customers', { id: CUSTOMER, company_name: 'Example GmbH', email: 'account@example.test', first_name: 'Anna', last_name: 'Muster', country: 'DE' });
  await db.insert('rfqs', { id: RFQ, company_name: 'Example GmbH', rfq_number: 'RFQ-1', status: 'approved', contact_email: 'buyer@example.test', contact_first_name: 'Erika', contact_last_name: 'Beispiel', country: 'DE', customer_id: CUSTOMER, parts_details: [{ product_name: 'Bracket', quantity: 5, original_values: { language: 'fr' } }] });
  await db.insert('orders', { id: ORDER, title: 'Brackets', po_number: 'PO-1', rfq_id: RFQ, customer_id: CUSTOMER, partner_id: PARTNER, status: 'new', production_status: 'pending' });
  return { sqlite, env, db, ports, clock, queue };
}

export const VALUE = { confirm: true, review_after_days: 7, reorder_after_months: 6 };
export function flagOn(w: World, value: Record<string, unknown> = {}): void {
  (w.env.FLAGS as unknown as FakeKV).setJson('agent.order_updates', { enabled: true, mode: 'auto', value: { ...VALUE, ...value } });
}
export const flagOff = (w: World): void => (w.env.FLAGS as unknown as FakeKV).setJson('agent.order_updates', { enabled: false, value: VALUE });
export const settings = (value: Record<string, unknown> = {}) => orderSettings({ value: { ...VALUE, ...value } });

export async function deliver(w: World, body: AgentEventV1, attempts = 1) {
  const m = message(body, attempts);
  await agentEventsConsumer(batch('agent-events', [m]), w.env, ctx, { ports: w.ports });
  return m;
}

/** What an offer of ours leaves behind; rfqs.status 'approved' alone proves none. */
export const quoted = (w: World) => w.db.insert('business_events', { type: 'quote_sent', subject_type: 'rfq', subject_id: RFQ, event_key: 'quote-sent-test', payload: {} });

/** Hands every queued message to the consumer, until none is left. */
export async function drain(w: World): Promise<void> {
  while (w.queue.sent.length > 0) for (const m of w.queue.sent.splice(0)) await deliver(w, m.body);
}

export const mails = (w: World) => w.sqlite.rows('SELECT kind, status, error, draft_id, language, provider_ref FROM order_mails ORDER BY rowid');
export const kinds = (w: World) => mails(w).map((m) => `${m.kind}:${m.status}`);

/** A request to the data plane as a signed-in person (or nobody). */
export async function call(w: World, method: string, path: string, body?: BodyInit | Record<string, unknown>, who?: Who, headers: Record<string, string> = {}): Promise<Response> {
  const auth: Record<string, string> = {};
  if (who) {
    const uid = UID[who];
    const sid = uid.replace(/^5a/, '5b');
    if (w.sqlite.rows(`SELECT id FROM auth_sessions WHERE id = '${sid}'`).length === 0) w.sqlite.exec(`INSERT INTO auth_sessions (id, user_id, not_after) VALUES ('${sid}', '${uid}', '${new Date(Date.now() + 400 * DAY).toISOString().replace('Z', '+00:00')}')`);
    const iat = Math.floor(Date.now() / 1000);
    const { token } = await signAccessToken({ sub: uid, email: `${who}@example.test`, sessionId: sid, appMetadata: {}, userMetadata: {}, amr: { method: 'password', timestamp: iat }, iat }, { secret: SECRET, issuer: `${BASE}/auth/v1` });
    auth.authorization = `Bearer ${token}`;
  }
  const json = body !== undefined && !(typeof body === 'string' || body instanceof Uint8Array || body instanceof URLSearchParams);
  const pending: Array<Promise<unknown>> = [];
  const context = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
  const r = await handleDataPlane(new Request(`${BASE}${path}`, { method, headers: { apikey: 'anon', ...(json ? { 'content-type': 'application/json' } : {}), ...auth, ...headers }, body: (json ? JSON.stringify(body) : body) as BodyInit | undefined }), w.env, context);
  await Promise.all(pending);
  return r;
}

const seg = (marker: number, data: number[]): number[] => [0xff, marker, ((data.length + 2) >> 8) & 255, (data.length + 2) & 255, ...data];
const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
/** A JPEG in structure only, with place, comment and a second picture behind the end. */
export const JPEG = Uint8Array.from([
  0xff, 0xd8, ...seg(0xe0, text('JFIF\0')), ...seg(0xe1, text('Exif\0\0GPS-SECRET')), ...seg(0xe2, text('ICC_PROFILE\0')), ...seg(0xe2, text('MPF\0')), ...seg(0xfe, text('COMMENT-SECRET')),
  ...seg(0xdb, [0, 1, 2]), ...seg(0xc2, [8, 0, 1, 0, 1]), ...seg(0xda, [1, 2]), 0x11, 0xff, 0x00, 0x22, 0xff, 0xd0, 0x33, ...seg(0xc4, [7]), ...seg(0xda, [3]), 0x44, 0xff, 0xd9, ...text('TRAILER-SECRET'),
]);
