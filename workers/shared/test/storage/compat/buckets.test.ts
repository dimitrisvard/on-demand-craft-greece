// Bucket registry and the per-bucket rules × principal of the storage surface (PHASE7_SPEC.md §4.10.1).

import { describe, expect, it, vi } from 'vitest';
import {
  BUCKET_REGISTRY_TIMESTAMP,
  fpathMatches,
  listBucketRows,
  resolveBucket,
  storageAllowed,
  type BucketRule,
  type StorageAction,
  type StorageDeps,
} from '../../../src/storage/compat/buckets';
import { CLASS_NAMES, CONTEXTS, IDS, type ClassName } from './contexts';

const SLUGS = new Set(['alpha', 'beta']);
const ACTIONS: StorageAction[] = ['read', 'list', 'upload', 'overwrite', 'delete'];

function deps(o: { visible?: boolean } = {}): StorageDeps & { visibleCalls: string[] } {
  const visibleCalls: string[] = [];
  return {
    visibleCalls,
    async rfqFileVisible(path: string) {
      visibleCalls.push(path);
      return o.visible ?? false;
    },
    async tenantIdOfSlug(slug: string) {
      return slug === 'alpha' ? IDS.tenantA : slug === 'beta' ? IDS.tenantB : null;
    },
  };
}

function bucket(id: string): BucketRule {
  const b = resolveBucket(id, SLUGS);
  if (!b) throw new Error(`no bucket ${id}`);
  return b;
}

async function matrix(b: BucketRule, path: string | undefined, d: StorageDeps = deps()): Promise<Record<ClassName, string>> {
  const out = {} as Record<ClassName, string>;
  for (const cls of CLASS_NAMES) {
    const allowed: string[] = [];
    for (const action of ACTIONS) if (await storageAllowed(b, action, CONTEXTS[cls], d, path)) allowed.push(action);
    out[cls] = allowed.join(',');
  }
  return out;
}

describe('resolveBucket', () => {
  it('knows the four fixed buckets with their limits', () => {
    expect(resolveBucket('rfq-files', new Set())).toEqual({ id: 'rfq-files', public: false, maxBytes: 50 * 1024 * 1024, mimeTypes: null, pathPrefixes: null, tenantSlug: null });
    expect(resolveBucket('quote-files', new Set())).toMatchObject({ public: false, maxBytes: 50 * 1024 * 1024, mimeTypes: null });
    expect(resolveBucket('documents', new Set())).toMatchObject({ public: false, maxBytes: 10 * 1024 * 1024, mimeTypes: null });
    expect(resolveBucket('sitemaps', new Set())).toMatchObject({ public: true, maxBytes: 10 * 1024 * 1024, mimeTypes: ['application/xml', 'text/xml'] });
  });

  it('knows tenant-<slug> only for an existing tenant', () => {
    expect(resolveBucket('tenant-alpha', SLUGS)).toEqual({
      id: 'tenant-alpha',
      public: true,
      maxBytes: 2 * 1024 * 1024,
      mimeTypes: ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp', 'image/x-icon', 'image/vnd.microsoft.icon'],
      pathPrefixes: ['logo/', 'favicon/'],
      tenantSlug: 'alpha',
    });
    expect(resolveBucket('tenant-gamma', SLUGS)).toBeNull();
    expect(resolveBucket('tenant-', SLUGS)).toBeNull();
  });

  it('refuses every other name, including a slug that is not one DNS label', () => {
    for (const id of ['media', 'blog-images', 'RFQ-FILES', 'rfq-files ', 'avatars', 'tenant-Alpha', 'tenant-a/b']) {
      expect(resolveBucket(id, new Set([...SLUGS, 'Alpha', 'a/b']))).toBeNull();
    }
  });
});

describe('listBucketRows', () => {
  it('lists the fixed rows and one row per existing tenant in storage-js bucket shape', () => {
    const rows = listBucketRows(new Set(['beta', 'alpha', 'Not A Slug'])) as Array<Record<string, unknown>>;
    expect(rows.map((r) => r.id)).toEqual(['rfq-files', 'quote-files', 'documents', 'sitemaps', 'tenant-alpha', 'tenant-beta']);
    expect(rows[3]).toEqual({
      id: 'sitemaps',
      name: 'sitemaps',
      owner: '',
      public: true,
      file_size_limit: 10 * 1024 * 1024,
      allowed_mime_types: ['application/xml', 'text/xml'],
      created_at: BUCKET_REGISTRY_TIMESTAMP,
      updated_at: BUCKET_REGISTRY_TIMESTAMP,
    });
    expect(rows[0].allowed_mime_types).toBeNull();
  });
});

describe('fpathMatches', () => {
  const rfq = { id: '0f0e0d0c-0b0a-4909-8807-060504030201', rfq_number: 'RFQ-01122026-3' };

  it('accepts a path under the RFQ id or the RFQ number', () => {
    expect(fpathMatches(`${rfq.id}/part/drawing.pdf`, rfq)).toBe(true);
    expect(fpathMatches('RFQ-01122026-3/part-1/drawing.pdf', rfq)).toBe(true);
  });

  it('refuses a path of another RFQ, a bare prefix and a longer number', () => {
    expect(fpathMatches('RFQ-01122026-31/part-1/drawing.pdf', rfq)).toBe(false);
    expect(fpathMatches('RFQ-01122026-3', rfq)).toBe(false);
    expect(fpathMatches(`x/${rfq.id}/drawing.pdf`, rfq)).toBe(false);
    expect(fpathMatches('drawing.pdf', { id: rfq.id, rfq_number: null })).toBe(false);
    expect(fpathMatches('/drawing.pdf', { id: rfq.id, rfq_number: '' })).toBe(false);
  });
});

describe('storageAllowed', () => {
  it('rfq-files: staff do everything; other signed-in users may only read a visible file; anon nothing', async () => {
    expect(await matrix(bucket('rfq-files'), 'RFQ-1/a.pdf', deps({ visible: true }))).toEqual({
      service: 'read,list,upload,overwrite,delete',
      anon: '',
      customer: 'read',
      partner: 'read',
      staff: 'read,list,upload,overwrite,delete',
      admin: 'read,list,upload,overwrite,delete',
      super_admin: 'read,list,upload,overwrite,delete',
      tenant_admin: 'read',
    });
    expect(await matrix(bucket('rfq-files'), 'RFQ-1/a.pdf', deps({ visible: false }))).toMatchObject({ customer: '', partner: '', tenant_admin: '' });
  });

  it('rfq-files: a non-staff read needs the path and asks for exactly that path', async () => {
    const d = deps({ visible: true });
    expect(await storageAllowed(bucket('rfq-files'), 'read', CONTEXTS.customer, d)).toBe(false);
    expect(await storageAllowed(bucket('rfq-files'), 'read', CONTEXTS.customer, d, 'RFQ-1/a.pdf')).toBe(true);
    expect(d.visibleCalls).toEqual(['RFQ-1/a.pdf']);
    // Staff and the service principal never need the row lookup.
    await storageAllowed(bucket('rfq-files'), 'read', CONTEXTS.staff, d, 'x/y.pdf');
    await storageAllowed(bucket('rfq-files'), 'read', CONTEXTS.service, d, 'x/y.pdf');
    expect(d.visibleCalls).toEqual(['RFQ-1/a.pdf']);
  });

  it('rfq-files: an anonymous read never asks for the row', async () => {
    const d = deps({ visible: true });
    expect(await storageAllowed(bucket('rfq-files'), 'read', CONTEXTS.anon, d, 'RFQ-1/a.pdf')).toBe(false);
    expect(d.visibleCalls).toEqual([]);
  });

  it('quote-files and documents: staff only', async () => {
    const expected = {
      service: 'read,list,upload,overwrite,delete',
      anon: '',
      customer: '',
      partner: '',
      staff: 'read,list,upload,overwrite,delete',
      admin: 'read,list,upload,overwrite,delete',
      super_admin: 'read,list,upload,overwrite,delete',
      tenant_admin: '',
    };
    expect(await matrix(bucket('quote-files'), 'q/a.pdf', deps({ visible: true }))).toEqual(expected);
    expect(await matrix(bucket('documents'), 'catalog-docs/a.pdf', deps({ visible: true }))).toEqual(expected);
  });

  it('sitemaps: readable by anyone, listed by staff, written and deleted by the service principal only', async () => {
    expect(await matrix(bucket('sitemaps'), 'sitemap-complete.xml')).toEqual({
      service: 'read,list,upload,overwrite,delete',
      anon: 'read',
      customer: 'read',
      partner: 'read',
      staff: 'read,list',
      admin: 'read,list',
      super_admin: 'read,list',
      tenant_admin: 'read',
    });
  });

  it('tenant buckets: super_admin and the tenant admin of that tenant list and upload; only super_admin deletes', async () => {
    expect(await matrix(bucket('tenant-alpha'), 'logo/mark.png')).toEqual({
      service: 'read,list,upload,overwrite,delete',
      anon: 'read',
      customer: 'read',
      partner: 'read',
      staff: 'read',
      admin: 'read',
      super_admin: 'read,list,upload,overwrite,delete',
      tenant_admin: 'read,list,upload,overwrite',
    });
    // The tenant admin of tenant A has no rights on tenant B's bucket.
    expect((await matrix(bucket('tenant-beta'), 'logo/mark.png')).tenant_admin).toBe('read');
  });

  it('tenant buckets: uploads only under logo/ and favicon/ (service excepted)', async () => {
    const d = deps();
    const b = bucket('tenant-alpha');
    for (const path of ['logo/mark.png', 'favicon/icon.ico', 'logo/2026/mark.svg']) {
      expect(await storageAllowed(b, 'upload', CONTEXTS.tenant_admin, d, path)).toBe(true);
      expect(await storageAllowed(b, 'overwrite', CONTEXTS.super_admin, d, path)).toBe(true);
    }
    for (const path of ['banner.png', 'logos/mark.png', 'logo/', 'x/logo/mark.png', undefined]) {
      expect(await storageAllowed(b, 'upload', CONTEXTS.tenant_admin, d, path)).toBe(false);
      expect(await storageAllowed(b, 'overwrite', CONTEXTS.super_admin, d, path)).toBe(false);
    }
    expect(await storageAllowed(b, 'upload', CONTEXTS.service, d, 'banner.png')).toBe(true);
  });

  it('tenant buckets: a tenant lookup is made only for a tenant admin', async () => {
    const d = deps();
    const spy = vi.spyOn(d, 'tenantIdOfSlug');
    await storageAllowed(bucket('tenant-alpha'), 'list', CONTEXTS.customer, d);
    await storageAllowed(bucket('tenant-alpha'), 'list', CONTEXTS.super_admin, d);
    expect(spy).not.toHaveBeenCalled();
    await storageAllowed(bucket('tenant-alpha'), 'list', CONTEXTS.tenant_admin, d);
    expect(spy).toHaveBeenCalledWith('alpha');
  });

  it('the anonymous principal never writes, lists or deletes anywhere', async () => {
    for (const id of ['rfq-files', 'quote-files', 'documents', 'sitemaps', 'tenant-alpha']) {
      for (const action of ['list', 'upload', 'overwrite', 'delete'] as const) {
        expect(await storageAllowed(bucket(id), action, CONTEXTS.anon, deps({ visible: true }), 'logo/a.png')).toBe(false);
      }
    }
  });
});
