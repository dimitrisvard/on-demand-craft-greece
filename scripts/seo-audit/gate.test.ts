// The gate and the findings of the SEO audit (roadmap WP 1.6): which numbers turn a run red, what goes into D1, and the
// audit itself against a small local site, healthy and with a broken link. Run: npm run seo:audit:test

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { address, findingsSql, findingsStatements, MAX_PER_CHECK, packFindings, sqlText, STATEMENT_BYTES, type FindingsFile } from './findings.ts';
import { previewProblems, readBaseline, regressions, sitemapMinimum, type Check } from './gate.ts';

const check = (key: string, bad: number): Check => ({ key, label: key, value: bad, target: 0, ok: bad === 0, bad });
const BASE = { at_target: ['dead_links'], limits: { og_image: 3 }, sitemap_urls: 100 };

test('only a check worse than recorded is a regression', () => {
  assert.deepEqual(regressions([check('dead_links', 0), check('og_image', 3), check('desc_articles', 50)], BASE), []);
  assert.deepEqual(regressions([check('dead_links', 0), check('og_image', 1)], BASE), []);
  assert.deepEqual(regressions([check('dead_links', 1), check('og_image', 4)], BASE).map((r) => [r.key, r.bad, r.limit]), [['dead_links', 1, 0], ['og_image', 4, 3]]);
});

test('a recorded check that is no longer measured, or has no number, is a regression', () => {
  assert.deepEqual(regressions([check('og_image', 0)], BASE).map((r) => r.key), ['dead_links']);
});

test('a baseline that would let every run pass is refused', () => {
  for (const bad of [null, {}, { at_target: [], sitemap_urls: 5 }, { at_target: ['a'] }, { at_target: ['a'], sitemap_urls: 5, limits: { a: 'many' } }]) assert.throws(() => readBaseline(bad), /baseline/);
  const recorded = readBaseline(JSON.parse(readFileSync(new URL('./baseline.json', import.meta.url), 'utf8')));
  assert.equal(recorded.limits.og_image, 0);
  assert.equal(sitemapMinimum({ sitemap_urls: 3402 }), 3061);
});

test('preview pictures: the language versions of one article may share one, other pages may not', () => {
  const page = (url: string, ogImage: string | null, group = url) => ({ url, ogImage, group });
  assert.deepEqual(previewProblems([page('/en/blog/a', 'p1', 'a'), page('/de/blog/a', 'p1', 'a'), page('/en', 'home')]), []);
  assert.deepEqual(previewProblems([page('/en/blog/a', 'p1', 'a'), page('/en/blog/b', 'p1', 'b'), page('/en', null), page('/de', 'x')]), ['/en/blog/a', '/en/blog/b', '/en']);
});

const T = '2026-12-24T11:56:00.000Z';
const file = (o: Partial<FindingsFile>): FindingsFile => ({ finished: T, complete: [], findings: [], ...o });

test('addresses: paths and web addresses only', () => {
  assert.equal(address("/en/o'neil"), "/en/o'neil");
  assert.equal(address('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  for (const bad of ['', 'en/x', '//evil.example/x', '/a b', '/a\nb', '/a\u0000', 'javascript:alert(1)', 'https://user:pw@example.com/', `/${'x'.repeat(700)}`, 7, null]) assert.equal(address(bad), null);
});

test('SQL: values are quoted, a bad row is left out and its check fixes nothing', () => {
  assert.equal(sqlText("a'); DROP TABLE x;--"), "'a''); DROP TABLE x;--'");
  const sql = findingsSql(file({
    complete: ['dead_links', 'h1', "x'y"],
    findings: [{ check: 'dead_links', url: "/en/a');DELETE", target: '/en/b' }, { check: 'h1', url: 'no path', target: '' }, { check: "x'y", url: '/en', target: '' }],
  }));
  assert.match(sql, /\('dead_links', '\/en\/a''\);DELETE', '\/en\/b', '2026-12-24T11:56:00\+00:00'/);
  assert.doesNotMatch(sql, /no path|x'y/);
  assert.match(sql, /"check_name" IN \('dead_links'\)/);
  assert.throws(() => findingsSql(file({ finished: 'now' })));
});

test('a check with more findings than are stored never counts as complete', () => {
  const many = Array.from({ length: MAX_PER_CHECK + 1 }, (_, i): [string, string] => [`/en/${i}`, '']);
  const f = packFindings(T, new Map([['h1', many], ['hreflang', [['/a', ''], ['/a', '']]]]), ['h1', 'hreflang']);
  assert.deepEqual(f.complete, ['hreflang']);
  assert.equal(f.findings.length, MAX_PER_CHECK + 1);
});

test('statements: none too long for one command, nothing lost, fixed_at only after every insert', () => {
  const findings = Array.from({ length: 900 }, (_, i) => ({ check: 'dead_links', url: `/en/${i}/${"'".repeat(i % 500)}`, target: `/el/${'\u00e4'.repeat(i % 500)}` }));
  const all = findingsStatements(file({ complete: ['dead_links'], findings }));
  for (const s of all) assert.ok(Buffer.byteLength(s) <= STATEMENT_BYTES);
  const kinds = all.map((s) => s.split(' ')[0]);
  assert.ok(kinds.filter((k) => k === 'INSERT').length > 1);
  assert.deepEqual(kinds.slice(-2), ['UPDATE', 'DELETE']);
  assert.ok(kinds.slice(0, -2).every((k) => k === 'INSERT'));
  assert.equal(all.join('\n').match(/^\('dead_links'/gm)?.length, 900);
});

test('the workflow never imports a file into the live database (it answers no query during an import)', () => {
  const yml = readFileSync(new URL('../../.github/workflows/seo-audit.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(yml, /d1 execute[^\n]*--file/);
  assert.match(yml, /d1 execute microns-db --remote --command "\$sql"/);
});

// ----- the audit itself -----

function page(origin: string, path: string, links: string[]): string {
  const d = 'A description that is long enough for the audit, with a full sentence about parts, materials, lead times and quality.';
  return `<!doctype html><html lang="en"><head><title>Page ${path} | Microns Hub</title><meta name="description" content="${d}"><link rel="canonical" href="${origin}${path}"><meta property="og:image" content="${origin}/og${path}.png"></head><body><main><h1>Page</h1>${links.map((l) => `<a href="${l}">x</a>`).join(' ')}</main></body></html>`;
}

async function audit(pages: Record<string, string[]>): Promise<{ code: number | null; out: string; read: (f: string) => Record<string, unknown> & string }> {
  let origin = '';
  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/sitemap-complete.xml') return void res.end(`<urlset>${Object.keys(pages).map((p) => `<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>`);
    const links = pages[path];
    res.writeHead(links ? 200 : 404, { 'content-type': 'text/html' });
    res.end(links ? page(origin, path, links) : 'not found');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const dir = mkdtempSync(join(tmpdir(), 'seo-audit-'));
  try {
    const baseline = join(dir, 'baseline.json');
    writeFileSync(baseline, JSON.stringify({ at_target: ['sitemap_size', 'server_errors', 'unknown_404', 'dead_links', 'canonical_count'], limits: { og_image: 0 }, sitemap_urls: 2 }));
    const child = spawn(process.execPath, [fileURLToPath(new URL('./audit.ts', import.meta.url)), '--base', origin, '--out', dir, '--strict', baseline, '--recheck-ms', '1'], { env: { ...process.env, NO_PROXY: '*' } });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.stderr.on('data', (c) => (out += c));
    const code = await new Promise<number | null>((r) => child.on('close', r));
    const files = Object.fromEntries(['gate.json', 'findings.json', 'summary.md'].map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
    return { code, out, read: (f) => (f.endsWith('.json') ? JSON.parse(files[f]) : files[f]) };
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a site as recorded passes, although other checks are open', async () => {
  const r = await audit({ '/en': ['/en/quote'], '/en/quote': ['/en'] });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.read('gate.json').regressed, []);
  assert.match(r.read('summary.md'), /\*\*open\*\*/);
});

test('a broken link fails the run and is named in the summary, gate.json and findings.json', async () => {
  const r = await audit({ '/en': ['/en/quote', '/en/gone'], '/en/quote': ['/en'] });
  assert.equal(r.code, 1, r.out);
  const gate = r.read('gate.json') as unknown as { regressed: Array<{ key: string; bad: number; examples: string[] }> };
  assert.deepEqual(gate.regressed.map((x) => [x.key, x.bad, x.examples]), [['dead_links', 1, ['/en -> /en/gone']]]);
  assert.match(r.read('summary.md'), /Worse than the recorded baseline/);
  const found = r.read('findings.json') as unknown as FindingsFile;
  assert.deepEqual(found.findings.filter((x) => x.check === 'dead_links'), [{ check: 'dead_links', url: '/en', target: '/en/gone' }]);
  assert.ok(found.complete.includes('dead_links'));
});
