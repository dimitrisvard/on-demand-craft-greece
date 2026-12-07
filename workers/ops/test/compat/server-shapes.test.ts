// Conformance with the real client, server shapes (PHASE7_SPEC.md §5.4, P7R-10, P7R-11): every supabase-js and
// restRequest call of the server code that runs in the Workers (fixtures/server-call-shapes.json: api/*.js,
// api/_lib/*.js, lib/inventory/*.js, workers/ops/src/mcp/**, the site gate, routes/google-auth.ts,
// routes/marketing-webhook.ts, workers/mail/src/db.ts) runs as the service principal (the user for userRest) through
// the in-process fetch of the data plane:
//   - supabase-js chains through supabase-js 2.101.1 created as server code creates it (the in-process key);
//   - restRequest / serviceRest / userRest calls through the real restRequest of shared/src/auth/postgrest.ts;
//   - the inbound_emails calls of the mail Worker through its own inboundEmailExists / insertInboundEmail.
// Named cases: insert(...).select('*, material:materials(*)').single(), the 3-embed nesting read, contains('metadata',
// {url}) then insert (the second click finds the first), count exact head. A completeness test greps the source
// directories for `.from('`, `.rpc('` and `restRequest(`/`serviceRest(`/`userRest(` and fails on an occurrence
// without an entry (and on an entry whose line no longer holds the call).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TENANT_ID, PUBLIC_ANON_KEY } from '../../../shared/src/data/constants';
import { filterValue, restRequest } from '../../../shared/src/auth/postgrest';
import { inboundEmailExists, insertInboundEmail } from '../../../mail/src/db';
import serverShapes from './fixtures/server-call-shapes.json';
import { insertRow, runPostgrest, seedRows, seedTarget, type CallShape } from './chain';
import { createWorld, meta, SERVICE_KEY, type World } from './world';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const INTERNAL = 'https://data.microns.internal';

interface ServerShape extends CallShape {
  via: 'supabase-js' | 'restRequest' | 'serviceRest' | 'userRest' | 'fetch';
  principal: 'service' | 'user';
  path?: string; method?: string; prefer?: string; call?: string; arg_literals?: Record<string, unknown>;
}

const CALLS = (serverShapes as unknown as { calls: ServerShape[]; sources: string[] }).calls;
const SOURCES = (serverShapes as unknown as { sources: string[] }).sources;
const RUNNABLE = CALLS.filter((c) => c.kind !== 'wrapper_definition');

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
    path.join(ROOT, 'workers/ops/src/routes/google-auth.ts'),
    path.join(ROOT, 'workers/ops/src/routes/marketing-webhook.ts'),
  ].map((p) => path.relative(ROOT, p).split(path.sep).join('/')).sort();
}

function occurrences(): string[] {
  const out: string[] = [];
  for (const file of sourceFiles()) {
    const lines = readFileSync(path.join(ROOT, file), 'utf8').split('\n');
    lines.forEach((text, n) => {
      const hits = text.match(OCCURRENCE)?.length ?? 0;
      for (let i = 0; i < hits; i++) out.push(`${file}:${n + 1}`);
    });
  }
  return out;
}

describe('fixture: the server call shapes', () => {
  it('every occurrence in the server directories has an entry, and every entry still points at its call', () => {
    const found = occurrences();
    const listed = CALLS.filter((c) => c.via !== 'fetch').map((c) => c.file_line);
    expect([...found].sort()).toEqual([...listed].sort());
    expect(SOURCES).toEqual(sourceFiles());
    for (const c of CALLS.filter((x) => x.via === 'fetch')) {
      const [file, line] = c.file_line.split(':');
      expect(readFileSync(path.join(ROOT, file), 'utf8').split('\n')[Number(line) - 1], c.id).toContain('/rest/v1/inbound_emails');
    }
  });

  it('kinds and the named shapes of §5.4; shapes and code literals only', () => {
    const kinds: Record<string, number> = {};
    for (const c of CALLS) kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
    expect(kinds).toEqual({ postgrest: 205, rpc: 6, wrapper_definition: 4 });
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

async function runServer(c: ServerShape): Promise<Outcome> {
  if (c.kind === 'rpc' && c.via === 'supabase-js') {
    const res = await world.serviceClient().rpc(c.function!, await rpcArgs(c));
    return { error: res.error, data: res.data, count: null, target: null };
  }
  if (c.via === 'supabase-js') {
    const r = await runPostgrest(world, c, 'admin', { client: world.serviceClient() });
    return { error: r.error, data: r.data, count: r.count, target: r.target };
  }
  if (c.via === 'fetch') {
    const o = { supabaseUrl: INTERNAL, serviceRoleKey: SERVICE_KEY };
    if (c.call === 'inboundEmailExists') {
      const target = await seedTarget(world, c, 'admin');
      const found = await inboundEmailExists({ ...o, tenantId: String(target.tenant_id), messageIdSha256: String(target.message_id_sha256) }, world.serviceFetch, async () => undefined);
      return { error: found ? null : { message: 'not found' }, data: found, count: null, target };
    }
    const row = await insertRow(world, c, 'admin');
    const first = await insertInboundEmail({ ...o, row: row as never }, world.serviceFetch, async () => undefined);
    const again = await insertInboundEmail({ ...o, row: row as never }, world.serviceFetch, async () => undefined);
    return { error: first.status === 'inserted' && again.status === 'duplicate' ? null : { message: `${first.status}/${again.status}` }, data: [first, again], count: null, target: null };
  }
  // restRequest / serviceRest / userRest
  const user = c.principal === 'user';
  const cfg = user
    ? { supabaseUrl: INTERNAL, apiKey: PUBLIC_ANON_KEY, bearer: world.accounts.customer.accessToken, fetchImpl: world.serviceFetch }
    : { supabaseUrl: INTERNAL, apiKey: SERVICE_KEY, bearer: SERVICE_KEY, fetchImpl: world.serviceFetch };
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

describe('every server call shape through the in-process fetch', () => {
  for (const c of RUNNABLE) {
    it(`${c.id} ${c.via} ${c.table ?? c.function} ${c.operation ?? 'rpc'} (${c.file_line})`, async () => {
      const r = await runServer(c);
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
      if (c.operation === 'select' && r.target && c.result_shape === 'array' && c.via !== 'fetch') {
        expect((r.data as unknown[]).length, `${c.id} finds its row`).toBeGreaterThan(0);
      }
    });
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
