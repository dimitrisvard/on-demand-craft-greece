// Public object reads (PHASE7_SPEC.md §4.10.3): bytes only from public buckets of the registry, with the object's
// Cache-Control and the security headers; the same function serves the site in-process (§4.13). Runs on the memory
// R2 of these tests and on the R2 view of fake-s3.ts.

import { describe, expect, it } from 'vitest';
import { createFakeS3 } from '../../helpers/fake-s3';
import { bucketIdFromSegment, servePublicObject } from '../../../src/storage/compat/public-read';
import { createMemoryR2 } from './memory-r2';

const SLUGS = new Set(['alpha']);

function stores(): Array<{ name: string; store: R2Bucket; seed(key: string, body: string, type: string, cacheControl?: string): void }> {
  const memory = createMemoryR2();
  const fake = createFakeS3([{ name: 'microns-storage', host: 'acct.eu.r2.cloudflarestorage.com', style: 'path', region: 'auto', accessKeyId: 'AKIDTEST', secretAccessKey: 'not-a-secret' }]);
  return [
    { name: 'memory-r2', store: memory.binding, seed: (k, b, t, c) => memory.seed(k, b, { contentType: t, cacheControl: c }) },
    { name: 'fake-s3 R2 view', store: fake.r2Binding('microns-storage'), seed: (k, b, t) => fake.seed('microns-storage', k, b, { contentType: t }) },
  ];
}

async function bodyOf(r: Response): Promise<unknown> {
  return JSON.parse(await r.text());
}

describe.each(stores())('servePublicObject on $name', ({ store, seed }) => {
  it('serves an object of a public bucket with its type and the security headers', async () => {
    seed('sitemaps/sitemap-complete.xml', '<urlset/>', 'application/xml', 'max-age=3600');
    const r = await servePublicObject(store, 'sitemaps', 'sitemap-complete.xml', 'GET', SLUGS);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('<urlset/>');
    expect(r.headers.get('content-type')).toBe('application/xml');
    expect(r.headers.get('cache-control')).toBe('max-age=3600');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('content-security-policy')).toContain('sandbox');
  });

  it('answers HEAD with the headers and no body', async () => {
    seed('tenant-alpha/logo/mark.svg', '<svg/>', 'image/svg+xml');
    const r = await servePublicObject(store, 'tenant-alpha', 'logo/mark.svg', 'HEAD', SLUGS);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-length')).toBe('6');
    expect(r.headers.get('content-security-policy')).toContain('sandbox');
    expect(await r.text()).toBe('');
  });

  it('decodes the path once', async () => {
    seed('tenant-alpha/logo/a b.png', 'png', 'image/png');
    const r = await servePublicObject(store, 'tenant-alpha', 'logo/a%20b.png', 'GET', SLUGS);
    expect(r.status).toBe(200);
  });

  it('answers a private bucket as if the object were missing', async () => {
    seed('rfq-files/RFQ-1/a.pdf', '%PDF', 'application/pdf');
    const r = await servePublicObject(store, 'rfq-files', 'RFQ-1/a.pdf', 'GET', SLUGS);
    expect(r.status).toBe(400);
    expect(await bodyOf(r)).toEqual({ statusCode: '404', error: 'not_found', message: 'Object not found' });
  });

  it('answers a missing object 400 not_found and an unknown bucket 404', async () => {
    const missing = await servePublicObject(store, 'sitemaps', 'nope.xml', 'GET', SLUGS);
    expect(missing.status).toBe(400);
    expect(await bodyOf(missing)).toEqual({ statusCode: '404', error: 'not_found', message: 'Object not found' });
    const unknown = await servePublicObject(store, 'media', 'x.png', 'GET', SLUGS);
    expect(unknown.status).toBe(404);
    expect(await bodyOf(unknown)).toEqual({ statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' });
    const noTenant = await servePublicObject(store, 'tenant-gamma', 'logo/x.png', 'GET', SLUGS);
    expect(noTenant.status).toBe(404);
  });

  it('refuses a traversal key', async () => {
    const r = await servePublicObject(store, 'sitemaps', '..%2Frfq-files%2FRFQ-1%2Fa.pdf', 'GET', SLUGS);
    expect(r.status).toBe(400);
    expect(await bodyOf(r)).toEqual({ statusCode: '400', error: 'InvalidKey', message: 'Invalid key' });
  });
});

describe('servePublicObject failures', () => {
  it('answers 503 in the storage shape when the store fails', async () => {
    const r2 = createMemoryR2();
    r2.failNext('get');
    const r = await servePublicObject(r2.binding, 'sitemaps', 'sitemap-complete.xml', 'GET', SLUGS);
    expect(r.status).toBe(503);
    expect(await bodyOf(r)).toEqual({ statusCode: '503', error: 'Unavailable', message: 'Temporarily unavailable' });
  });

  it('bucketIdFromSegment decodes once and refuses a malformed escape', () => {
    expect(bucketIdFromSegment('tenant-alpha')).toBe('tenant-alpha');
    expect(bucketIdFromSegment('tenant%2Dalpha')).toBe('tenant-alpha');
    expect(bucketIdFromSegment('%E0%A4%A')).toBeNull();
  });
});
