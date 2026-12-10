// Routing of /storage/v1 (PHASE7_SPEC.md §4.10.3, §4.14): operations that are not offered answer 400 NotSupported,
// unknown paths 404, and failures of the store, the database or the configuration 503 in the storage error shape
// (never 500), without the object key in the log.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { harness, IDS, json, NOT_SUPPORTED, UNAVAILABLE } from './helpers';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('operations that are not offered', () => {
  it.each([
    ['PUT', 'object/documents/a.pdf'],
    ['POST', 'object/move'],
    ['POST', 'object/copy'],
    ['GET', 'object/info/documents/a.pdf'],
    ['POST', 'object/upload/sign/documents/a.pdf'],
    ['PUT', 'object/upload/sign/documents/a.pdf?token=x'],
    ['GET', 'render/image/public/tenant-alpha/logo/a.png'],
    ['GET', 'render/image/authenticated/documents/a.pdf'],
    ['POST', 'object/sign/documents'],
    ['GET', 'object/list/documents'],
    ['POST', 'object/public/sitemaps/a.xml'],
    ['DELETE', 'object/authenticated/documents/a.pdf'],
    ['PATCH', 'object/documents/a.pdf'],
  ])('%s %s → 400 NotSupported', async (method, path) => {
    const h = harness();
    h.r2.seed('documents/a.pdf', '%PDF');
    const r = await h.run(method, path, { as: 'staff', json: method === 'GET' ? undefined : {} });
    expect(r.status).toBe(400);
    expect(await json(r)).toEqual(NOT_SUPPORTED);
    expect(h.r2.keys()).toEqual(['documents/a.pdf']);
  });
});

describe('unknown paths', () => {
  it.each(['', 'objects/documents/a.pdf', 'version', 'object', 'object/', 's3/documents'])('%j → 404', async (path) => {
    const r = await harness().run('GET', path, { as: 'staff' });
    expect(r.status).toBe(404);
    expect(await json(r)).toEqual({ statusCode: '404', error: 'not_found', message: 'Route not found' });
  });
});

describe('503, never 500', () => {
  it('a missing STORAGE_FILES binding answers 503 for object operations; bucket endpoints still answer', async () => {
    const h = harness({ withStore: false });
    for (const [method, path] of [['GET', 'object/public/sitemaps/s.xml'], ['GET', 'object/documents/a.pdf'], ['POST', 'object/list/documents']] as const) {
      const r = await h.run(method, path, { as: 'staff', json: method === 'POST' ? {} : undefined });
      expect(r.status).toBe(503);
      expect(await json(r)).toEqual(UNAVAILABLE);
    }
    expect((await h.run('GET', 'bucket', { as: 'staff' })).status).toBe(200);
  });

  it('a store failure answers 503 and logs no key', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = harness();
    h.r2.failNext('get');
    const r = await h.run('GET', 'object/documents/secret-name.pdf', { as: 'staff' });
    expect(r.status).toBe(503);
    expect(await json(r)).toEqual(UNAVAILABLE);
    // One event line in the format of the other surfaces; it cannot be read as a `data <surface> …` request line.
    expect(errors.mock.calls.length).toBe(1);
    expect(errors.mock.calls[0]).toHaveLength(1);
    const logged = String(errors.mock.calls[0][0]);
    expect(logged).toMatch(/^\[microns-ops\] storage surface failed error=[A-Za-z]+$/);
    expect(logged).not.toContain('secret-name');
    expect(logged).not.toContain('documents');
  });

  it('a database failure during a lookup answers 503', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = harness({ data: { tenants: [{ id: IDS.tenantA, slug: 'alpha' }] } });
    h.engine.failWith = new Error('D1_ERROR: overloaded');
    const tenant = await h.run('GET', 'object/public/tenant-alpha/logo/a.png');
    expect(tenant.status).toBe(503);
    const rfq = await h.run('GET', 'object/rfq-files/RFQ-1/a.pdf', { as: 'customer' });
    expect(rfq.status).toBe(503);
    expect(await json(rfq)).toEqual(UNAVAILABLE);
  });

  it('a HEAD failure answers 503 without a body', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = harness();
    h.r2.failNext('head');
    const r = await h.run('HEAD', 'object/public/sitemaps/s.xml');
    expect(r.status).toBe(503);
    expect(await r.text()).toBe('');
  });

  it('a broken JSON body is a 400, not a failure', async () => {
    const h = harness();
    for (const body of ['{', '[]', '"x"', 'null']) {
      const r = await h.run('POST', 'object/list/documents', { as: 'staff', body, headers: { 'content-type': 'application/json' } });
      expect(r.status).toBe(400);
      expect(((await json(r)) as { error: string }).error).toBe('InvalidRequest');
    }
    const big = await h.run('POST', 'object/list/documents', { as: 'staff', body: JSON.stringify({ prefix: 'x'.repeat(300 * 1024) }), headers: { 'content-type': 'application/json' } });
    expect(big.status).toBe(400);
  });
});

describe('principals', () => {
  it('the service principal reaches every bucket', async () => {
    const h = harness({ data: { tenants: [{ id: IDS.tenantA, slug: 'alpha' }] } });
    for (const bucket of ['rfq-files', 'quote-files', 'documents', 'sitemaps', 'tenant-alpha']) {
      const type = bucket === 'sitemaps' ? 'application/xml' : 'image/png';
      const path = bucket === 'tenant-alpha' ? 'logo/x' : 'x';
      expect((await h.run('POST', `object/${bucket}/${path}`, { as: 'service', body: 'x', headers: { 'content-type': type } })).status).toBe(200);
      expect((await h.run('GET', `object/${bucket}/${path}`, { as: 'service' })).status).toBe(200);
      expect(((await json(await h.run('POST', `object/list/${bucket}`, { as: 'service', json: {} }))) as unknown[]).length).toBeGreaterThan(0);
    }
    // No row lookup for the service principal: only the tenant read for the tenant bucket.
    expect(h.engine.calls.every((c) => c.table === 'tenants')).toBe(true);
  });

  it('an anonymous request without a context is treated as anonymous', async () => {
    const h = harness();
    h.r2.seed('documents/a.pdf', '%PDF');
    expect((await h.run('GET', 'object/documents/a.pdf', { as: 'anon', auth: 'none' })).status).toBe(400);
    expect((await h.run('POST', 'object/documents/b.pdf', { as: 'anon', auth: 'none', body: 'x' })).status).toBe(403);
  });
});
