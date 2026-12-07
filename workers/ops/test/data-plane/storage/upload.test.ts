// Uploads to /storage/v1/object/<bucket>/<path> (PHASE7_SPEC.md §4.10.2, §4.10.3): multipart as storage-js sends a
// Blob and raw bodies, the upload rule per bucket, x-upsert, duplicate refusal, size and type limits, object
// metadata, and the in-process service write of the sitemap (F7-27).

import { describe, expect, it } from 'vitest';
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
