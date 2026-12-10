// Object listing (PHASE7_SPEC.md §4.10.3): POST /storage/v1/object/list/<bucket> with the storage-js body; folders
// and objects in storage-js shape, search, sort, limit and offset, and `[]` for a caller the list rule refuses.

import { describe, expect, it } from 'vitest';
import { createFakeS3 } from '../../../../shared/test/helpers/fake-s3';
import { harness, IDS, json } from './helpers';

const DEFAULTS = { limit: 100, offset: 0, sortBy: { column: 'name', order: 'asc' } };

function seeded() {
  const h = harness({ data: { tenants: [{ id: IDS.tenantA, slug: 'alpha' }] } });
  const t = (iso: string) => new Date(iso);
  h.r2.seed('rfq-files/RFQ-1/b.pdf', 'bb', { contentType: 'application/pdf', cacheControl: 'max-age=3600', uploaded: t('2026-12-01T10:00:00Z'), customMetadata: { id: '0a0b0c0d-0e0f-4a1b-8c1d-1e1f20212223', owner: IDS.staffUser } });
  h.r2.seed('rfq-files/RFQ-1/a.STEP', 'aaa', { contentType: 'application/step', uploaded: t('2026-12-03T10:00:00Z') });
  h.r2.seed('rfq-files/RFQ-1/part-1/c.pdf', 'c', { uploaded: t('2026-12-02T10:00:00Z') });
  h.r2.seed('rfq-files/RFQ-1/part-2/d.pdf', 'd', { uploaded: t('2026-12-02T10:00:00Z') });
  h.r2.seed('rfq-files/RFQ-2/e.pdf', 'e');
  h.r2.seed('rfq-files/RFQ-10/f.pdf', 'f');
  return h;
}

describe('listing', () => {
  it('lists the folder: objects with metadata, sub-folders with null id and metadata', async () => {
    const h = seeded();
    const r = await h.run('POST', 'object/list/rfq-files', { as: 'staff', json: { ...DEFAULTS, prefix: 'RFQ-1' } });
    expect(r.status).toBe(200);
    const items = (await json(r)) as Array<Record<string, unknown>>;
    expect(items.map((i) => i.name)).toEqual(['a.STEP', 'b.pdf', 'part-1', 'part-2']);
    expect(items[1]).toEqual({
      name: 'b.pdf',
      id: '0a0b0c0d-0e0f-4a1b-8c1d-1e1f20212223',
      updated_at: '2026-12-01T10:00:00.000Z',
      created_at: '2026-12-01T10:00:00.000Z',
      last_accessed_at: '2026-12-01T10:00:00.000Z',
      metadata: {
        eTag: expect.stringMatching(/^"[^"]+"$/),
        size: 2,
        mimetype: 'application/pdf',
        cacheControl: 'max-age=3600',
        lastModified: '2026-12-01T10:00:00.000Z',
        contentLength: 2,
        httpStatusCode: 200,
      },
    });
    expect(items[2]).toEqual({ name: 'part-1', id: null, updated_at: null, created_at: null, last_accessed_at: null, metadata: null });
    // An object stored without an id gets a stable uuid-shaped one.
    expect(items[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('lists the bucket root and treats the prefix as a folder, not a name prefix', async () => {
    const h = seeded();
    const root = (await json(await h.run('POST', 'object/list/rfq-files', { as: 'staff', json: { ...DEFAULTS, prefix: '' } }))) as Array<{ name: string }>;
    expect(root.map((i) => i.name)).toEqual(['RFQ-1', 'RFQ-10', 'RFQ-2']);
    const slashes = (await json(await h.run('POST', 'object/list/rfq-files', { as: 'staff', json: { ...DEFAULTS, prefix: '/RFQ-1//' } }))) as Array<{ name: string }>;
    expect(slashes.map((i) => i.name)).toEqual(['a.STEP', 'b.pdf', 'part-1', 'part-2']);
  });

  it('search keeps names that contain the text (case-insensitive)', async () => {
    const h = seeded();
    const r = (await json(await h.run('POST', 'object/list/rfq-files', { as: 'staff', json: { ...DEFAULTS, prefix: 'RFQ-1', search: 'B.PD' } }))) as Array<{ name: string }>;
    expect(r.map((i) => i.name)).toEqual(['b.pdf']);
    const app = (await json(await h.run('POST', 'object/list/rfq-files', { as: 'staff', json: { limit: 100, search: 'step', prefix: 'RFQ-1' } }))) as Array<{ name: string }>;
    expect(app.map((i) => i.name)).toEqual(['a.STEP']);
  });

  it('sorts by created_at descending with folders first (NULLS FIRST), then pages with limit and offset', async () => {
    const h = seeded();
    const body = { prefix: 'RFQ-1', sortBy: { column: 'created_at', order: 'desc' } };
    const all = (await json(await h.run('POST', 'object/list/rfq-files', { as: 'staff', json: { ...body, limit: 100, offset: 0 } }))) as Array<{ name: string }>;
    expect(all.map((i) => i.name)).toEqual(['part-1', 'part-2', 'a.STEP', 'b.pdf']);
    const asc = (await json(await h.run('POST', 'object/list/rfq-files', { as: 'staff', json: { prefix: 'RFQ-1', sortBy: { column: 'updated_at', order: 'asc' } } }))) as Array<{ name: string }>;
    expect(asc.map((i) => i.name)).toEqual(['b.pdf', 'a.STEP', 'part-1', 'part-2']);
    const page = (await json(await h.run('POST', 'object/list/rfq-files', { as: 'staff', json: { ...body, limit: 2, offset: 1 } }))) as Array<{ name: string }>;
    expect(page.map((i) => i.name)).toEqual(['part-2', 'a.STEP']);
    const nameDesc = (await json(await h.run('POST', 'object/list/rfq-files', { as: 'staff', json: { prefix: 'RFQ-1', sortBy: { column: 'name', order: 'desc' } } }))) as Array<{ name: string }>;
    expect(nameDesc.map((i) => i.name)).toEqual(['part-2', 'part-1', 'b.pdf', 'a.STEP']);
  });

  it('caps limit at 1,000 and pages through more than one R2 page', async () => {
    const h = harness();
    for (let i = 0; i < 1105; i++) h.r2.seed(`documents/many/${String(i).padStart(4, '0')}.pdf`, 'x');
    const r = (await json(await h.run('POST', 'object/list/documents', { as: 'staff', json: { prefix: 'many', limit: 5000 } }))) as Array<{ name: string }>;
    expect(r).toHaveLength(1000);
    const tail = (await json(await h.run('POST', 'object/list/documents', { as: 'staff', json: { prefix: 'many', limit: 1000, offset: 1100 } }))) as Array<{ name: string }>;
    expect(tail.map((i) => i.name)).toEqual(['1100.pdf', '1101.pdf', '1102.pdf', '1103.pdf', '1104.pdf']);
  });

  it('answers [] to a caller the list rule refuses', async () => {
    const h = seeded();
    h.r2.seed('tenant-alpha/logo/a.png', 'png');
    h.r2.seed('sitemaps/s.xml', '<x/>');
    for (const [as, bucket] of [['customer', 'rfq-files'], ['partner', 'rfq-files'], ['anon', 'rfq-files'], ['anon', 'sitemaps'], ['customer', 'tenant-alpha'], ['staff', 'tenant-alpha']] as const) {
      const r = await h.run('POST', `object/list/${bucket}`, { as, json: { ...DEFAULTS, prefix: '' } });
      expect(r.status).toBe(200);
      expect(await json(r)).toEqual([]);
    }
    expect(((await json(await h.run('POST', 'object/list/tenant-alpha', { as: 'tenant_admin', json: { prefix: 'logo' } }))) as unknown[]).length).toBe(1);
    expect(((await json(await h.run('POST', 'object/list/sitemaps', { as: 'staff', json: {} }))) as unknown[]).length).toBe(1);
    expect(h.r2.calls.filter((c) => c.op === 'list').length).toBe(2);
  });

  it('refuses a traversal prefix and an unknown bucket', async () => {
    const h = seeded();
    const bad = await h.run('POST', 'object/list/rfq-files', { as: 'staff', json: { prefix: '../sitemaps' } });
    expect(bad.status).toBe(400);
    expect((await h.run('POST', 'object/list/media', { as: 'staff', json: {} })).status).toBe(404);
  });

  it('works on a store that ignores the delimiter (the R2 view of fake-s3)', async () => {
    const fake = createFakeS3([{ name: 'microns-storage', host: 'acct.eu.r2.cloudflarestorage.com', style: 'path', region: 'auto', accessKeyId: 'AKIDTEST', secretAccessKey: 'not-a-secret' }]);
    fake.seed('microns-storage', 'rfq-files/RFQ-1/b.pdf', 'bb', { contentType: 'application/pdf' });
    fake.seed('microns-storage', 'rfq-files/RFQ-1/part-1/c.pdf', 'c');
    fake.seed('microns-storage', 'rfq-files/RFQ-1/part-1/d.pdf', 'd');
    const h = harness({ env: { STORAGE_FILES: fake.r2Binding('microns-storage') } });
    const items = (await json(await h.run('POST', 'object/list/rfq-files', { as: 'staff', json: { ...DEFAULTS, prefix: 'RFQ-1' } }))) as Array<{ name: string; id: string | null }>;
    expect(items.map((i) => [i.name, i.id === null])).toEqual([['b.pdf', false], ['part-1', true]]);
  });
});
