// Conformance with the real client, the other kinds of the live call shapes (PHASE7_SPEC.md §5.4): the 25 auth, 8
// storage, 4 storage-admin, 5 functions, 3 realtime, 2 rpc and 1 client-property entries of
// fixtures/call-shapes.json, each run once through supabase-js 2.101.1 against the ops data-plane app in-process, as
// the role of its page. Realtime entries subscribe through an in-memory WebSocket bound to the realtime stub and must
// reach SUBSCRIBED; the client-property entry reads the anon key the client was created with.

import { hashPassword } from '../../src/data-plane/auth/passwords';
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PUBLIC_ANON_KEY } from '../../../shared/src/data/constants';
import { realtimeReply } from '../../../shared/src/data/realtime-stub';
import callShapes from './fixtures/call-shapes.json';
import { publicQuote, roleOf, seedRows, type CallShape } from './chain';
import { BASE, createWorld, FILES, memoryStorage, type Role, type World } from './world';

const CALLS = (callShapes as { calls: CallShape[] }).calls;
const OTHER = CALLS.filter((c) => c.kind !== 'postgrest');
const TENANT_SLUG = 'compat-tenant';
const PASSWORD = ['compat', 'pass', 'word', '1'].join('-');

/** A WebSocket stand-in for realtime-js whose server end is the site's realtime stub (realtimeReply). */
export class StubSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly url: string;
  readonly protocol = '';
  readonly extensions = '';
  readyState = StubSocket.CONNECTING;
  binaryType = 'arraybuffer';
  bufferedAmount = 0;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  readonly sent: string[] = [];
  private readonly listeners = new Map<string, Set<(e: unknown) => void>>();

  constructor(url: string | URL) {
    this.url = String(url);
    setTimeout(() => {
      this.readyState = StubSocket.OPEN;
      this.emit('open', {});
    }, 0);
  }

  addEventListener(type: string, fn: (e: unknown) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }

  removeEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  private emit(type: string, e: unknown): void {
    const prop = (this as unknown as Record<string, unknown>)[`on${type}`];
    if (typeof prop === 'function') (prop as (e: unknown) => void).call(this, e);
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }

  send(data: string): void {
    this.sent.push(data);
    const reply = realtimeReply(data);
    if (reply === 'invalid') {
      this.close(1003, 'unsupported data');
      return;
    }
    if (reply !== null) setTimeout(() => this.emit('message', { data: reply }), 0);
  }

  close(code = 1000, reason = ''): void {
    if (this.readyState === StubSocket.CLOSED) return;
    this.readyState = StubSocket.CLOSED;
    setTimeout(() => this.emit('close', { code, reason, wasClean: true }), 0);
  }
}

let world: World;

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world = await createWorld();
  await seedRows(world, { tenants: [{ slug: TENANT_SLUG, name: 'Compat Tenant', is_active: true }] });
});

afterEach(() => {
  world.close();
  vi.restoreAllMocks();
});

/** Waits for a channel to report SUBSCRIBED (or fails with the last status). */
function subscribed(channel: { subscribe(cb: (status: string) => void): unknown }): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no SUBSCRIBED within 3 s')), 3_000);
    channel.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') {
        clearTimeout(timer);
        resolve(status);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        clearTimeout(timer);
        reject(new Error(status));
      }
    });
  });
}

/** Runs one entry and checks its documented outcome. */
async function run(c: CallShape, role: Role): Promise<void> {
  const op = c.operation ?? '';
  if (c.kind === 'client_property') {
    const sb = await world.client(role);
    expect((sb as unknown as { supabaseKey: string }).supabaseKey).toBe(PUBLIC_ANON_KEY);
    return;
  }
  if (c.kind === 'rpc') {
    const sb = await world.client(role);
    if (c.function === 'create_public_rfq') {
      const row = await publicQuote(sb, { isOrder: false });
      expect(row).toMatchObject({ id: expect.any(String), rfq_number: expect.stringMatching(/^RFQ-\d{8}-\d+$/) });
    } else {
      const { data, error } = await sb.rpc(c.function!);
      expect(error).toBeNull();
      expect(data).toMatch(/^PO-\d{8}-\d+$/);
    }
    return;
  }
  if (c.kind === 'realtime') {
    const sb = await world.client(role, { realtime: { transport: StubSocket } });
    if (op === 'removeChannel') {
      const channel = sb.channel('campaign-progress-compat');
      await subscribed(channel);
      expect(await sb.removeChannel(channel)).toBe('ok');
      return;
    }
    const table = c.table ?? 'user_emails';
    const channel = sb.channel(`${table}-compat`).on('postgres_changes' as never, { event: '*', schema: 'public', table, filter: 'id=eq.1' } as never, () => undefined);
    expect(await subscribed(channel)).toBe('SUBSCRIBED');
    await sb.removeChannel(channel);
    return;
  }
  if (c.kind === 'functions') {
    await runFunction(c, role);
    return;
  }
  if (c.kind === 'storage' || c.kind === 'storage_admin') {
    await runStorage(c, role);
    return;
  }
  if (c.kind === 'auth') {
    await runAuth(c, role);
    return;
  }
  throw new Error(`no runner for ${c.kind}`);
}

async function runAuth(c: CallShape, role: Role): Promise<void> {
  const op = c.operation!;
  if (op === 'auth.signInWithPassword') {
    const email = 'compat-signin@example.test';
    await seedRows(world, { auth_users: [{ email, encrypted_password: await hashPassword(PASSWORD), email_confirmed_at: new Date().toISOString() }] });
    const sb = await world.client('anon');
    const { data, error } = await sb.auth.signInWithPassword({ email, password: PASSWORD });
    expect(error).toBeNull();
    expect(data.session?.user.email).toBe(email);
    return;
  }
  if (op === 'auth.signUp') {
    const sb = await world.client(role === 'super_admin' ? 'super_admin' : 'anon');
    const { data, error } = await sb.auth.signUp({ email: `compat-signup-${crypto.randomUUID().slice(0, 8)}@example.test`, password: PASSWORD, options: { data: { first_name: 'Sam', last_name: 'Signup', company_name: 'Signup Ltd' } } });
    expect(error).toBeNull();
    expect(data.session?.access_token).toEqual(expect.any(String));
    return;
  }
  const sb = await world.client(role);
  switch (op) {
    case 'auth.getSession': {
      const { data, error } = await sb.auth.getSession();
      expect(error).toBeNull();
      if (role === 'anon') expect(data.session).toBeNull();
      else expect(data.session?.user.id).toBe(world.accounts[role].uid);
      return;
    }
    case 'auth.getUser': {
      const { data, error } = await sb.auth.getUser();
      expect(error).toBeNull();
      expect(data.user?.id).toBe(world.accounts[role as Exclude<Role, 'anon'>].uid);
      return;
    }
    case 'auth.onAuthStateChange': {
      const events: string[] = [];
      const { data } = sb.auth.onAuthStateChange((event) => void events.push(event));
      await new Promise((r) => setTimeout(r, 20));
      expect(events).toContain('INITIAL_SESSION');
      data.subscription.unsubscribe();
      return;
    }
    case 'auth.signOut': {
      const { error } = await sb.auth.signOut();
      expect(error).toBeNull();
      const res = await world.fetch(`${BASE}/rest/v1/customers?select=id`, { headers: { apikey: PUBLIC_ANON_KEY, authorization: `Bearer ${world.accounts.customer.accessToken}` } });
      expect(res.status).toBe(401);
      return;
    }
    case 'auth.resetPasswordForEmail': {
      const { error } = await sb.auth.resetPasswordForEmail(world.accounts.customer.email, { redirectTo: `${BASE}/reset-password` });
      expect(error).toBeNull();
      await world.settle();
      expect(world.mails.map((m) => m.to[0])).toEqual([world.accounts.customer.email]);
      return;
    }
    case 'auth.updateUser': {
      const { data, error } = await sb.auth.updateUser({ password: `${PASSWORD}-new` });
      expect(error).toBeNull();
      expect(data.user?.id).toBe(world.accounts[role as Exclude<Role, 'anon'>].uid);
      return;
    }
    case 'auth.setSession': {
      const a = world.accounts[role as Exclude<Role, 'anon'>];
      const { data, error } = await sb.auth.setSession({ access_token: a.accessToken, refresh_token: a.refreshToken });
      expect(error).toBeNull();
      expect(data.session?.user.id).toBe(a.uid);
      return;
    }
    default:
      throw new Error(`no auth runner for ${op}`);
  }
}

async function runStorage(c: CallShape, role: Role): Promise<void> {
  const sb = await world.client(role);
  const bucket = c.bucket === 'tenant-<slug>' ? `tenant-${TENANT_SLUG}` : c.bucket!;
  const op = c.operation!;
  world.r2.seed('rfq-files/rfq-compat/part-1/drawing.pdf', '%PDF-1.4 compat', { contentType: 'application/pdf' });
  switch (op) {
    case 'storage.listBuckets': {
      const { data, error } = await sb.storage.listBuckets();
      expect(error).toBeNull();
      expect(data?.map((b) => b.id)).toEqual(expect.arrayContaining(['rfq-files', 'sitemaps']));
      return;
    }
    case 'storage.createBucket': {
      const { data, error } = await sb.storage.createBucket(bucket, { public: true, fileSizeLimit: Number(c.options?.fileSizeLimit ?? 2097152) });
      expect(error).toBeNull();
      expect(data).toEqual({ name: bucket });
      return;
    }
    case 'storage.list': {
      const { data, error } = await sb.storage.from(bucket).list('rfq-compat/part-1', c.options?.limit ? { limit: 100, search: 'drawing' } : undefined);
      expect(error).toBeNull();
      expect(data?.map((o) => o.name)).toEqual(['drawing.pdf']);
      return;
    }
    case 'storage.createSignedUrl': {
      const { data, error } = await sb.storage.from(bucket).createSignedUrl('rfq-compat/part-1/drawing.pdf', c.expires_in ?? 60);
      expect(error).toBeNull();
      const res = await world.fetch(data!.signedUrl);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('%PDF-1.4 compat');
      return;
    }
    case 'storage.download': {
      const { data, error } = await sb.storage.from(bucket).download('rfq-compat/part-1/drawing.pdf');
      expect(error).toBeNull();
      expect(await data!.text()).toBe('%PDF-1.4 compat');
      return;
    }
    case 'storage.upload': {
      const path = `${c.path_prefix ?? 'logo/'}mark.png`;
      const { data, error } = await sb.storage.from(bucket).upload(path, new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), { upsert: true });
      expect(error).toBeNull();
      expect(data?.path).toBe(path);
      expect(world.r2.object(`${bucket}/${path}`)).toBeDefined();
      return;
    }
    case 'storage.getPublicUrl': {
      const path = `${c.path_prefix ?? 'logo/'}mark.png`;
      world.r2.seed(`${bucket}/${path}`, new Uint8Array([137, 80, 78, 71]), { contentType: 'image/png' });
      const { data } = sb.storage.from(bucket).getPublicUrl(path);
      expect(data.publicUrl).toBe(`${BASE}/storage/v1/object/public/${bucket}/${path}`);
      const res = await world.fetch(data.publicUrl);
      expect(res.status).toBe(200);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      return;
    }
    default:
      throw new Error(`no storage runner for ${op}`);
  }
}

async function runFunction(c: CallShape, role: Role): Promise<void> {
  const sb = await world.client(role);
  switch (c.function) {
    case 'send-user-email': {
      const { data, error } = await sb.functions.invoke('send-user-email', { body: { to: 'compat-recipient@example.test', subject: 'Compat', content: '<p>Hello</p>' } });
      expect(error).toBeNull();
      expect(data).toMatchObject({ success: true });
      expect(world.mails.map((m) => m.to[0])).toEqual(['compat-recipient@example.test']);
      return;
    }
    case 'xometry-review': {
      const { data, error } = await sb.functions.invoke('xometry-review', { body: { action: 'pending' } });
      expect(error).toBeNull();
      expect(Array.isArray(data)).toBe(true);
      return;
    }
    case 'send-campaign': {
      const campaignId = crypto.randomUUID();
      await seedRows(world, {
        marketing_campaigns: [{ id: campaignId, name: 'Compat campaign', subject_a: 'Hello', body: '<p>Hi</p>', status: 'draft', target_tags: [] }],
        marketing_subscribers: [{ email: 'compat-subscriber@example.test', status: 'active', tags: [] }],
        marketing_sender_accounts: [{ email: 'compat-sender@example.test', display_name: 'Compat', provider: 'resend', daily_limit: 50, is_active: true }],
      });
      const { data, error } = await sb.functions.invoke('send-campaign', { body: { campaign_id: campaignId } });
      expect(error).toBeNull();
      expect(data).toEqual({ queued: 1, run_id: expect.any(String) });
      expect(world.outboundQueue.sent).toHaveLength(1);
      return;
    }
    case 'generate-manufacturing-pdf': {
      const { data, error } = await sb.functions.invoke('generate-manufacturing-pdf', { body: { file_url: `${FILES}/cad/plate-holes.dxf`, file_name: 'plate-holes.dxf', part_info: { name: 'Plate', material: 'Steel', quantity: 2 } } });
      expect(error).toBeNull();
      expect(data).toMatchObject({ content_type: 'application/pdf', file_name: expect.any(String), analysis: expect.any(Object) });
      expect(atob((data as { pdf_base64: string }).pdf_base64).slice(0, 4)).toBe('%PDF');
      return;
    }
    case 'extract-flat-pattern': {
      const { data, error } = await sb.functions.invoke('extract-flat-pattern', { body: { file_url: `${FILES}/cad/cube-10x20x30.stl`, file_name: 'cube-10x20x30.stl', order_id: null, rfq_id: null } });
      expect(error).toBeNull();
      expect(data).toEqual(expect.objectContaining({ status: expect.any(String) }));
      return;
    }
    default:
      throw new Error(`no function runner for ${c.function}`);
  }
}

describe('the other kinds of the live call shapes (48 entries)', () => {
  it('48 entries: auth 25, storage 8, functions 5, storage_admin 4, realtime 3, rpc 2, client_property 1', () => {
    expect(OTHER).toHaveLength(48);
  });

  for (const c of OTHER) {
    const role = roleOf(c);
    it(`${c.id} ${c.kind} ${c.operation ?? ''} ${c.function ?? c.bucket ?? ''} as ${role} (${c.file_line})`, async () => {
      await run(c, role);
    });
  }

  it('a realtime frame the stub cannot parse closes the socket with 1003', async () => {
    const socket = new StubSocket('wss://www.micronshub.eu/realtime/v1/websocket');
    const closed = new Promise<number>((resolve) => { socket.onclose = (e) => resolve(e.code); });
    await new Promise((r) => setTimeout(r, 0));
    socket.send('not json');
    expect(await closed).toBe(1003);
  });

  it('a client created as the browser creates it (no options) carries the anon key', () => {
    const sb = createClient(BASE, PUBLIC_ANON_KEY, { auth: { storage: memoryStorage(), persistSession: true, autoRefreshToken: false } });
    expect((sb as unknown as { supabaseKey: string }).supabaseKey).toBe(PUBLIC_ANON_KEY);
  });
});
