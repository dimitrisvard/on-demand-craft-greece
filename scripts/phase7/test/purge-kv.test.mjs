// purge-kv.mjs (PHASE7_SPEC.md §4.18, OW7-13): the namespace id comes from the site's wrangler.jsonc (env.production),
// the keys from `wrangler kv key list --prefix`, the deletion from `wrangler kv bulk delete` in batches of at most
// 10,000 keys; only the count is printed.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { EXIT } from '../lib/cli.mjs';
import { SITE_WRANGLER_CONFIG } from '../lib/files.mjs';
import { batches, keyNames, namespaceIdOf, parseJsonc } from '../lib/kv.mjs';
import { main as purgeMain, purge } from '../purge-kv.mjs';
import { call, collectIo, fakeRunner, tempDir } from './fixtures/helpers.mjs';

const NS = 'c0ffee00'.repeat(4);
const siteConfig = (id = NS) => `{
  // site configuration (comments, trailing commas and "//" inside strings as in workers/site/wrangler.jsonc)
  "name": "microns-site", "routes": ["https://www.example.test/*"],
  "kv_namespaces": [ { "binding": "SEO_CACHE", "id": "<KV_ID_SEO_CACHE>" }, ],
  /* block comment */
  "env": { "production": { "kv_namespaces": [ { "binding": "SEO_CACHE", "id": "${id}" }, { "binding": "FLAGS", "id": "<KV_ID_FLAGS>" }, ], }, },
}
`;

test('the JSONC reader handles comments, trailing commas and comment markers inside strings', () => {
  const c = parseJsonc(siteConfig());
  assert.deepEqual(c.routes, ['https://www.example.test/*']);
  assert.equal(namespaceIdOf(c, 'SEO_CACHE'), NS);
  assert.deepEqual(parseJsonc('{"a": "x // y /* z */", "b": [1, 2,],}'), { a: 'x // y /* z */', b: [1, 2] });
});

test('the namespace id is read from env.production; a placeholder is refused for a remote run and accepted locally', () => {
  const c = parseJsonc(siteConfig('<KV_ID_SEO_CACHE>'));
  assert.throws(() => namespaceIdOf(c, 'SEO_CACHE'), /still a placeholder/);
  assert.equal(namespaceIdOf(c, 'SEO_CACHE', 'production', { local: true }), '<KV_ID_SEO_CACHE>');
  assert.throws(() => namespaceIdOf(c, 'OTHER'), /not a KV namespace of env\.production/);
  assert.throws(() => namespaceIdOf({}, 'SEO_CACHE'), /has no env\.production/);
  // The committed site configuration has the binding in env.production (its id is filled in by the owner).
  const real = parseJsonc(readFileSync(SITE_WRANGLER_CONFIG, 'utf8'));
  assert.ok(real.env.production.kv_namespaces.some((n) => n.binding === 'SEO_CACHE'));
});

test('key names: every listed key must carry the prefix; batches of at most 10,000', () => {
  assert.deepEqual(keyNames([{ name: 'seo:v1:a' }, 'seo:v1:b'], 'seo:v1:'), ['seo:v1:a', 'seo:v1:b']);
  assert.throws(() => keyNames([{ name: 'other:a' }], 'seo:v1:'), /outside the prefix/);
  assert.throws(() => keyNames({}, 'seo:v1:'), /no list/);
  const names = Array.from({ length: 20_001 }, (_, i) => `seo:v1:${i}`);
  assert.deepEqual(batches(names).map((b) => b.length), [10_000, 10_000, 1]);
  assert.deepEqual(batches([]), []);
});

test('plan: list with the prefix, then one bulk delete per batch; only the count is printed', async () => {
  const keys = Array.from({ length: 10_003 }, (_, i) => ({ name: `seo:v1:page:${i}:el`, expiration: 1 }));
  const files = [];
  const run = fakeRunner((args) => {
    if (args[1] === 'key') return { code: 0, stdout: JSON.stringify(keys), stderr: '' };
    files.push(JSON.parse(readFileSync(args[3], 'utf8')));
    return { code: 0, stdout: 'Success!', stderr: '' };
  });
  const io = collectIo();
  assert.equal(await purge({ run, namespaceId: NS, prefix: 'seo:v1:', target: { remote: true, persistTo: null }, binding: 'SEO_CACHE', io }), 0);
  assert.deepEqual(run.calls[0].args, ['kv', 'key', 'list', '--namespace-id', NS, '--prefix', 'seo:v1:', '--remote']);
  assert.deepEqual(run.calls.slice(1).map((c) => [c.args.slice(0, 3), c.args.slice(4)]), [
    [['kv', 'bulk', 'delete'], ['--namespace-id', NS, '--remote', '--force']],
    [['kv', 'bulk', 'delete'], ['--namespace-id', NS, '--remote', '--force']],
  ]);
  assert.deepEqual(files.map((f) => f.length), [10_000, 3]);
  assert.deepEqual([...files[0], ...files[1]], keys.map((k) => k.name));
  assert.deepEqual(io.lines.out, ['kv SEO_CACHE prefix seo:v1: deleted 10003']);
  assert.ok(!io.text().includes('page:'), 'no key name printed');
});

test('nothing to delete, a list failure and a delete failure', async () => {
  let io = collectIo();
  let run = fakeRunner(() => ({ code: 0, stdout: '[]', stderr: '' }));
  assert.equal(await purge({ run, namespaceId: NS, prefix: 'seo:v1:', target: { remote: false, persistTo: '/tmp/state' }, binding: 'SEO_CACHE', io }), 0);
  assert.deepEqual(run.calls.map((c) => c.args), [['kv', 'key', 'list', '--namespace-id', NS, '--prefix', 'seo:v1:', '--local', '--persist-to', '/tmp/state']]);
  assert.deepEqual(io.lines.out, ['kv SEO_CACHE prefix seo:v1: keys 0']);
  io = collectIo();
  run = fakeRunner(() => ({ code: 1, stdout: '', stderr: 'ERROR Authentication error [code: 10000]' }));
  assert.equal(await purge({ run, namespaceId: NS, prefix: 'seo:v1:', target: { remote: true }, binding: 'SEO_CACHE', io }), EXIT.FAILED);
  assert.deepEqual(io.lines.err, ['kv SEO_CACHE key list FAILED OTHER']);
  io = collectIo();
  run = fakeRunner((args) => (args[1] === 'key' ? { code: 0, stdout: JSON.stringify([{ name: 'seo:v1:a' }]), stderr: '' } : { code: 1, stdout: '', stderr: 'ERROR' }));
  assert.equal(await purge({ run, namespaceId: NS, prefix: 'seo:v1:', target: { remote: true }, binding: 'SEO_CACHE', io }), EXIT.FAILED);
  assert.deepEqual(io.lines.err, ['kv SEO_CACHE bulk delete FAILED OTHER after 0 of 1 keys']);
});

test('the command line: config from --site-config for local runs, option rules', async (t) => {
  const dir = tempDir(t);
  const cfg = join(dir, 'site.jsonc');
  writeFileSync(cfg, siteConfig());
  const run = fakeRunner(() => ({ code: 0, stdout: JSON.stringify([{ name: 'seo:v1:x' }]), stderr: '' }));
  const io = collectIo();
  assert.equal(await call(purgeMain, ['--binding', 'SEO_CACHE', '--prefix', 'seo:v1:', '--local', '--site-config', cfg], { io, run }), 0);
  assert.equal(run.calls[0].args[4], NS);
  for (const bad of [
    ['--binding', 'SEO_CACHE', '--prefix', 'seo:v1:'],
    ['--binding', 'SEO_CACHE', '--prefix', 'seo:v1:', '--remote', '--local'],
    ['--binding', 'SEO_CACHE', '--prefix', 'seo:v1:', '--remote', '--site-config', cfg],
    ['--binding', 'SEO_CACHE', '--prefix', '', '--local'],
    ['--binding', 'seo cache', '--prefix', 'seo:v1:', '--local'],
    ['--prefix', 'seo:v1:', '--local'],
  ]) assert.equal(await call(purgeMain, bad, { io: collectIo(), run: fakeRunner() }), EXIT.REFUSED, bad.join(' '));
  // Without --site-config the site's committed configuration is read; while its id is a placeholder, a remote purge
  // refuses to guess one.
  const committed = parseJsonc(readFileSync(SITE_WRANGLER_CONFIG, 'utf8')).env.production.kv_namespaces.find((n) => n.binding === 'SEO_CACHE').id;
  const placeholder = !/^[0-9a-f]{32}$/.test(committed);
  const io2 = collectIo();
  assert.equal(await call(purgeMain, ['--binding', 'SEO_CACHE', '--prefix', 'seo:v1:', '--remote'], { io: io2, run: fakeRunner() }), placeholder ? EXIT.FAILED : 0);
  if (placeholder) assert.match(io2.text(), /still a placeholder/);
});
