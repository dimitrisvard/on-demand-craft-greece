// Auth context and policy classes (PHASE7_SPEC.md §4.5, F7-11): one batch of four SELECTs per signed-in request;
// customer rows belong to an account by user_id only; partner ids need a partner role; the flags decide the classes.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { classesOf, POLICY_CLASSES } from '../../../src/data/policy/classes';
import { buildAuthContext, contextStatements, emptyContext, PARTNER_ROLES, STAFF_ROLES } from '../../../src/data/policy/context';
import type { AuthContext, DataPrincipal, SqlDriver, SqlStatement } from '../../../src/data/types';
import { openTestDb, type TestDb } from './harness/sqlite';
import { fixedId, IDS, LONG_AGO, newId, put } from './harness/world';

const NOW = '2026-12-06T12:00:00+00:00';
const TENANT_A = fixedId(40, 1);
const TENANT_B = fixedId(40, 2);

function user(uid: string, email: string | null): DataPrincipal {
  return { kind: 'user', uid, email, sessionId: fixedId(41, 1) };
}

/** A driver that records what it is asked. */
function counting(inner: SqlDriver): SqlDriver & { alls: SqlStatement[]; batches: SqlStatement[][] } {
  const alls: SqlStatement[] = [];
  const batches: SqlStatement[][] = [];
  return {
    alls,
    batches,
    all(stmt) {
      alls.push(stmt);
      return inner.all(stmt);
    },
    batch(stmts) {
      batches.push(stmts);
      return inner.batch(stmts);
    },
  };
}

let t: TestDb;
let uidSeq = 0;

beforeEach(() => {
  t = openTestDb();
  put(t, 'tenants', { id: IDS.T_DEF, slug: 'default', name: 'Default tenant' });
  put(t, 'tenants', { id: TENANT_A, slug: 'tenant-a', name: 'Tenant A' });
  put(t, 'tenants', { id: TENANT_B, slug: 'tenant-b', name: 'Tenant B' });
});
afterEach(() => t.close());

/**
 * An account with the given roles and tenant roles; returns its principal, whose e-mail is the token's address (the
 * context never reads the account row's address).
 */
function account(email: string | null, roles: readonly string[], tenantRoles: ReadonlyArray<[string, string]> = []): DataPrincipal {
  uidSeq += 1;
  const uid = fixedId(42, uidSeq);
  put(t, 'auth_users', { id: uid, email: `account-${uidSeq}@example.test` });
  for (const role of roles) put(t, 'user_roles', { id: newId(), user_id: uid, role });
  for (const [tenant, role] of tenantRoles) put(t, 'user_tenant_roles', { id: newId(), user_id: uid, tenant_id: tenant, role });
  return user(uid, email);
}

async function contextOf(p: DataPrincipal): Promise<AuthContext> {
  return buildAuthContext(t.driver, p, NOW);
}

describe('buildAuthContext', () => {
  it('needs no SQL for the anonymous and the service principal, and gives them empty sets', async () => {
    const driver = counting(t.driver);
    for (const p of [{ kind: 'anon' }, { kind: 'service' }] as const) {
      const ctx = await buildAuthContext(driver, p, NOW);
      expect(ctx).toEqual(emptyContext(p, NOW));
      expect(ctx).toMatchObject({ uid: null, email: null, roles: [], staff: false, admin: false, superAdmin: false, partner: false,
        customerIds: [], partnerIds: [], tenantIds: [], tenantAdminIds: [], now: NOW });
    }
    expect(driver.alls).toEqual([]);
    expect(driver.batches).toEqual([]);
  });

  it('reads a signed-in user\'s context in one batch of four SELECTs with bound values only', async () => {
    const p = account('o\'brien@example.test', ['customer']);
    const driver = counting(t.driver);
    await buildAuthContext(driver, p, NOW);
    expect(driver.alls).toEqual([]);
    expect(driver.batches).toHaveLength(1);
    expect(driver.batches[0]).toHaveLength(4);
    for (const stmt of driver.batches[0]) {
      expect(stmt.sql).not.toContain('example.test');
      expect(stmt.sql.split('?').length - 1).toBe(stmt.params.length);
    }
    expect(contextStatements('u', null)).toHaveLength(4);
  });

  it('a customer owns exactly the customer rows linked to its account id, oldest first', async () => {
    const p = account('customer-a@example.test', ['customer']);
    const uid = p.kind === 'user' ? p.uid : '';
    const other = account('customer-b@example.test', ['customer']);
    const second = fixedId(43, 2);
    const first = fixedId(43, 1);
    put(t, 'customers', { id: second, user_id: uid, email: 'second@example.test', company_name: 'B', created_at: '2026-11-02T00:00:00+00:00' });
    put(t, 'customers', { id: first, user_id: uid, email: 'first@example.test', company_name: 'A', created_at: '2026-11-01T00:00:00+00:00' });
    // Rows that carry the account's address but no account, or another account, are not the caller's.
    put(t, 'customers', { id: newId(), user_id: null, email: 'Customer-A@example.test', company_name: 'Unlinked', created_at: LONG_AGO });
    put(t, 'customers', { id: newId(), user_id: other.kind === 'user' ? other.uid : null, email: 'customer-a@example.test ', company_name: 'Other', created_at: LONG_AGO });

    const ctx = await contextOf(p);
    expect(ctx.customerIds).toEqual([first, second]);
    expect(ctx).toMatchObject({ uid, email: 'customer-a@example.test', roles: ['customer'], staff: false, admin: false, partner: false, partnerIds: [] });
  });

  it('an account without any role row is a plain signed-in user', async () => {
    const ctx = await contextOf(account('no-role@example.test', []));
    expect(ctx).toMatchObject({ roles: [], staff: false, admin: false, superAdmin: false, partner: false, customerIds: [], tenantIds: [] });
    expect(classesOf(ctx)).toEqual(['anon', 'customer']);
  });

  it('each staff role makes a user staff; only the admin role makes a user admin', async () => {
    expect([...STAFF_ROLES].sort()).toEqual(['accountant', 'admin', 'production_manager', 'sales_rep']);
    for (const role of STAFF_ROLES) {
      const ctx = await contextOf(account(`${role}@example.test`, [role]));
      expect(ctx, role).toMatchObject({ roles: [role], staff: true, admin: role === 'admin', superAdmin: false, partner: false });
    }
    for (const role of ['customer', 'supplier', 'partner_seller']) {
      expect((await contextOf(account(`${role}-x@example.test`, [role]))).staff, role).toBe(false);
    }
  });

  it('the super admin tenant role makes a user staff, admin and super admin', async () => {
    const ctx = await contextOf(account('super@example.test', ['customer'], [[TENANT_A, 'super_admin']]));
    expect(ctx).toMatchObject({ staff: true, admin: true, superAdmin: true, tenantIds: [TENANT_A], tenantAdminIds: [] });
    expect(classesOf(ctx)).toEqual(['anon', 'customer', 'staff', 'admin', 'super_admin']);
  });

  it('a tenant administrator administers exactly the tenants of its tenant_admin roles and is not staff', async () => {
    const ctx = await contextOf(account('tadm@example.test', ['customer'], [[TENANT_A, 'tenant_admin'], [TENANT_B, 'viewer']]));
    expect(ctx).toMatchObject({ staff: false, admin: false, superAdmin: false, tenantIds: [TENANT_A, TENANT_B], tenantAdminIds: [TENANT_A] });
    expect(classesOf(ctx)).toEqual(['anon', 'customer', 'tenant_admin']);
  });

  it('partner ids come from the partner rows with the account\'s address, ignoring case, and only for a partner role', async () => {
    expect([...PARTNER_ROLES].sort()).toEqual(['partner_seller', 'supplier']);
    const own = fixedId(44, 1);
    const own2 = fixedId(44, 2);
    put(t, 'production_partners', { id: own, company_name: 'Own', contact_name: 'O', email: 'Works@Example.test', created_at: '2026-11-01T00:00:00+00:00' });
    put(t, 'production_partners', { id: own2, company_name: 'Own 2', contact_name: 'O', email: 'works@example.test', created_at: '2026-11-02T00:00:00+00:00' });
    put(t, 'production_partners', { id: newId(), company_name: 'Other', contact_name: 'X', email: 'other-works@example.test' });

    for (const role of PARTNER_ROLES) {
      t.run('DELETE FROM user_roles');
      const ctx = await contextOf(account('WORKS@example.test', [role]));
      expect(ctx, role).toMatchObject({ partner: true, staff: false, partnerIds: [own, own2] });
      expect(classesOf(ctx), role).toEqual(['anon', 'customer', 'partner']);
    }
    // The same address without a partner role, or a partner role without an address, gives no partner rows.
    expect((await contextOf(account('works@example.test', ['customer']))).partnerIds).toEqual([]);
    expect((await contextOf(account('works@example.test', ['sales_rep']))).partnerIds).toEqual([]);
    expect((await contextOf(account(null, ['partner_seller']))).partnerIds).toEqual([]);
    expect((await contextOf(account('', ['partner_seller']))).partnerIds).toEqual([]);
  });

  it('the SQL of the partner lookup also requires the partner role, whatever the caller passes', async () => {
    put(t, 'production_partners', { id: fixedId(45, 1), company_name: 'P', contact_name: 'P', email: 'p@example.test' });
    const p = account('p@example.test', ['customer']);
    const uid = p.kind === 'user' ? p.uid : '';
    const [, , , partners] = await t.driver.batch(contextStatements(uid, 'p@example.test'));
    expect(partners.rows).toEqual([]);
  });

  it('the account id is compared in lower case', async () => {
    const p = account('case@example.test', ['sales_rep']);
    const uid = p.kind === 'user' ? p.uid : '';
    put(t, 'customers', { id: fixedId(46, 1), user_id: uid, email: 'case@example.test', company_name: 'C' });
    const ctx = await contextOf(user(uid.toUpperCase(), 'case@example.test'));
    expect(ctx).toMatchObject({ uid, staff: true, customerIds: [fixedId(46, 1)] });
  });
});

describe('classesOf', () => {
  const base = emptyContext({ kind: 'user', uid: IDS.U_X, email: 'x@example.test', sessionId: fixedId(41, 2) }, NOW);

  it('every principal holds anon; every signed-in user also holds customer', () => {
    expect(classesOf(emptyContext({ kind: 'anon' }, NOW))).toEqual(['anon']);
    expect(classesOf(base)).toEqual(['anon', 'customer']);
  });

  it('the flags add partner, staff, admin, super_admin and tenant_admin', () => {
    expect(classesOf({ ...base, partner: true })).toEqual(['anon', 'customer', 'partner']);
    expect(classesOf({ ...base, staff: true })).toEqual(['anon', 'customer', 'staff']);
    expect(classesOf({ ...base, staff: true, admin: true })).toEqual(['anon', 'customer', 'staff', 'admin']);
    expect(classesOf({ ...base, staff: true, admin: true, superAdmin: true })).toEqual(['anon', 'customer', 'staff', 'admin', 'super_admin']);
    expect(classesOf({ ...base, tenantAdminIds: [TENANT_A] })).toEqual(['anon', 'customer', 'tenant_admin']);
    expect(classesOf({ ...base, tenantIds: [TENANT_A] })).toEqual(['anon', 'customer']);
  });

  it('flags on an anonymous context grant nothing', () => {
    const forged: AuthContext = { ...emptyContext({ kind: 'anon' }, NOW), staff: true, admin: true, superAdmin: true, partner: true, tenantAdminIds: [TENANT_A] };
    expect(classesOf(forged)).toEqual(['anon']);
  });

  it('the service principal holds every class', () => {
    expect(classesOf(emptyContext({ kind: 'service' }, NOW))).toEqual(POLICY_CLASSES);
    expect([...POLICY_CLASSES]).toEqual(['anon', 'customer', 'partner', 'staff', 'admin', 'super_admin', 'tenant_admin']);
  });
});
