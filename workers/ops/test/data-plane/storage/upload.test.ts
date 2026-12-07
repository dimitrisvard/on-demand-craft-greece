// Uploads to /storage/v1/object/<bucket>/<path> (PHASE7_SPEC.md §4.10.2, §4.10.3): multipart as storage-js sends a
// Blob and raw bodies, the upload rule per bucket, x-upsert, duplicate refusal, size and type limits, object
// metadata, and the in-process service write of the sitemap (F7-27). Multipart bodies are read by the surface's own
// parser: the platform FormData parser is made to fail in the multipart cases built by hand, so they pass only
// without it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DENIED, harness, IDS, json } from './helpers';

const TENANTS = { tenants: [{ id: IDS.tenantA, slug: 'alpha' }, { id: IDS.tenantB, slug: 'beta' }] };
const MIB = 1024 * 1024;

/** The multipart body storage-js builds for upload(path, Blob, {cacheControl}). */
function storageForm(bytes: string | Uint8Array, type: string, cacheControl = '3600'): FormData {
  const form = new FormData();
  form.append('cacheControl', cacheControl);
  form.append('', new Blob([bytes], { type }));
  return form;
}

async function multipart(form: FormData): Promise<{ body: Uint8Array; headers: Record<string, string> }> {
  const r = new Response(form);
  const body = new Uint8Array(await r.arrayBuffer());
  return { body, headers: { 'content-type': r.headers.get('content-type') as string, 'content-length': String(body.byteLength) } };
}

describe('multipart uploads', () => {
  it('a tenant admin uploads its logo; the answer is {Id, Key}; the object keeps type, max-age, owner and id', async () => {
    const h = harness({ data: TENANTS });
    const { body, headers } = await multipart(storageForm('<svg/>', 'image/svg+xml', '600'));
    const r = await h.run('POST', 'object/tenant-alpha/logo/mark.svg', { as: 'tenant_admin', body, headers: { ...headers, 'x-upsert': 'true' } });
    expect(r.status).toBe(200);
    const answer = (await json(r)) as { Id: string; Key: string };
    expect(answer.Key).toBe('tenant-alpha/logo/mark.svg');
    expect(answer.Id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const stored = h.r2.object('tenant-alpha/logo/mark.svg');
    expect(h.r2.text('tenant-alpha/logo/mark.svg')).toBe('<svg/>');
    expect(stored?.httpMetadata).toEqual({ contentType: 'image/svg+xml', cacheControl: 'max-age=600' });
    expect(stored?.customMetadata).toEqual({ owner: IDS.tenantAdminUser, id: answer.Id });
  });

  it('x-upsert: true replaces; without it an existing key is refused as Duplicate and kept', async () => {
    const h = harness({ data: TENANTS });
    const first = await multipart(storageForm('one', 'image/png'));
    expect((await h.run('POST', 'object/tenant-alpha/logo/a.png', { as: 'super_admin', body: first.body, headers: first.headers })).status).toBe(200);
    const second = await multipart(storageForm('two', 'image/png'));
    const dup = await h.run('POST', 'object/tenant-alpha/logo/a.png', { as: 'super_admin', body: second.body, headers: { ...second.headers, 'x-upsert': 'false' } });
    expect(dup.status).toBe(400);
    expect(await json(dup)).toEqual({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
    expect(h.r2.text('tenant-alpha/logo/a.png')).toBe('one');
    const third = await multipart(storageForm('three', 'image/png'));
    const up = await h.run('POST', 'object/tenant-alpha/logo/a.png', { as: 'tenant_admin', body: third.body, headers: { ...third.headers, 'x-upsert': 'true' } });
    expect(up.status).toBe(200);
    expect(h.r2.text('tenant-alpha/logo/a.png')).toBe('three');
  });

  it('a tenant admin may not upload to another tenant, nor outside logo/ and favicon/', async () => {
    const h = harness({ data: TENANTS });
    const f = await multipart(storageForm('x', 'image/png'));
    const other = await h.run('POST', 'object/tenant-beta/logo/a.png', { as: 'tenant_admin', body: f.body, headers: f.headers });
    expect(other.status).toBe(403);
    expect(await json(other)).toEqual(DENIED);
    const outside = await h.run('POST', 'object/tenant-alpha/banner.png', { as: 'tenant_admin', body: f.body, headers: f.headers });
    expect(outside.status).toBe(403);
    expect((await h.run('POST', 'object/tenant-alpha/favicon/icon.png', { as: 'tenant_admin', body: f.body, headers: f.headers })).status).toBe(200);
    expect(h.r2.keys()).toEqual(['tenant-alpha/favicon/icon.png']);
  });

  it('types outside a bucket list answer 415', async () => {
    const h = harness({ data: TENANTS });
    for (const type of ['image/gif', 'text/html', 'application/pdf']) {
      const f = await multipart(storageForm('x', type));
      const r = await h.run('POST', 'object/tenant-alpha/logo/a', { as: 'super_admin', body: f.body, headers: f.headers });
      expect(r.status).toBe(415);
      expect(await json(r)).toEqual({ statusCode: '415', error: 'invalid_mime_type', message: `mime type ${type} is not supported` });
    }
    expect(h.r2.keys()).toEqual([]);
  });

  it('size limit per bucket: 2 MiB for a tenant (the file part counts, not the form)', async () => {
    const h = harness({ data: TENANTS });
    const exact = await multipart(storageForm(new Uint8Array(2 * MIB), 'image/png'));
    expect((await h.run('POST', 'object/tenant-alpha/logo/exact.png', { as: 'super_admin', body: exact.body, headers: exact.headers })).status).toBe(200);
    const over = await multipart(storageForm(new Uint8Array(2 * MIB + 1), 'image/png'));
    const r = await h.run('POST', 'object/tenant-alpha/logo/over.png', { as: 'super_admin', body: over.body, headers: over.headers });
    expect(r.status).toBe(413);
    expect(await json(r)).toEqual({ statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' });
    expect(h.r2.keys()).toEqual(['tenant-alpha/logo/exact.png']);
  });

  it('a declared length far above the limit is refused before the body is read', async () => {
    const h = harness({ data: TENANTS });
    const f = await multipart(storageForm('x', 'image/png'));
    const r = await h.run('POST', 'object/tenant-alpha/logo/a.png', { as: 'super_admin', body: f.body, headers: { ...f.headers, 'content-length': String(3 * MIB) } });
    expect(r.status).toBe(413);
  });

  it('a multipart body without a declared length is read up to the limit only', async () => {
    const h = harness({ data: TENANTS });
    const over = await multipart(storageForm(new Uint8Array(3 * MIB), 'image/png'));
    const stream = new Blob([over.body]).stream();
    const r = await h.run('POST', 'object/tenant-alpha/logo/a.png', { as: 'super_admin', body: stream, headers: { 'content-type': over.headers['content-type'] } });
    expect(r.status).toBe(413);
    const ok = await multipart(storageForm('small', 'image/png'));
    const r2 = await h.run('POST', 'object/tenant-alpha/logo/b.png', { as: 'super_admin', body: new Blob([ok.body]).stream(), headers: { 'content-type': ok.headers['content-type'] } });
    expect(r2.status).toBe(200);
    expect(h.r2.text('tenant-alpha/logo/b.png')).toBe('small');
  });

  it('a form without a file part is refused', async () => {
    const h = harness({ data: TENANTS });
    const form = new FormData();
    form.append('cacheControl', '3600');
    const f = await multipart(form);
    const r = await h.run('POST', 'object/tenant-alpha/logo/a.png', { as: 'super_admin', body: f.body, headers: f.headers });
    expect(r.status).toBe(400);
    expect(((await json(r)) as { error: string }).error).toBe('InvalidRequest');
  });
});

/** A multipart body built byte by byte, as a browser sends storage-js `upload(path, blob)`. */
const BOUNDARY = '----WebKitFormBoundary7MA4YWxkTrZu0gW';
const enc = new TextEncoder();

function concat(...chunks: Array<string | Uint8Array>): Uint8Array {
  const parts = chunks.map((c) => (typeof c === 'string' ? enc.encode(c) : c));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

function field(disposition: string, content: string | Uint8Array, type?: string): Array<string | Uint8Array> {
  return [`--${BOUNDARY}\r\n`, `Content-Disposition: form-data; ${disposition}\r\n`, type === undefined ? '' : `Content-Type: ${type}\r\n`, '\r\n', content, '\r\n'];
}

function browserForm(file: Uint8Array, type: string | undefined, o: { cacheControl?: string; metadata?: boolean; disposition?: string } = {}): Uint8Array {
  return concat(
    ...field('name="cacheControl"', o.cacheControl ?? '3600'),
    ...(o.metadata === false ? [] : field('name="metadata"', '{"owner":"t2"}')),
    ...field(o.disposition ?? 'name=""; filename="blob"', file, type),
    `--${BOUNDARY}--\r\n`,
  );
}

function formHeaders(body: Uint8Array, boundary = `"${BOUNDARY}"`): Record<string, string> {
  return { 'content-type': `multipart/form-data; boundary=${boundary}`, 'content-length': String(body.byteLength) };
}

const UNREADABLE = { statusCode: '400', error: 'InvalidRequest', message: 'The multipart body could not be read' };

describe('multipart bodies without the platform FormData parser', () => {
  beforeEach(() => {
    // The surface must not depend on a platform parser's acceptance of the empty part name.
    const refuse = (): Promise<FormData> => Promise.reject(new TypeError('Content-Disposition header in FormData part is missing a name.'));
    vi.spyOn(Request.prototype, 'formData').mockImplementation(refuse);
    vi.spyOn(Response.prototype, 'formData').mockImplementation(refuse);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Binary content with CR, LF, CRLF runs and boundary-like bytes. */
  const PNG = concat(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 255]), `\r\n\r\n--${BOUNDARY.slice(0, -1)}\r\n-${BOUNDARY}x--${BOUNDARY}`, new Uint8Array([13, 13, 10, 0]));

  it('the storage-js form (empty name, cacheControl and metadata parts) is stored byte for byte, declared or streamed', async () => {
    const h = harness({ data: TENANTS });
    const body = browserForm(PNG, 'image/png', { cacheControl: '600' });
    const r = await h.run('POST', 'object/tenant-alpha/logo/browser.png', { as: 'tenant_admin', body, headers: { ...formHeaders(body), 'x-upsert': 'true' } });
    expect(r.status).toBe(200);
    expect(await json(r)).toMatchObject({ Key: 'tenant-alpha/logo/browser.png' });
    expect(h.r2.object('tenant-alpha/logo/browser.png')?.body).toEqual(PNG);
    expect(h.r2.object('tenant-alpha/logo/browser.png')?.httpMetadata).toEqual({ contentType: 'image/png', cacheControl: 'max-age=600' });
    const streamed = await h.run('POST', 'object/tenant-alpha/logo/streamed.png', {
      as: 'tenant_admin',
      body: new Blob([body]).stream(),
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}`, 'x-upsert': 'true' },
    });
    expect(streamed.status).toBe(200);
    expect(h.r2.object('tenant-alpha/logo/streamed.png')?.body).toEqual(PNG);
    expect(Request.prototype.formData).not.toHaveBeenCalled();
    expect(Response.prototype.formData).not.toHaveBeenCalled();
  });

  it('the file part: the empty name with or without a filename, else the first part with a filename', async () => {
    const h = harness();
    const cases: Array<[string, Uint8Array]> = [
      ['a.bin', browserForm(enc.encode('no filename'), 'application/pdf', { disposition: 'name=""' })],
      ['b.bin', browserForm(enc.encode('named file'), 'application/pdf', { disposition: 'name="file"; filename="b.pdf"' })],
      ['c.bin', concat(...field('name="note"', 'text'), ...field('name="file"; filename="c.pdf"', 'first'), ...field('name=""; filename="blob"', 'empty name'), `--${BOUNDARY}--`)],
    ];
    for (const [key, body] of cases) {
      expect((await h.run('POST', `object/documents/${key}`, { as: 'staff', body, headers: formHeaders(body) })).status).toBe(200);
    }
    expect([h.r2.text('documents/a.bin'), h.r2.text('documents/b.bin'), h.r2.text('documents/c.bin')]).toEqual(['no filename', 'named file', 'empty name']);
    const noFile = concat(...field('name="cacheControl"', '3600'), ...field('name="other"', 'x'), `--${BOUNDARY}--`);
    const r = await h.run('POST', 'object/documents/d.bin', { as: 'staff', body: noFile, headers: formHeaders(noFile) });
    expect([r.status, await json(r)]).toEqual([400, { statusCode: '400', error: 'InvalidRequest', message: 'The request holds no file' }]);
  });

  it('type of the part in lower case, application/octet-stream without one; cacheControl defaults to 3600', async () => {
    const h = harness();
    const upper = browserForm(enc.encode('%PDF'), 'Application/PDF', { cacheControl: 'soon', metadata: false });
    expect((await h.run('POST', 'object/documents/upper.pdf', { as: 'staff', body: upper, headers: formHeaders(upper) })).status).toBe(200);
    expect(h.r2.object('documents/upper.pdf')?.httpMetadata).toEqual({ contentType: 'application/pdf', cacheControl: 'max-age=3600' });
    const untyped = browserForm(enc.encode('bytes'), undefined);
    expect((await h.run('POST', 'object/documents/untyped', { as: 'staff', body: untyped, headers: formHeaders(untyped) })).status).toBe(200);
    expect(h.r2.object('documents/untyped')?.httpMetadata?.contentType).toBe('application/octet-stream');
    // The bucket's type list holds for the part's type.
    const tenant = harness({ data: TENANTS });
    const gif = browserForm(enc.encode('GIF89a'), 'image/gif');
    const typed = await tenant.run('POST', 'object/tenant-alpha/logo/a.gif', { as: 'super_admin', body: gif, headers: formHeaders(gif) });
    expect([typed.status, await json(typed)]).toEqual([415, { statusCode: '415', error: 'invalid_mime_type', message: 'mime type image/gif is not supported' }]);
    expect(tenant.r2.keys()).toEqual([]);
  });

  it('a malformed body answers 400 InvalidRequest and stores nothing', async () => {
    const h = harness();
    const good = browserForm(enc.encode('x'), 'application/pdf');
    const cut = good.subarray(0, good.byteLength - `--${BOUNDARY}--\r\n`.length);
    const bodies: Array<[Uint8Array, Record<string, string>]> = [
      [cut, formHeaders(cut)],
      [good, { 'content-type': 'multipart/form-data' }],
      [good, formHeaders(good, 'other-boundary')],
      [good, formHeaders(good, '"unterminated')],
      [enc.encode(`--${BOUNDARY}\r\nContent-Type: text/plain\r\n\r\nx\r\n--${BOUNDARY}--`), formHeaders(enc.encode(`--${BOUNDARY}\r\nContent-Type: text/plain\r\n\r\nx\r\n--${BOUNDARY}--`))],
      [enc.encode(`--${BOUNDARY}\nContent-Disposition: form-data; name=""\n\nx\n--${BOUNDARY}--\n`), formHeaders(enc.encode(`--${BOUNDARY}\nContent-Disposition: form-data; name=""\n\nx\n--${BOUNDARY}--\n`))],
    ];
    for (const [body, headers] of bodies) {
      const r = await h.run('POST', 'object/documents/bad.pdf', { as: 'staff', body, headers: { ...headers, 'content-length': String(body.byteLength) } });
      expect([r.status, await json(r)]).toEqual([400, UNREADABLE]);
    }
    expect(h.r2.keys()).toEqual([]);
  });

  it('size limit: the file part counts (2 MiB for a tenant), and the form is read only up to the limit, declared or streamed', async () => {
    const h = harness({ data: TENANTS });
    const exact = browserForm(new Uint8Array(2 * MIB).fill(13), 'image/png');
    expect((await h.run('POST', 'object/tenant-alpha/logo/exact.png', { as: 'super_admin', body: exact, headers: formHeaders(exact) })).status).toBe(200);
    expect(h.r2.object('tenant-alpha/logo/exact.png')?.body.byteLength).toBe(2 * MIB);
    const over = browserForm(new Uint8Array(2 * MIB + 1), 'image/png');
    const r = await h.run('POST', 'object/tenant-alpha/logo/over.png', { as: 'super_admin', body: over, headers: formHeaders(over) });
    expect([r.status, await json(r)]).toEqual([413, { statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' }]);
    const huge = browserForm(new Uint8Array(3 * MIB), 'image/png');
    const declared = await h.run('POST', 'object/tenant-alpha/logo/huge.png', { as: 'super_admin', body: huge, headers: formHeaders(huge) });
    expect(declared.status).toBe(413);
    const streamed = await h.run('POST', 'object/tenant-alpha/logo/huge.png', { as: 'super_admin', body: new Blob([huge]).stream(), headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` } });
    expect(streamed.status).toBe(413);
    // A form over the limit is 413 even when it is also malformed: the limit is checked first.
    const hugeBad = huge.subarray(0, huge.byteLength - 4);
    expect((await h.run('POST', 'object/tenant-alpha/logo/huge.png', { as: 'super_admin', body: hugeBad, headers: formHeaders(hugeBad) })).status).toBe(413);
    expect(h.r2.keys()).toEqual(['tenant-alpha/logo/exact.png']);
  });
});

describe('raw uploads', () => {
  it('staff upload to rfq-files with the request type and Cache-Control; customers and partners may not', async () => {
    const h = harness();
    const body = new TextEncoder().encode('%PDF-1.7');
    const headers = { 'content-type': 'application/pdf', 'cache-control': 'max-age=120', 'content-length': String(body.byteLength) };
    for (const as of ['customer', 'partner', 'tenant_admin'] as const) {
      const r = await h.run('POST', 'object/rfq-files/RFQ-01122026-1/part-1/a.pdf', { as, body, headers });
      expect(r.status).toBe(403);
    }
    const ok = await h.run('POST', 'object/rfq-files/RFQ-01122026-1/part-1/a.pdf', { as: 'staff', body, headers });
    expect(ok.status).toBe(200);
    expect(await json(ok)).toMatchObject({ Key: 'rfq-files/RFQ-01122026-1/part-1/a.pdf' });
    expect(h.r2.object('rfq-files/RFQ-01122026-1/part-1/a.pdf')?.httpMetadata).toEqual({ contentType: 'application/pdf', cacheControl: 'max-age=120' });
    expect(h.r2.text('rfq-files/RFQ-01122026-1/part-1/a.pdf')).toBe('%PDF-1.7');
  });

  it('defaults: type application/octet-stream, max-age=3600', async () => {
    const h = harness();
    const r = await h.run('POST', 'object/quote-files/q/a.bin', { as: 'staff', body: new Uint8Array([1, 2, 3]) });
    expect(r.status).toBe(200);
    expect(h.r2.object('quote-files/q/a.bin')?.httpMetadata).toMatchObject({ cacheControl: 'max-age=3600' });
  });

  it('size limit: 10 MiB for documents, with and without a declared length', async () => {
    const h = harness();
    const over = new Uint8Array(10 * MIB + 1);
    const declared = await h.run('POST', 'object/documents/big.pdf', { as: 'staff', body: over, headers: { 'content-type': 'application/pdf', 'content-length': String(over.byteLength) } });
    expect(declared.status).toBe(413);
    const streamed = await h.run('POST', 'object/documents/big.pdf', { as: 'staff', body: new Blob([over]).stream(), headers: { 'content-type': 'application/pdf' } });
    expect(streamed.status).toBe(413);
    const exact = new Uint8Array(10 * MIB);
    expect((await h.run('POST', 'object/documents/exact.pdf', { as: 'staff', body: exact, headers: { 'content-type': 'application/pdf' } })).status).toBe(200);
    expect(h.r2.keys()).toEqual(['documents/exact.pdf']);
  });

  it('a malformed content type is refused', async () => {
    const h = harness();
    const r = await h.run('POST', 'object/documents/a.pdf', { as: 'staff', body: 'x', headers: { 'content-type': 'pdf please' } });
    expect(r.status).toBe(415);
    expect(await json(r)).toEqual({ statusCode: '415', error: 'invalid_mime_type', message: 'mime type is not supported' });
  });

  it('decodes the key once and refuses traversal', async () => {
    const h = harness();
    const ok = await h.run('POST', 'object/documents/catalog-docs/a%20b.pdf', { as: 'staff', body: 'x', headers: { 'content-type': 'application/pdf' } });
    expect(await json(ok)).toMatchObject({ Key: 'documents/catalog-docs/a b.pdf' });
    const bad = await h.run('POST', 'object/documents/..%2Frfq-files%2Fx.pdf', { as: 'staff', body: 'x', headers: { 'content-type': 'application/pdf' } });
    expect(bad.status).toBe(400);
    expect(await json(bad)).toEqual({ statusCode: '400', error: 'InvalidKey', message: 'Invalid key' });
  });

  it('an unknown bucket is 404 Bucket not found', async () => {
    const r = await harness().run('POST', 'object/media/a.png', { as: 'staff', body: 'x', headers: { 'content-type': 'image/png' } });
    expect(r.status).toBe(404);
  });
});

describe('sitemaps (in-process service writes, F7-27)', () => {
  it('the service principal upserts the sitemap exactly as the Phase 5 port sends it; nobody else writes there', async () => {
    const h = harness();
    const xml = '<?xml version="1.0"?><urlset/>';
    const headers = { 'x-upsert': 'true', 'content-type': 'application/xml', 'cache-control': 'max-age=3600' };
    expect((await h.run('POST', 'object/sitemaps/sitemap-complete.xml', { as: 'service', body: xml, headers })).status).toBe(200);
    expect((await h.run('POST', 'object/sitemaps/sitemap-complete.xml', { as: 'service', body: xml + ' ', headers })).status).toBe(200);
    expect(h.r2.text('sitemaps/sitemap-complete.xml')).toBe(xml + ' ');
    expect(h.r2.object('sitemaps/sitemap-complete.xml')?.customMetadata.owner).toBe('service');
    for (const as of ['staff', 'admin', 'super_admin'] as const) {
      expect((await h.run('POST', 'object/sitemaps/sitemap-complete.xml', { as, body: '<evil/>', headers })).status).toBe(403);
    }
    expect(h.r2.text('sitemaps/sitemap-complete.xml')).toBe(xml + ' ');
    // The type list holds for the service principal too.
    expect((await h.run('POST', 'object/sitemaps/x.html', { as: 'service', body: '<p/>', headers: { 'content-type': 'text/html' } })).status).toBe(415);
  });
});
