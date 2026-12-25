// The way of a part from the Fusion add-in to a quote request (roadmap WP 10.6), end to end on the server side: the site
// Worker (upload, page, open) with the real microns-ops handler over the migrated schema and one file store, and the
// request itself through the data plane. The browser part: tests/frontend-api/addin-prefill.test.tsx.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADDIN_HEADER, decodeFiles, encodeFiles, FILES_HEADER, HANDOVER_MAX_BYTES, HANDOVER_TOKEN_MS } from '../../../shared/src/business/addin-handover';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { MemoryKV } from '../../../site/test/helpers/kv';
import type { Env as SiteEnv } from '../../../site/src/env';
import { cleanHandovers, DEFAULT_DAY, DEFAULT_IP_DAY, handoverLimits } from '../../src/addin-handover/index';
import { dispatcherTick } from '../../src/cron/dispatcher';
import { handleDataPlane } from '../../src/data-plane/app';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { dbFromEnv } from '../../src/db/factory';
import type { Db } from '../../src/db/postgrest';
import type { OpsEnv } from '../../src/env';
import type { Ports } from '../../src/ports/index';
import { handleAddinHandover as opsHandler } from '../../src/routes/addin-handover';
import { FakeLimiter } from '../data-plane/auth/harness';
import { agentBindings, agentPorts, FakeKV, FakeR2Bucket } from '../helpers/agent-env';
import { opsCall, opsEnv } from '../helpers/ops';

// The site's own code, loaded at run time: the type check of this Worker does not cover the older files it imports.
type SiteHandler<A extends unknown[]> = (...a: A) => Promise<Response>;
const { handleAddinPage } = (await import('../../../site/src/addin-page' as string)) as { handleAddinPage: (request: Request, url: URL, env: SiteEnv) => Promise<Response | null> };
const { takeMemory } = (await import('../../../site/src/api/picture-memory' as string)) as { takeMemory: (bytes: number, waitMs: number) => Promise<(() => void) | null> };
const { handleAddinHandover } = (await import('../../../site/src/api/addin-handover' as string)) as { handleAddinHandover: SiteHandler<[request: Request, env: SiteEnv]> };

const DAY = 86_400_000;
const BASE = 'https://www.micronshub.eu/api/addin-handover';
const STEP = new Uint8Array(readFileSync(join(__dirname, '../fixtures/cad/bracket-sheet.step')));
const DXF = new TextEncoder().encode('  0\r\nSECTION\r\n  2\r\nENTITIES\r\n  0\r\nENDSEC\r\n  0\r\nEOF\r\n');
const key = (n: number): string => String(n).padStart(43, 'K');

let sqlite: SqliteD1;
let kv: FakeKV;
let siteKv: MemoryKV;
let bucket: FakeR2Bucket;
let ops: OpsEnv;
let site: SiteEnv;
let db: Db;
let ports: Ports;
let base: ReturnType<typeof agentPorts>;
let now: number;
let lines: string[];
let forwarded: Array<{ url: string; headers: Headers; body: unknown }>;
let calls: OpsCall[];
let burst: boolean;
let pending: Array<Promise<unknown>>;

const flag = (enabled: boolean, value: Record<string, unknown> = { max_uploads_per_ip_day: 5, max_uploads_per_day: 100 }) => {
  kv.setJson('site.addin_handover', { enabled, mode: 'auto', value, rev: 2 });
  siteKv.store.set('site.addin_handover', JSON.stringify({ enabled, value }));
};
const rows = (sql: string) => sqlite.rows(sql);
const time = (ms: number) => { now += ms; vi.setSystemTime(now); };

const join2 = (parts: readonly Uint8Array[]): Uint8Array => new Uint8Array(parts.flatMap((p) => [...p]));
type Sent = { name: string; bytes: Uint8Array };
const BRACKET: Sent[] = [{ name: 'Halter Größe 3.step', bytes: STEP }, { name: 'Halter Größe 3.dxf', bytes: DXF }];
function upload(files: Sent[] = BRACKET, o: { headers?: Record<string, string | null>; ip?: string; method?: string } = {}): Promise<Response> {
  const body = join2(files.map((f) => f.bytes));
  const headers = new Headers({ [ADDIN_HEADER]: '1', [FILES_HEADER]: encodeFiles(files.map((f) => ({ name: f.name, size: f.bytes.length }))), 'Content-Length': String(body.length), 'CF-Connecting-IP': o.ip ?? '203.0.113.9' });
  for (const [k, v] of Object.entries(o.headers ?? {})) if (v === null) headers.delete(k); else headers.set(k, v);
  return handleAddinHandover(new Request(BASE, { method: o.method ?? 'POST', headers, ...(o.method === 'OPTIONS' ? {} : { body: body as BodyInit }) }), site);
}
const open = (token: unknown, k: unknown = key(1), headers: Record<string, string> = {}): Promise<Response> =>
  handleAddinHandover(new Request(`${BASE}/open`, { method: 'POST', headers: { Origin: 'https://www.micronshub.eu', 'Sec-Fetch-Site': 'same-origin', 'CF-Connecting-IP': '198.51.100.4', 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ token, key: k }) }), site);
const code = async (r: Response): Promise<[number, unknown]> => [r.status, ((await r.json()) as { error?: unknown }).error];
async function sent(files?: Sent[]): Promise<string> {
  const r = await upload(files);
  expect(r.status).toBe(200);
  return ((await r.json()) as { token: string }).token;
}

beforeEach(() => {
  now = Date.parse('2027-01-10T10:00:00.000Z');
  vi.useFakeTimers({ now, toFake: ['Date'] });
  [sqlite, kv, siteKv, bucket] = [createSqliteDriver(), new FakeKV(), new MemoryKV(), new FakeR2Bucket()];
  ops = { ...opsEnv({ ...agentBindings({ FLAGS: kv as unknown as KVNamespace, PRIVATE_FILES: bucket as unknown as R2Bucket }), SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) }), DB: sqlite.d1, AUTH_RATE_LIMIT_EMAIL: new FakeLimiter(50) } as unknown as OpsEnv;
  db = dbFromEnv(ops as never);
  base = agentPorts();
  base.clock.now = () => new Date(now);
  ports = { ...base, db } as unknown as Ports;
  [lines, forwarded, calls, pending, burst] = [[], [], [], [], true];
  site = {
    SITE_ORIGIN: 'https://www.micronshub.eu', API_FORWARD_ORIGIN: 'https://forward.example.test', TURNSTILE_SECRET_KEY: ['handover', 'test', 'value'].join('-'), FLAGS: siteKv.asBinding(), PRIVATE_FILES: bucket,
    API_RATE_LIMIT_MAIL: { limit: async () => ({ success: burst }) },
    OPS: { handle: async (request: Request, call: OpsCall) => { calls.push(call); return opsHandler(request, ops, call, (p) => void pending.push(p), ports); } },
  } as unknown as SiteEnv;
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(' ')));
  vi.stubGlobal('fetch', async (url: unknown, init: RequestInit = {}) => {
    forwarded.push({ url: String(url), headers: new Headers(init.headers), body: init.body });
    return new Response('{"id":"m1"}', { status: String(url).includes('forward.example.test') ? 404 : 200, headers: { 'content-type': 'application/json' } });
  });
  flag(true);
});
afterEach(() => {
  sqlite.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('upload', () => {
  it('stores STEP and DXF under random names and answers with a token only', async () => {
    const r = await upload();
    const text = await r.text();
    const { token, ...rest } = JSON.parse(text) as { token: string; expires_in: number };
    expect([r.status, rest]).toEqual([200, { expires_in: 3600 }]);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(text).not.toMatch(/Halter|ISO-10303/);
    expect([...r.headers.keys()].filter((h) => h.startsWith('access-control'))).toEqual([]);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect([...bucket.objects.keys()].map((k) => k.replace(/[0-9a-f-]{36}/g, 'id')).sort()).toEqual(['addin-handover/id/id.dxf', 'addin-handover/id/id.step']);
    expect([...bucket.objects.values()].map((o) => o.bytes.length).sort()).toEqual([STEP.length, DXF.length].sort());
    const row = JSON.stringify(rows('SELECT * FROM addin_handovers'));
    expect(row).not.toContain(token);
    expect(row).not.toContain('203.0.113.9');
    expect(JSON.stringify(calls)).not.toContain('203.0.113.9');
  });

  it('refuses a file whose content or name is of another kind; nothing is stored, and only content counts for the address', async () => {
    const step = (bytes: Uint8Array): Sent[] => [{ name: 'a.step', bytes }];
    for (const files of [step(new TextEncoder().encode('MZ program')), step(DXF), step(new TextEncoder().encode('%PDF-1.7')), [{ name: 'a.step', bytes: STEP }, { name: 'a.dxf', bytes: STEP }]]) {
      expect(await code(await upload(files))).toEqual([415, 'content_not_accepted']);
    }
    for (const files of [[{ name: 'a.exe', bytes: STEP }], [{ name: 'a.dxf', bytes: DXF }], [{ name: 'a.pdf', bytes: STEP }]]) expect(await code(await upload(files))).toEqual([400, 'invalid_request']);
    expect(calls.map((c) => c.action)).toEqual(Array(4).fill(['begin', 'stored']).flat());
    expect(rows('SELECT DISTINCT status FROM addin_handovers')).toEqual([{ status: 'failed' }]);
    expect(bucket.objects.size).toBe(0);
  });

  it('refuses a wrong size, a web page, other methods and a burst', async () => {
    expect(await code(await upload(BRACKET, { headers: { 'Content-Length': String(HANDOVER_MAX_BYTES + 1) } }))).toEqual([413, 'payload_too_large']);
    expect(await code(await upload(BRACKET, { headers: { 'Content-Length': '10' } }))).toEqual([400, 'invalid_request']);
    expect(await code(await upload(BRACKET, { headers: { 'Content-Length': null } }))).toEqual([400, 'invalid_request']);
    for (const headers of [{ Origin: 'https://evil.example' }, { Origin: 'https://www.micronshub.eu' }, { 'Sec-Fetch-Site': 'cross-site' }, { [ADDIN_HEADER]: null }] as Array<Record<string, string | null>>) expect(await code(await upload(BRACKET, { headers }))).toEqual([403, 'forbidden']);
    const preflight = await upload([], { method: 'OPTIONS' });
    expect([preflight.status, preflight.headers.get('access-control-allow-origin')]).toEqual([405, null]);
    burst = false;
    expect(await code(await upload())).toEqual([429, 'rate_limited']);
    expect(calls).toEqual([]);
  });

  it('keeps the limits per address and per day; the owner hears of the day once', async () => {
    flag(true, { max_uploads_per_ip_day: 1, max_uploads_per_day: 2 });
    expect((await upload(BRACKET, { ip: '203.0.113.1' })).status).toBe(200);
    expect(await code(await upload(BRACKET, { ip: '203.0.113.1' }))).toEqual([429, 'ip_limit']);
    expect((await upload(BRACKET, { ip: '203.0.113.2' })).status).toBe(200);
    for (const ip of ['203.0.113.3', '203.0.113.4']) {
      expect(await code(await upload(BRACKET, { ip }))).toEqual([503, 'day_limit']);
      await Promise.all(pending);
    }
    expect(rows("SELECT count(*) AS n FROM agent_runs WHERE idempotency_key LIKE 'day-limit:site.addin_handover:%'")).toEqual([{ n: 1 }]);
    expect(bucket.objects.size).toBe(4);
    expect(handoverLimits({ max_uploads_per_ip_day: null, max_uploads_per_day: 'x' })).toEqual({ ip_day: DEFAULT_IP_DAY, day: DEFAULT_DAY });
  });

  it('uploads that stall are claimed first and never take the room of the photos', async () => {
    const stalled = () => {
      let end: () => void = () => undefined;
      const body = new ReadableStream<Uint8Array>({ start: (c) => { c.enqueue(new Uint8Array(1)); end = () => c.close(); } });
      const headers = { [ADDIN_HEADER]: '1', [FILES_HEADER]: encodeFiles([{ name: 'a.step', size: HANDOVER_MAX_BYTES }]), 'Content-Length': String(HANDOVER_MAX_BYTES), 'CF-Connecting-IP': '203.0.113.9' };
      return { answer: handleAddinHandover(new Request(BASE, { method: 'POST', headers, body, duplex: 'half' } as RequestInit), site), end: () => end() };
    };
    const two = [stalled(), stalled()];
    await vi.waitFor(() => expect(calls.map((c) => c.action)).toEqual(['begin', 'begin']));
    const photo = await takeMemory(HANDOVER_MAX_BYTES, 0);
    expect(photo).not.toBeNull();
    photo?.();
    two.forEach((s) => s.end());
    for (const s of two) expect(await code(await s.answer)).toEqual([400, 'invalid_request']);
    expect(rows('SELECT status FROM addin_handovers')).toEqual([{ status: 'failed' }, { status: 'failed' }]);
  });

  it('gives the place of the day back when the store fails, not the one of the address, and the token of it does not exist for anybody', async () => {
    const put = bucket.put.bind(bucket);
    let n = 0;
    bucket.put = (async (...a: Parameters<typeof put>) => { if (n++ === 1) throw new Error('r2'); return put(...a); }) as typeof bucket.put;
    expect(await code(await upload())).toEqual([503, 'unavailable']);
    expect(rows('SELECT status FROM addin_handovers')).toEqual([{ status: 'failed' }]);
    await cleanHandovers(db, bucket as never, new Date(now));
    expect(bucket.objects.size).toBe(0);
    expect(rows('SELECT files FROM addin_handovers')).toEqual([{ files: null }]);
    time(DAY);
    expect(await cleanHandovers(db, bucket as never, new Date(now))).toBe(1);
  });
});

describe('open', () => {
  it('gives the files with their names to the first tab, again after a reload, and to nobody else', async () => {
    const token = await sent();
    for (let i = 0; i < 2; i++) {
      const r = await open(token);
      expect(r.status).toBe(200);
      expect(decodeFiles(r.headers.get(FILES_HEADER))).toEqual([{ name: BRACKET[0].name, size: STEP.length, kind: 'step' }, { name: BRACKET[1].name, size: DXF.length, kind: 'dxf' }]);
      expect([r.headers.get('x-content-type-options'), r.headers.get('content-type'), r.headers.get('cache-control')]).toEqual(['nosniff', 'application/octet-stream', 'no-store']);
      expect(new Uint8Array(await r.arrayBuffer())).toEqual(join2([STEP, DXF]));
    }
    expect(await code(await open(token, key(2)))).toEqual([410, 'expired']);
  });

  it('two tabs at the same time: one gets the files', async () => {
    const token = await sent();
    const got = await Promise.all([1, 2, 3, 4].map((n) => open(token, key(n))));
    expect(got.map((r) => r.status).sort()).toEqual([200, 410, 410, 410]);
  });

  it('refuses an expired, unknown or malformed token and another site', async () => {
    const token = await sent();
    for (const headers of [{ Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }] as Array<Record<string, string>>) expect(await code(await open(token, key(1), headers))).toEqual([403, 'forbidden']);
    expect(await code(await open('B'.repeat(43)))).toEqual([410, 'expired']);
    for (const bad of [null, 7, 'x', `${token}x`]) expect(await code(await open(bad))).toEqual([400, 'invalid_request']);
    time(HANDOVER_TOKEN_MS);
    expect(await code(await open(token))).toEqual([410, 'expired']);
  });

  it('a file that is not there any more is an error, not half an answer', async () => {
    const token = await sent();
    bucket.objects.delete([...bucket.objects.keys()].find((k) => k.endsWith('.dxf')) as string);
    expect(await code(await open(token))).toEqual([503, 'unavailable']);
  });
});

describe('the page', () => {
  const page = (path: string, method = 'GET') => handleAddinPage(new Request(`https://www.micronshub.eu${path}`, { method }), new URL(`https://www.micronshub.eu${path}`), site);

  it('uses nothing up, loads nothing and is not indexed', async () => {
    const token = await sent();
    calls = [];
    const r = (await page('/de/addin-handover')) as Response;
    const html = await r.text();
    const csp = r.headers.get('content-security-policy') as string;
    const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
    expect(csp).toMatch(/^default-src 'none'; script-src 'nonce-[^']+'; style-src 'nonce-[^']+'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'$/);
    expect(html).toContain(`<script nonce="${nonce}">`);
    expect(html).toContain('<html lang="de">');
    expect(html).not.toMatch(/src=|https?:/);
    expect([r.headers.get('referrer-policy'), r.headers.get('cache-control'), r.headers.get('x-robots-tag')]).toEqual(['no-referrer', 'no-store', 'noindex, nofollow']);
    expect(calls).toEqual([]);
    expect((await open(token)).status).toBe(200);
  });

  it('is unknown for another path or method and while the switch is off', async () => {
    for (const p of ['/xx/addin-handover', '/addin-handover', '/en/addin-handover/x']) expect(await page(p)).toBeNull();
    expect(await page('/en/addin-handover', 'POST')).toBeNull();
    flag(false);
    expect(await page('/en/addin-handover')).toBeNull();
  });
});

describe('switched off in microns-ops only', () => {
  it('answers as an unknown path; no file and no name goes on to the old address', async () => {
    const other = { ...ops, FLAGS: new FakeKV() } as unknown as OpsEnv;
    site = { ...site, OPS: { handle: (request: Request, call: OpsCall) => opsHandler(request, other, call, () => undefined, ports) } } as unknown as SiteEnv;
    expect((await upload()).status).toBe(404);
    expect(forwarded.map((f) => [f.headers.get(FILES_HEADER), f.body ?? null])).toEqual([[null, null]]);
    expect(bucket.objects.size).toBe(0);
  });
  it('and a call without the key of the network as well', async () => {
    expect((await opsHandler(new Request('https://x/api/addin-handover', { method: 'POST', body: '{}' }), ops, opsCall({ endpoint: 'addin-handover', action: 'begin', functionUrl: 'https://x/api/addin-handover' }), () => undefined, ports)).status).toBe(404);
  });
});

describe('the quote request', () => {
  const request = async (addin_handover: unknown): Promise<string> => {
    const work: Array<Promise<unknown>> = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void work.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
    const r = await handleDataPlane(new Request('https://www.micronshub.eu/rest/v1/rpc/create_public_rfq', {
      method: 'POST', headers: { apikey: 'anon', 'content-type': 'application/json' },
      body: JSON.stringify({ p_payload: { contact_email: 'ada@customer.test', language: 'de', attribution: { channel: 'fusion_addin' }, parts: [{ quantity: 1, original_values: { files: ['a.step'] } }], addin_handover } }),
    }), { ...ops, TELEGRAM_BOT_TOKEN: undefined, AUTH_JWT_SECRET: 'x'.repeat(40) } as unknown as DataPlaneEnv, ctx);
    while (work.length) await work.shift();
    expect(r.status).toBe(200);
    return ((await r.json()) as Array<{ id: string }>)[0].id;
  };
  const source = (id: string) => rows(`SELECT * FROM lead_attribution WHERE subject_id = '${id}'`)[0];

  it('names the add-in as its source without the token, also hours later; the copies go, the token is used', async () => {
    const token = await sent();
    await open(token);
    time(5 * HANDOVER_TOKEN_MS);
    const id = await request(`${token}.${key(1)}`);
    expect(source(id).channel).toBe('fusion_addin');
    expect(JSON.stringify([source(id), rows(`SELECT * FROM rfqs WHERE id = '${id}'`), rows('SELECT * FROM business_events'), rows('SELECT * FROM addin_handovers')])).not.toContain(token);
    expect(await code(await open(token))).toEqual([410, 'expired']);
    // The request exists, its files are still on their way: the copies are the only ones.
    await cleanHandovers(db, bucket as never, new Date(now));
    expect(bucket.objects.size).toBe(2);
    for (const f of BRACKET) await db.insert('rfq_files', { rfq_id: id, file_name: f.name, file_path: `x/${f.name}`, file_type: '', file_size: f.bytes.length });
    expect(await cleanHandovers(db, bucket as never, new Date(now))).toBe(0);
    expect(bucket.objects.size).toBe(0);
    time(DAY);
    expect(await cleanHandovers(db, bucket as never, new Date(now))).toBe(1);
    expect(lines.join('\n')).not.toContain(token);
    expect(lines.join('\n')).not.toContain('Halter');
  });

  it('a foreign, unknown or malformed pair links nothing, and a browser cannot claim the source', async () => {
    const token = await sent();
    await open(token);
    for (const pair of [`${token}.${key(2)}`, `${'B'.repeat(43)}.${key(1)}`, token, 7, null]) expect(source(await request(pair)).channel).toBe('web_form');
    expect(rows('SELECT rfq_id FROM addin_handovers')).toEqual([{ rfq_id: null }]);
  });
});

describe('deletion', () => {
  it('files without a request go after one day, also with the switch off', async () => {
    await sent();
    flag(false);
    time(DAY - 1);
    expect((await dispatcherTick(ops, { scheduledTime: now, cron: '*/10 * * * *' } as ScheduledController, { ports })).addin_handovers_deleted).toBe(0);
    expect(bucket.objects.size).toBe(2);
    time(1);
    expect((await dispatcherTick(ops, { scheduledTime: now, cron: '*/10 * * * *' } as ScheduledController, { ports })).addin_handovers_deleted).toBe(1);
    expect(bucket.objects.size).toBe(0);
  });

  it('a file that could not be deleted keeps its row and is tried again', async () => {
    await sent();
    time(DAY);
    await expect(cleanHandovers(db, { delete: async () => { throw new Error('r2'); } } as never, new Date(now))).rejects.toThrow('r2');
    expect(rows('SELECT count(*) AS n FROM addin_handovers WHERE files IS NOT NULL')).toEqual([{ n: 1 }]);
    expect(await cleanHandovers(db, bucket as never, new Date(now))).toBe(1);
  });
});
