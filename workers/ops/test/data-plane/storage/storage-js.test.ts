// The /storage/v1 surface as the unchanged storage-js 2.101.1 client (the root install the browser bundles) speaks
// to it (PHASE7_SPEC.md §4.10.3; wire protocol of the client): multipart uploads with the empty-name file part,
// upsert, public URLs, listing with search, signed URLs followed without auth, downloads under the role rules,
// exists(), remove, the bucket calls the app makes before uploads, and the error mapping of StorageApiError.

import { StorageApiError, StorageClient } from '@supabase/storage-js';
import { describe, expect, it, vi } from 'vitest';
import { handleStorage } from '../../../src/data-plane/storage/router';
import { CONTEXTS, harness, IDS, type ClassName, type Harness } from './helpers';

const STORAGE_URL = 'https://www.micronshub.eu/storage/v1';
const RFQ = { id: '0f0e0d0c-0b0a-4909-8807-060504030201', rfq_number: 'RFQ-01122026-1', customer_id: IDS.customer };

/** A storage-js client whose fetch reaches the surface in-process as principal `as`. */
function client(h: Harness, as: ClassName): StorageClient {
  const ctx = CONTEXTS[as];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input as RequestInfo, init);
    const path = new URL(request.url).pathname.slice('/storage/v1/'.length);
    return handleStorage(request, path, { env: h.env, principal: ctx.principal, auth: as === 'service' ? null : ctx, engine: h.engine });
  }) as typeof fetch;
  return new StorageClient(STORAGE_URL, { apikey: 'microns-public-anon-key' }, fetchImpl);
}

/** What a browser does with a URL from getPublicUrl() or createSignedUrl(): a plain GET without auth headers. */
async function follow(h: Harness, url: string): Promise<Response> {
  const request = new Request(url);
  return handleStorage(request, new URL(url).pathname.slice('/storage/v1/'.length), { env: h.env, principal: { kind: 'anon' }, auth: CONTEXTS.anon, engine: h.engine });
}

function setup(): Harness {
  return harness({
    data: {
      tenants: [{ id: IDS.tenantA, slug: 'alpha' }],
      rfqs: [RFQ],
      rfqFiles: [{ rfq_id: RFQ.id, file_path: 'RFQ-01122026-1/part-1/drawing.pdf' }],
    },
  });
}

describe('storage-js 2.101.1 against /storage/v1', () => {
  it('listBuckets, getBucket, createBucket (known, tenant, unknown) and updateBucket', async () => {
    const h = setup();
    const s = client(h, 'super_admin');
    const { data: buckets, error } = await s.listBuckets();
    expect(error).toBeNull();
    expect(buckets?.map((b) => b.name)).toEqual(['rfq-files', 'quote-files', 'documents', 'sitemaps', 'tenant-alpha']);
    expect((await s.getBucket('sitemaps')).data).toMatchObject({ id: 'sitemaps', public: true });
    expect(await s.createBucket('tenant-alpha', { public: true, fileSizeLimit: 2097152, allowedMimeTypes: ['image/png'] })).toEqual({ data: { name: 'tenant-alpha' }, error: null });
    expect((await s.createBucket('rfq-files', { public: true, fileSizeLimit: 52428800 })).data).toEqual({ name: 'rfq-files' });
    const unknown = await s.createBucket('blog-images', { public: true });
    expect(unknown.data).toBeNull();
    expect(unknown.error).toBeInstanceOf(StorageApiError);
    expect(unknown.error).toMatchObject({ message: 'Bucket is not configured', status: 400, statusCode: '400' });
    expect((await s.updateBucket('rfq-files', { public: true })).data).toEqual({ message: 'Successfully updated' });
  });

  it('tenant logo: multipart upload with upsert, getPublicUrl, then a GET with the security headers', async () => {
    const h = setup();
    const s = client(h, 'tenant_admin').from('tenant-alpha');
    const file = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'mark.svg', { type: 'image/svg+xml' });
    const up = await s.upload('logo/mark.svg', file, { upsert: true });
    expect(up.error).toBeNull();
    expect(up.data).toEqual({ path: 'logo/mark.svg', id: expect.any(String), fullPath: 'tenant-alpha/logo/mark.svg' });
    const again = await s.upload('logo/mark.svg', new File(['<svg/>'], 'mark.svg', { type: 'image/svg+xml' }), { upsert: true });
    expect(again.error).toBeNull();
    expect(h.r2.object('tenant-alpha/logo/mark.svg')?.httpMetadata).toEqual({ contentType: 'image/svg+xml', cacheControl: 'max-age=3600' });
    const { data } = s.getPublicUrl('logo/mark.svg');
    expect(data.publicUrl).toBe(`${STORAGE_URL}/object/public/tenant-alpha/logo/mark.svg`);
    const got = await follow(h, data.publicUrl);
    expect(got.status).toBe(200);
    expect(await got.text()).toBe('<svg/>');
    expect(got.headers.get('content-security-policy')).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox");
    expect(got.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('a duplicate upload without upsert is a StorageApiError with statusCode 409; a GIF logo is refused', async () => {
    const h = setup();
    const s = client(h, 'super_admin').from('tenant-alpha');
    expect((await s.upload('logo/a.png', new Blob(['1'], { type: 'image/png' }))).error).toBeNull();
    const dup = await s.upload('logo/a.png', new Blob(['2'], { type: 'image/png' }));
    expect(dup.error).toBeInstanceOf(StorageApiError);
    expect(dup.error).toMatchObject({ message: 'The resource already exists', status: 400, statusCode: '409' });
    const gif = await s.upload('logo/a.gif', new Blob(['GIF89a'], { type: 'image/gif' }), { upsert: true });
    expect(gif.error).toMatchObject({ status: 415, statusCode: '415' });
  });

  it('list with search, download and remove in rfq-files (staff)', async () => {
    const h = setup();
    const s = client(h, 'staff').from('rfq-files');
    const pdf = new Blob(['%PDF-1.7 drawing'], { type: 'application/pdf' });
    expect((await s.upload('RFQ-01122026-1/part-1/drawing.pdf', pdf, { cacheControl: '3600', upsert: true })).error).toBeNull();
    expect((await s.upload('RFQ-01122026-1/part-1/notes.txt', 'notes', { contentType: 'text/plain' })).error).toBeNull();
    const listed = await s.list('RFQ-01122026-1/part-1', { limit: 100, search: 'drawing' });
    expect(listed.error).toBeNull();
    expect(listed.data?.map((f) => f.name)).toEqual(['drawing.pdf']);
    const root = await s.list('', { sortBy: { column: 'created_at', order: 'desc' } });
    expect(root.data?.map((f) => [f.name, f.id])).toEqual([['RFQ-01122026-1', null]]);
    const dl = await s.download('RFQ-01122026-1/part-1/drawing.pdf');
    expect(dl.error).toBeNull();
    expect(await (dl.data as Blob).text()).toBe('%PDF-1.7 drawing');
    expect((await s.exists('RFQ-01122026-1/part-1/drawing.pdf')).data).toBe(true);
    expect((await s.exists('RFQ-01122026-1/part-1/none.pdf')).data).toBe(false);
    const removed = await s.remove(['RFQ-01122026-1/part-1/notes.txt', 'RFQ-01122026-1/missing.txt']);
    expect(removed.error).toBeNull();
    expect((removed.data as Array<{ name: string }>).map((o) => o.name)).toEqual(['RFQ-01122026-1/part-1/notes.txt']);
    expect(h.r2.keys()).toEqual(['rfq-files/RFQ-01122026-1/part-1/drawing.pdf']);
  });

  it('a customer: createSignedUrl of its RFQ file, followed without auth; nothing else', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-06T12:00:00Z'));
      const h = setup();
      h.r2.seed('rfq-files/RFQ-01122026-1/part-1/drawing.pdf', '%PDF-own', { contentType: 'application/pdf' });
      h.r2.seed('rfq-files/RFQ-01122026-2/part-1/other.pdf', '%PDF-other', { contentType: 'application/pdf' });
      const s = client(h, 'customer').from('rfq-files');
      const signed = await s.createSignedUrl('RFQ-01122026-1/part-1/drawing.pdf', 60);
      expect(signed.error).toBeNull();
      expect(signed.data?.signedUrl).toMatch(/^https:\/\/www\.micronshub\.eu\/storage\/v1\/object\/sign\/rfq-files\/RFQ-01122026-1\/part-1\/drawing\.pdf\?token=/);
      const got = await follow(h, signed.data!.signedUrl);
      expect(got.status).toBe(200);
      expect(await got.text()).toBe('%PDF-own');
      expect(got.headers.get('content-security-policy')).toBeNull();
      // With ?download the browser saves it.
      const asFile = await s.createSignedUrl('RFQ-01122026-1/part-1/drawing.pdf', 60, { download: true });
      expect((await follow(h, asFile.data!.signedUrl)).headers.get('content-disposition')).toContain('attachment');
      vi.setSystemTime(new Date('2026-12-06T12:01:00Z'));
      const late = await follow(h, signed.data!.signedUrl);
      expect(late.status).toBe(400);
      expect(await late.json()).toEqual({ statusCode: '400', error: 'InvalidJWT', message: 'jwt expired' });
      // Other customers' files: neither download nor a signed URL; the listing is empty.
      expect((await s.download('RFQ-01122026-2/part-1/other.pdf')).error).toMatchObject({ status: 400, statusCode: '404', message: 'Object not found' });
      expect((await s.createSignedUrl('RFQ-01122026-2/part-1/other.pdf', 60)).error).toMatchObject({ statusCode: '404' });
      expect((await s.list('RFQ-01122026-1/part-1')).data).toEqual([]);
      // Own file downloads directly too; uploads and removes are refused.
      expect((await s.download('RFQ-01122026-1/part-1/drawing.pdf')).error).toBeNull();
      expect((await s.upload('RFQ-01122026-1/part-1/x.pdf', new Blob(['x'], { type: 'application/pdf' }))).error).toMatchObject({ status: 403, statusCode: '403' });
      expect((await s.remove(['RFQ-01122026-1/part-1/drawing.pdf'])).data).toEqual([]);
      expect(h.r2.keys()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the documents flow: staff upload, public URL is not served (private bucket)', async () => {
    const h = setup();
    const s = client(h, 'staff').from('documents');
    expect((await s.upload('catalog-docs/1_sheet.pdf', new File(['%PDF'], 'sheet.pdf', { type: 'application/pdf' }))).error).toBeNull();
    const { data } = s.getPublicUrl('catalog-docs/1_sheet.pdf');
    expect((await follow(h, data.publicUrl)).status).toBe(400);
  });

  it('the unsupported calls fail with NotSupported', async () => {
    const h = setup();
    const s = client(h, 'staff').from('documents');
    expect((await s.move('a.pdf', 'b.pdf')).error).toMatchObject({ status: 400, message: 'Operation not supported' });
    expect((await s.copy('a.pdf', 'b.pdf')).error).toMatchObject({ status: 400, message: 'Operation not supported' });
    expect((await s.createSignedUrls(['a.pdf'], 60)).error).toMatchObject({ status: 400, message: 'Operation not supported' });
    expect((await s.update('a.pdf', new Blob(['x']))).error).toMatchObject({ status: 400, message: 'Operation not supported' });
    expect((await s.createSignedUploadUrl('a.pdf')).error).toMatchObject({ status: 400, message: 'Operation not supported' });
    expect((await client(h, 'super_admin').deleteBucket('documents')).error).toMatchObject({ status: 403, message: 'Not allowed' });
    expect((await client(h, 'super_admin').emptyBucket('documents')).error).toMatchObject({ status: 403, message: 'Not allowed' });
  });
});
