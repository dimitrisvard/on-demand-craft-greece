// Sketches and photos at the site Worker (roadmap WP 2.6, quote.sketch_upload): what may be uploaded, the check of the
// content, the link that shows a picture, and the texts in the Worker's HTML. Secrets are built at run time.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sample } from '../../shared/test/helpers/pictures';
import { handleFiles, type FilesEnv } from '../src/api/files';
import type { ResolvedApi } from '../src/api/resolve';
import { handlePicture, PICTURE_KINDS, pictureUrl, storeChecked } from '../src/api/checked-upload';
import { handleDirectUpload, signUploadClaim } from '../src/api/direct-upload';
import { MAX_CHECKED_BYTES, MEMORY_BUDGET, readBody, takeMemory, UNCHECKED_BUDGET } from '../src/api/picture-memory';
import { pathForLog } from '../src/api/signed-claim';
import worker from '../src/index';
import { UPLOAD_EXTENSIONS, type FileConstraints } from '../src/auth/constraints';
import { renderSimplePage } from '../../../middleware/renderers/simplePage';
import { renderServiceDetail } from '../../../middleware/renderers/serviceDetail';
import { sketchCopy, withSketchFormats } from '../../../middleware/labels/quoteLabels';
import { t } from '../../../middleware/i18n';
import { LANGUAGES } from '../../../middleware/types';

const SECRET = ['sketch', 'upload', 'test', 'value'].join('-');
const ORIGIN = 'https://www.micronshub.eu';

class MemBucket {
  objects = new Map<string, { bytes: Uint8Array; type?: string }>();
  async put(key: string, body: BodyInit, o?: { httpMetadata?: { contentType?: string }; onlyIf?: unknown }) {
    if (o?.onlyIf && this.objects.has(key)) return null;
    this.objects.set(key, { bytes: new Uint8Array(await new Response(body).arrayBuffer()), type: o?.httpMetadata?.contentType });
    return { key };
  }
  async head(key: string) {
    const o = this.objects.get(key);
    return o ? { size: o.bytes.length } : null;
  }
  async get(key: string) {
    const o = this.objects.get(key);
    return o ? { size: o.bytes.length, body: new Response(o.bytes).body, arrayBuffer: async () => o.bytes.slice().buffer } : null;
  }
}

let bucket: MemBucket;
let flagReads: number;
beforeEach(() => {
  bucket = new MemBucket();
  flagReads = 0;
});

let flagOn = 'quote.sketch_upload';
beforeEach(() => { flagOn = 'quote.sketch_upload'; });
const env = (on: boolean): FilesEnv =>
  ({
    PRIVATE_FILES: bucket, R2_ACCOUNT_ID: 'acc', R2_ACCESS_KEY_ID: 'id', R2_SECRET_ACCESS_KEY: SECRET,
    LEGACY_S3_REGION: 'eu-north-1', LEGACY_S3_RFQ_BUCKET: 'old', LEGACY_S3_ARTICLES_BUCKET: 'art', LEGACY_AWS_ACCESS_KEY_ID: 'id', LEGACY_AWS_SECRET_ACCESS_KEY: 'x',
    FLAGS: { get: async (keys: string[]) => (flagReads++, new Map(keys.map((k) => [k, on && k === flagOn ? '{"enabled":true,"value":{}}' : null]))) },
  }) as unknown as FilesEnv;
const VISITOR: FileConstraints = { staff: false, maxExpiresIn: 3600, noOverwrite: true, extensionAllowList: UPLOAD_EXTENSIONS, maxSizeBytes: 209_715_200 };
const STAFF: FileConstraints = { staff: true, maxExpiresIn: 604_800, noOverwrite: false };

async function s3(action: string, body: Record<string, unknown>, on: boolean, constraints = VISITOR): Promise<{ status: number; body: Record<string, string> }> {
  const resolved = { endpoint: 's3', publicPath: '/api/s3', functionUrl: `/api/s3?action=${action}`, method: 'POST', query: { action }, body: { ok: true, value: body }, bodyBytes: new Uint8Array(), action, rawAction: action, scope: 'rfq' } as unknown as ResolvedApi;
  const res = await handleFiles({
    resolved, constraints, env: env(on), origin: ORIGIN,
    principal: { class: 'ANON' } as never,
    ctx: { waitUntil: () => undefined } as unknown as ExecutionContext,
    fetchImpl: async () => new Response('', { status: 404 }),
  });
  return { status: res.status, body: (await res.json()) as Record<string, string> };
}
const upload = (fileName: string, on: boolean, o: Record<string, unknown> = {}, c = VISITOR) => s3('presign-upload', { fileName, contentType: 'image/jpeg', prefix: 'RFQ-1', scope: 'rfq', size: 100, ...o }, on, c);

async function put(url: string, bytes: Uint8Array, type = 'image/jpeg') {
  const res = await handleDirectUpload(new Request(ORIGIN + url, { method: 'PUT', body: bytes, headers: { 'content-type': type, 'content-length': String(bytes.length) } }), env(true));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
const stored = (key: string) => bucket.objects.get(`rfq/${key}`);
const text = (b: Uint8Array | undefined) => Array.from(b ?? [], (c) => String.fromCharCode(c)).join('');

describe('what may be uploaded', () => {
  it('flag off: the list is as before, and pictures go straight to the store', async () => {
    expect(UPLOAD_EXTENSIONS).not.toContain('heic');
    expect(UPLOAD_EXTENSIONS).not.toContain('webp');
    for (const name of ['a.heic', 'a.webp', 'a.svg', 'a.html']) expect(await upload(name, false)).toEqual({ status: 400, body: { error: 'file_type_not_allowed' } });
    for (const name of ['a.jpg', 'a.png', 'a.tif', 'a.step']) {
      const r = await upload(name, false);
      expect(r.status).toBe(200);
      expect(new URL(r.body.uploadUrl).host).toContain('r2.cloudflarestorage.com');
    }
    expect((await upload('a.jpg', false, { size: 150_000_000 })).status).toBe(200);
  });

  it('flag on: WebP and HEIC too, every picture through the Worker; other files as before, without reading the flag', async () => {
    for (const name of ['a.jpg', 'a.JPEG', 'a.png', 'a.webp', 'a.heic']) {
      const r = await upload(name, true);
      expect(r.status, name).toBe(200);
      expect(r.body.uploadUrl).toMatch(/^\/api\/upload\//);
      expect(r.body.fallbackUrl).toBe(r.body.uploadUrl);
    }
    expect((await upload('a.jpg', true, { size: MAX_CHECKED_BYTES + 1 })).body).toEqual({ error: 'file_too_large' });
    expect((await upload('a.jpg', true, { size: MAX_CHECKED_BYTES })).status).toBe(200);
    flagReads = 0;
    for (const name of ['a.svg', 'a.html', 'a.gif']) expect((await upload(name, true)).status).toBe(400);
    expect(new URL((await upload('a.step', true)).body.uploadUrl).host).toContain('r2.cloudflarestorage.com');
    expect(flagReads).toBe(0);
  });
});

describe('photos of a replacement part (roadmap WP 10.7), quote.sketch_upload off', () => {
  const prefix = 'RFQ-1/replacement-part';
  beforeEach(() => { flagOn = 'site.replacement_parts'; });

  it('its own flag takes pictures in its folder through the check, and nowhere else', async () => {
    const r = await upload('image.heic', true, { prefix });
    expect([r.status, r.body.key]).toEqual([200, `${prefix}/image.heic`]);
    expect(r.body.uploadUrl).toMatch(/^\/api\/upload\//);
    expect((await upload('image.svg', true, { prefix })).status).toBe(400);
    for (const p of ['RFQ-1', 'RFQ-1/part-1', 'RFQ-1/replacement-part/x', 'replacement-part']) expect((await upload('image.heic', true, { prefix: p })).status, p).toBe(400);
    expect((await upload('image.heic', false, { prefix })).status).toBe(400);
  });

  it('is stored without position data and shown to staff as a picture, also after the flag was switched off', async () => {
    const sent = await upload('image.jpg', true, { prefix, size: sample('jpeg').length });
    expect((await put(sent.body.uploadUrl, sample('jpeg'))).status).toBe(200);
    expect(text(stored(`${prefix}/image.jpg`)?.bytes)).not.toContain('HIDDEN');
    const link = await s3('presign-download', { key: `${prefix}/image.jpg`, scope: 'rfq' }, false, STAFF);
    expect(link.body.url).toContain('/api/picture/');
  });
});

describe('the content decides', () => {
  const send = async (fileName: string, bytes: Uint8Array, c = VISITOR) => put((await upload(fileName, true, { size: bytes.length }, c)).body.uploadUrl, bytes);

  it('stores a photo without position and device, with the type of its bytes', async () => {
    const r = await send('sketch.jpg', sample('jpeg'));
    expect(r).toMatchObject({ status: 200, body: { key: 'RFQ-1/sketch.jpg', type: 'image/jpeg' } });
    expect(text(stored('RFQ-1/sketch.jpg')?.bytes)).not.toContain('HIDDEN');
    // A PNG that calls itself JPG is stored as what it is.
    await send('wrong.jpg', sample('png'));
    expect(stored('RFQ-1/wrong.jpg')?.type).toBe('image/png');
    await send('phone.heic', sample('heic'));
    expect([stored('RFQ-1/phone.heic')?.type, text(stored('RFQ-1/phone.heic')?.bytes).includes('HIDDEN')]).toEqual(['image/heic', false]);
  });

  it.each([['HTML', '<!doctype html><script>alert(1)</script>'], ['SVG', '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"/>'], ['PDF', '%PDF-1.7'], ['a cut photo', '\xff\xd8\xff\xe0\0']])('refuses %s behind the name of a photo and stores nothing', async (_n, body) => {
    const r = await send('photo.jpg', Uint8Array.from(body, (c) => c.charCodeAt(0)));
    expect(r).toEqual({ status: 415, body: { error: 'content_not_accepted' } });
    expect(bucket.objects.size).toBe(0);
  });

  it('a visitor never replaces a file, staff may', async () => {
    const first = await upload('a.jpg', true, { size: sample('jpeg').length });
    expect((await put(first.body.uploadUrl, sample('jpeg'))).status).toBe(200);
    expect((await put(first.body.uploadUrl, sample('jpeg'))).status).toBe(409);
    expect((await send('a.jpg', sample('png'), STAFF)).status).toBe(200);
    expect(stored('RFQ-1/a.jpg')?.type).toBe('image/png');
  });

  it('storeChecked: other pages say what they take', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.7');
    expect(await storeChecked(bucket as never, { key: 'x/1', bytes: pdf, accept: PICTURE_KINDS })).toMatchObject({ ok: false, status: 415 });
    expect(await storeChecked(bucket as never, { key: 'x/1', bytes: pdf, accept: ['pdf', 'jpeg'] })).toEqual({ ok: true, kind: 'pdf', type: 'application/pdf', size: 8 });
  });
});

describe('the link that shows a picture', () => {
  const show = async (key: string, seconds = 60) => handlePicture(new Request(await pictureUrl(SECRET, ORIGIN, key, Math.floor(Date.now() / 1000) + seconds)), env(true));

  it('flag on: pictures come from the Worker; off, or any other file: from the store as before', async () => {
    bucket.objects.set('rfq/RFQ-1/a.jpg', { bytes: sample('jpeg') });
    bucket.objects.set('rfq/RFQ-1/a.step', { bytes: sample('jpeg') });
    const url = async (key: string, on: boolean) => new URL((await s3('presign-download', { key, scope: 'rfq' }, on)).body.url);
    expect((await url('RFQ-1/a.jpg', true)).href).toMatch(/^https:\/\/www\.micronshub\.eu\/api\/picture\//);
    expect((await url('RFQ-1/a.jpg', false)).host).toContain('r2.cloudflarestorage.com');
    expect((await url('RFQ-1/a.step', true)).host).toContain('r2.cloudflarestorage.com');
  });

  it('cleans an older photo, fixes the type and forbids guessing', async () => {
    bucket.objects.set('rfq/RFQ-1/old.jpg', { bytes: sample('jpeg'), type: 'text/html' });
    const res = (await show('RFQ-1/old.jpg')) as Response;
    expect(Object.fromEntries(res.headers)).toMatchObject({
      'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline; filename="old.jpg"', 'content-security-policy': "default-src 'none'; sandbox",
    });
    expect(text(new Uint8Array(await res.arrayBuffer()))).not.toContain('HIDDEN');
  });

  it('HEIC and everything that is no picture is a download', async () => {
    bucket.objects.set('rfq/RFQ-1/a.heic', { bytes: sample('heic') });
    bucket.objects.set('rfq/RFQ-1/page.jpg', { bytes: new TextEncoder().encode('<html></html>'), type: 'text/html' });
    const heic = (await show('RFQ-1/a.heic')) as Response;
    expect([heic.headers.get('content-type'), heic.headers.get('content-disposition')]).toEqual(['image/heic', 'attachment; filename="a.heic"']);
    const page = (await show('RFQ-1/page.jpg')) as Response;
    expect([page.headers.get('content-type'), page.headers.get('content-disposition')]).toEqual(['application/octet-stream', 'attachment; filename="page.jpg"']);
  });

  it('answers nothing for an expired token, a changed one and a token of an upload', async () => {
    bucket.objects.set('rfq/RFQ-1/a.jpg', { bytes: sample('jpeg') });
    expect(await show('RFQ-1/a.jpg', -5)).toBeNull();
    const token = await signUploadClaim(SECRET, { k: 'RFQ-1/a.jpg', t: 'image/jpeg', l: null, e: 9_999_999_999 });
    expect(await handlePicture(new Request(`${ORIGIN}/api/picture/${token}`), env(true))).toBeNull();
    expect(await handlePicture(new Request(`${ORIGIN}/api/picture/x.y`), env(true))).toBeNull();
    expect((await show('RFQ-1/gone.jpg'))?.status).toBe(404);
  });
});

describe('memory and failures', () => {
  // Views above were not read to their end: their places have run out here.
  beforeEach(async () => {
    vi.useFakeTimers({ now: Date.now() + 1_000_000 });
    (await takeMemory(0, 0))?.();
    vi.useRealTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const claim = (o: object = {}) => signUploadClaim(SECRET, { k: 'RFQ-1/a.jpg', t: 'image/jpeg', l: null, e: 9_999_999_999, p: 1, ...o });
  const request = (token: string, body: BodyInit, length: number) =>
    new Request(`${ORIGIN}/api/upload/${token}`, { method: 'PUT', body, headers: { 'content-type': 'image/jpeg', 'content-length': String(length) }, duplex: 'half' } as RequestInit);

  it('one budget for all pictures; a place comes back when it is released, or by itself', async () => {
    const first = await takeMemory(MEMORY_BUDGET - 10, 0);
    expect(first).not.toBeNull();
    expect(await takeMemory(11, 0)).toBeNull();
    (await takeMemory(10, 0))?.();
    const waiting = takeMemory(20, 1000);
    first?.();
    expect(await waiting).not.toBeNull();
    vi.useFakeTimers({ now: Date.now() + 200_000 });
    const all = await takeMemory(MEMORY_BUDGET, 0);
    expect(all).not.toBeNull();
    all?.();
  });

  it('unchecked callers fill only their half', async () => {
    const first = await takeMemory(UNCHECKED_BUDGET, 0, true);
    expect(first).not.toBeNull();
    expect(await takeMemory(1, 0, true)).toBeNull();
    const photo = await takeMemory(MEMORY_BUDGET - UNCHECKED_BUDGET, 0);
    expect(photo).not.toBeNull();
    first?.();
    photo?.();
  });

  it('no room: 503 for an upload and a view, and the body is not read', async () => {
    bucket.objects.set('rfq/RFQ-1/b.jpg', { bytes: sample('jpeg') });
    const url = await pictureUrl(SECRET, ORIGIN, 'RFQ-1/b.jpg', 9_999_999_999);
    const all = await takeMemory(MEMORY_BUDGET, 0);
    // The clock stays real: only the pauses are skipped.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const upload = handleDirectUpload(request(await claim(), sample('jpeg'), sample('jpeg').length), env(true));
    const view = handlePicture(new Request(url), env(true));
    let answers: Array<Response | null> | undefined;
    void Promise.all([upload, view]).then((x) => (answers = x));
    while (!answers) await vi.advanceTimersByTimeAsync(500);
    expect(answers.map((x) => x?.status)).toEqual([503, 503]);
    vi.useRealTimers();
    all?.();
    const ok = (await handlePicture(new Request(url), env(true))) as Response;
    expect(ok.status).toBe(200);
    await ok.arrayBuffer();
    // Everything is given back, also after a view that nobody reads to its end.
    await ((await handlePicture(new Request(url), env(true))) as Response).body?.cancel();
    const again = await takeMemory(MEMORY_BUDGET, 0);
    expect(again).not.toBeNull();
    again?.();
  });

  it('an address used again is refused before the body is read', async () => {
    bucket.objects.set('rfq/RFQ-1/a.jpg', { bytes: sample('jpeg') });
    const req = request(await claim(), sample('jpeg'), sample('jpeg').length);
    expect((await handleDirectUpload(req, env(true))).status).toBe(409);
    expect(req.bodyUsed).toBe(false);
  });

  it('readBody: exactly the size, in time', async () => {
    const body = (...parts: number[][]) => new ReadableStream<Uint8Array>({ start: (c) => (parts.forEach((p) => c.enqueue(new Uint8Array(p))), c.close()) });
    expect(await readBody(body([1, 2], [3]), 3)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await readBody(body([1, 2]), 3)).toBeNull();
    expect(await readBody(body([1, 2], [3, 4]), 3)).toBeNull();
    expect(await readBody(new ReadableStream(), 3, 20)).toBeNull();
    // Sends one byte and then nothing: ends after the pause, not after the whole time.
    expect(await readBody(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(1)) }), 3, 60_000, 20)).toBeNull();
  });

  it('a store or a client that fails gets an answer, and no log line holds the token', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = { ...env(true), PRIVATE_FILES: { get: async () => Promise.reject(new Error('down')), head: async () => Promise.reject(new Error('down')) } } as never;
    const url = await pictureUrl(SECRET, ORIGIN, 'RFQ-1/a.jpg', 9_999_999_999);
    expect((await handlePicture(new Request(url), broken))?.status).toBe(503);
    const cut = new ReadableStream({ pull: (c) => c.error(new Error('client disconnected')) });
    expect((await handleDirectUpload(request(await claim(), cut, 100), env(true))).status).toBe(400);
    // What still fails goes through the router's error line.
    const token = await claim();
    const res = await worker.fetch(request(token, sample('jpeg'), 10) as never, broken, { waitUntil: () => undefined } as never);
    expect(res.status).toBe(500);
    const lines = JSON.stringify(error.mock.calls);
    expect(lines).toContain('PUT /api/upload/<token>');
    expect(lines).not.toContain(token.slice(0, 20));
    expect(pathForLog('/api/picture/abc.def')).toBe('/api/picture/<token>');
    expect(pathForLog('/api/quote-reason/abc.def')).toBe('/api/quote-reason/<token>');
    expect(pathForLog('/partner/cost/abc-def/file/1')).toBe('/partner/cost/<token>');
    for (const path of ['/api/nda', '/partner/costs', '/en/partner/cost']) expect(pathForLog(path)).toBe(path);
    expect(pathForLog('/api/track')).toBe('/api/track');
  });

  it('a token that cannot be decoded is refused', async () => {
    expect((await handleDirectUpload(request('%E0%A4%A', 'x', 1), env(true))).status).toBe(403);
  });
});

describe('the pages', () => {
  it.each([...LANGUAGES])('%s: the invitation and the formats are there with the flag only', (lang) => {
    const tr = (k: string, d: string) => t(lang, k, d);
    const copy = sketchCopy(tr);
    const quote = [false, true].map((on) => renderSimplePage(lang, 'quote', on));
    const service = [false, true].map((on) => renderServiceDetail(lang, 'cnc-machining', null, null, on).bodyHtml);
    const esc = copy.title.replace(/&/g, '&amp;').replace(/'/g, '&#39;');
    for (const [off, on] of [quote.map((q) => q.bodyHtml), service]) {
      expect(off).not.toContain(esc);
      expect(on).toContain(esc);
    }
    expect(quote[0].bodyHtml).not.toMatch(/HEIC/);
    expect(quote[1].bodyHtml).toContain('JPG, WebP, HEIC');
    expect(JSON.stringify(quote[1].jsonLd)).toContain('JPG, WebP, HEIC');
    expect(renderServiceDetail(lang, 'cnc-machining', null).bodyHtml).toBe(service[0]);
    expect(withSketchFormats(tr('mh_q_drop_hint', ''))).toContain('JPG, WebP, HEIC');
    if (lang !== 'en') expect(copy.title).not.toBe(sketchCopy((_k, d) => d).title);
  });
});
