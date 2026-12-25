// The findings of the weekly translation check in site_findings (roadmap WP 7.6), over the real engine and the migrated
// schema: what is stored, what a later run may close, and that the nightly audit, the nightly repair and this check leave
// each other's rows alone. The site is a map of made-up pages; nothing is requested.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { findingsSql, packFindings } from '../../../../scripts/seo-audit/findings';
import { MAX_LINKS, runTranslationCheck, type CheckedRun, type StoredFinding } from '../../src/content/translation-check-run';
import type { SiteCheck } from '../../src/content/translation-check';
import { runSchedule } from '../../src/cron/run-schedule';
import { dbFromEnv } from '../../src/db/factory';
import type { Db } from '../../src/db/postgrest';
import type { OpsEnv } from '../../src/env';
import { PAGE_CHECKS, repairFor, SITE_CHECKS } from '../../src/site-findings/checks';
import { MAX_PER_CHECK, pageFindings } from '../../src/site-findings/record';
import { runSiteRepair, siteFindings, siteFindingsText } from '../../src/site-findings/repair';
import { agentBindings, agentPorts, FakeKV, type AgentTestPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';

const WEEK_1 = new Date('2026-12-29T05:10:00Z');
const WEEK_2 = new Date('2027-01-05T05:10:00Z');
const WEEK_3 = new Date('2027-01-12T05:10:00Z');
const T1 = '2026-12-29T05:10:00+00:00';
const T2 = '2027-01-05T05:10:00+00:00';
const T3 = '2027-01-12T05:10:00+00:00';
const ENGLISH = 'Send us your drawing and we check it with the team that makes the parts.';

let sqlite: SqliteD1;
let flags: FakeKV;
let env: OpsEnv;
let db: Db;
let origin: string;

beforeEach(() => {
  sqlite = createSqliteDriver();
  flags = new FakeKV();
  env = { ...opsEnv({ ...agentBindings({ FLAGS: flags as unknown as KVNamespace }), SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) }), DB: sqlite.d1 } as OpsEnv;
  origin = env.SITE_ORIGIN.replace(/\/+$/, '');
  db = dbFromEnv(env as never);
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
});
afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const rows = () => sqlite.rows('SELECT check_name, url, target_url, first_seen_at, last_seen_at, fixed_at FROM site_findings ORDER BY check_name, url, target_url');
const open = () => sqlite.rows('SELECT check_name, url, target_url FROM site_findings WHERE fixed_at IS NULL ORDER BY check_name, url, target_url').map((r) => `${r.check_name} ${r.url} ${r.target_url}`.trim());

/** A run that read these pages with every check. */
function run(at: Date, pages: string[], found: Array<[SiteCheck, string, string?]>, unsure: Array<[string, string]> = []): CheckedRun {
  const read = pages.map((p) => origin + p);
  return {
    at,
    read: { english_leftover: read, decimal_separator: read, unit: read, link_broken: read, page_status: read },
    unsure: unsure.map(([url, target]) => ({ url: origin + url, target: origin + target })),
    findings: found.map(([check, url, target]): StoredFinding => ({ check, url: origin + url, target: target ? origin + target : '' })),
  };
}
const record = (r: CheckedRun) => pageFindings(db, `${origin}/`).record(r);

describe('the store', () => {
  it('a finding seen again is one row; it is fixed only when its page was read', async () => {
    await record(run(WEEK_1, ['/de', '/de/a'], [['unit', '/de/a'], ['link_broken', '/de/a', '/de/x']]));
    await record(run(WEEK_2, ['/de', '/de/a'], [['unit', '/de/a'], ['link_broken', '/de/a', '/de/x']]));
    const row = { first_seen_at: T1, last_seen_at: T2, fixed_at: null };
    expect(rows()).toEqual([{ check_name: 'link_broken', url: '/de/a', target_url: '/de/x', ...row }, { check_name: 'unit', url: '/de/a', target_url: '', ...row }]);

    await record(run(WEEK_3, ['/de', '/de/b'], []));
    expect(rows().map((r) => r.fixed_at)).toEqual([null, null]);
    await record(run(WEEK_3, ['/de/a'], [], [['/de/a', '/de/x']]));
    expect(rows().map((r) => r.fixed_at)).toEqual([null, T3]);
  });

  it('one that comes back after it was fixed starts anew; a late run of an old week changes nothing', async () => {
    await record(run(WEEK_1, ['/de/a'], [['unit', '/de/a']]));
    await record(run(WEEK_2, ['/de/a'], []));
    await record(run(WEEK_3, ['/de/a'], [['unit', '/de/a']]));
    const now = [{ check_name: 'unit', url: '/de/a', target_url: '', first_seen_at: T3, last_seen_at: T3, fixed_at: null }];
    expect(rows()).toEqual(now);
    await record(run(WEEK_1, ['/de/a'], []));
    expect(rows()).toEqual(now);
  });

  it('many findings: stored in several statements, limited per check, and a check over the limit closes nothing', async () => {
    const pages = Array.from({ length: MAX_PER_CHECK + 5 }, (_, i) => `/de/p${String(i).padStart(3, '0')}`);
    await record(run(WEEK_1, ['/de/old', '/de/z'], [['unit', '/de/old'], ['page_status', '/de/z']]));
    await record(run(WEEK_2, [...pages, '/de/old', '/de/z'], pages.map((p) => ['unit', p])));
    expect(open()).toHaveLength(MAX_PER_CHECK + 1);
    expect(open()).toContain('unit /de/old');
    await record(run(WEEK_3, [...pages, '/de/old'], []));
    expect(open()).toEqual([]);
  });

  it('only addresses of this site are stored', async () => {
    const r = run(WEEK_1, ['/de'], [['unit', '/de/a b'], ['link_broken', '/de', '/de/x\ny']]);
    await record({ ...r, findings: [...r.findings, { check: 'unit', url: 'https://other.test/de', target: '' }, { check: 'unit', url: `${origin}//other.test`, target: '' }] });
    expect(rows()).toEqual([]);
  });
});

describe('next to the nightly audit', () => {
  const audit = (finished: string, hits: Array<[string, string]>) =>
    sqlite.exec(findingsSql(packFindings(finished, new Map(hits.map(([check, url]) => [check, [[url, '']] as Array<[string, string]>])), Object.keys(SITE_CHECKS))));

  it('the two lists share no check name', () => {
    expect(Object.keys(PAGE_CHECKS).filter((c) => c in SITE_CHECKS)).toEqual([]);
  });

  it('neither closes a finding of the other', async () => {
    await record(run(WEEK_1, ['/de'], [['unit', '/de']]));
    audit('2026-12-30T11:00:00Z', [['h1', '/de']]);
    expect(open()).toEqual(['h1 /de', 'unit /de']);
    await record(run(WEEK_2, ['/de'], []));
    expect(open()).toEqual(['h1 /de']);
    await record(run(WEEK_3, ['/de'], [['unit', '/de']]));
    audit('2027-01-13T11:00:00Z', []);
    expect(open()).toEqual(['unit /de']);
  });

  it('the nightly repair neither counts nor tries them; the digest lists them for a person', async () => {
    await record(run(WEEK_1, ['/de'], [['link_broken', '/de', '/de/x'], ['english_leftover', '/de']]));
    audit('2026-12-29T11:00:00Z', [['h1', '/de']]);
    for (const key of ['agent.site_repair', 'agent.content_daily']) flags.setJson(key, { enabled: true, mode: 'assist', value: {}, rev: 1 });
    const now = new Date('2026-12-30T04:10:00Z');
    const ports = { ...agentPorts(), db, clock: { now: () => now } } as unknown as AgentTestPorts;
    for (const check of Object.keys(PAGE_CHECKS)) expect(repairFor(check, '/en/blog/x')).toBeNull();
    expect(await runSiteRepair(env, '2026-12-30', ports as never)).toMatchObject({ open: 1, repaired: 0, failed: 0, left: 0, paused: 0 });
    expect(sqlite.rows('SELECT count(*) AS n FROM site_findings WHERE repair IS NOT NULL OR repaired_at IS NOT NULL OR repair_attempts > 0')).toEqual([{ n: 0 }]);
    expect(siteFindingsText(await siteFindings(env, db, WEEK_1, now)))
      .toBe('Site check, needs a look: 3 (translated pages with English text 1, pages without one main heading 1, links that do not open 1)');
  });
});

describe('the weekly run with the store', () => {
  let site: Record<string, string | number>;
  let sitemap: string[];
  const page = (body: string) => `<!doctype html><html><head><title>Titel</title></head><body>${body}</body></html>`;
  const link = (...paths: string[]) => paths.map((p) => `<a href="${p}">x</a>`).join('');
  const fetchStub = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const answer = site[String(input).slice(origin.length)] ?? 404;
    if (answer === 0) throw new Error('no answer');
    return typeof answer === 'number' ? new Response(null, { status: answer }) : new Response(init?.method === 'HEAD' ? null : answer);
  }) as typeof fetch;
  const withSitemap = () => ({ ...env, STORAGE_FILES: { get: async () => ({ text: async () => sitemap.map((p) => `<loc>${origin}${p}</loc>`).join('') }) } }) as unknown as OpsEnv;
  const week = (at: Date) => runTranslationCheck(withSitemap(), { at, fetch: fetchStub, findings: pageFindings(db, origin) });

  beforeEach(() => {
    // Two turns of eleven pages: /de/s00 is in the sample of one week and not in that of the next.
    sitemap = ['/de', ...Array.from({ length: 22 }, (_, i) => `/de/s${String(i).padStart(2, '0')}`)];
    site = Object.fromEntries(sitemap.map((p) => [p, page('<p>gut</p>')]));
  });

  it('stores addresses and no text, and reads a page with an open finding again the week after', async () => {
    for (const p of sitemap.slice(1)) site[p] = page(`<p>${ENGLISH}</p>`);
    expect(await week(WEEK_1)).toMatchObject({ pages: 12, found: 11 });
    expect(JSON.stringify(sqlite.rows('SELECT * FROM site_findings'))).not.toContain('drawing');
    const first = open();
    for (const p of sitemap) site[p] = page('<p>gut</p>');
    expect(await week(WEEK_2)).toMatchObject({ pages: 23, found: 0 });
    expect(first).toHaveLength(11);
    expect(open()).toEqual([]);
  });

  it('a broken menu link is stored for the home page only; it is closed when the link works, not when nobody answers', async () => {
    for (const p of sitemap) site[p] = page(link('/de/gone', ...(p === '/de' ? [] : ['/de/other'])));
    site['/de/other'] = page('');
    await week(WEEK_1);
    expect(open()).toEqual(['link_broken /de /de/gone']);
    site['/de/gone'] = 0;
    await week(WEEK_2);
    expect(open()).toEqual(['link_broken /de /de/gone']);
    site['/de/gone'] = page('');
    await week(WEEK_3);
    expect(open()).toEqual([]);
  });

  it('links beyond the limit of a run stay open; the target of an open finding is asked first', async () => {
    const many = Array.from({ length: MAX_LINKS }, (_, i) => `/de/a${i}`);
    for (const p of many) site[p] = 200;
    site['/de'] = page(link('/de/zz'));
    await week(WEEK_1);
    expect(open()).toEqual(['link_broken /de /de/zz']);
    site['/de'] = page(link(...many, '/de/zy', '/de/zz'));
    expect(await week(WEEK_2)).toMatchObject({ links: MAX_LINKS, links_left_out: 2 });
    expect(rows()).toMatchObject([{ target_url: '/de/zz', last_seen_at: T2, fixed_at: null }]);
  });

  it('a page that does not open is closed once it is gone from the sitemap as well, not before', async () => {
    site['/de'] = 404;
    await week(WEEK_1);
    await week(WEEK_2);
    expect(open()).toEqual(['page_status /de']);
    sitemap = ['/de/home', ...sitemap.slice(1)];
    site['/de/home'] = page('');
    await week(WEEK_3);
    expect(open()).toEqual([]);
  });

  it('the schedule passes the store in: Tuesday 05:10 UTC, with the flag on', async () => {
    flags.setJson('agent.translation_check', { enabled: true, mode: 'assist', value: {}, rev: 1 });
    site['/de'] = page(`<p>${ENGLISH}</p>`);
    vi.stubGlobal('fetch', fetchStub);
    const ports = { ...agentPorts(), db, clock: { now: () => WEEK_1 } } as unknown as AgentTestPorts;
    const fired = (await runSchedule(withSitemap(), WEEK_1.getTime(), { ports: ports as never, memo: new Set() })).fired.find((f) => f.job === 'translation-check');
    expect(fired?.outcome).toBe('created');
    expect(rows()).toEqual([{ check_name: 'english_leftover', url: '/de', target_url: '', first_seen_at: T1, last_seen_at: T1, fixed_at: null }]);
    expect(sqlite.rows("SELECT status FROM agent_runs WHERE agent = 'translation_check'")).toEqual([{ status: 'succeeded' }]);
  });
});
