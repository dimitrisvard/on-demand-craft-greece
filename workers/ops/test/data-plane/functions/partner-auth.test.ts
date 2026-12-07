// /functions/v1/create-partner-auth-user and /functions/v1/update-partner-password (PHASE7_SPEC.md §4.11 rows 5 and
// 33, §4.9.5): staff create a partner account and set its password on the in-process auth core; the partner signs
// in with the new password and its earlier session is refused; an existing account is never reused; a staff member
// cannot reset a staff, admin or customer password through a partner row that carries that account's address.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleAuth } from '../../../src/data-plane/auth/router';
import { createPartnerAuthUser, updatePartnerPassword, passwordProblem } from '../../../src/data-plane/functions/partner-auth';
import { RecordingLogger, RecordingMailer, assertNoSecretsLogged } from '../../helpers/recorders';
import { ANON, customerCaller, harness, partnerCaller, post, seedPartner, seedUser, SITE, staffCaller, userCaller, type Harness } from './helpers-8b';

const PARTNER_ID = 'fa57fa57-0000-4000-8000-0000000000a1';
const PARTNER_EMAIL = 'works@partner.example.test';
const ADMIN_UID = 'ad000000-0000-4000-8000-0000000000b1';
const ADMIN_EMAIL = 'owner@example.test';
const CUSTOMER_UID = 'c0000000-0000-4000-8000-0000000000c1';
const CUSTOMER_EMAIL = 'client@example.test';

const pw = (label: string) => ['pw', label, 'synthetic', '42'].join('-');

let h: Harness;
let logger: RecordingLogger;
let restore: () => void;
const secrets: string[] = [];

beforeEach(async () => {
  h = harness();
  await seedPartner(h.db, { id: PARTNER_ID, email: PARTNER_EMAIL });
  logger = new RecordingLogger();
  restore = logger.start();
  secrets.length = 0;
  secrets.push(h.env.AUTH_JWT_SECRET as string);
});

afterEach(() => {
  restore();
  assertNoSecretsLogged(logger.lines, secrets);
  h.db.close();
});

async function body(res: Response): Promise<unknown> {
  return JSON.parse(await res.text());
}

function create(caller = staffCaller(), payload: unknown = { partnerId: PARTNER_ID, password: pw('first') }) {
  return createPartnerAuthUser(post('create-partner-auth-user', payload), '', h.fc(caller));
}

function update(caller = staffCaller(), payload: unknown = { partnerId: PARTNER_ID, newPassword: pw('second') }) {
  return updatePartnerPassword(post('update-partner-password', payload), '', h.fc(caller));
}

function auth(path: string, init: RequestInit & { search?: string } = {}) {
  const mailer = new RecordingMailer();
  const { search = '', ...rest } = init;
  return handleAuth(new Request(`${SITE}/auth/v1/${path}${search}`, rest), path, {
    env: h.env,
    ctx: h.ctx,
    driver: h.db.driver,
    sessions: h.sessions,
    mailer,
    now: () => h.clock.now,
    uuid: () => crypto.randomUUID(),
  });
}

async function signIn(email: string, password: string): Promise<Response> {
  secrets.push(password);
  return auth('token', { search: '?grant_type=password', method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
}

function hashOf(uid: string): string {
  return String(h.db.rows('SELECT encrypted_password FROM auth_users WHERE id = ?', uid)[0]?.encrypted_password);
}

describe('create-partner-auth-user', () => {
  it('staff create a confirmed partner_seller account without a customer row; the partner signs in with it', async () => {
    const res = await create();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^application\/json/);
    expect(await body(res)).toEqual({ success: true, message: 'Auth user created successfully' });

    const users = h.db.rows('SELECT id, email, email_confirmed_at FROM auth_users WHERE email = ?', PARTNER_EMAIL);
    expect(users).toHaveLength(1);
    expect(users[0].email_confirmed_at).not.toBeNull();
    const uid = String(users[0].id);
    expect(h.db.rows('SELECT role FROM user_roles WHERE user_id = ?', uid)).toEqual([{ role: 'partner_seller' }]);
    expect(h.db.rows('SELECT count(*) AS n FROM customers WHERE user_id = ? OR lower(email) = ?', uid, PARTNER_EMAIL)).toEqual([{ n: 0 }]);

    const signedIn = await signIn(PARTNER_EMAIL, pw('first'));
    expect(signedIn.status).toBe(200);
    const session = (await signedIn.json()) as { access_token: string; user: { id: string } };
    expect(session.user.id).toBe(uid);
  });

  it('a second create for the same partner answers 409 and changes nothing', async () => {
    expect((await create()).status).toBe(200);
    const before = h.db.rows('SELECT id, encrypted_password FROM auth_users WHERE email = ?', PARTNER_EMAIL);
    const again = await create(staffCaller(), { partnerId: PARTNER_ID, password: pw('other') });
    expect(again.status).toBe(409);
    expect(await body(again)).toEqual({ error: 'Auth user already exists for this partner' });
    expect(h.db.rows('SELECT id, encrypted_password FROM auth_users WHERE email = ?', PARTNER_EMAIL)).toEqual(before);
  });

  it('is refused (409) when any account already has the partner row address, whatever its roles', async () => {
    await seedUser(h.db, { id: CUSTOMER_UID, email: CUSTOMER_EMAIL, password: pw('client'), roles: ['customer'] });
    const before = hashOf(CUSTOMER_UID);
    h.db.exec(`UPDATE production_partners SET email = 'Client@Example.test' WHERE id = '${PARTNER_ID}'`);
    const res = await create();
    expect(res.status).toBe(409);
    expect(await body(res)).toEqual({ error: 'Auth user already exists for this partner' });
    expect(hashOf(CUSTOMER_UID)).toBe(before);
    expect(h.db.rows('SELECT role FROM user_roles WHERE user_id = ?', CUSTOMER_UID)).toEqual([{ role: 'customer' }]);
  });

  it('answers the live errors: missing fields 400, unknown partner 404, password policy 422', async () => {
    const missing = await create(staffCaller(), { partnerId: PARTNER_ID });
    expect(missing.status).toBe(400);
    expect(await body(missing)).toEqual({ error: 'Missing partnerId or password' });

    const unknown = await create(staffCaller(), { partnerId: 'fa57fa57-0000-4000-8000-0000000000ff', password: pw('x') });
    expect(unknown.status).toBe(404);
    expect(await body(unknown)).toEqual({ error: 'Partner not found' });
    const notUuid = await create(staffCaller(), { partnerId: 'not-a-uuid', password: pw('x') });
    expect(notUuid.status).toBe(404);

    const short = await create(staffCaller(), { partnerId: PARTNER_ID, password: '12345' });
    expect(short.status).toBe(422);
    expect(await body(short)).toEqual({ error: 'Password should be at least 6 characters.' });
    const long = await create(staffCaller(), { partnerId: PARTNER_ID, password: 'x'.repeat(73) });
    expect(long.status).toBe(422);
    expect(h.db.rows('SELECT count(*) AS n FROM auth_users')).toEqual([{ n: 0 }]);
  });

  it('needs a staff session: 401 without one, 403 for a customer or a partner, 405 for GET', async () => {
    const anon = await create(ANON);
    expect(anon.status).toBe(401);
    expect(await body(anon)).toEqual({ error: 'Authentication required' });
    for (const caller of [customerCaller(), partnerCaller()]) {
      const res = await create(caller);
      expect(res.status).toBe(403);
      expect(await body(res)).toEqual({ error: 'Admin access required' });
    }
    const get = await createPartnerAuthUser(new Request(`${SITE}/functions/v1/create-partner-auth-user`), '', h.fc(staffCaller()));
    expect(get.status).toBe(405);
    expect(h.db.rows('SELECT count(*) AS n FROM auth_users')).toEqual([{ n: 0 }]);
  });

  it('a super_admin tenant role counts as staff', async () => {
    const res = await create(userCaller('5a000000-0000-4000-8000-0000000000d1', 'tenant@example.test', [], { superAdmin: true }));
    expect(res.status).toBe(200);
  });
});

describe('update-partner-password', () => {
  it('sets the password: the partner signs in with the new one, the old one and the earlier session are refused', async () => {
    expect((await create()).status).toBe(200);
    const uid = String(h.db.rows('SELECT id FROM auth_users WHERE email = ?', PARTNER_EMAIL)[0].id);
    const first = await signIn(PARTNER_EMAIL, pw('first'));
    expect(first.status).toBe(200);
    const old = (await first.json()) as { access_token: string; refresh_token: string };
    secrets.push(old.access_token, old.refresh_token);
    const oldUser = await auth('user', { method: 'GET', headers: { authorization: `Bearer ${old.access_token}` } });
    expect(oldUser.status).toBe(200);
    const sessionId = String(h.db.rows('SELECT id FROM auth_sessions WHERE user_id = ?', uid)[0].id);
    expect(await h.sessions.check(sessionId, uid)).toBe('active');

    const res = await update();
    expect(res.status).toBe(200);
    expect(await body(res)).toEqual({ success: true, message: 'Password updated successfully' });

    // The earlier session is revoked in D1 and dropped from this isolate's checker at once.
    expect(await h.sessions.check(sessionId, uid)).toBe('revoked');
    expect(h.db.rows('SELECT count(*) AS n FROM auth_sessions WHERE user_id = ? AND revoked_at IS NULL', uid)).toEqual([{ n: 0 }]);
    const afterUser = await auth('user', { method: 'GET', headers: { authorization: `Bearer ${old.access_token}` } });
    expect(afterUser.status).not.toBe(200);
    const refresh = await auth('token', { search: '?grant_type=refresh_token', method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: old.refresh_token }) });
    expect(refresh.status).toBe(400);

    expect((await signIn(PARTNER_EMAIL, pw('first'))).status).toBe(400);
    const fresh = await signIn(PARTNER_EMAIL, pw('second'));
    expect(fresh.status).toBe(200);
  });

  it('a sales_rep cannot reset an admin password through a partner row that carries the admin address (404, unchanged)', async () => {
    await seedUser(h.db, { id: ADMIN_UID, email: ADMIN_EMAIL, password: pw('admin'), roles: ['admin'] });
    const before = hashOf(ADMIN_UID);
    h.db.exec(`UPDATE production_partners SET email = '${ADMIN_EMAIL}' WHERE id = '${PARTNER_ID}'`);
    const res = await update(staffCaller(), { partnerId: PARTNER_ID, newPassword: pw('taken-over') });
    expect(res.status).toBe(404);
    expect(await body(res)).toEqual({ error: 'Auth user not found for this partner' });
    expect(hashOf(ADMIN_UID)).toBe(before);
    expect((await signIn(ADMIN_EMAIL, pw('admin'))).status).toBe(200);
    expect((await signIn(ADMIN_EMAIL, pw('taken-over'))).status).toBe(400);
  });

  it('a customer account, a mixed partner and staff account and a partner with a tenant role are not reset either', async () => {
    await seedUser(h.db, { id: CUSTOMER_UID, email: CUSTOMER_EMAIL, password: pw('client'), roles: ['customer'] });
    const mixed = 'a1a1a1a1-0000-4000-8000-0000000000e1';
    await seedUser(h.db, { id: mixed, email: 'mixed@example.test', password: pw('mixed'), roles: ['partner_seller', 'sales_rep'] });
    const tenant = 'a2a2a2a2-0000-4000-8000-0000000000e2';
    await seedUser(h.db, { id: tenant, email: 'tenant-partner@example.test', password: pw('tenant'), roles: ['supplier'], tenantRoles: ['tenant_admin'] });
    const noRoles = 'a3a3a3a3-0000-4000-8000-0000000000e3';
    await seedUser(h.db, { id: noRoles, email: 'plain@example.test', password: pw('plain'), roles: [] });
    for (const [uid, email] of [[CUSTOMER_UID, CUSTOMER_EMAIL], [mixed, 'mixed@example.test'], [tenant, 'tenant-partner@example.test'], [noRoles, 'plain@example.test']]) {
      const before = hashOf(uid);
      h.db.exec(`UPDATE production_partners SET email = '${email}' WHERE id = '${PARTNER_ID}'`);
      const res = await update();
      expect(res.status, email).toBe(404);
      expect(await body(res)).toEqual({ error: 'Auth user not found for this partner' });
      expect(hashOf(uid)).toBe(before);
    }
  });

  it('a supplier-only account is a partner account', async () => {
    const supplier = 'b1b1b1b1-0000-4000-8000-0000000000f1';
    await seedUser(h.db, { id: supplier, email: PARTNER_EMAIL, password: pw('supplier'), roles: ['supplier'] });
    const before = hashOf(supplier);
    expect((await update()).status).toBe(200);
    expect(hashOf(supplier)).not.toBe(before);
  });

  it('answers the live errors: no account 404, missing fields 400, unknown partner 404; staff only', async () => {
    const none = await update();
    expect(none.status).toBe(404);
    expect(await body(none)).toEqual({ error: 'Auth user not found for this partner' });
    const missing = await update(staffCaller(), { partnerId: PARTNER_ID });
    expect(missing.status).toBe(400);
    expect(await body(missing)).toEqual({ error: 'Missing partnerId or newPassword' });
    const unknown = await update(staffCaller(), { partnerId: 'fa57fa57-0000-4000-8000-0000000000ff', newPassword: pw('x') });
    expect(unknown.status).toBe(404);
    expect(await body(unknown)).toEqual({ error: 'Partner not found' });
    expect((await update(ANON)).status).toBe(401);
    expect((await update(customerCaller())).status).toBe(403);
    const bad = await updatePartnerPassword(post('update-partner-password', 'not json'), '', h.fc(staffCaller()));
    expect(bad.status).toBe(400);
  });

  it('a database failure answers 503, never 500', async () => {
    const fc = h.fc(staffCaller());
    const failing = { ...fc, driver: { all: async () => { throw new Error('D1_ERROR: overloaded'); }, batch: async () => { throw new Error('D1_ERROR: overloaded'); } } };
    const res = await updatePartnerPassword(post('update-partner-password', { partnerId: PARTNER_ID, newPassword: pw('x') }), '', failing);
    expect(res.status).toBe(503);
    expect(await body(res)).toEqual({ error: 'Temporarily unavailable' });
  });
});

describe('password policy', () => {
  it('6 to 72 bytes of UTF-8', () => {
    expect(passwordProblem('12345')).toBe('Password should be at least 6 characters.');
    expect(passwordProblem('123456')).toBeNull();
    expect(passwordProblem('\u00e9'.repeat(36))).toBeNull();
    expect(passwordProblem('\u00e9'.repeat(37))).toBe('Password cannot be longer than 72 characters');
  });
});
