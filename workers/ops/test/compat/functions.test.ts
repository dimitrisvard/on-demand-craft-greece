// Conformance with the real client, functions group (PHASE7_SPEC.md §5.4, §4.11): functions-js 2.101.1 of
// supabase-js against the ops function router in-process. send-campaign answers 202 {queued, run_id}; an
// xometry-review error carries {detail} that the page reads from error.context; an unknown name is a
// FunctionsHttpError 404; create-partner-auth-user and update-partner-password as partnerAuthUtils.ts calls them
// (the relative fetch through the site route runs in the T2 data profile, test/t2-data); update-partner-password for
// a partner row whose e-mail was changed to an admin's address answers 404 and leaves the admin's password alone.

import { FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../src/data-plane/auth/passwords';
import { seedRows } from './chain';
import { BASE, createWorld, type World } from './world';

const PASSWORD = ['compat', 'partner', 'pass', '7'].join('-');

let world: World;

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world = await createWorld();
});

afterEach(() => {
  world.close();
  vi.restoreAllMocks();
});

/** The JSON body of a FunctionsHttpError (what the pages read: `await error.context.json()`). */
async function errorBody(error: unknown): Promise<{ status: number; body: unknown }> {
  expect(error).toBeInstanceOf(FunctionsHttpError);
  const res = (error as FunctionsHttpError).context as Response;
  return { status: res.status, body: await res.json() };
}

/** partnerAuthUtils.ts: fetch(`/functions/v1/<name>`) with the staff session token (same origin). */
async function partnerCall(sb: SupabaseClient, name: string, body: Record<string, unknown>): Promise<{ status: number; body: unknown }> {
  const { data } = await sb.auth.getSession();
  const headers: Record<string, string> = { 'content-type': 'application/json', apikey: sb['supabaseKey' as keyof SupabaseClient] as unknown as string };
  if (data.session) headers.authorization = `Bearer ${data.session.access_token}`;
  const res = await world.fetch(`${BASE}/functions/v1/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

describe('functions.invoke answers and errors', () => {
  it('send-campaign: 202 {queued, run_id}, one batch on the outbound-mail queue', async () => {
    const campaignId = crypto.randomUUID();
    await seedRows(world, {
      marketing_campaigns: [{ id: campaignId, name: 'Compat campaign', subject_a: 'Hello', body: '<p>Hi</p>', status: 'draft', target_tags: [] }],
      marketing_subscribers: [{ email: 'compat-subscriber-1@example.test', status: 'active', tags: [] }, { email: 'compat-subscriber-2@example.test', status: 'active', tags: [] }],
      marketing_sender_accounts: [{ email: 'compat-sender@example.test', display_name: 'Compat', provider: 'resend', daily_limit: 50, is_active: true }],
    });
    const { data, error, response } = await (await world.client('staff')).functions.invoke('send-campaign', { body: { campaign_id: campaignId } });
    expect(error).toBeNull();
    expect(response?.status).toBe(202);
    expect(data).toEqual({ queued: 2, run_id: expect.any(String) });
    expect(world.outboundQueue.sent).toHaveLength(2);
  });

  it('send-campaign as a customer: refused, nothing queued', async () => {
    const { error } = await (await world.client('customer')).functions.invoke('send-campaign', { body: { campaign_id: crypto.randomUUID() } });
    expect((await errorBody(error)).status).toBe(403);
    expect(world.outboundQueue.sent).toEqual([]);
  });

  it('xometry-review: the error detail is read from error.context (unknown action 404, conflict 409, customer 403)', async () => {
    const staff = await world.client('staff');
    expect(await errorBody((await staff.functions.invoke('xometry-review', { body: { action: 'compat-unknown' } })).error)).toEqual({ status: 404, body: { detail: 'unknown action' } });
    expect(await errorBody((await staff.functions.invoke('xometry-review', { body: { action: 'skip', code: 'XCOMPAT1' } })).error)).toEqual({ status: 409, body: { detail: 'row not found or already terminal' } });
    expect(await errorBody((await (await world.client('customer')).functions.invoke('xometry-review', { body: { action: 'pending' } })).error)).toEqual({ status: 403, body: { detail: 'Admin role required' } });
  });

  it('an unknown function name: FunctionsHttpError 404 NOT_FOUND', async () => {
    const { data, error } = await (await world.client('staff')).functions.invoke('compat-not-a-function', { body: {} });
    expect(data).toBeNull();
    expect(await errorBody(error)).toEqual({ status: 404, body: { code: 'NOT_FOUND', message: 'Requested function was not found' } });
  });
});

describe('partner accounts (partnerAuthUtils.ts)', () => {
  it('create-partner-auth-user: staff creates a confirmed partner account that signs in; a second call 409; customer 403, anon 401', async () => {
    const partnerId = crypto.randomUUID();
    await seedRows(world, { production_partners: [{ id: partnerId, email: 'compat-new-partner@example.test', company_name: 'New Partner GmbH', contact_name: 'Nina', active: true }] });
    const staff = await world.client('staff');
    expect(await partnerCall(staff, 'create-partner-auth-user', { partnerId, password: PASSWORD })).toEqual({ status: 200, body: { success: true, message: 'Auth user created successfully' } });
    const signIn = await (await world.client('anon')).auth.signInWithPassword({ email: 'compat-new-partner@example.test', password: PASSWORD });
    expect(signIn.error).toBeNull();
    const uid = signIn.data.user!.id;
    expect((await world.rows('user_roles')).filter((r) => r.user_id === uid).map((r) => r.role)).toEqual(['partner_seller']);
    expect((await world.rows('customers')).filter((r) => r.user_id === uid)).toEqual([]);

    expect(await partnerCall(staff, 'create-partner-auth-user', { partnerId, password: PASSWORD })).toEqual({ status: 409, body: { error: 'Auth user already exists for this partner' } });
    expect((await partnerCall(await world.client('customer'), 'create-partner-auth-user', { partnerId, password: PASSWORD })).status).toBe(403);
    expect((await partnerCall(await world.client('anon'), 'create-partner-auth-user', { partnerId, password: PASSWORD })).status).toBe(401);
  });

  it('update-partner-password: the partner account gets the new password and its sessions end', async () => {
    const partnerId = crypto.randomUUID();
    await seedRows(world, { production_partners: [{ id: partnerId, email: 'compat-reset-partner@example.test', company_name: 'Reset Partner GmbH', contact_name: 'Rita', active: true }] });
    const staff = await world.client('staff');
    expect((await partnerCall(staff, 'create-partner-auth-user', { partnerId, password: PASSWORD })).status).toBe(200);
    const partner = await world.client('anon');
    expect((await partner.auth.signInWithPassword({ email: 'compat-reset-partner@example.test', password: PASSWORD })).error).toBeNull();
    const newPassword = `${PASSWORD}-next`;
    expect(await partnerCall(staff, 'update-partner-password', { partnerId, newPassword })).toEqual({ status: 200, body: { success: true, message: 'Password updated successfully' } });
    expect((await (await world.client('anon')).auth.signInWithPassword({ email: 'compat-reset-partner@example.test', password: PASSWORD })).error).not.toBeNull();
    expect((await (await world.client('anon')).auth.signInWithPassword({ email: 'compat-reset-partner@example.test', password: newPassword })).error).toBeNull();
    const old = await partner.from('production_partners').select('id');
    expect(old.status).toBe(401);
  });

  it("update-partner-password by a sales_rep for a partner row carrying an admin's e-mail: 404, the admin's password unchanged", async () => {
    const adminEmail = 'compat-admin-target@example.test';
    const minted = await world.admin({ op: 'mint', email: adminEmail, roles: ['admin'], passwordHash: await hashPassword(PASSWORD) });
    expect(minted.status).toBe(200);
    const { user_id: adminUid } = (await minted.json()) as { user_id: string };
    const before = (await world.rows('auth_users')).find((r) => r.id === adminUid)!;

    const partnerId = crypto.randomUUID();
    await seedRows(world, { production_partners: [{ id: partnerId, email: 'compat-row@example.test', company_name: 'Row Partner GmbH', contact_name: 'Rob', active: true }] });
    const staff = await world.client('staff');
    const changed = await staff.from('production_partners').update({ email: adminEmail }).eq('id', partnerId).select('email');
    expect(changed.error).toBeNull();
    expect(await partnerCall(staff, 'update-partner-password', { partnerId, newPassword: `${PASSWORD}-taken` })).toEqual({ status: 404, body: { error: 'Auth user not found for this partner' } });

    const after = (await world.rows('auth_users')).find((r) => r.id === adminUid)!;
    expect(after.encrypted_password).toBe(before.encrypted_password);
    expect((await (await world.client('anon')).auth.signInWithPassword({ email: adminEmail, password: PASSWORD })).error).toBeNull();
    expect((await (await world.client('anon')).auth.signInWithPassword({ email: adminEmail, password: `${PASSWORD}-taken` })).error).not.toBeNull();
  });
});
