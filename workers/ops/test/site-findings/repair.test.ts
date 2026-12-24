// The fix loop of the site audit (roadmap WP 1.6) over the real engine, the migrated schema and the SQL that GitHub Actions
// writes: a broken link is found, repaired the next night and marked fixed by the audit after it; the limits, the flags,
// the queue of missing translations, the sitemap and the cache; what is left for the digest.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { findingsSql, packFindings } from '../../../../scripts/seo-audit/findings';
import { runSchedule } from '../../src/cron/run-schedule';
import { dbFromEnv } from '../../src/db/factory';
import type { Db } from '../../src/db/postgrest';
import type { OpsEnv } from '../../src/env';
import { pageOf, repairFor, SITE_CHECKS } from '../../src/site-findings/checks';
import { MAX_ATTEMPTS, MAX_PER_NIGHT, runSiteRepair, siteFindings, siteFindingsText } from '../../src/site-findings/repair';
import { TARGET_LANGS } from '../../src/content/languages';
import { agentBindings, agentPorts, FakeKV, FakeWorkflow, type AgentTestPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';

const id = (n: number) => `e1000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STEEL = id(101);
const ALU = id(102);
/** The audit of the first night, the repair job after it, the next audit. */
const AUDIT_1 = '2026-12-24T11:56:00.000Z';
const NIGHT = new Date('2026-12-25T04:10:00Z');
const AUDIT_2 = '2026-12-25T11:50:00.000Z';
const BROKEN = '<p>Compare <a href="/en/blog/steel-old" data-link="article:' + STEEL + '">steel</a> first.</p>';
const REPAIRED = BROKEN.replace('steel-old', 'steel-guide');

let sqlite: SqliteD1;
let flags: FakeKV;
let cache: FakeKV;
let sitemap: FakeWorkflow;
let env: OpsEnv;
let db: Db;
let ports: AgentTestPorts;
let now: Date;

const setFlag = (key: string, enabled: boolean, value: Record<string, unknown> = {}, mode = 'assist') => flags.setJson(key, { enabled, mode, value, rev: 1 });
const article = (n: number, language: string, slug: string, translation_id: string, content: string) => ({ id: id(n), title: slug, slug, language, status: 'published', translation_id, content });

beforeEach(async () => {
  sqlite = createSqliteDriver();
  flags = new FakeKV();
  cache = new FakeKV();
  sitemap = new FakeWorkflow();
  now = NIGHT;
  env = {
    ...opsEnv({ ...agentBindings({ FLAGS: flags as unknown as KVNamespace }), SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) }),
    DB: sqlite.d1, SEO_CACHE: cache as unknown as KVNamespace, SITEMAP: sitemap as unknown as OpsEnv['SITEMAP'],
  } as OpsEnv;
  db = dbFromEnv(env as never);
  ports = { ...agentPorts(), db, clock: { now: () => now } } as unknown as AgentTestPorts;
  setFlag('agent.site_repair', true);
  setFlag('agent.content_daily', true);
  await db.insert('articles', [article(1, 'en', 'steel-guide', STEEL, '<p>Steel.</p>'), article(2, 'en', 'alu-guide', ALU, BROKEN), article(3, 'de', 'alu-leitfaden', ALU, '<p>Alu.</p>')]);
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
});
afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

type Hit = [check: string, url: string, target?: string];
function audit(finished: string, found: Hit[], measured: string[] = Object.keys(SITE_CHECKS)): void {
  const hits = new Map<string, Array<[string, string]>>();
  for (const [check, url, target] of found) hits.set(check, [...(hits.get(check) ?? []), [url, target ?? '']]);
  sqlite.exec(findingsSql(packFindings(finished, hits, measured)));
}
const night = () => runSchedule(env, now.getTime(), { ports: ports as never, memo: new Set() });
const repair = () => runSiteRepair(env, now.toISOString().slice(0, 10), ports as never);
const found = () => sqlite.rows('SELECT check_name, url, repair, repair_attempts, repaired_at, fixed_at FROM site_findings ORDER BY check_name, url');
const body = (n: number) => sqlite.rows('SELECT content FROM articles WHERE id = ?', id(n))[0].content;
const DEAD: Hit = ['dead_links', '/en/blog/alu-guide', '/en/blog/steel-old'];

describe('two nights', () => {
  it('a broken internal link is found, repaired and marked fixed', async () => {
    cache.store.set('seo:v1:article:en:alu-guide', 'old');
    audit(AUDIT_1, [DEAD]);
    expect(found()).toMatchObject([{ check_name: 'dead_links', repair: null, fixed_at: null }]);

    const fired = (await night()).fired.find((f) => f.job === 'site-repair');
    expect(fired).toBeDefined();
    expect(body(2)).toBe(REPAIRED);
    expect(sqlite.rows('SELECT old_value, change_set FROM article_revisions')).toEqual([{ old_value: BROKEN, change_set: 'site-repair-2026-12-25' }]);
    expect(cache.store.has('seo:v1:article:en:alu-guide')).toBe(false);
    // Repaired is not fixed: that is for the next audit to say.
    expect(found()).toMatchObject([{ repair: 'links', repair_attempts: 1, fixed_at: null }]);
    expect(sqlite.rows("SELECT status, idempotency_key FROM agent_runs WHERE agent = 'site_repair'")).toEqual([{ status: 'succeeded', idempotency_key: 'site_repair:2026-12-25' }]);

    audit(AUDIT_2, []);
    expect(found()).toMatchObject([{ repair: 'links', fixed_at: '2026-12-25T11:50:00+00:00' }]);
    expect(siteFindingsText(await siteFindings(env, db, NIGHT, new Date('2026-12-25T16:30:00Z')))).toBe('Site check, fixed: 1');
  });

  it('with the flag off, as seeded, nothing is repaired', async () => {
    expect(sqlite.rows("SELECT enabled FROM feature_flags WHERE key = 'agent.site_repair'")).toEqual([{ enabled: 0 }]);
    setFlag('agent.site_repair', false);
    audit(AUDIT_1, [DEAD]);
    expect((await night()).fired.find((f) => f.job === 'site-repair')?.outcome).toBe('flag_off');
    expect(body(2)).toBe(BROKEN);
    expect(found()).toMatchObject([{ repair: null, repair_attempts: 0 }]);
  });
});

describe('the findings table', () => {
  it('a finding seen again keeps its first day; one that comes back starts anew', () => {
    audit(AUDIT_1, [DEAD]);
    audit(AUDIT_2, [DEAD]);
    const times = () => sqlite.rows('SELECT first_seen_at, last_seen_at, fixed_at FROM site_findings')[0];
    expect(times()).toEqual({ first_seen_at: '2026-12-24T11:56:00+00:00', last_seen_at: '2026-12-25T11:50:00+00:00', fixed_at: null });
    audit('2026-12-26T11:00:00Z', []);
    expect(times().fixed_at).toBe('2026-12-26T11:00:00+00:00');
    audit('2026-12-27T11:00:00Z', [DEAD]);
    expect(times()).toEqual({ first_seen_at: '2026-12-27T11:00:00+00:00', last_seen_at: '2026-12-27T11:00:00+00:00', fixed_at: null });
  });

  it('a check that was not measured, and a rerun of an old audit, change nothing', () => {
    audit(AUDIT_2, [DEAD]);
    audit('2026-12-26T11:00:00Z', [], []);
    audit(AUDIT_1, []);
    expect(found()).toMatchObject([{ fixed_at: null }]);
  });
});

describe('the other repairs', () => {
  it('a missing translation is requested once per language, never one that exists or is under way', async () => {
    await db.insert('article_retranslate_requests', { translation_id: ALU, language: 'fr', change_set: 'earlier', status: 'queued' });
    audit(AUDIT_1, [['all_languages', '/en/blog/alu-guide']]);
    const r = await repair();
    const asked = sqlite.rows("SELECT language, status FROM article_retranslate_requests WHERE change_set = 'site-repair-2026-12-25'");
    expect(asked.map((x) => x.language).sort()).toEqual(TARGET_LANGS.filter((l) => l !== 'de' && l !== 'fr').sort());
    expect(new Set(asked.map((x) => x.status))).toEqual(new Set(['pending']));
    expect(r.translate).toBe(asked.length);
  });

  it('a language whose request ended in a slug conflict is not requested again; one that failed otherwise is', async () => {
    await db.insert('article_retranslate_requests', [
      { translation_id: ALU, language: 'fr', change_set: 'earlier', status: 'failed', error: 'slug_conflict' },
      { translation_id: ALU, language: 'it', change_set: 'earlier', status: 'failed', error: 'GeminiCallError other 400' },
    ]);
    audit(AUDIT_1, [['all_languages', '/en/blog/alu-guide']]);
    await repair();
    const asked = sqlite.rows("SELECT language FROM article_retranslate_requests WHERE status = 'pending'").map((x) => x.language);
    expect(asked).not.toContain('fr');
    expect(asked).toContain('it');
  });

  it('while translation is not a step of the daily article, only the translation waits', async () => {
    setFlag('agent.content_daily', true, { steps: ['sitemap'] });
    audit(AUDIT_1, [['all_languages', '/en/blog/alu-guide'], DEAD]);
    expect(await repair()).toMatchObject({ translate: 0, links: 1, paused: 1 });
    expect(sqlite.rows('SELECT count(*) AS n FROM article_retranslate_requests')).toEqual([{ n: 0 }]);
    expect(found().find((f) => f.check_name === 'all_languages')).toMatchObject({ repair_attempts: 0 });
    expect((await siteFindings(env, db, new Date(AUDIT_1), NIGHT)).person).toEqual({ all_languages: 1 });
  });

  it('each requested language counts on the limit of the night', async () => {
    setFlag('agent.site_repair', true, { max_per_night: 4 });
    audit(AUDIT_1, [['all_languages', '/en/blog/alu-guide'], ['all_languages', '/en/blog/steel-guide']]);
    expect(await repair()).toMatchObject({ translate: 4, left: 1 });
    expect(sqlite.rows('SELECT count(*) AS n FROM article_retranslate_requests')).toEqual([{ n: 4 }]);
  });

  it('the sitemap is built again once, however many pages are missing', async () => {
    audit(AUDIT_1, [['sitemap_missing', '/en/blog/alu-guide'], ['sitemap_missing', '/de/blog/alu-leitfaden'], ['sitemap_bad', '/en/x']]);
    expect(await repair()).toMatchObject({ repaired: 3, sitemap: 1 });
    expect(sqlite.rows('SELECT count(*) AS n FROM site_findings WHERE repaired_at IS NOT NULL')).toEqual([{ n: 3 }]);
  });

  it('a page with an old state is only dropped from the cache, also while the daily article is off', async () => {
    setFlag('agent.content_daily', false);
    for (const k of ['seo:v1:cp:en:home', 'seo:v1:list:en', 'seo:v1:cp:de:home']) cache.store.set(k, 'old');
    audit(AUDIT_1, [['hreflang', '/en'], DEAD]);
    expect(await repair()).toMatchObject({ purge: 1, links: 0, paused: 1, failed: 0 });
    expect([...cache.store.keys()].filter((k) => k.startsWith('seo:'))).toEqual(['seo:v1:cp:de:home']);
    expect(body(2)).toBe(BROKEN);
    expect(found().find((f) => f.check_name === 'dead_links')).toMatchObject({ repair_attempts: 0 });
  });
});

describe('the cache', () => {
  /** Two articles in all languages, each with a dead link. */
  async function twoGroups(): Promise<void> {
    await db.insert('articles', [STEEL, ALU].flatMap((g, i) => TARGET_LANGS.filter((l) => i === 0 || l !== 'de').map((l, n) => article(200 + i * 20 + n, l, `g${i}-${l}`, g, '<p>x</p>'))));
    audit(AUDIT_1, [DEAD, ['dead_links', '/en/blog/steel-guide', '/en/x']]);
  }

  it('no key is deleted twice in a night, so the longest night stays below the limit of Workers KV', async () => {
    await twoGroups();
    const del = vi.spyOn(cache, 'delete');
    expect(await repair()).toMatchObject({ links: 2, failed: 0 });
    const keys = del.mock.calls.map((c) => String(c[0]));
    expect(new Set(keys).size).toBe(keys.length);
    // Per article 14 versions and their list; per night 14 lists of a language and the English index.
    expect(keys).toHaveLength(2 * 15 + 15);
    expect(MAX_PER_NIGHT * 15 + 15).toBeLessThan(1000);
  });

  it('only the repair whose key could not be deleted has failed', async () => {
    await twoGroups();
    const real = cache.delete.bind(cache);
    vi.spyOn(cache, 'delete').mockImplementation(async (k: string) => {
      if (k === 'seo:v1:article:en:alu-guide') throw new Error('kv');
      return real(k);
    });
    expect(await repair()).toMatchObject({ repaired: 1, links: 1, failed: 1 });
    expect(found().map((f) => f.repair_attempts)).toEqual([1, 1]);
  });
});

describe('the limits', () => {
  it('the rest waits for the next night', async () => {
    setFlag('agent.site_repair', true, { max_per_night: 1 });
    audit(AUDIT_1, [DEAD, ['hreflang', '/en']]);
    expect(await repair()).toMatchObject({ repaired: 1, left: 1 });
    expect(await repair()).toMatchObject({ repaired: 1, left: 0 });
  });

  it('not again before an audit has looked, at most three times, then a person', async () => {
    const gone: Hit = ['dead_links', '/en/blog/no-article', '/en/x'];
    for (let n = 1; n <= MAX_ATTEMPTS + 1; n++) {
      audit(new Date(NIGHT.getTime() + (n - 1) * 86_400_000 - 3_600_000).toISOString(), [gone]);
      now = new Date(NIGHT.getTime() + (n - 1) * 86_400_000);
      expect((await repair()).failed).toBe(n <= MAX_ATTEMPTS ? 1 : 0);
      expect((await repair()).failed).toBe(0);
      expect(found()).toMatchObject([{ repair_attempts: Math.min(n, MAX_ATTEMPTS) }]);
    }
    expect((await siteFindings(env, db, NIGHT, now)).person).toEqual({ dead_links: 1 });
  });

  it('old findings are left alone when no audit ran', async () => {
    audit('2026-12-20T11:00:00Z', [DEAD]);
    expect(await repair()).toMatchObject({ open: 1, repaired: 0 });
    expect(body(2)).toBe(BROKEN);
  });
});

describe('the digest', () => {
  it('names what a person has to look at, apart from what the night repairs', async () => {
    audit(AUDIT_1, [DEAD, ['h1', '/en'], ['h1', '/de'], ['cert', '/en/blog/alu-guide']]);
    const text = async () => siteFindingsText(await siteFindings(env, db, new Date(AUDIT_1), NIGHT));
    expect(await text()).toBe('Site check, needs a look: 3 (pages without one main heading 2, articles that claim a certificate 1)\nSite check, repaired at night: 1');
    setFlag('agent.site_repair', false);
    expect(await text()).toMatch(/^Site check, needs a look: 4 \(.*dead internal links 1.*\)$/);
  });

  it('does not promise a repair that waits for the daily article', async () => {
    audit(AUDIT_1, [DEAD, ['hreflang', '/en']]);
    for (const [enabled, mode] of [[false, 'assist'], [true, 'shadow']] as const) {
      setFlag('agent.content_daily', enabled, {}, mode);
      expect(siteFindingsText(await siteFindings(env, db, new Date(AUDIT_1), NIGHT))).toBe('Site check, needs a look: 1 (dead internal links 1)\nSite check, repaired at night: 1');
    }
  });

  it('says nothing without findings', async () => {
    expect(siteFindingsText(await siteFindings(env, db, new Date(AUDIT_1), NIGHT))).toBeNull();
  });
});

describe('the list of checks', () => {
  it('is that of the audit', () => {
    const source = readFileSync(new URL('../../../../scripts/seo-audit/audit.ts', import.meta.url), 'utf8');
    expect([...source.matchAll(/\{ key: '([a-z0-9_]+)', label:/g)].map((m) => m[1]).sort()).toEqual(Object.keys(SITE_CHECKS).sort());
  });

  it('chooses the repair by check and page', () => {
    expect(repairFor('dead_links', '/fi/blogi/x')).toBe('links');
    expect(repairFor('dead_links', '/en')).toBe('purge');
    expect(repairFor('all_languages', '/en')).toBeNull();
    expect(repairFor('h1', '/en/blog/x')).toBeNull();
    expect(repairFor('sitemap_size', '/sitemap-complete.xml')).toBe('sitemap');
    expect(repairFor('no_such_check', '/en')).toBeNull();
    expect(pageOf('https://example.com/')).toBeNull();
    expect(pageOf('/xx/blog/a')).toBeNull();
    expect(pageOf('/en/blog/%E0%A4%A')).not.toBeNull();
  });
});
