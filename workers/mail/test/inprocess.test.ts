// In-process data access of microns-mail (src/index.ts installMailData), PHASE7_SPEC.md §4.13 and G7-h: in workerd
// the db.ts calls to SUPABASE_URL (the in-process origin) are answered by the service-only handler on DB, so an
// e-mail lands in inbound_emails without a network call; a request without the Worker's in-process key is refused
// (401 PGRST301), a missing DB answers 503 and the mail takes the fallback; outside workerd nothing is installed;
// every in-process request writes one G7-8 line without a value. Synthetic mail and keys built at run time.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INTERNAL_DATA_ORIGIN } from '../../shared/src/data/constants';
import { uninstallDataInterceptor } from '../../shared/src/data/inprocess';
import worker, { installMailData, type MailEnv } from '../src/index';

/** The node:sqlite D1 stand-in of workers/shared/test/helpers/sqlite-driver.ts. It is loaded by a computed specifier:
 *  that helper uses Node types, which are not part of this package's typecheck (workers-types only). */
interface SqliteD1 {
  readonly d1: D1Database;
  exec(sql: string): void;
  rows(sql: string, ...params: Array<string | number | null>): Array<Record<string, unknown>>;
  close(): void;
}
const SQLITE_HELPER = new URL('../../shared/test/helpers/sqlite-driver.ts', (import.meta as unknown as { url: string }).url).pathname;
const { createSqliteDriver } = (await import(/* @vite-ignore */ SQLITE_HELPER)) as { createSqliteDriver(): SqliteD1 };

const KEY = 'w'.repeat(40);
const TENANT = '00000000-0000-0000-0000-000000000001';
const RAW = ['From: Buyer <buyer@example.test>', 'To: rfq@rfq.example.test', 'Subject: Quote', 'Message-ID: <q-1@example.test>', '', 'Body', ''].join('\r\n');

class MemoryBucket {
  readonly objects = new Map<string, { customMetadata?: Record<string, string>; sha256?: string }>();
  async put(key: string, _body: ArrayBuffer, options?: R2PutOptions) {
    this.objects.set(key, { customMetadata: options?.customMetadata as Record<string, string> | undefined, sha256: options?.sha256 as string | undefined });
    return {} as R2Object;
  }
  async head(key: string) {
    const o = this.objects.get(key);
    if (!o) return null;
    const sha256 = o.sha256 ? Uint8Array.from(o.sha256.match(/../g)!.map((h) => parseInt(h, 16))).buffer : undefined;
    return { key, customMetadata: o.customMetadata, checksums: { sha256 } } as unknown as R2Object;
  }
}

function message(): ForwardableEmailMessage & { rejects: string[]; forwards: string[] } {
  const headers = new Headers({ from: 'Buyer <buyer@example.test>', to: 'rfq@rfq.example.test', subject: 'Quote', 'message-id': '<q-1@example.test>' });
  const rejects: string[] = [];
  const forwards: string[] = [];
  return {
    from: 'buyer@example.test',
    to: 'rfq@rfq.example.test',
    headers,
    raw: new Response(RAW).body as ReadableStream,
    rawSize: RAW.length,
    setReject: (r: string) => void rejects.push(r),
    forward: async (rcpt: string) => void forwards.push(rcpt),
    reply: async () => undefined,
    rejects,
    forwards,
  } as unknown as ForwardableEmailMessage & { rejects: string[]; forwards: string[] };
}

let sqlite: SqliteD1;
let network: string[];

beforeEach(() => {
  sqlite = createSqliteDriver();
  network = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    network.push(input instanceof Request ? input.url : String(input));
    return new Response('{}', { status: 502 });
  });
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  uninstallDataInterceptor();
  sqlite.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function env(o: Partial<MailEnv> = {}): MailEnv & { ops: Array<{ method: string }> } {
  const ops: Array<{ method: string }> = [];
  return {
    PRIVATE_FILES: new MemoryBucket() as unknown as R2Bucket,
    OPS: {
      startIntake: async () => (ops.push({ method: 'startIntake' }), { status: 'started', instance_id: 'rfq-intake-x' }),
      ingestReply: async () => (ops.push({ method: 'ingestReply' }), { status: 'queued' }),
    } as unknown as MailEnv['OPS'],
    ALLOWED_RCPT: 'rfq@rfq.example.test',
    SUPABASE_URL: INTERNAL_DATA_ORIGIN,
    AGENT_TENANT_ID: TENANT,
    SUPABASE_SERVICE_ROLE_KEY: KEY,
    DB: sqlite.d1,
    ...o,
    ops,
  };
}

const ctx = { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
const inWorkerd = () => vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });

describe('installMailData', () => {
  it('outside workerd nothing is installed: the global fetch stays as it is', () => {
    const before = globalThis.fetch;
    installMailData(env());
    expect(globalThis.fetch).toBe(before);
  });

  it('in workerd the e-mail is stored in inbound_emails on D1 in-process, then handed over; no network call', async () => {
    inWorkerd();
    const e = env();
    await worker.email(message() as never, e, ctx);
    expect(sqlite.rows('SELECT mailbox, from_email, status FROM inbound_emails')).toEqual([{ mailbox: 'rfq', from_email: 'buyer@example.test', status: 'received' }]);
    expect(e.ops).toEqual([{ method: 'startIntake' }]);
    expect(network).toEqual([]);
  });

  it('every in-process data request writes one line `[microns-mail] data rest <table> <method> <status> <ms>`; never a value', async () => {
    inWorkerd();
    const lines: string[] = [];
    const capture = (...a: unknown[]) => void lines.push(a.map(String).join(' '));
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);
    await worker.email(message() as never, env(), ctx);
    installMailData(env());
    await fetch(`${INTERNAL_DATA_ORIGIN}/rest/v1/inbound_emails?select=id&from_email=eq.buyer@example.test`, { headers: { apikey: 'microns-public-anon-key' } });
    const data = lines.filter((l) => l.startsWith('[microns-mail] data ')).map((l) => l.replace(/ \d+$/, ' <ms>'));
    expect(data.length).toBeGreaterThanOrEqual(2);
    expect(data.every((l) => /^\[microns-mail\] data rest inbound_emails (GET|POST) \d{3} <ms>$/.test(l))).toBe(true);
    expect(data).toContain('[microns-mail] data rest inbound_emails POST 201 <ms>');
    expect(data.at(-1)).toBe('[microns-mail] data rest inbound_emails GET 401 <ms>');
    expect(lines.filter((l) => l.includes(' data ')).join('\n')).not.toMatch(/example\.test|select=|w{40}|anon-key|q-1/);
  });

  it('a request without the in-process key is refused with 401 PGRST301 and writes nothing', async () => {
    inWorkerd();
    installMailData(env());
    const r = await fetch(`${INTERNAL_DATA_ORIGIN}/rest/v1/inbound_emails?select=id`, { headers: { apikey: 'microns-public-anon-key' } });
    expect([r.status, await r.json()]).toEqual([401, { code: 'PGRST301', details: null, hint: null, message: 'service key required' }]);
    const short = 'x'.repeat(31);
    installMailData(env({ SUPABASE_SERVICE_ROLE_KEY: short }));
    expect((await fetch(`${INTERNAL_DATA_ORIGIN}/rest/v1/inbound_emails?select=id`, { headers: { apikey: short, authorization: `Bearer ${short}` } })).status).toBe(401);
    expect(network).toEqual([]);
  });

  it('only /rest/v1 is served (other surfaces 404); other URLs still reach the network', async () => {
    inWorkerd();
    installMailData(env());
    expect((await fetch(`${INTERNAL_DATA_ORIGIN}/auth/v1/user`, { headers: { apikey: KEY } })).status).toBe(404);
    await fetch('https://api.example.test/x');
    expect(network).toEqual(['https://api.example.test/x']);
  });

  it('without DB the data calls answer 503 and the mail takes the fallback (rejected for a later resend)', async () => {
    inWorkerd();
    const m = message();
    const e = env({ DB: undefined });
    await worker.email(m as never, e, ctx);
    expect(m.rejects).toEqual(['Temporary processing error, please resend later']);
    expect(e.ops).toEqual([]);
    expect(network).toEqual([]);
  }, 30_000);
});
