// Shared fixtures of the partner, e-mail, Telegram, Xometry and CAD function tests: the T1 D1 (node:sqlite with the
// ops migrations), a DataPlaneEnv, auth contexts per class and an FnContext builder. Every value is synthetic;
// secret-shaped values are built at run time.

import bcrypt from 'bcryptjs';
import type { DataEngine } from '../../../../shared/src/data/engine';
import type { AuthContext, DataPrincipal, SessionChecker } from '../../../../shared/src/data/types';
import { d1SessionChecker } from '../../../../shared/src/auth/session-token';
import { createSqliteDriver, type SqliteD1 } from '../../../../shared/test/helpers/sqlite-driver';
import type { DataPlaneEnv } from '../../../src/data-plane/env';
import type { FnContext } from '../../../src/data-plane/functions/registry';
import { opsEnv, testContext, type TestContext } from '../../helpers/ops';

export const SITE = 'https://www.micronshub.eu';
export const NOW = new Date('2026-12-07T10:30:00.000Z');

/** A run-time value of the given length (never a literal in the repository). */
export function runtimeSecret(label: string, length = 40): string {
  let out = '';
  while (out.length < length) out += `${label}-${Math.random().toString(36).slice(2)}`;
  return out.slice(0, length);
}

export function fnEnv(overrides: Partial<DataPlaneEnv> = {}): DataPlaneEnv {
  return {
    ...opsEnv({ SITE_ORIGIN: SITE, TELEGRAM_CHAT_ID: '424242' }),
    AUTH_JWT_SECRET: runtimeSecret('jwt', 48),
    AUTH_MAIL_FROM: 'Microns Hub <info@micronshub.eu>',
    ...overrides,
  } as DataPlaneEnv;
}

/** Sequential v4-shaped ids, so tests can predict them. */
export function uuidSource(prefix = 'a'): () => string {
  let n = 0;
  return () => {
    n += 1;
    const tail = n.toString(16).padStart(12, '0');
    return `${prefix.repeat(8)}-0000-4000-8000-${tail}`;
  };
}

export function emptyAuth(principal: DataPrincipal): AuthContext {
  return {
    principal,
    uid: principal.kind === 'user' ? principal.uid : null,
    email: principal.kind === 'user' ? principal.email : null,
    roles: [],
    staff: false,
    admin: false,
    superAdmin: false,
    partner: false,
    customerIds: [],
    partnerIds: [],
    tenantIds: [],
    tenantAdminIds: [],
    now: '2026-12-07T10:30:00+00:00',
  };
}

export interface Caller {
  principal: DataPrincipal;
  auth: AuthContext | null;
}

/** A signed-in caller with the given user_roles values (flags derived as §4.5 does). */
export function userCaller(uid: string, email: string, roles: string[], o: { superAdmin?: boolean } = {}): Caller {
  const principal: DataPrincipal = { kind: 'user', uid, email, sessionId: `${uid.slice(0, 8)}-1111-4111-8111-111111111111` };
  const staffRoles = ['admin', 'sales_rep', 'production_manager', 'accountant'];
  return {
    principal,
    auth: {
      ...emptyAuth(principal),
      roles,
      staff: roles.some((r) => staffRoles.includes(r)) || o.superAdmin === true,
      admin: roles.includes('admin') || roles.includes('super_admin'),
      superAdmin: o.superAdmin === true,
      partner: roles.includes('partner_seller') || roles.includes('supplier'),
      tenantIds: o.superAdmin ? ['00000000-0000-0000-0000-000000000001'] : [],
    },
  };
}

export const ANON: Caller = { principal: { kind: 'anon' }, auth: null };

export const STAFF_UID = '5a1e5a1e-0000-4000-8000-000000000001';
export const CUSTOMER_UID = 'c0570e00-0000-4000-8000-000000000002';
export const PARTNER_UID = 'ba57e700-0000-4000-8000-000000000003';

export const staffCaller = (): Caller => userCaller(STAFF_UID, 'sales@example.test', ['sales_rep']);
export const customerCaller = (): Caller => userCaller(CUSTOMER_UID, 'buyer@example.test', ['customer']);
export const partnerCaller = (): Caller => userCaller(PARTNER_UID, 'shop@example.test', ['partner_seller']);

/** An engine the tested handlers must not use (they read and write through the driver). */
export const UNUSED_ENGINE = new Proxy({} as DataEngine, {
  get(_t, key) {
    throw new Error(`engine.${String(key)} is not used by these handlers`);
  },
});

export interface Harness {
  db: SqliteD1;
  env: DataPlaneEnv;
  ctx: TestContext;
  sessions: SessionChecker;
  clock: { now: Date };
  uuid: () => string;
  fc(caller: Caller, o?: { env?: DataPlaneEnv }): FnContext;
}

export function harness(o: { env?: Partial<DataPlaneEnv>; db?: SqliteD1 } = {}): Harness {
  const db = o.db ?? createSqliteDriver();
  const env = fnEnv(o.env);
  const ctx = testContext();
  const clock = { now: NOW };
  const sessions = d1SessionChecker(db.driver, { nowMs: () => clock.now.getTime() });
  const uuid = uuidSource();
  return {
    db,
    env,
    ctx,
    sessions,
    clock,
    uuid,
    fc(caller, x = {}) {
      return {
        env: x.env ?? env,
        ctx,
        principal: caller.principal,
        auth: caller.auth,
        engine: UNUSED_ENGINE,
        driver: db.driver,
        sessions,
        now: () => clock.now,
        uuid,
      };
    },
  };
}

/** A POST to /functions/v1/<name> with a JSON body and the caller's bearer (any value: the router resolved it). */
export function post(name: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${SITE}/functions/v1/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer test-session', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** An auth_users row (bcrypt cost 4 unless given, to keep tests fast) and its user_roles / user_tenant_roles rows. */
export async function seedUser(db: SqliteD1, o: { id: string; email: string; password: string; roles?: string[]; tenantRoles?: string[]; cost?: number }): Promise<void> {
  const hash = await bcrypt.hash(o.password, o.cost ?? 4);
  await db.driver.batch([
    {
      sql: 'INSERT INTO auth_users (id, email, encrypted_password, email_confirmed_at, confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      params: [o.id, o.email.toLowerCase(), hash, '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'],
    },
    ...(o.roles ?? []).map((role, i) => ({
      sql: 'INSERT INTO user_roles (id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      params: [`${o.id.slice(0, 8)}-7777-4777-8777-${String(i).padStart(12, '0')}`, o.id, role, '2026-01-01T00:00:00+00:00'],
    })),
    ...(o.tenantRoles ?? []).map((role, i) => ({
      sql: 'INSERT INTO user_tenant_roles (id, user_id, tenant_id, role, created_at) VALUES (?, ?, ?, ?, ?)',
      params: [`${o.id.slice(0, 8)}-6666-4666-8666-${String(i).padStart(12, '0')}`, o.id, '00000000-0000-0000-0000-000000000001', role, '2026-01-01T00:00:00+00:00'],
    })),
  ]);
}

/** A production_partners row. */
export async function seedPartner(db: SqliteD1, o: { id: string; email: string; company?: string }): Promise<void> {
  await db.driver.all({
    sql: 'INSERT INTO production_partners (id, company_name, contact_name, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    params: [o.id, o.company ?? 'Synthetic Sheet Works', 'Pat Partner', o.email, '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00'],
  });
}
