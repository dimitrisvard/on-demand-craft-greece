// storage-copy.mjs (PHASE7_SPEC.md §4.18, §4.10.2): every object of the export's storage manifest goes to R2
// `microns-storage/<bucket>/<name>` (the key the storage surface serves), downloaded with the source key, uploaded with
// `wrangler r2 object put … --remote --jurisdiction eu`, read back and compared by SHA-256. Per bucket only counts,
// bytes and a verdict are printed, never an object name. Fetch and wrangler are fakes: no network.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { EXIT } from '../lib/cli.mjs';
import { R2_BUCKET, downloadHeaders, downloadUrl, keyProblem, r2Args, storageOrigin, storagePlan } from '../lib/storage.mjs';
import { copyBucket, main as storageMain } from '../storage-copy.mjs';
import { call, collectIo, fakeRunner, tempDir } from './fixtures/helpers.mjs';

const ORIGIN = 'https://storage.example.invalid';
/** A key built at run time: JWT-shaped or a plain secret key. */
const jwtKey = () => [['ey', 'J', 'a'.repeat(12)].join(''), ['ey', 'J', 'b'.repeat(20)].join(''), 'c'.repeat(43)].join('.');
const plainKey = () => ['sb', 'secret', 'd'.repeat(30)].join('_');

const objects = () => [
  { bucket: 'sitemaps', name: 'sitemap-complete.xml', size: 11, mimetype: 'application/xml', cache_control: 'max-age=3600', updated_at: '2026-11-30T10:00:00+00:00' },
  { bucket: 'rfq-files', name: 'quotes/a b/Ω drawing.pdf', size: 5, mimetype: 'application/pdf', cache_control: null, updated_at: '2026-11-30T10:00:00+00:00' },
  { bucket: 'rfq-files', name: 'quotes//double.pdf', size: 3, mimetype: 'application/pdf', cache_control: null, updated_at: '2026-11-30T10:00:00+00:00' },
  { bucket: 'rfq-files', name: 'quotes/x/../y.dxf', size: 3, mimetype: 'application/dxf', cache_control: null, updated_at: '2026-11-30T10:00:00+00:00' },
  { bucket: 'tenant-demo-shop', name: 'logo/logo.png', size: 4, mimetype: 'image/png', cache_control: '3600', updated_at: '2026-11-30T10:00:00+00:00' },
  { bucket: 'quote-files', name: 'odd type.bin', size: null, mimetype: 'weird; type', cache_control: null, updated_at: '2026-11-30T10:00:00+00:00' },
];
const bodyOf = (o) => Buffer.from(`${o.bucket}:${o.name}`.slice(0, o.size ?? 7).padEnd(o.size ?? 7, '.'));

test('object keys: the rules of the storage surface (§4.10.2)', () => {
  assert.equal(keyProblem('rfq-files', 'quotes/a b/Ω drawing.pdf'), null);
  assert.equal(keyProblem('rfq-files', 'quotes//double.pdf'), 'empty, . or .. segment');
  assert.equal(keyProblem('rfq-files', 'a/../b'), 'empty, . or .. segment');
  assert.equal(keyProblem('rfq-files', './b'), 'empty, . or .. segment');
  assert.equal(keyProblem('rfq-files', '/lead'), 'leading or trailing slash');
  assert.equal(keyProblem('rfq-files', 'tab\there'), 'control character or backslash');
  assert.equal(keyProblem('rfq-files', 'back\\slash'), 'control character or backslash');
  assert.equal(keyProblem('rfq-files', ''), 'empty name');
  assert.equal(keyProblem('Bad_Bucket', 'x'), 'bucket name');
  assert.equal(keyProblem('rfq-files', 'é'.repeat(507)), null, '1,024 bytes with the bucket prefix');
  assert.equal(keyProblem('rfq-files', 'é'.repeat(508)), 'key longer than 1,024 bytes');
});

test('the plan: objects by bucket in manifest order, R2 paths under microns-storage, invalid names counted per bucket', () => {
  const { buckets, invalid } = storagePlan({ objects: objects() });
  assert.deepEqual([...buckets.keys()], ['sitemaps', 'rfq-files', 'tenant-demo-shop', 'quote-files']);
  assert.deepEqual(buckets.get('rfq-files').map((i) => i.objectPath), [`${R2_BUCKET}/rfq-files/quotes/a b/Ω drawing.pdf`]);
  assert.deepEqual(Object.fromEntries(invalid), { 'rfq-files': 2 });
  const sitemap = buckets.get('sitemaps')[0];
  assert.deepEqual(sitemap, { bucket: 'sitemaps', name: 'sitemap-complete.xml', objectPath: `${R2_BUCKET}/sitemaps/sitemap-complete.xml`, size: 11, contentType: 'application/xml', cacheControl: 'max-age=3600' });
  const odd = buckets.get('quote-files')[0];
  assert.equal(odd.contentType, 'application/octet-stream', 'an unusable type falls back');
  assert.equal(odd.size, null);
  assert.equal(buckets.get('tenant-demo-shop')[0].cacheControl, '3600');
  assert.deepEqual(storagePlan({}).buckets.size, 0);
});

test('download URL, headers and wrangler arguments', () => {
  assert.equal(downloadUrl(ORIGIN, 'rfq-files', 'quotes/a b/Ω drawing.pdf'), `${ORIGIN}/storage/v1/object/authenticated/rfq-files/quotes/a%20b/%CE%A9%20drawing.pdf`);
  const jwt = jwtKey();
  assert.deepEqual(downloadHeaders(jwt), { apikey: jwt, Authorization: `Bearer ${jwt}` });
  const plain = plainKey();
  assert.deepEqual(downloadHeaders(plain), { apikey: plain }, 'a non-JWT key is sent as apikey only');
  const item = storagePlan({ objects: objects() }).buckets.get('sitemaps')[0];
  assert.deepEqual(r2Args(item, '/tmp/o', { remote: true }), {
    put: ['r2', 'object', 'put', `${R2_BUCKET}/sitemaps/sitemap-complete.xml`, '--file', '/tmp/o', '--content-type', 'application/xml', '--cache-control', 'max-age=3600', '--remote', '--jurisdiction', 'eu'],
    get: ['r2', 'object', 'get', `${R2_BUCKET}/sitemaps/sitemap-complete.xml`, '--file', '/tmp/o.back', '--remote', '--jurisdiction', 'eu'],
  });
  const local = r2Args({ ...item, cacheControl: null }, '/tmp/o', { remote: false, persistTo: '/tmp/s' });
  assert.deepEqual(local.put.slice(-3), ['--local', '--persist-to', '/tmp/s']);
  assert.ok(!local.put.includes('--cache-control') && !local.put.includes('--jurisdiction'));
  assert.equal(storageOrigin(`${ORIGIN}/`), ORIGIN);
  for (const bad of [undefined, 'http://storage.example.invalid', `${ORIGIN}/storage/v1`, `${ORIGIN}?x=1`, ['https://u:p', 'storage.example.invalid'].join('@'), 'not a url']) {
    assert.throws(() => storageOrigin(bad), (e) => e.code === EXIT.REFUSED, String(bad));
  }
});

/** A fake R2: `put` stores the file's bytes, `get` writes them back (optionally altered). */
function fakeR2({ alter = false, failPut = false } = {}) {
  const store = new Map();
  const run = fakeRunner((args) => {
    const path = args[3];
    const file = args[args.indexOf('--file') + 1];
    if (args[2] === 'put') {
      if (failPut) return { code: 1, stdout: '', stderr: 'ERROR Authentication error' };
      store.set(path, readFileSync(file));
      return { code: 0, stdout: 'Upload complete.', stderr: '' };
    }
    const bytes = store.get(path);
    if (!bytes) return { code: 1, stdout: '', stderr: 'The specified key does not exist.' };
    writeFileSync(file, alter ? Buffer.concat([bytes, Buffer.from('!')]) : bytes);
    return { code: 0, stdout: '', stderr: '' };
  });
  run.store = store;
  return run;
}

/** A fake source: answers each authenticated download with the object's bytes. */
function fakeSource(list, { status = 200, sizeOff = false } = {}) {
  const byUrl = new Map(list.map((o) => [downloadUrl(ORIGIN, o.bucket, o.name), o]));
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, init });
    const o = byUrl.get(url);
    if (!o || status !== 200) return new Response('nope', { status: o ? status : 404 });
    const body = bodyOf(o);
    return new Response(sizeOff ? Buffer.concat([body, Buffer.from('x')]) : body, { status: 200 });
  };
  fetchImpl.seen = seen;
  return fetchImpl;
}

test('copyBucket: download, upload, read back, compare; every failure names the object number only', async (t) => {
  const tmpDir = tempDir(t);
  const items = storagePlan({ objects: objects() }).buckets.get('sitemaps').concat(storagePlan({ objects: objects() }).buckets.get('tenant-demo-shop'));
  const key = jwtKey();
  let run = fakeR2();
  let fetchImpl = fakeSource(objects());
  let r = await copyBucket({ items, origin: ORIGIN, key, fetchImpl, run, target: { remote: true }, tmpDir });
  assert.deepEqual(r, { objects: 2, bytes: 15, ok: true, failure: null });
  assert.deepEqual([...run.store.keys()], [`${R2_BUCKET}/sitemaps/sitemap-complete.xml`, `${R2_BUCKET}/tenant-demo-shop/logo/logo.png`]);
  assert.equal(fetchImpl.seen[0].init.redirect, 'error', 'redirects are never followed with the key');
  assert.equal(fetchImpl.seen[0].init.headers.apikey, key);

  for (const [label, opts, expected] of [
    ['download status', { source: { status: 403 } }, 'object 1 download HTTP 403'],
    ['size', { source: { sizeOff: true } }, 'object 1 size differs from the manifest'],
    ['upload', { r2: { failPut: true } }, 'object 1 upload FAILED OTHER'],
    ['read-back', { r2: { alter: true } }, 'object 1 read-back checksum differs'],
  ]) {
    run = fakeR2(opts.r2);
    fetchImpl = fakeSource(objects(), opts.source);
    r = await copyBucket({ items, origin: ORIGIN, key, fetchImpl, run, target: { remote: true }, tmpDir });
    assert.equal(r.ok, false, label);
    assert.equal(r.failure, expected, label);
    assert.equal(r.objects, 0, label);
  }
  const thrower = async () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
  };
  r = await copyBucket({ items, origin: ORIGIN, key, fetchImpl: thrower, run: fakeR2(), target: { remote: true }, tmpDir });
  assert.equal(r.failure, 'object 1 download failed (ECONNREFUSED)');
});

test('storage-copy.mjs: per-bucket counts and verdicts, invalid names reported as counts, no object name printed', async (t) => {
  const dir = tempDir(t);
  mkdirSync(join(dir, 'storage'), { recursive: true });
  writeFileSync(join(dir, 'storage', 'manifest.json'), JSON.stringify({ objects: objects() }));
  const run = fakeR2();
  const io = collectIo();
  const env = { P7_STORAGE_URL: ORIGIN, P7_STORAGE_KEY: plainKey() };
  const code = await call(storageMain, ['--in', dir, '--remote'], { io, env, run, fetch: fakeSource(objects()) });
  assert.equal(code, EXIT.FAILED, 'two names could not be copied');
  assert.deepEqual(io.lines.out, [
    'quote-files objects 1 bytes 7 ok',
    'rfq-files objects 1 bytes 5 ok',
    'sitemaps objects 1 bytes 11 ok',
    'tenant-demo-shop objects 1 bytes 4 ok',
    io.lines.out.at(-1),
  ]);
  assert.match(io.lines.out.at(-1), /^storage copy done: buckets 4 MISMATCH 1 in /);
  assert.deepEqual(io.lines.err, ['rfq-files objects with a name that is not a valid storage key 2 (not copied)']);
  for (const v of ['drawing', 'double', 'logo.png', 'sitemap-complete', 'odd type']) assert.ok(!io.text().includes(v), v);
  assert.equal(run.store.size, 4);
  assert.ok(run.calls.every((c) => c.args.includes('--remote') && c.args.includes('--jurisdiction')));

  // Valid names only: exit 0.
  writeFileSync(join(dir, 'storage', 'manifest.json'), JSON.stringify({ objects: objects().filter((o) => !keyProblem(o.bucket, o.name)) }));
  const io2 = collectIo();
  assert.equal(await call(storageMain, ['--in', dir, '--local', '--persist-to', join(dir, 'state')], { io: io2, env, run: fakeR2(), fetch: fakeSource(objects()) }), 0);
  assert.match(io2.lines.out.at(-1), /^storage copy done: buckets 4 all ok in /);
});

test('storage-copy.mjs: source settings and options are checked before any download', async (t) => {
  const dir = tempDir(t);
  const never = async () => assert.fail('no download');
  for (const [argv, env] of [
    [['--in', dir, '--remote'], { P7_STORAGE_KEY: plainKey() }],
    [['--in', dir, '--remote'], { P7_STORAGE_URL: ORIGIN }],
    [['--in', dir, '--remote'], { P7_STORAGE_URL: 'http://storage.example.invalid', P7_STORAGE_KEY: plainKey() }],
    [['--in', dir], { P7_STORAGE_URL: ORIGIN, P7_STORAGE_KEY: plainKey() }],
    [['--in', dir, '--remote', '--persist-to', dir], { P7_STORAGE_URL: ORIGIN, P7_STORAGE_KEY: plainKey() }],
  ]) assert.equal(await call(storageMain, argv, { io: collectIo(), env, run: fakeR2(), fetch: never }), EXIT.REFUSED, argv.join(' '));
  const io = collectIo();
  assert.equal(await call(storageMain, ['--in', dir, '--remote'], { io, env: { P7_STORAGE_URL: ORIGIN, P7_STORAGE_KEY: plainKey() }, run: fakeR2(), fetch: never }), EXIT.FAILED);
  assert.match(io.text(), /storage\/manifest\.json missing/);
});
