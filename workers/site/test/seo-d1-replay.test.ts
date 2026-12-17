// SEO replay on D1 (PHASE7_SPEC.md §5.6): the SEO handler gives the same documents when its reads are answered by
// the Phase 7 engine over D1 instead of the recorded REST answers.
//
//   1. The rows behind test/fixtures/seo/rest.json are reconstructed from the recorded bodies: each row carries the
//      columns its query selected plus the columns its eq filters fixed (language, status, slug, translation_id);
//      rows of the same (slug, language) are merged; every other NOT NULL column gets a synthetic value. Rows are
//      inserted in an order that keeps every unordered answer in its recorded order (insertion order is the order
//      of a read without `order`).
//   2. Every recorded URL, re-addressed to the in-process origin, is answered by handleRest as the anonymous
//      principal and must equal the recorded body (after JSON.parse) with the recorded status.
//   3. Every case of cases.json runs createSeoHandler({ fetch: createDataFetch(<the site's in-process handler>) })
//      and must give the HTML, status and headers of the fixture-backed run byte for byte, asking the same URLs.
//      A case's overrides (forced missing rows, patched columns) are applied to the D1 answer exactly as the fixture
//      applies them to the recorded one.
// The fixtures and the SEO harness are unchanged; nothing here reaches the network.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeValue } from '../../shared/src/data/codec';
import { INTERNAL_DATA_ORIGIN, LEGACY_DATA_ORIGINS } from '../../shared/src/data/constants';
import { createEngine } from '../../shared/src/data/engine';
import { createDataFetch } from '../../shared/src/data/inprocess';
import { handleRest } from '../../shared/src/data/rest';
import { SCHEMA } from '../../shared/src/data/schema.generated';
import type { ColumnMeta, SqlDriver, SqlValue, TableMeta } from '../../shared/src/data/types';
import restRaw from './fixtures/seo/rest.json?raw';
import { createSiteDataHandler } from '../src/data/inprocess';
import type { SiteDataEnv } from '../src/data/env';
import { createSeoHandler } from '../src/seo/handler';
import { CASES, DUMMY_KEY, firstDiff, REST_PREFIX, runWorker, SUPABASE_URL, type Override } from './helpers/seo-harness';

/** The node:sqlite D1 stand-in, loaded by a computed specifier (the site typechecks without Node types). */
interface SqliteD1 { readonly driver: SqlDriver; readonly d1: D1Database; exec(sql: string): void; rows(sql: string, ...p: SqlValue[]): Array<Record<string, SqlValue>>; close(): void }
const SQLITE_HELPER = new URL('../../shared/test/helpers/sqlite-driver.ts', (import.meta as unknown as { url: string }).url).pathname;
const { createSqliteDriver } = (await import(/* @vite-ignore */ SQLITE_HELPER)) as { createSqliteDriver(): SqliteD1 };

interface Recorded { status: number; body: unknown }
const REST: Record<string, Recorded> = JSON.parse(restRaw) as Record<string, Recorded>;
/** Columns that identify a row of the three SEO tables (their unique key). */
const IDENTITY = ['slug', 'language'];
/** Stored for rows whose created_at no answer shows: older than every recorded one, so no ordered list changes. */
const OLDEST = '2000-01-01T00:00:00+00:00';
const SERVICE_KEY = 's'.repeat(48);

interface Rebuilt { table: string; key: string; values: Record<string, unknown>; seen: number }

function parsed(url: string): { table: string; params: URLSearchParams; path: string } {
  expect(url.startsWith(REST_PREFIX), url).toBe(true);
  const u = new URL(url);
  return { table: u.pathname.slice('/rest/v1/'.length), params: u.searchParams, path: u.pathname + u.search };
}

/** The columns an answer's rows are known to hold because the query fixed them with eq. */
function eqColumns(params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of params) {
    if (['select', 'order', 'limit', 'offset', 'or'].includes(name)) continue;
    if (value.startsWith('eq.')) out[name] = value.slice(3);
  }
  return out;
}

/** Rows of every SEO table, merged by (slug, language), and the insertion order that keeps unordered answers. */
function rebuild(): Map<string, Rebuilt[]> {
  const rows = new Map<string, Rebuilt>();
  const edges: Array<[string, string]> = [];
  let seen = 0;
  for (const [url, recorded] of Object.entries(REST)) {
    const { table, params } = parsed(url);
    if (!Array.isArray(recorded.body)) continue;
    const fixed = eqColumns(params);
    const keys: string[] = [];
    for (const row of recorded.body as Array<Record<string, unknown>>) {
      const values = { ...fixed, ...row };
      for (const c of IDENTITY) expect(values[c], `${table} row without ${c} in ${url}`).toBeTypeOf('string');
      const key = `${table}|${IDENTITY.map((c) => String(values[c])).join('|')}`;
      const existing = rows.get(key);
      if (existing) {
        for (const [col, v] of Object.entries(values)) {
          if (col in existing.values) expect(existing.values[col], `${key}.${col} differs between answers`).toEqual(v);
          else existing.values[col] = v;
        }
      } else rows.set(key, { table, key, values, seen: seen++ });
      keys.push(key);
    }
    if (!params.has('order')) for (let i = 1; i < keys.length; i++) edges.push([keys[i - 1], keys[i]]);
  }
  // Stable topological order: a row before every row an unordered answer listed after it.
  const after = new Map<string, Set<string>>();
  const indegree = new Map<string, number>([...rows.keys()].map((k) => [k, 0]));
  for (const [a, b] of edges) {
    if (!after.has(a)) after.set(a, new Set());
    if (after.get(a)!.has(b)) continue;
    after.get(a)!.add(b);
    indegree.set(b, (indegree.get(b) ?? 0) + 1);
  }
  const ready = [...rows.values()].filter((r) => indegree.get(r.key) === 0).sort((x, y) => x.seen - y.seen);
  const ordered: Rebuilt[] = [];
  while (ready.length) {
    const next = ready.shift()!;
    ordered.push(next);
    for (const b of after.get(next.key) ?? []) {
      indegree.set(b, indegree.get(b)! - 1);
      if (indegree.get(b) === 0) {
        ready.push(rows.get(b)!);
        ready.sort((x, y) => x.seen - y.seen);
      }
    }
  }
  expect(ordered.length, 'the unordered answers must agree on one insertion order').toBe(rows.size);
  const byTable = new Map<string, Rebuilt[]>();
  for (const r of ordered) byTable.set(r.table, [...(byTable.get(r.table) ?? []), r]);
  return byTable;
}

function synthetic(col: ColumnMeta, table: string, n: number): SqlValue {
  switch (col.kind) {
    case 'uuid': return crypto.randomUUID();
    case 'int': case 'bigint': case 'real': case 'bool': return 0;
    case 'timestamptz': return OLDEST;
    case 'date': return OLDEST.slice(0, 10);
    case 'json': return '{}';
    case 'text_array': case 'int_array': case 'uuid_array': return '[]';
    case 'enum': return col.enumValues?.[0] ?? '';
    default: return `${table} ${col.name} ${n}`;
  }
}

/** One INSERT per row, columns given plus the defaults and synthetic NOT NULL values; rows in rebuild() order. */
function insertRows(db: SqliteD1, byTable: Map<string, Rebuilt[]>): void {
  for (const [table, list] of byTable) {
    const meta: TableMeta = SCHEMA.tables[table];
    expect(meta, `table ${table} in the generated schema`).toBeDefined();
    list.forEach((r, n) => {
      for (const col of Object.keys(r.values)) expect(meta.columns.some((c) => c.name === col), `${table}.${col}`).toBe(true);
      const cols: string[] = [];
      const params: SqlValue[] = [];
      for (const col of meta.columns) {
        let v: SqlValue | undefined;
        if (col.name in r.values) v = encodeValue(col, r.values[col.name]);
        else if (col.name === 'created_at') v = OLDEST;
        else if (col.default?.kind === 'uuid') v = crypto.randomUUID();
        else if (col.default?.kind === 'now') v = OLDEST;
        else if (col.default?.kind === 'literal') v = encodeValue(col, col.default.json);
        else if (!col.nullable) v = synthetic(col, table, n);
        if (v === undefined) continue;
        cols.push(`"${col.name}"`);
        params.push(v);
      }
      db.rows(`INSERT INTO "${table}" (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) RETURNING 1 AS ok`, ...params);
    });
  }
}

/** The answer the fixture gives a URL after a case's overrides (FixtureFetch semantics), here applied to D1's answer. */
function applyOverride(url: string, status: number, body: unknown, overrides: Override[] | undefined): { status: number; body: unknown } {
  const ov = overrides?.find((o) => url.includes(o.match));
  if (!ov) return { status, body };
  let out = body;
  if ('body' in ov) out = ov.body;
  if (ov.patchRows && Array.isArray(out)) out = out.map((r: Record<string, unknown>) => ({ ...r, ...ov.patchRows }));
  return { status: ov.status ?? status, body: out };
}

let db: SqliteD1;

beforeEach(() => {
  db = createSqliteDriver();
  insertRows(db, rebuild());
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  db.close();
  vi.restoreAllMocks();
});

function siteEnv(): SiteDataEnv {
  return { DB: db.d1, SUPABASE_URL, SUPABASE_ANON_KEY: DUMMY_KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, SITE_ORIGIN: 'https://www.micronshub.eu' } as unknown as SiteDataEnv;
}

describe('rows rebuilt from the recorded answers', () => {
  it('covers the three SEO tables and the legacy origin the recordings use', () => {
    expect(SUPABASE_URL).toBe(LEGACY_DATA_ORIGINS[0]);
    const counts = db.rows("SELECT 'articles' AS t, count(*) AS n FROM articles UNION ALL SELECT 'content_pages', count(*) FROM content_pages UNION ALL SELECT 'service_pages', count(*) FROM service_pages");
    for (const { n } of counts) expect(Number(n)).toBeGreaterThan(0);
    // 53: the blog list URLs of rebuild Phase 2 item 8 (four languages and the English index) replace the two
    // limit=10 lists. 54: the French list the service page fr case reads for its guides (SEO work order Phase 6.2).
    // 56: the Danish and Italian lists the home da and it cases read for their newest guides (Phase 5 parity).
    expect(Object.keys(REST)).toHaveLength(56);
  });
});

describe('every recorded URL answered by handleRest as anon on D1 (§5.6)', () => {
  for (const [url, recorded] of Object.entries(REST)) {
    const { path } = parsed(url);
    it(decodeURIComponent(path).slice(0, 160), async () => {
      const engine = createEngine({ driver: db.driver });
      const request = new Request(`${INTERNAL_DATA_ORIGIN}${path}`, { headers: { apikey: DUMMY_KEY, authorization: `Bearer ${DUMMY_KEY}` } });
      const res = await handleRest(request, new URL(request.url).pathname.slice('/rest/v1/'.length), { engine, principal: { kind: 'anon' } });
      const text = await res.text();
      expect(res.status, text).toBe(recorded.status);
      expect(JSON.parse(text)).toEqual(recorded.body);
    });
  }
});

describe('SEO documents from D1 equal the fixture-backed documents byte for byte (§5.6)', () => {
  for (const c of CASES) {
    it(`${c.name}: ${c.path}`, async () => {
      const fixtureRun = await runWorker(c.path, { overrides: c.overrides });
      expect(fixtureRun.fixture.unknown).toEqual([]);

      const asked: string[] = [];
      const data = createDataFetch(
        { handler: createSiteDataHandler(siteEnv()), serviceKey: () => SERVICE_KEY, force: true },
        async (input) => { throw new Error(`not a data URL: ${String(input)}`); },
      );
      const d1Fetch = async (input: string, init?: RequestInit): Promise<Response> => {
        const headers = new Headers(init?.headers);
        asked.push(`${input} | apikey=${headers.get('apikey')} | authorization=${headers.get('authorization')}`);
        const res = await data(input, init);
        const body: unknown = await res.json();
        const answer = applyOverride(input, res.status, body, c.overrides);
        return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json' } });
      };
      const d1Run = await runWorker(c.path, { overrides: c.overrides, handler: createSeoHandler({ fetch: d1Fetch }) });
      expect(d1Run.fixture.calls, 'the D1 run reaches no recorded answer').toEqual([]);
      expect([...asked].sort()).toEqual([...fixtureRun.fixture.calls].sort());

      if (c.expect === 'null') {
        expect(fixtureRun.result).toBeNull();
        expect(d1Run.result).toBeNull();
        return;
      }
      const a = fixtureRun.outcome!;
      const b = d1Run.outcome!;
      expect(b.status).toBe(a.status);
      expect(b.headers).toEqual(a.headers);
      expect(firstDiff(a.body, b.body)).toBeNull();
    });
  }
});
