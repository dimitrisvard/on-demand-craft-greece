// Bucket registry and the per-bucket rules × principal of the storage surface (PHASE7_SPEC.md §4.10.1).

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEngine, type DataEngine } from '../../../src/data/engine';
import { emptyContext } from '../../../src/data/policy/context';
import type { AuthContext, Condition, DataPrincipal, Logic, ReadQuery } from '../../../src/data/types';
import { createSqliteDriver, type SqliteD1 } from '../../helpers/sqlite-driver';
import {
  BUCKET_REGISTRY_TIMESTAMP,
  engineStorageDeps,
  fpathMatches,
  listBucketRows,
  resolveBucket,
  rfqFileVisibleVia,
  storageAllowed,
  tenantBucketsVisibleTo,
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
  const other = { id: '1a1b1c1d-1e1f-4a2b-8c2d-2e2f30313233', rfq_number: 'RFQ-01122026-4' };

  it('accepts a path under the RFQ id or the RFQ number', () => {
    expect(fpathMatches(`${rfq.id}/part/drawing.pdf`, rfq, [])).toBe(true);
    expect(fpathMatches('RFQ-01122026-3/part-1/drawing.pdf', rfq, [])).toBe(true);
    // The RFQ itself among the holders of its number changes nothing.
    expect(fpathMatches('RFQ-01122026-3/part-1/drawing.pdf', rfq, [rfq])).toBe(true);
  });

  it('refuses a path of another RFQ, a bare prefix and a longer number', () => {
    expect(fpathMatches('RFQ-01122026-31/part-1/drawing.pdf', rfq, [])).toBe(false);
    expect(fpathMatches('RFQ-01122026-3', rfq, [])).toBe(false);
    expect(fpathMatches(`x/${rfq.id}/drawing.pdf`, rfq, [])).toBe(false);
    expect(fpathMatches('drawing.pdf', { id: rfq.id, rfq_number: null }, [])).toBe(false);
    expect(fpathMatches('/drawing.pdf', { id: rfq.id, rfq_number: '' }, [])).toBe(false);
  });

  it('a number counts only while it belongs to the RFQ alone; the id prefix always counts', () => {
    const shared = { ...other, rfq_number: rfq.rfq_number };
    expect(fpathMatches('RFQ-01122026-3/part-1/drawing.pdf', rfq, [rfq, shared])).toBe(false);
    expect(fpathMatches(`${rfq.id}/part/drawing.pdf`, rfq, [rfq, shared])).toBe(true);
    // A number equal to another RFQ's id, in any letter case, is no prefix.
    for (const number of [other.id, other.id.toUpperCase()]) {
      const mine = { id: rfq.id, rfq_number: number };
      expect(fpathMatches(`${number}/part-9/model.step`, mine, [mine, other]), number).toBe(false);
      expect(fpathMatches(`${number}/part-9/model.step`, mine, []), number).toBe(true);
    }
  });

  it('an id counts only while no other RFQ carries it as its number, in any letter case', () => {
    const idPath = `${rfq.id}/part/drawing.pdf`;
    for (const number of [rfq.id, rfq.id.toUpperCase()]) {
      const holder = { ...other, rfq_number: number };
      expect(fpathMatches(idPath, rfq, [rfq, holder]), number).toBe(false);
      // The RFQ that carries the number reaches no key under it either (the number is another RFQ's id).
      expect(fpathMatches(`${number}/part-1/drawing.pdf`, holder, [rfq, holder]), number).toBe(false);
    }
    // The RFQ's own number equal to its id is no other RFQ's number.
    const self = { ...rfq, rfq_number: rfq.id };
    expect(fpathMatches(idPath, self, [self])).toBe(true);
    // A number that only starts with the id is a number of its own.
    expect(fpathMatches(idPath, rfq, [rfq, { ...other, rfq_number: `${rfq.id}0` }])).toBe(true);
  });

  it('a number is a prefix only as one whole first segment', () => {
    const mine = { id: rfq.id, rfq_number: `${other.id}/part-9` };
    expect(fpathMatches(`${other.id}/part-9/model.step`, mine, [])).toBe(false);
  });

  it('a path must stay under its prefix: no dot segment, no empty segment, no backslash', () => {
    for (const path of [
      `${rfq.id}/../${other.id}/a.pdf`,
      'RFQ-01122026-3/./part-1/a.pdf',
      'RFQ-01122026-3/part-1/..',
      `${rfq.id}//a.pdf`,
      'RFQ-01122026-3/part-1\\a.pdf',
    ]) {
      expect(fpathMatches(path, rfq, []), path).toBe(false);
    }
    expect(fpathMatches(`${rfq.id}/part/..drawing.v2.pdf`, rfq, [])).toBe(true);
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

// ===== The lookups on the engine =====

const RFQ_OWN = { id: '0f0e0d0c-0b0a-4909-8807-060504030201', rfq_number: 'RFQ-01122026-1', customer_id: IDS.customer };
const RFQ_OTHER = { id: '1a1b1c1d-1e1f-4a2b-8c2d-2e2f30313233', rfq_number: 'RFQ-01122026-2', customer_id: 'abababab-abab-4bab-8bab-abababababab' };
const OWN_PATH = 'RFQ-01122026-1/part-1/drawing.pdf';
const OTHER_PATH = 'RFQ-01122026-2/part-1/other.pdf';

interface Read { table: string; principal: string; where: ReadonlyArray<Condition | Logic> }

/**
 * An engine with the row rules this module relies on: rfq_files rows of a customer's own RFQs (MYRFQ), every row for
 * staff and service; rfqs for the service principal; tenants active for everyone, every tenant for super_admin and
 * service, its own for a tenant admin. Only `eq`, `in` and literal `ilike` filters, alone or under `or` / `and`, as the
 * lookups send.
 */
function engineWith(o: {
  files: Array<{ rfq_id: string; file_path: string }>;
  tenants?: Array<{ id: string; slug: string; is_active: boolean }>;
  rfqs?: Array<{ id: string; rfq_number: string | null; customer_id: string }>;
}): DataEngine & { reads: Read[] } {
  const reads: Read[] = [];
  const rfqs = o.rfqs ?? [RFQ_OWN, RFQ_OTHER];
  const test = (row: Record<string, unknown>, w: Condition | Logic): boolean => {
    if (w.kind !== 'cond') return w.kind === 'or' ? w.items.some((i) => test(row, i)) : w.items.every((i) => test(row, i));
    if (w.negate) throw new Error('no negated filters');
    if (w.op === 'eq') return row[w.column] === w.value;
    if (w.op === 'in') return (w.value as readonly string[]).includes(row[w.column] as string);
    if (w.op === 'ilike') {
      // Only literal patterns (no wildcard or escape), as the lookups send.
      if (/[%_*\\]/.test(w.value as string)) throw new Error(`ilike pattern ${String(w.value)}`);
      return typeof row[w.column] === 'string' && (row[w.column] as string).toLowerCase() === (w.value as string).toLowerCase();
    }
    throw new Error(`operator ${w.op}`);
  };
  const pass = (row: Record<string, unknown>, where: ReadonlyArray<Condition | Logic>) => where.every((w) => test(row, w));
  const engine = {
    reads,
    schema: { version: 'fake', tables: {} },
    async context(): Promise<AuthContext> {
      throw new Error('not used');
    },
    async select(table: string, q: ReadQuery, ctx: AuthContext) {
      reads.push({ table, principal: ctx.principal.kind, where: q.where });
      const service = ctx.principal.kind === 'service';
      let rows: Array<Record<string, unknown>>;
      if (table === 'rfq_files') {
        const mine = rfqs.filter((r) => ctx.customerIds.includes(r.customer_id)).map((r) => r.id);
        rows = o.files.filter((f) => service || ctx.staff || mine.includes(f.rfq_id));
      } else if (table === 'rfqs') {
        if (!service) throw new Error('rfqs are read as the service principal');
        rows = rfqs;
      } else if (table === 'tenants') {
        rows = (o.tenants ?? []).filter((t) => service || ctx.superAdmin || t.is_active || ctx.tenantAdminIds.includes(t.id));
      } else {
        throw new Error(`no table ${table}`);
      }
      const names = q.select.map((i) => (i.kind === 'column' ? i.name : '*'));
      return { rows: rows.filter((r) => pass(r, q.where)).map((r) => Object.fromEntries(names.map((n) => [n, r[n]]))), total: null };
    },
    async insert(): Promise<never> {
      throw new Error('no writes');
    },
    async update(): Promise<never> {
      throw new Error('no writes');
    },
    async delete(): Promise<never> {
      throw new Error('no writes');
    },
    async rpc(): Promise<never> {
      throw new Error('no rpc');
    },
  };
  return engine;
}

describe('rfqFileVisibleVia (FPATH on the shared lookup)', () => {
  it('a visible row whose path starts with its own RFQ number or id is readable', async () => {
    const e = engineWith({ files: [{ rfq_id: RFQ_OWN.id, file_path: OWN_PATH }, { rfq_id: RFQ_OWN.id, file_path: `${RFQ_OWN.id}/p/model.step` }] });
    expect(await rfqFileVisibleVia(e, CONTEXTS.customer, CONTEXTS.service, OWN_PATH)).toBe(true);
    expect(await rfqFileVisibleVia(e, CONTEXTS.customer, CONTEXTS.service, `${RFQ_OWN.id}/p/model.step`)).toBe(true);
    // The row is read under the caller's own principal, the RFQ number under the service principal.
    expect(e.reads.slice(0, 2).map((r) => [r.table, r.principal])).toEqual([['rfq_files', 'user'], ['rfqs', 'service']]);
  });

  it('a visible row carrying a path borrowed from another RFQ does not make that object readable', async () => {
    // The customer may select this row (its RFQ is its own), but the path starts with the other RFQ's number.
    const e = engineWith({ files: [{ rfq_id: RFQ_OWN.id, file_path: OTHER_PATH }, { rfq_id: RFQ_OTHER.id, file_path: OTHER_PATH }] });
    expect(await rfqFileVisibleVia(e, CONTEXTS.customer, CONTEXTS.service, OTHER_PATH)).toBe(false);
    // Through the deps that storageAllowed uses, the same answer.
    const deps = engineStorageDeps(e, CONTEXTS.customer, CONTEXTS.service);
    expect(await storageAllowed(bucket('rfq-files'), 'read', CONTEXTS.customer, deps, OTHER_PATH)).toBe(false);
    // Staff need no row at all.
    expect(await storageAllowed(bucket('rfq-files'), 'read', CONTEXTS.staff, engineStorageDeps(e, CONTEXTS.staff, CONTEXTS.service), OTHER_PATH)).toBe(true);
  });

  it('a path under an RFQ number is readable only while no other RFQ carries that number', async () => {
    const shared = { ...RFQ_OTHER, rfq_number: RFQ_OWN.rfq_number };
    const idPath = `${RFQ_OWN.id}/p/model.step`;
    const files = [
      { rfq_id: RFQ_OWN.id, file_path: OWN_PATH },
      { rfq_id: RFQ_OWN.id, file_path: idPath },
      { rfq_id: shared.id, file_path: OWN_PATH },
    ];
    const e = engineWith({ files, rfqs: [RFQ_OWN, shared] });
    expect(await rfqFileVisibleVia(e, CONTEXTS.customer, CONTEXTS.service, OWN_PATH)).toBe(false);
    expect(await storageAllowed(bucket('rfq-files'), 'read', CONTEXTS.customer, engineStorageDeps(e, CONTEXTS.customer, CONTEXTS.service), OWN_PATH)).toBe(false);
    // The other RFQ's customer is refused the same key; a key under the RFQ's id is still readable.
    const otherCustomer = { ...CONTEXTS.customer, customerIds: [shared.customer_id] };
    expect(await rfqFileVisibleVia(e, otherCustomer, CONTEXTS.service, OWN_PATH)).toBe(false);
    expect(await rfqFileVisibleVia(e, CONTEXTS.customer, CONTEXTS.service, idPath)).toBe(true);
    // Every RFQ read is the service principal's: by the rows' RFQ ids, then by the number.
    expect(e.reads.filter((r) => r.table === 'rfqs').every((r) => r.principal === 'service')).toBe(true);
    // Once the number is the RFQ's alone again, the key is readable.
    const unique = engineWith({ files, rfqs: [RFQ_OWN, RFQ_OTHER] });
    expect(await rfqFileVisibleVia(unique, CONTEXTS.customer, CONTEXTS.service, OWN_PATH)).toBe(true);
  });

  it('a number that is another RFQ\'s id, in any letter case, or that spans segments reaches no key of that RFQ', async () => {
    const secret = `${RFQ_OTHER.id}/part-9/secret.step`;
    for (const number of [RFQ_OTHER.id, RFQ_OTHER.id.toUpperCase(), `${RFQ_OTHER.id}/part-9`]) {
      const mine = { ...RFQ_OWN, rfq_number: number };
      const path = number === RFQ_OTHER.id.toUpperCase() ? `${number}/part-9/secret.step` : secret;
      const e = engineWith({ files: [{ rfq_id: mine.id, file_path: path }, { rfq_id: RFQ_OTHER.id, file_path: secret }], rfqs: [mine, RFQ_OTHER] });
      expect(await rfqFileVisibleVia(e, CONTEXTS.customer, CONTEXTS.service, path), number).toBe(false);
    }
  });

  it('a path under an RFQ id is readable only while no other RFQ carries that id as its number, in any letter case', async () => {
    const idPath = `${RFQ_OWN.id}/p/model.step`;
    const files = [{ rfq_id: RFQ_OWN.id, file_path: idPath }, { rfq_id: RFQ_OTHER.id, file_path: idPath }];
    for (const number of [RFQ_OWN.id, RFQ_OWN.id.toUpperCase()]) {
      const holder = { ...RFQ_OTHER, rfq_number: number };
      const e = engineWith({ files, rfqs: [RFQ_OWN, holder] });
      expect(await rfqFileVisibleVia(e, CONTEXTS.customer, CONTEXTS.service, idPath), number).toBe(false);
      expect(await storageAllowed(bucket('rfq-files'), 'read', CONTEXTS.customer, engineStorageDeps(e, CONTEXTS.customer, CONTEXTS.service), idPath), number).toBe(false);
      // The customer of the RFQ that carries the number is refused the key too.
      expect(await rfqFileVisibleVia(e, { ...CONTEXTS.customer, customerIds: [holder.customer_id] }, CONTEXTS.service, idPath), number).toBe(false);
      expect(e.reads.filter((r) => r.table === 'rfqs').every((r) => r.principal === 'service')).toBe(true);
    }
    expect(await rfqFileVisibleVia(engineWith({ files, rfqs: [RFQ_OWN, RFQ_OTHER] }), CONTEXTS.customer, CONTEXTS.service, idPath)).toBe(true);
  });

  it('a row the caller may not select, or no row, is not readable and asks no RFQ', async () => {
    const e = engineWith({ files: [{ rfq_id: RFQ_OTHER.id, file_path: OTHER_PATH }] });
    expect(await rfqFileVisibleVia(e, CONTEXTS.customer, CONTEXTS.service, OTHER_PATH)).toBe(false);
    expect(await rfqFileVisibleVia(e, CONTEXTS.customer, CONTEXTS.service, 'RFQ-01122026-1/none.pdf')).toBe(false);
    expect(e.reads.map((r) => r.table)).toEqual(['rfq_files', 'rfq_files']);
  });
});

describe('tenantBucketsVisibleTo and engineStorageDeps', () => {
  const TENANTS = [
    { id: IDS.tenantA, slug: 'alpha', is_active: false },
    { id: IDS.tenantB, slug: 'beta', is_active: true },
    { id: 'efefefef-efef-4fef-8fef-efefefefefef', slug: 'Not A Slug', is_active: true },
  ];

  it('reads the tenants under the caller itself: an inactive tenant only for super_admin, service and its tenant admin', async () => {
    const e = engineWith({ files: [], tenants: TENANTS });
    const slugs = async (cls: ClassName) => [...(await tenantBucketsVisibleTo(e, CONTEXTS[cls])).keys()].sort();
    expect(await slugs('anon')).toEqual(['beta']);
    expect(await slugs('customer')).toEqual(['beta']);
    expect(await slugs('staff')).toEqual(['beta']);
    expect(await slugs('super_admin')).toEqual(['alpha', 'beta']);
    expect(await slugs('service')).toEqual(['alpha', 'beta']);
    expect(await slugs('tenant_admin')).toEqual(['alpha', 'beta']);
    expect(e.reads.map((r) => r.principal)).toEqual(['anon', 'user', 'user', 'user', 'service', 'user']);
  });

  it('reads the tenants once per request and answers tenantIdOfSlug from them', async () => {
    const e = engineWith({ files: [], tenants: TENANTS });
    const deps = engineStorageDeps(e, CONTEXTS.tenant_admin, CONTEXTS.service);
    expect(await deps.tenantIdOfSlug('alpha')).toBe(IDS.tenantA);
    expect(await deps.tenantIdOfSlug('gamma')).toBeNull();
    expect([...(await deps.tenants()).keys()].sort()).toEqual(['alpha', 'beta']);
    expect(e.reads.length).toBe(1);
    // For the anonymous principal the inactive tenant has no id, so no rule can name it.
    expect(await engineStorageDeps(e, CONTEXTS.anon, CONTEXTS.service).tenantIdOfSlug('alpha')).toBeNull();
  });
});

describe('rfqFileVisibleVia on the engine, the generated schema and the row policies', () => {
  const X = '71717171-7171-4171-8171-717171717171';
  const Y = '72727272-7272-4272-8272-727272727272';
  const X_ROW = '81818181-8181-4181-8181-818181818181';
  const Y_ROW = '82828282-8282-4282-8282-828282828282';
  const A = '91919191-9191-4191-8191-919191919191';
  const B = '92929292-9292-4292-8292-929292929292';
  const NUMBER = 'RFQ-07122026-9';
  const NUMBER_PATH = `${NUMBER}/part-1/drawing.pdf`;
  const ID_PATH = `${A}/p/model.step`;
  const B_PATH = `${B}/part-9/model.step`;
  const SESSION_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

  let sql: SqliteD1;
  let engine: DataEngine;
  const service = emptyContext({ kind: 'service' }, '2026-12-07T10:00:00+00:00');
  const asUser = (uid: string): DataPrincipal => ({ kind: 'user', uid, email: `${uid.slice(0, 4)}@example.test`, sessionId: SESSION_ID });
  const visible = async (uid: string, path: string): Promise<boolean> => rfqFileVisibleVia(engine, await engine.context(asUser(uid)), service, path);
  const setNumber = (id: string, n: string | null) => sql.driver.batch([{ sql: 'UPDATE rfqs SET rfq_number = ? WHERE id = ?', params: [n, id] }]);

  beforeEach(() => {
    sql = createSqliteDriver();
    sql.exec(`
      INSERT INTO auth_users (id, email, encrypted_password) VALUES ('${X}', 'x@example.test', 'x'), ('${Y}', 'y@example.test', 'x');
      INSERT INTO user_roles (user_id, role) VALUES ('${X}', 'customer'), ('${Y}', 'customer');
      INSERT INTO customers (id, user_id, email) VALUES ('${X_ROW}', '${X}', 'x@example.test'), ('${Y_ROW}', '${Y}', 'y@example.test');
      INSERT INTO rfqs (id, company_name, customer_id, rfq_number) VALUES ('${A}', 'X Ltd', '${X_ROW}', '${NUMBER}'), ('${B}', 'Y Ltd', '${Y_ROW}', 'RFQ-07122026-7');
      INSERT INTO rfq_files (rfq_id, file_name, file_path, file_type, file_size) VALUES
        ('${A}', 'drawing.pdf', '${NUMBER_PATH}', 'application/pdf', 8),
        ('${A}', 'model.step', '${ID_PATH}', 'application/step', 8),
        ('${B}', 'model.step', '${B_PATH}', 'application/step', 8);
    `);
    engine = createEngine({ driver: sql.driver });
  });

  it('a number-prefixed key is readable while the number is its RFQ\'s alone, and not while another RFQ carries it', async () => {
    expect(await visible(X, NUMBER_PATH)).toBe(true);
    // Staff give another customer's RFQ the same number.
    await setNumber(B, NUMBER);
    expect(await visible(X, NUMBER_PATH)).toBe(false);
    expect(await visible(Y, NUMBER_PATH)).toBe(false);
    expect(await visible(X, ID_PATH)).toBe(true);
    await setNumber(B, 'RFQ-07122026-7');
    expect(await visible(X, NUMBER_PATH)).toBe(true);
  });

  it('a row whose RFQ number is another RFQ\'s id, in any letter case, does not make that RFQ\'s key readable', async () => {
    const upper = B.toUpperCase();
    // Rows that predate the rule (an imported row, say) are re-checked on every read.
    await sql.driver.batch([{ sql: 'INSERT INTO rfq_files (rfq_id, file_name, file_path, file_type, file_size) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)', params: [
      A, 'model.step', B_PATH, 'application/step', 8,
      A, 'model.step', `${upper}/part-9/model.step`, 'application/step', 8,
    ] }]);
    expect(await visible(Y, B_PATH)).toBe(true);
    await setNumber(A, B);
    expect(await visible(X, B_PATH)).toBe(false);
    await setNumber(A, upper);
    expect(await visible(X, `${upper}/part-9/model.step`)).toBe(false);
    await setNumber(A, `${B}/part-9`);
    expect(await visible(X, B_PATH)).toBe(false);
  });

  it('a key under an RFQ\'s id is not readable while another RFQ carries that id as its number, in any letter case', async () => {
    expect(await visible(Y, B_PATH)).toBe(true);
    for (const number of [B, B.toUpperCase()]) {
      await setNumber(A, number);
      expect(await visible(Y, B_PATH), number).toBe(false);
    }
    await setNumber(A, NUMBER);
    expect(await visible(Y, B_PATH)).toBe(true);
  });

  it('a production partner reads the files of the parts of its order, no old flat pattern of ours and no file without a part', async () => {
    const P = '73737373-7373-4373-8373-737373737373';
    const PARTNER_ROW = '83838383-8383-4383-8383-838383838383';
    const OWN = '93939393-9393-4393-8393-939393939393';
    const parts = JSON.stringify([{ id: 'p1', original_values: { files: ['plate.step'] } }]);
    sql.exec(`
      INSERT INTO auth_users (id, email, encrypted_password) VALUES ('${P}', '${P.slice(0, 4)}@example.test', 'x');
      INSERT INTO user_roles (user_id, role) VALUES ('${P}', 'partner_seller');
      INSERT INTO production_partners (id, company_name, contact_name, email) VALUES ('${PARTNER_ROW}', 'Works', 'W', '${P.slice(0, 4)}@example.test');
      UPDATE rfqs SET parts_details = '${parts}' WHERE id IN ('${A}', '${B}');
      INSERT INTO orders (id, title, rfq_id, customer_id, partner_id, status) VALUES ('${P}', 'Order', '${A}', '${X_ROW}', '${PARTNER_ROW}', 'in_production');
      INSERT INTO rfq_files (rfq_id, part_id, file_name, file_path, file_type, file_size) VALUES
        ('${A}', 'p1', 'plate.step', '${A}/p1/plate.step', '', 8), ('${A}', 'p1', 'plate.dxf', '${A}/p1/plate.dxf', 'application/dxf', 8), ('${B}', 'p1', 'plate.step', '${B}/p1/plate.step', '', 8);
    `);
    const reads = async (...paths: string[]) => { const out: boolean[] = []; for (const p of paths) out.push(await visible(P, p)); return out; };
    // ID_PATH and NUMBER_PATH are files of the request without a part.
    expect(await reads(`${A}/p1/plate.step`, `${A}/p1/plate.dxf`, ID_PATH, NUMBER_PATH)).toEqual([true, false, false, false]);
    expect(await reads(`${B}/p1/plate.step`), 'an order of another works').toEqual([false]);
    // The customer of the request is not limited by the rule of the partner.
    expect(await visible(X, ID_PATH)).toBe(true);
    // A partner who sends a request itself sees all of its files.
    sql.exec(`
      INSERT INTO customers (id, user_id, email) VALUES ('${OWN}', '${P}', 'own@example.test');
      INSERT INTO rfqs (id, company_name, customer_id, rfq_number) VALUES ('${OWN}', 'Works', '${OWN}', 'RFQ-07122026-8');
      INSERT INTO rfq_files (rfq_id, file_name, file_path, file_type, file_size) VALUES ('${OWN}', 'general.pdf', '${OWN}/general.pdf', '', 8);
    `);
    expect(await reads(`${OWN}/general.pdf`, ID_PATH)).toEqual([true, false]);
  });
});
