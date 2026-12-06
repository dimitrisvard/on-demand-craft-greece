// Admin core used in-process by the partner functions (§4.9.5, F7-19).

import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';
import { d1SessionChecker } from '../../../../shared/src/auth/session-token';
import { AuthAdminError, createUser, findUserByEmail, isPartnerOnlyUser, setPassword, type AuthCore } from '../../../src/data-plane/auth/admin';
import { bearer, harness, seedUser, signIn, type Harness } from './harness';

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

describe('isPartnerOnlyUser', () => {
  it('is true only for a non-empty subset of partner_seller and supplier without a tenant role', async () => {
    const h = harness();
    h.driver.exec("INSERT INTO tenants (id, slug, name) VALUES ('00000000-0000-0000-0000-0000000000aa', 'acme', 'Acme')");
    const cases: Array<[string[], boolean, boolean]> = [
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
    for (const [roles, tenantRole, expected] of cases) {
      const user = await seedUser(h, { email: `u-${crypto.randomUUID().slice(0, 8)}@example.test`, roles });
      if (tenantRole) {
        h.driver.exec("INSERT INTO user_tenant_roles (id, user_id, tenant_id, role) VALUES (?, ?, '00000000-0000-0000-0000-0000000000aa', 'tenant_admin')", crypto.randomUUID(), user.id);
      }
      expect(await isPartnerOnlyUser(core(h), user.id), JSON.stringify({ roles, tenantRole })).toBe(expected);
    }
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
