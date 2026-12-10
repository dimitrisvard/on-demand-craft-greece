// Admin core used in-process by the partner functions (§4.9.5, F7-19).

import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';
import { d1SessionChecker } from '../../../../shared/src/auth/session-token';
import {
  AuthAdminError, createUser, createUserAsCaller, findUserByEmail, isPartnerOnlyUser, setPartnerPasswordAsCaller, setPassword, type AuthCore, type CallerSession,
} from '../../../src/data-plane/auth/admin';
import { bearer, harness, jwtPayload, seedUser, signIn, type Harness } from './harness';

function core(h: Harness): AuthCore {
  return { db: h.driver, now: () => new Date(h.clock.ms), uuid: () => crypto.randomUUID(), sessions: h.opts.sessions };
}

describe('findUserByEmail', () => {
  it('finds a user by trimmed, case-insensitive address; deleted users are not found', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'partner@example.test' });
    expect(await findUserByEmail(core(h), '  PARTNER@example.test ')).toEqual({ id: user.id, email: 'partner@example.test' });
    expect(await findUserByEmail(core(h), 'nobody@example.test')).toBeNull();
    expect(await findUserByEmail(core(h), '')).toBeNull();
    h.driver.exec("UPDATE auth_users SET deleted_at = '2026-01-02T00:00:00+00:00' WHERE id = ?", user.id);
    expect(await findUserByEmail(core(h), 'partner@example.test')).toBeNull();
  });
});

/** Passwords of the caller-guarded writers' tests, built at run time. */
const PARTNER_PASSWORD = ['partner', 'pass', 'guarded'].join('-');
const NEXT_PASSWORD = ['partner', 'next', 'guarded'].join('-');

/** user_roles values, a tenant role or not, and whether the account is partner-only. */
const PARTNER_ONLY_CASES: Array<[string[], boolean, boolean]> = [
  [['partner_seller'], false, true],
  [['supplier'], false, true],
  [['partner_seller', 'supplier'], false, true],
  [['partner_seller'], true, false],
  [[], false, false],
  [['customer'], false, false],
  [['partner_seller', 'customer'], false, false],
  [['partner_seller', 'admin'], false, false],
  [['sales_rep'], false, false],
  [['admin'], false, false],
];

/** A user per PARTNER_ONLY_CASES row (tenant roles in tenant 'acme'). */
async function seedRoleCases(h: Harness): Promise<Array<{ id: string; email: string; password: string; label: string; expected: boolean }>> {
  h.driver.exec("INSERT INTO tenants (id, slug, name) VALUES ('00000000-0000-0000-0000-0000000000aa', 'acme', 'Acme')");
  const users = [];
  for (const [roles, tenantRole, expected] of PARTNER_ONLY_CASES) {
    const user = await seedUser(h, { email: `u-${crypto.randomUUID().slice(0, 8)}@example.test`, roles });
    if (tenantRole) {
      h.driver.exec("INSERT INTO user_tenant_roles (id, user_id, tenant_id, role) VALUES (?, ?, '00000000-0000-0000-0000-0000000000aa', 'tenant_admin')", crypto.randomUUID(), user.id);
    }
    users.push({ ...user, label: JSON.stringify({ roles, tenantRole }), expected });
  }
  return users;
}

/** A signed-in staff caller: its user and the session of its access token. */
async function staffSession(h: Harness): Promise<CallerSession> {
  const staff = await seedUser(h, { email: 'staff@example.test', roles: ['sales_rep'] });
  const tokens = await signIn(h, staff.email, staff.password);
  return { sub: staff.id, sessionId: jwtPayload(tokens.access_token).session_id as string };
}

function hashOf(h: Harness, id: string): string {
  return String(h.driver.rows<{ encrypted_password: string }>('SELECT encrypted_password FROM auth_users WHERE id = ?', id)[0]?.encrypted_password);
}

describe('isPartnerOnlyUser', () => {
  it('is true only for a non-empty subset of partner_seller and supplier without a tenant role', async () => {
    const h = harness();
    for (const user of await seedRoleCases(h)) expect(await isPartnerOnlyUser(core(h), user.id), user.label).toBe(user.expected);
  });
});

describe('setPartnerPasswordAsCaller', () => {
  it('the batch applies only to a partner-only account: its guard follows the rule of isPartnerOnlyUser', async () => {
    const h = harness();
    const caller = await staffSession(h);
    for (const user of await seedRoleCases(h)) {
      const before = hashOf(h, user.id);
      const outcome = await setPartnerPasswordAsCaller(core(h), caller, user.id, NEXT_PASSWORD);
      expect(outcome, user.label).toBe(user.expected ? 'updated' : 'not_partner_only');
      expect(hashOf(h, user.id) !== before, user.label).toBe(user.expected);
    }
    expect(h.driver.rows('SELECT * FROM _policy_guard')).toHaveLength(0);
    expect(h.driver.rows('SELECT * FROM auth_sessions WHERE user_id = ? AND revoked_at IS NULL', caller.sub)).toHaveLength(1);
  });

  it('writes nothing for a caller session that is not live (the caller session is checked first)', async () => {
    const h = harness();
    const caller = await staffSession(h);
    const partner = await seedUser(h, { email: 'partner@example.test', roles: ['partner_seller'] });
    const staffOnly = await seedUser(h, { email: 'staff-two@example.test', roles: ['sales_rep'] });
    h.driver.exec("UPDATE auth_sessions SET revoked_at = '2026-12-06T10:00:00+00:00' WHERE id = ?", caller.sessionId);
    for (const user of [partner, staffOnly]) {
      const before = hashOf(h, user.id);
      expect(await setPartnerPasswordAsCaller(core(h), caller, user.id, NEXT_PASSWORD)).toBe('session_not_live');
      expect(hashOf(h, user.id)).toBe(before);
    }
  });
});

describe('createUserAsCaller', () => {
  it('creates the account while the caller session is live, and nothing once it is not', async () => {
    const h = harness();
    const caller = await staffSession(h);
    const created = await createUserAsCaller(core(h), caller, { email: 'first.partner@example.test', password: PARTNER_PASSWORD, role: 'partner_seller' });
    expect(created).not.toBeNull();
    expect(h.driver.rows('SELECT role FROM user_roles WHERE user_id = ?', created!.id)).toEqual([{ role: 'partner_seller' }]);
    expect((await signIn(h, 'first.partner@example.test', PARTNER_PASSWORD)).user.id).toBe(created!.id);

    h.driver.exec("UPDATE auth_sessions SET revoked_at = '2026-12-06T10:00:00+00:00' WHERE id = ?", caller.sessionId);
    expect(await createUserAsCaller(core(h), caller, { email: 'second.partner@example.test', password: PARTNER_PASSWORD, role: 'partner_seller' })).toBeNull();
    expect(h.driver.rows("SELECT * FROM auth_users WHERE email = 'second.partner@example.test'")).toHaveLength(0);
    expect(h.driver.rows('SELECT * FROM _policy_guard')).toHaveLength(0);
    // An address in use still refuses with user_already_exists.
    await expect(createUserAsCaller(core(h), caller, { email: 'FIRST.partner@example.test', password: PARTNER_PASSWORD, role: 'partner_seller' }))
      .rejects.toMatchObject({ code: 'user_already_exists' });
  });
});

describe('createUser', () => {
  it('creates a confirmed partner_seller user without a customer row, who can sign in', async () => {
    const h = harness();
    h.driver.exec("INSERT INTO customers (id, email, status) VALUES (?, 'new.partner@example.test', 'lead')", crypto.randomUUID());
    const { id } = await createUser(core(h), { email: ' New.Partner@example.test', password: 'partner-pass', role: 'partner_seller' });
    const row = h.driver.rows<Record<string, unknown>>('SELECT email, email_confirmed_at, confirmed_at, encrypted_password FROM auth_users WHERE id = ?', id)[0]!;
    expect(row).toMatchObject({ email: 'new.partner@example.test', email_confirmed_at: '2026-12-06T10:00:00+00:00', confirmed_at: '2026-12-06T10:00:00+00:00' });
    expect(String(row.encrypted_password).startsWith('$2b$10$')).toBe(true);
    expect(h.driver.rows('SELECT role FROM user_roles WHERE user_id = ?', id)).toEqual([{ role: 'partner_seller' }]);
    expect(h.driver.rows('SELECT * FROM customers WHERE user_id = ?', id)).toHaveLength(0);
    expect(await isPartnerOnlyUser(core(h), id)).toBe(true);
    expect((await signIn(h, 'new.partner@example.test', 'partner-pass')).user.id).toBe(id);
  });

  it('never reuses an account: any user with the address (any case, deleted too) refuses', async () => {
    const h = harness();
    const existing = await seedUser(h, { email: 'taken@example.test', password: 'their-pass' });
    const before = h.driver.rows('SELECT * FROM auth_users');
    await expect(createUser(core(h), { email: 'TAKEN@example.test', password: 'partner-pass', role: 'partner_seller' }))
      .rejects.toMatchObject({ name: 'AuthAdminError', code: 'user_already_exists' });
    h.driver.exec("UPDATE auth_users SET deleted_at = '2026-01-02T00:00:00+00:00' WHERE id = ?", existing.id);
    await expect(createUser(core(h), { email: 'taken@example.test', password: 'partner-pass', role: 'partner_seller' }))
      .rejects.toBeInstanceOf(AuthAdminError);
    expect(h.driver.rows('SELECT * FROM auth_users').length).toBe(before.length);
    expect(h.driver.rows('SELECT * FROM user_roles')).toHaveLength(0);
  });

  it('applies the password policy and the e-mail format', async () => {
    const h = harness();
    await expect(createUser(core(h), { email: 'p@example.test', password: '12345', role: 'partner_seller' })).rejects.toMatchObject({ code: 'weak_password', status: 422 });
    await expect(createUser(core(h), { email: 'p@example.test', password: 'x'.repeat(73), role: 'partner_seller' })).rejects.toMatchObject({ code: 'validation_failed' });
    await expect(createUser(core(h), { email: 'not-an-address', password: 'partner-pass', role: 'partner_seller' })).rejects.toMatchObject({ code: 'validation_failed' });
    expect(h.driver.rows('SELECT * FROM auth_users')).toHaveLength(0);
  });
});

describe('setPassword', () => {
  it('sets a cost-10 hash and revokes every session, refresh token and unused one-time token in one batch', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'partner@example.test', password: 'old-pass-1', roles: ['partner_seller'] });
    const a = await signIn(h, user.email, user.password);
    const b = await signIn(h, user.email, user.password);
    // Both sessions are cached as active by this isolate's checker before the change.
    expect((await h.call('GET', 'user', { headers: bearer(a.access_token) })).status).toBe(200);
    expect((await h.call('GET', 'user', { headers: bearer(b.access_token) })).status).toBe(200);
    h.driver.exec(
      "INSERT INTO auth_one_time_tokens (id, user_id, token_type, token_sha256, created_at, expires_at) VALUES (?, ?, 'recovery', ?, ?, ?)",
      crypto.randomUUID(), user.id, 'e'.repeat(64), '2026-12-06T09:59:00+00:00', '2026-12-06T10:59:00+00:00',
    );
    const batches: number[] = [];
    const driver = h.driver;
    const recording: AuthCore = { ...core(h), db: { all: (s) => driver.all(s), batch: (s) => { batches.push(s.length); return driver.batch(s); } } };

    await setPassword(recording, user.id, 'new-pass-2');
    expect(batches).toEqual([4]);
    const hash = h.driver.rows<{ encrypted_password: string }>('SELECT encrypted_password FROM auth_users WHERE id = ?', user.id)[0]!.encrypted_password;
    expect(hash.startsWith('$2b$10$')).toBe(true);
    expect(await bcrypt.compare('new-pass-2', hash)).toBe(true);
    expect(h.driver.rows('SELECT * FROM auth_sessions WHERE revoked_at IS NULL')).toHaveLength(0);
    expect(h.driver.rows('SELECT * FROM auth_refresh_tokens WHERE revoked_at IS NULL')).toHaveLength(0);
    expect(h.driver.rows('SELECT * FROM auth_one_time_tokens WHERE used_at IS NULL')).toHaveLength(0);
    // The cached sessions are refused at once in this isolate.
    expect((await h.call('GET', 'user', { headers: bearer(a.access_token) })).status).toBe(403);
    expect((await h.call('GET', 'user', { headers: bearer(b.access_token) })).status).toBe(403);
    expect((await h.call('POST', 'token?grant_type=refresh_token', { body: { refresh_token: a.refresh_token } })).status).toBe(400);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'old-pass-1' } })).status).toBe(400);
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'new-pass-2' } })).status).toBe(200);
  });

  it('refuses a weak password and an unknown user', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'partner@example.test' });
    await expect(setPassword(core(h), user.id, '123')).rejects.toMatchObject({ code: 'weak_password' });
    await expect(setPassword(core(h), crypto.randomUUID(), 'long-enough')).rejects.toMatchObject({ code: 'user_not_found', status: 404 });
  });

  it('works with a separate checker instance too (it is the caller that supplies one per isolate)', async () => {
    const h = harness();
    const user = await seedUser(h, { email: 'partner@example.test', password: 'old-pass-1' });
    const own = { ...core(h), sessions: d1SessionChecker(h.driver) };
    await setPassword(own, user.id, 'new-pass-2');
    expect((await h.call('POST', 'token?grant_type=password', { body: { email: user.email, password: 'new-pass-2' } })).status).toBe(200);
  });
});
