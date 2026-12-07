// Bucket endpoints of /storage/v1 (PHASE7_SPEC.md §4.10.3): answered from the fixed registry, never a state change.

import { describe, expect, it } from 'vitest';
import { BUCKET_NOT_FOUND, harness, IDS, json, NOT_SUPPORTED, type ClassName } from './helpers';

const TENANTS = [
  { id: IDS.tenantA, slug: 'alpha' },
  { id: IDS.tenantB, slug: 'beta' },
];

describe('GET /storage/v1/bucket', () => {
  it('lists the registry with one row per existing tenant, to any principal', async () => {
    const h = harness({ data: { tenants: TENANTS } });
    for (const as of ['anon', 'customer', 'staff', 'service'] as const) {
      const r = await h.run('GET', 'bucket', { as });
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8');
      const rows = (await json(r)) as Array<{ id: string; name: string; public: boolean }>;
      expect(rows.map((b) => b.id)).toEqual(['rfq-files', 'quote-files', 'documents', 'sitemaps', 'tenant-alpha', 'tenant-beta']);
      expect(rows.find((b) => b.id === 'rfq-files')?.public).toBe(false);
    }
    // The tenants are read under each caller's own principal, so the row policy of §4.6.2 decides.
    expect(h.engine.calls.map((c) => [c.table, c.principal])).toEqual([
      ['tenants', 'anon'],
      ['tenants', 'user'],
      ['tenants', 'user'],
      ['tenants', 'service'],
    ]);
  });

  it('accepts a trailing slash', async () => {
    const r = await harness().run('GET', 'bucket/');
    expect(r.status).toBe(200);
    expect(((await json(r)) as unknown[]).length).toBe(4);
  });
});

describe('GET /storage/v1/bucket/<id>', () => {
  it('answers a known bucket and a tenant bucket', async () => {
    const h = harness({ data: { tenants: TENANTS } });
    const r = await h.run('GET', 'bucket/sitemaps', { as: 'customer' });
    expect(r.status).toBe(200);
    expect(await json(r)).toMatchObject({ id: 'sitemaps', name: 'sitemaps', owner: '', public: true, allowed_mime_types: ['application/xml', 'text/xml'] });
    const t = await h.run('GET', 'bucket/tenant-alpha', { as: 'anon' });
    expect(await json(t)).toMatchObject({ id: 'tenant-alpha', public: true, file_size_limit: 2 * 1024 * 1024 });
  });

  it('answers 404 for any other name', async () => {
    const h = harness({ data: { tenants: TENANTS } });
    for (const id of ['media', 'tenant-gamma', 'blog-images']) {
      const r = await h.run('GET', `bucket/${id}`, { as: 'staff' });
      expect(r.status).toBe(404);
      expect(await json(r)).toEqual(BUCKET_NOT_FOUND);
    }
  });
});

describe('POST /storage/v1/bucket', () => {
  it('answers a known bucket or an existing tenant bucket with its name and changes nothing', async () => {
    const h = harness({ data: { tenants: TENANTS } });
    const known = await h.run('POST', 'bucket', { as: 'staff', json: { id: 'rfq-files', name: 'rfq-files', public: true, file_size_limit: 52428800 } });
    expect(known.status).toBe(200);
    expect(await json(known)).toEqual({ name: 'rfq-files' });
    const tenant = await h.run('POST', 'bucket', { as: 'tenant_admin', json: { id: 'tenant-alpha', name: 'tenant-alpha', public: true } });
    expect(await json(tenant)).toEqual({ name: 'tenant-alpha' });
    // Registry unchanged: the bucket asked for as public stays private.
    const row = await json(await h.run('GET', 'bucket/rfq-files', { as: 'staff' }));
    expect(row).toMatchObject({ public: false });
    expect(h.r2.calls).toEqual([]);
  });

  it('refuses an unknown name, also from staff and the service principal', async () => {
    const h = harness({ data: { tenants: TENANTS } });
    for (const as of ['anon', 'staff', 'service'] as const) {
      for (const body of [{ id: 'media', name: 'media', public: true }, { id: 'tenant-gamma' }, {}]) {
        const r = await h.run('POST', 'bucket', { as, json: body });
        expect(r.status).toBe(400);
        expect(await json(r)).toEqual({ statusCode: '400', error: 'InvalidBucket', message: 'Bucket is not configured' });
      }
    }
  });
});

describe('PUT, DELETE and empty', () => {
  it('PUT of a known bucket succeeds without effect; an unknown one is 404', async () => {
    const h = harness();
    const r = await h.run('PUT', 'bucket/rfq-files', { as: 'staff', json: { id: 'rfq-files', name: 'rfq-files', public: true } });
    expect(r.status).toBe(200);
    expect(await json(r)).toEqual({ message: 'Successfully updated' });
    expect(await json(await h.run('GET', 'bucket/rfq-files'))).toMatchObject({ public: false });
    const unknown = await h.run('PUT', 'bucket/media', { as: 'staff', json: { public: true } });
    expect(unknown.status).toBe(404);
  });

  it('never deletes or empties a bucket, whoever asks', async () => {
    const h = harness();
    h.r2.seed('documents/a.pdf', '%PDF');
    for (const as of ['anon', 'staff', 'super_admin', 'service'] as const) {
      const del = await h.run('DELETE', 'bucket/documents', { as, json: {} });
      expect(del.status).toBe(403);
      expect(await json(del)).toEqual({ statusCode: '403', error: 'Unauthorized', message: 'Not allowed' });
      const empty = await h.run('POST', 'bucket/documents/empty', { as });
      expect(empty.status).toBe(403);
    }
    expect(h.r2.keys()).toEqual(['documents/a.pdf']);
  });

  it('other methods on bucket paths are not supported', async () => {
    const h = harness();
    for (const [method, path] of [['DELETE', 'bucket'], ['PATCH', 'bucket/documents'], ['GET', 'bucket/documents/empty'], ['GET', 'bucket/documents/x/y']] as const) {
      const r = await h.run(method, path, { as: 'staff' });
      expect(r.status).toBe(400);
      expect(await json(r)).toEqual(NOT_SUPPORTED);
    }
  });
});

describe('inactive tenants', () => {
  // Tenant A (administered by the tenant_admin context) is inactive; tenant B is active.
  const MIXED = [
    { id: IDS.tenantA, slug: 'alpha', is_active: false },
    { id: IDS.tenantB, slug: 'beta' },
  ];

  async function bucketIds(h: ReturnType<typeof harness>, as: ClassName): Promise<string[]> {
    const r = await h.run('GET', 'bucket', { as });
    expect(r.status).toBe(200);
    return ((await json(r)) as Array<{ id: string }>).map((b) => b.id);
  }

  it('an inactive tenant is absent from the bucket list of the anonymous principal and present for super_admin', async () => {
    const h = harness({ data: { tenants: MIXED } });
    expect(await bucketIds(h, 'anon')).toEqual(['rfq-files', 'quote-files', 'documents', 'sitemaps', 'tenant-beta']);
    for (const as of ['customer', 'partner', 'staff', 'admin'] as const) {
      expect(await bucketIds(h, as)).not.toContain('tenant-alpha');
    }
    for (const as of ['super_admin', 'service', 'tenant_admin'] as const) {
      expect(await bucketIds(h, as)).toEqual(['rfq-files', 'quote-files', 'documents', 'sitemaps', 'tenant-alpha', 'tenant-beta']);
    }
  });

  it('to the anonymous principal an inactive tenant bucket answers as a name that never existed', async () => {
    const h = harness({ data: { tenants: MIXED } });
    h.r2.seed('tenant-alpha/logo/a.png', 'png', { contentType: 'image/png' });
    h.r2.seed('tenant-beta/logo/b.png', 'png', { contentType: 'image/png' });
    for (const id of ['tenant-alpha', 'tenant-gamma']) {
      const get = await h.run('GET', `bucket/${id}`);
      expect(get.status).toBe(404);
      expect(await json(get)).toEqual(BUCKET_NOT_FOUND);
      const create = await h.run('POST', 'bucket', { json: { id, name: id, public: true } });
      expect(create.status).toBe(400);
      expect(await json(create)).toEqual({ statusCode: '400', error: 'InvalidBucket', message: 'Bucket is not configured' });
      const pub = await h.run('GET', `object/public/${id}/logo/a.png`);
      expect(pub.status).toBe(404);
      expect(await json(pub)).toEqual(BUCKET_NOT_FOUND);
    }
    expect((await h.run('GET', 'object/public/tenant-beta/logo/b.png')).status).toBe(200);
  });

  it('super_admin and the admin of that tenant still reach an inactive tenant bucket; other users do not', async () => {
    const h = harness({ data: { tenants: MIXED } });
    const headers = { 'content-type': 'image/png', 'x-upsert': 'true' };
    for (const as of ['super_admin', 'tenant_admin'] as const) {
      expect((await h.run('GET', 'bucket/tenant-alpha', { as })).status).toBe(200);
      expect((await h.run('POST', 'object/tenant-alpha/logo/mark.png', { as, body: 'png', headers })).status).toBe(200);
      const listed = await h.run('POST', 'object/list/tenant-alpha', { as, json: { prefix: 'logo' } });
      expect(((await json(listed)) as Array<{ name: string }>).map((o) => o.name)).toEqual(['mark.png']);
    }
    for (const as of ['customer', 'staff'] as const) {
      const r = await h.run('POST', 'object/tenant-alpha/logo/mark.png', { as, body: 'png', headers });
      expect(r.status).toBe(404);
      expect(await json(r)).toEqual(BUCKET_NOT_FOUND);
    }
    expect(h.r2.keys()).toEqual(['tenant-alpha/logo/mark.png']);
  });
});
