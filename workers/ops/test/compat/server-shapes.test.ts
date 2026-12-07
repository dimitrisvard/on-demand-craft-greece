// Conformance with the real client, server shapes (PHASE7_SPEC.md §5.4, P7R-10, P7R-11): every supabase-js and
// restRequest call of the server code that runs in the Workers (fixtures/server-call-shapes.json: api/*.js,
// api/_lib/*.js, lib/inventory/*.js, workers/ops/src/mcp/**, the site gate and its remote token check
// (workers/site/src/auth/**, workers/shared/src/auth/**), routes/google-auth.ts, routes/marketing-webhook.ts,
// workers/mail/src/db.ts) and every raw fetch of a /rest/v1/, /storage/v1/ or /auth/v1/ URL in those files runs as
// the service principal (the user for userRest and the token check, anon for the sitemap reads) through the real
// in-process seam of the Worker that runs it (§4.13): createOpsDataFetch for ops, createDataFetch over
// createSiteDataHandler for the site (with and without AUTH_JWT_SECRET for the gate; api/marketing.js runs in both
// Workers), createDataFetch over createServiceOnlyHandler for the mail Worker:
//   - supabase-js chains through supabase-js 2.101.1 created as server code creates it (the in-process key);
//   - restRequest / serviceRest / userRest calls through the real restRequest of shared/src/auth/postgrest.ts;
//   - the inbound_emails calls of the mail Worker through its own inboundEmailExists / insertInboundEmail;
//   - the sitemap's anonymous REST and public-object reads through the legacy origin, and the gate's remote check
//     (GET /auth/v1/user, then user_roles with the user's bearer) through verifySupabaseJwt.
// Named cases: insert(...).select('*, material:materials(*)').single(), the 3-embed nesting read, contains('metadata',
// {url}) then insert (the second click finds the first), count exact head, the sitemap reads (F7-18), the remote
// token check (F7-14). A completeness test greps the source files for `.from('`, `.rpc('`,
// `restRequest(`/`serviceRest(`/`userRest(` and for /rest/v1/, /storage/v1/, /auth/v1/ URLs in code, and fails on
// an occurrence without an entry (and on an entry whose line no longer holds it).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TENANT_ID, PUBLIC_ANON_KEY } from '../../../shared/src/data/constants';
import { filterValue, restRequest } from '../../../shared/src/auth/postgrest';
import { verifySupabaseJwt } from '../../../shared/src/auth/supabase-jwt';
import { LEGACY_DATA_ORIGINS } from '../../../shared/src/data/constants';
import { inboundEmailExists, insertInboundEmail } from '../../../mail/src/db';
import serverShapes from './fixtures/server-call-shapes.json';
import { insertRow, runPostgrest, seedRows, seedTarget, type CallShape } from './chain';
import { createWorld, meta, SERVICE_KEY, type World } from './world';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const INTERNAL = 'https://data.microns.internal';

interface ServerShape extends CallShape {
  via: 'supabase-js' | 'restRequest' | 'serviceRest' | 'userRest' | 'fetch';
  principal: 'service' | 'user' | 'anon';
  path?: string; method?: string; prefer?: string; call?: string; arg_literals?: Record<string, unknown>;
  /** 'url': the entry is found by the URL on its line (a raw fetch), not by a call name. */
  scan?: 'url';
  /** The Worker whose in-process seam runs the call when it is not ops. */
  caller?: 'site' | 'mail';
  reason?: string;
}

const CALLS = (serverShapes as unknown as { calls: ServerShape[]; sources: string[] }).calls;
const SOURCES = (serverShapes as unknown as { sources: string[] }).sources;
const RUNNABLE = CALLS.filter((c) => c.kind !== 'wrapper_definition' && c.kind !== 'not_called');
const LEGACY = LEGACY_DATA_ORIGINS[0];

/** The in-process seams a call runs through (§4.13). */
type Seam = 'ops' | 'site-local' | 'site-remote' | 'mail';

function seamsOf(c: ServerShape): Seam[] {
  if (c.caller === 'mail' || c.file_line.startsWith('workers/mail/')) return ['mail'];
  // the remote token check runs only when the site has no AUTH_JWT_SECRET (F7-14)
  if (c.file_line.startsWith('workers/shared/src/auth/')) return ['site-remote'];
  // the gate's lookups, with the site secret (production) and without it (user work forwarded to ops)
  if (c.file_line.startsWith('workers/site/src/auth/')) return ['site-local', 'site-remote'];
  if (c.caller === 'site') return ['site-remote'];
  // api/marketing.js runs in ops (marketing actions) and in the site (tracking, /api/track)
  if (c.file_line.startsWith('api/marketing.js')) return ['ops', 'site-local'];
  return ['ops'];
}

function seamFetch(seam: Seam): typeof fetch {
  if (seam === 'mail') return world.mailFetch;
  if (seam === 'site-local') return world.siteFetch({ localAuth: true });
  if (seam === 'site-remote') return world.siteFetch({ localAuth: false });
  return world.serviceFetch;
}

/**
 * Calls whose answer is an error on the live database too (the same code PostgREST gives there), with the reason.
 * Each is a defect of the server code that predates Phase 7 and is reported in the WP7-11 hand-over; the data plane
 * answers as the live database does.
 *   S031              increment_analytics_opens is defined nowhere (§4.7.2, not registered); api/marketing.js
 *                     catches the error and falls back; hook H-mkt counts unique opens.
 *   S032 S036 S045    upsert onConflict 'campaign_id' on marketing_analytics: the live table has no unique
 *                     constraint on campaign_id (only a btree index), so PostgREST answers 42P10.
 *   S076 S081         complete_nesting_session / select_stock_for_session called with argument names that the
 *                     live functions do not have (§4.7.2 signatures), so PostgREST finds no function (PGRST202).
 *   S015 S075 S088 S107 S109 S114 S118 S120 S196
 *                     a column the live table does not have (migration drift: funding_feeds.last_item_count,
 *                     tender_scan_logs.tenders_relevant, nesting_session_jobs.order_id and tenant_id,
 *                     low_stock_alerts.resolved, stock_transactions.nesting_session_id,
 *                     tender_connectors.access_method): 42703.
 */
const EXPECTED_ERRORS: Readonly<Record<string, string>> = {
  S031: 'PGRST202',
  S032: '42P10', S036: '42P10', S045: '42P10',
  S076: 'PGRST202', S081: 'PGRST202',
  S015: '42703', S075: '42703', S088: '42703', S107: '42703', S109: '42703', S114: '42703', S118: '42703', S120: '42703', S196: '42703',
};

/**
 * Reads that match no row on the live database either: S085 lib/inventory/cron-batch.js:30 filters
 * automation_level in ('semi_automatic', 'full_automatic'), values outside the column's CHECK list
 * ('manual', 'semi', 'full'), so no row can match.
 */
const NO_ROW: ReadonlySet<string> = new Set(['S085']);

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

// ----- completeness -----

const OCCURRENCE = /\.from\('|\.rpc\('|\b(?:restRequest|serviceRest|userRest)\(/g;
/** A /rest/v1/, /storage/v1/ or /auth/v1/ URL in code (a raw fetch caller needs an entry; comment lines are not code). */
const URL_OCCURRENCE = /\/(?:rest|storage|auth)\/v1\//;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*)/;

function sourceFiles(): string[] {
  const walk = (dir: string, re: RegExp, deep: boolean): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) return deep ? walk(p, re, deep) : [];
      return re.test(name) ? [p] : [];
    });
  return [
    ...walk(path.join(ROOT, 'api'), /\.js$/, false),
    ...walk(path.join(ROOT, 'api/_lib'), /\.js$/, false),
    ...walk(path.join(ROOT, 'lib/inventory'), /\.js$/, false),
    ...walk(path.join(ROOT, 'workers/ops/src/mcp'), /\.ts$/, true),
    ...walk(path.join(ROOT, 'workers/site/src/auth'), /\.ts$/, true),
    ...walk(path.join(ROOT, 'workers/shared/src/auth'), /\.ts$/, true),
    path.join(ROOT, 'workers/ops/src/routes/google-auth.ts'),
    path.join(ROOT, 'workers/ops/src/routes/marketing-webhook.ts'),
    path.join(ROOT, 'workers/mail/src/db.ts'),
  ].map((p) => path.relative(ROOT, p).split(path.sep).join('/')).sort();
}

function occurrences(): { calls: string[]; urls: string[] } {
  const calls: string[] = [];
  const urls: string[] = [];
  for (const file of sourceFiles()) {
    const lines = readFileSync(path.join(ROOT, file), 'utf8').split('\n');
    lines.forEach((text, n) => {
      const hits = text.match(OCCURRENCE)?.length ?? 0;
      for (let i = 0; i < hits; i++) calls.push(`${file}:${n + 1}`);
      if (URL_OCCURRENCE.test(text) && !COMMENT_LINE.test(text)) urls.push(`${file}:${n + 1}`);
    });
  }
  return { calls, urls };
}

describe('fixture: the server call shapes', () => {
  it('every occurrence in the server files has an entry, and every entry still points at its call or URL', () => {
    const found = occurrences();
    expect(SOURCES).toEqual(sourceFiles());
    expect([...found.calls].sort()).toEqual(CALLS.filter((c) => c.scan !== 'url').map((c) => c.file_line).sort());
    expect([...found.urls].sort()).toEqual(CALLS.filter((c) => c.scan === 'url').map((c) => c.file_line).sort());
    for (const c of CALLS.filter((x) => x.scan === 'url' && x.path)) {
      const [file, line] = c.file_line.split(':');
      const text = readFileSync(path.join(ROOT, file), 'utf8').split('\n')[Number(line) - 1];
      // the URL on the line is the entry's own: the whole URL up to its first placeholder, or at least its path
      const url = (c.kind === 'postgrest' ? `/rest/v1/${c.path}` : `/${c.path}`).split('{')[0];
      expect(text.includes(url) || text.includes(url.split('?')[0]), `${c.id}: ${url}`).toBe(true);
    }
  });

  it('a not_called entry names a function that no Worker source calls', () => {
    const roots = ['workers/ops/src', 'workers/site/src', 'workers/mail/src', 'workers/shared/src'];
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
      const p = path.join(dir, name);
      return statSync(p).isDirectory() ? walk(p) : /\.(ts|js|mjs)$/.test(name) ? [p] : [];
    });
    const files = roots.flatMap((r) => walk(path.join(ROOT, r)));
    for (const c of CALLS.filter((x) => x.kind === 'not_called')) {
      const [definedIn] = c.file_line.split(':');
      expect(c.function, c.id).toBeTruthy();
      expect(c.reason, c.id).toBeTruthy();
      const users = files.filter((f) => readFileSync(f, 'utf8').includes(c.function!)).map((f) => path.relative(ROOT, f).split(path.sep).join('/'));
      expect(users, c.id).toEqual([definedIn]);
    }
  });

  it('kinds and the named shapes of §5.4; shapes and code literals only', () => {
    const kinds: Record<string, number> = {};
    for (const c of CALLS) kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
    expect(kinds).toEqual({ postgrest: 208, rpc: 6, wrapper_definition: 6, storage: 3, auth: 1, not_called: 1 });
    expect(CALLS.find((c) => c.file_line === 'lib/inventory/index.js:222')).toMatchObject({ operation: 'insert', write: { returning_select: '*, material:materials(*)' }, result_shape: 'single' });
    expect(CALLS.find((c) => c.file_line === 'lib/inventory/index.js:205')?.select).toBe('*, material:materials(*), jobs:nesting_session_jobs(*), sheets:nesting_session_sheets(*)');
    expect(CALLS.find((c) => c.file_line === 'api/marketing.js:148')?.filters).toContainEqual({ operator: 'cs', column: 'metadata', operand: 'object', keys: ['url'] });
    expect(CALLS.filter((c) => c.file_line.startsWith('workers/ops/src/mcp/') && c.count?.head && c.count.count === 'exact').length).toBeGreaterThan(5);
    expect(JSON.stringify(serverShapes)).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  });
});

// ----- the runner -----

/** Arguments of a server RPC call (the keys of the call, values of the world). */
async function rpcArgs(c: ServerShape): Promise<Record<string, unknown>> {
  const args: Record<string, unknown> = {};
  for (const k of c.arg_keys ?? []) {
    if (k === 'p_tenant_id') args[k] = DEFAULT_TENANT_ID;
    else if (k === 'p_campaign_id') args[k] = (await seedTarget(world, { id: c.id, file_line: c.file_line, kind: 'postgrest', operation: 'select', auth_role: 'staff', table: 'marketing_campaigns' }, 'admin')).id;
    else if (k === 'p_material_id') args[k] = (await seedTarget(world, { id: c.id, file_line: c.file_line, kind: 'postgrest', operation: 'select', auth_role: 'staff', table: 'materials' }, 'admin')).id;
    else if (k === 'p_session_id') {
      const material = await seedTarget(world, { id: c.id, file_line: c.file_line, kind: 'postgrest', operation: 'select', auth_role: 'staff', table: 'materials' }, 'admin');
      const id = crypto.randomUUID();
      await seedRows(world, { nesting_sessions: [{ id, material_id: material.id, status: 'cutting', session_date: new Date().toISOString().slice(0, 10) }] });
      args[k] = id;
    } else if (k === 'p_sheets') args[k] = [];
    else if (k === 'p_completed_by') args[k] = world.accounts.staff.uid;
    else if (k === 'p_operator_notes') args[k] = null;
    else args[k] = k.endsWith('_mm') ? 0 : 1;
  }
  return args;
}

/** The path of a restRequest call with each `{}` placeholder replaced by the target row's value of its column. */
function concretePath(c: ServerShape, target: Record<string, unknown> | null): string {
  const [p, qs = ''] = c.path!.split('?');
  if (!qs) return p;
  const parts = qs.split('&').map((part) => {
    const [k, v = ''] = part.split('=');
    if (!v.includes('{}')) return part;
    const value = target?.[k];
    if (value === undefined || value === null) throw new Error(`${c.id}: no value for ${k}`);
    return `${k}=${v.replace('{}', filterValue(String(value)))}`;
  });
  return `${p}?${parts.join('&')}`;
}

interface Outcome { error: { message: string; code?: string } | null; data: unknown; count: number | null; target: Record<string, unknown> | null }

/** A public object of the sitemaps bucket in R2 and its bytes (the generate-sitemap output). */
function sitemapObject(name: string): string {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset data-compat="${crypto.randomUUID()}"/>`;
  world.r2.seed(`sitemaps/${name}`, xml, { contentType: 'application/xml' });
  return xml;
}

async function runServer(c: ServerShape, seam: Seam = seamsOf(c)[0]): Promise<Outcome> {
  const fetchImpl = seamFetch(seam);
  if (c.kind === 'rpc' && c.via === 'supabase-js') {
    const res = await world.serviceClient(fetchImpl).rpc(c.function!, await rpcArgs(c));
    return { error: res.error, data: res.data, count: null, target: null };
  }
  if (c.via === 'supabase-js') {
    const r = await runPostgrest(world, c, 'admin', { client: world.serviceClient(fetchImpl) });
    return { error: r.error, data: r.data, count: r.count, target: r.target };
  }
  if (c.via === 'fetch') {
    const o = { supabaseUrl: INTERNAL, serviceRoleKey: SERVICE_KEY };
    if (c.call === 'inboundEmailExists') {
      const target = await seedTarget(world, c, 'admin');
      const found = await inboundEmailExists({ ...o, tenantId: String(target.tenant_id), messageIdSha256: String(target.message_id_sha256) }, fetchImpl, async () => undefined);
      return { error: found ? null : { message: 'not found' }, data: found, count: null, target };
    }
    if (c.call === 'insertInboundEmail') {
      const row = await insertRow(world, c, 'admin');
      const first = await insertInboundEmail({ ...o, row: row as never }, fetchImpl, async () => undefined);
      const again = await insertInboundEmail({ ...o, row: row as never }, fetchImpl, async () => undefined);
      return { error: first.status === 'inserted' && again.status === 'duplicate' ? null : { message: `${first.status}/${again.status}` }, data: [first, again], count: null, target: null };
    }
    if (c.kind === 'storage') {
      // api/sitemap.js: GET <legacy origin>/storage/v1/object/public/sitemaps/<name> with Accept: application/xml
      const urlPath = c.path!.replace('{}', 'en');
      const xml = sitemapObject(urlPath.slice('storage/v1/object/public/sitemaps/'.length));
      const res = await fetchImpl(`${LEGACY}/${urlPath}`, { headers: { Accept: 'application/xml' } });
      const text = await res.text();
      const ok = res.status === 200 && text === xml && res.headers.get('content-type') === 'application/xml';
      return { error: ok ? null : { message: `${res.status} ${res.headers.get('content-type')}` }, data: text, count: null, target: null };
    }
    if (c.kind === 'auth') {
      // the site gate's remote check (no AUTH_JWT_SECRET in the site): GET /auth/v1/user, then user_roles as the user
      const r = await verifySupabaseJwt(world.accounts.customer.accessToken, { supabaseUrl: INTERNAL, anonKey: PUBLIC_ANON_KEY, fetchImpl });
      const ok = r.ok && r.user.uid === world.accounts.customer.uid && r.user.email === world.accounts.customer.email && r.user.roles.join() === 'customer';
      return { error: ok ? null : { message: JSON.stringify(r) }, data: r, count: null, target: null };
    }
    // api/sitemap.js: an anonymous REST read through the legacy origin with the anon key as apikey and bearer
    const target = await seedTarget(world, c, 'anon');
    const res = await fetchImpl(`${LEGACY}/rest/v1/${c.path}`, { headers: { apikey: PUBLIC_ANON_KEY, Authorization: `Bearer ${PUBLIC_ANON_KEY}` } });
    const body = (await res.json()) as unknown;
    return { error: res.ok ? null : { message: `${res.status} ${JSON.stringify(body)}`, code: (body as { code?: string }).code }, data: body, count: null, target };
  }
  // restRequest / serviceRest / userRest
  const user = c.principal === 'user';
  const cfg = user
    ? { supabaseUrl: INTERNAL, apiKey: PUBLIC_ANON_KEY, bearer: world.accounts.customer.accessToken, fetchImpl }
    : { supabaseUrl: INTERNAL, apiKey: SERVICE_KEY, bearer: SERVICE_KEY, fetchImpl };
  const role = user ? 'customer' : 'admin';
  if (c.kind === 'rpc') {
    const res = await restRequest(cfg, c.path!, { method: 'POST', body: {} });
    return { error: res.kind === 'ok' ? null : { message: JSON.stringify(res) }, data: res.kind === 'ok' ? res.body : null, count: null, target: null };
  }
  let target: Record<string, unknown> | null = null;
  let body: unknown;
  if (c.operation === 'insert' || c.operation === 'upsert') body = await insertRow(world, c, role);
  else {
    target = await seedTarget(world, c, role);
    if (c.operation === 'update') {
      body = Object.fromEntries((c.write?.payload_keys ?? []).filter((k) => meta(c.table!).columns.some((x) => x.name === k)).map((k) => [k, k.endsWith('_at') ? new Date().toISOString() : k === 'provider_config' ? { compat: true } : target![k]]));
    }
  }
  const res = await restRequest(cfg, concretePath(c, target), { method: (c.method ?? 'GET') as 'GET', body, prefer: c.prefer });
  return { error: res.kind === 'ok' ? null : { message: JSON.stringify(res) }, data: res.kind === 'ok' ? res.body : null, count: null, target };
}

describe('every server call shape through the in-process seam of its Worker', () => {
  for (const c of RUNNABLE) {
    for (const seam of seamsOf(c)) {
      it(`${c.id} ${c.via} ${c.table ?? c.function ?? c.kind} ${c.operation ?? c.kind} via ${seam} (${c.file_line})`, async () => {
        const r = await runServer(c, seam);
        if (EXPECTED_ERRORS[c.id]) {
          expect(r.error?.code, c.id).toBe(EXPECTED_ERRORS[c.id]);
          return;
        }
        expect(r.error, `${c.id}: ${JSON.stringify(r.error)}`).toBeNull();
        if (c.result_shape === 'head') expect(r.count, `${c.id} head count`).toBeGreaterThan(0);
        if (c.result_shape === 'single') expect(r.data !== null && typeof r.data === 'object' && !Array.isArray(r.data), `${c.id} object`).toBe(true);
        if (NO_ROW.has(c.id)) {
          expect(r.data, `${c.id} no row`).toEqual([]);
          return;
        }
        if (c.operation === 'select' && r.target && c.result_shape === 'array' && c.call !== 'inboundEmailExists') {
          expect((r.data as unknown[]).length, `${c.id} finds its row`).toBeGreaterThan(0);
        }
      });
    }
  }
});

describe('the named server shapes', () => {
  const byLine = (fl: string): ServerShape => CALLS.find((c) => c.file_line === fl)!;

  it("insert(...).select('*, material:materials(*)').single() returns the row with its material (lib/inventory/index.js:222)", async () => {
    const r = await runServer(byLine('lib/inventory/index.js:222'));
    expect(r.error).toBeNull();
    const row = r.data as { material_id: string; status: string; material: { id: string } | null };
    expect(row.status).toBe('draft');
    expect(row.material?.id).toBe(row.material_id);
  });

  it('the 3-embed nesting read: material object, jobs and sheets arrays (lib/inventory/index.js:205)', async () => {
    const material = await seedTarget(world, { id: 'm', file_line: '', kind: 'postgrest', operation: 'select', auth_role: 'staff', table: 'materials' }, 'admin');
    const sessionId = crypto.randomUUID();
    await seedRows(world, { nesting_sessions: [{ id: sessionId, material_id: material.id, status: 'draft', session_date: new Date().toISOString().slice(0, 10) }] });
    await seedRows(world, { nesting_session_jobs: [{ session_id: sessionId }, { session_id: sessionId }], nesting_session_sheets: [{ session_id: sessionId }] });
    const { data, error } = await world.serviceClient().from('nesting_sessions')
      .select('*, material:materials(*), jobs:nesting_session_jobs(*), sheets:nesting_session_sheets(*)')
      .eq('tenant_id', DEFAULT_TENANT_ID).order('created_at', { ascending: false }).limit(50);
    expect(error).toBeNull();
    const row = (data as Array<{ id: string; material: { id: string }; jobs: unknown[]; sheets: unknown[] }>).find((x) => x.id === sessionId)!;
    expect(row.material.id).toBe(material.id);
    expect([row.jobs.length, row.sheets.length]).toEqual([2, 1]);
  });

  it("contains('metadata', {url}) then insert: the second click finds the first (api/marketing.js:146-161)", async () => {
    const sb = world.serviceClient();
    const campaign = await seedTarget(world, { id: 'c', file_line: '', kind: 'postgrest', operation: 'select', auth_role: 'staff', table: 'marketing_campaigns' }, 'admin');
    const subscriber = await seedTarget(world, { id: 's', file_line: '', kind: 'postgrest', operation: 'select', auth_role: 'staff', table: 'marketing_subscribers' }, 'admin');
    const url = 'https://www.micronshub.eu/en/compat?utm=1';
    const click = async (): Promise<boolean> => {
      const { data: existing, error } = await sb.from('marketing_events').select('id').eq('campaign_id', campaign.id).eq('subscriber_id', subscriber.id).eq('event_type', 'clicked').contains('metadata', { url }).maybeSingle();
      expect(error).toBeNull();
      if (existing) return false;
      const ins = await sb.from('marketing_events').insert({ campaign_id: campaign.id, subscriber_id: subscriber.id, event_type: 'clicked', metadata: { url, sent_event_id: crypto.randomUUID() } });
      expect(ins.error).toBeNull();
      return true;
    };
    expect(await click()).toBe(true);
    expect(await click()).toBe(false);
    expect((await world.rows('marketing_events')).filter((e) => e.event_type === 'clicked')).toHaveLength(1);
  });

  it("count: 'exact', head: true answers the count and no rows (MCP tools)", async () => {
    const heads = RUNNABLE.filter((c) => c.file_line.startsWith('workers/ops/src/mcp/') && c.count?.head);
    for (const c of heads) {
      const r = await runServer(c);
      expect(r.error, c.id).toBeNull();
      expect(r.data, c.id).toBeNull();
      expect(r.count, c.id).toBeGreaterThan(0);
    }
  });
});

describe('the sitemap, the remote token check and the seams themselves', () => {
  it('api/sitemap.js reads as anon through the legacy origin on the site: published rows only, home and blog left out (F7-18)', async () => {
    const page = (slug: string, status: string, language = 'en') => ({ slug, language, status, title: `Compat ${slug}` });
    await seedRows(world, {
      content_pages: [page('cnc-machining', 'published'), page('cnc-machining', 'published', 'de'), page('home', 'published'), page('blog', 'published'), page('unfinished', 'draft')],
      articles: [
        { slug: 'compat-published', language: 'en', status: 'published', title: 'Published', content: '<p>x</p>' },
        { slug: 'compat-draft', language: 'en', status: 'draft', title: 'Draft', content: '<p>x</p>' },
      ],
    });
    const site = world.siteFetch({ localAuth: true });
    const get = async (fl: string): Promise<Array<Record<string, unknown>>> => {
      const res = await site(`${LEGACY}/rest/v1/${CALLS.find((c) => c.file_line === fl)!.path}`, { headers: { apikey: PUBLIC_ANON_KEY, Authorization: `Bearer ${PUBLIC_ANON_KEY}` } });
      expect(res.status, fl).toBe(200);
      return (await res.json()) as Array<Record<string, unknown>>;
    };
    expect((await get('api/sitemap.js:210')).map((r) => `${r.slug}/${r.language}`)).toEqual(['cnc-machining/de', 'cnc-machining/en']);
    expect((await get('api/sitemap.js:186')).map((r) => r.slug)).toEqual(['compat-published']);
    // the public sitemap objects of R2 on the same origin; an object that does not exist answers as Storage does
    // (400 with statusCode '404'), which api/sitemap.js treats as unavailable (!response.ok)
    const xml = sitemapObject('sitemap-complete.xml');
    const res = await site(`${LEGACY}/storage/v1/object/public/sitemaps/sitemap-complete.xml`);
    expect([res.status, await res.text()]).toEqual([200, xml]);
    const missing = await site(`${LEGACY}/storage/v1/object/public/sitemaps/sitemap-xx.xml`);
    expect([missing.ok, await missing.json()]).toEqual([false, { statusCode: '404', error: 'not_found', message: 'Object not found' }]);
  });

  it('the remote token check of the site gate (no AUTH_JWT_SECRET): the roles of each account; a signed-out session is refused (F7-14)', async () => {
    const fetchImpl = world.siteFetch({ localAuth: false });
    const cfg = { supabaseUrl: INTERNAL, anonKey: PUBLIC_ANON_KEY, fetchImpl };
    const staff = await verifySupabaseJwt(world.accounts.staff.accessToken, cfg);
    expect(staff).toEqual({ ok: true, user: { uid: world.accounts.staff.uid, email: world.accounts.staff.email, roles: ['sales_rep'] } });
    // sign the partner out everywhere, then its token is refused by /auth/v1/user
    const partner = await world.client('partner');
    expect((await partner.auth.signOut({ scope: 'global' })).error).toBeNull();
    expect(await verifySupabaseJwt(world.accounts.partner.accessToken, cfg)).toEqual({ ok: false, status: 401, code: 'unauthorized' });
  });

  it('the seams decide the principal: the anon key is never the service principal; the mail seam refuses it', async () => {
    const anon = { supabaseUrl: INTERNAL, apiKey: PUBLIC_ANON_KEY, bearer: PUBLIC_ANON_KEY };
    expect(await restRequest({ ...anon, fetchImpl: world.serviceFetch }, 'customers?select=id')).toMatchObject({ kind: 'ok', body: [] });
    expect(await restRequest({ ...anon, fetchImpl: world.siteFetch({ localAuth: true }) }, 'customers?select=id')).toMatchObject({ kind: 'ok', body: [] });
    expect(await restRequest({ ...anon, fetchImpl: world.mailFetch }, 'inbound_emails?select=id')).toMatchObject({ kind: 'client_error', status: 401 });
    // the same reads with the in-process key are the service principal's
    const service = { supabaseUrl: INTERNAL, apiKey: SERVICE_KEY, bearer: SERVICE_KEY };
    expect(await restRequest({ ...service, fetchImpl: world.serviceFetch }, 'customers?select=id')).toMatchObject({ kind: 'ok', body: [{ id: world.customerId }] });
    expect(await restRequest({ ...service, fetchImpl: world.siteFetch({ localAuth: false }) }, 'customers?select=id')).toMatchObject({ kind: 'ok', body: [{ id: world.customerId }] });
  });
});
