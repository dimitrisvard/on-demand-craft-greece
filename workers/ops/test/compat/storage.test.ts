// Conformance with the real client, storage group (PHASE7_SPEC.md §5.4, §4.10): storage-js 2.101.1 of supabase-js
// against the ops data-plane app in-process over the memory R2. listBuckets; createBucket for a known bucket, a
// tenant bucket and an unknown name; the tenant logo upload as multipart with upsert; getPublicUrl and the GET with
// the security headers; list with search; createSignedUrl and the GET without auth, a tampered and an expired
// token; download and sign under the read rules of §4.10.1 (staff; a customer or partner only for the file_path of an
// rfq_files row it may select that starts with that row's RFQ number).

import { tampered as withOtherSignature } from '../../../shared/test/helpers/tamper';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedRows } from './chain';
import { BASE, createWorld, type World } from './world';

const TENANT_SLUG = 'compat-tenant';
const TENANT_ID = '0e000000-0000-4000-8000-000000000001';
const INACTIVE_SLUG = 'compat-dormant';
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

let world: World;

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world = await createWorld();
  await seedRows(world, {
    tenants: [
      { id: TENANT_ID, slug: TENANT_SLUG, name: 'Compat Tenant', is_active: true },
      { slug: INACTIVE_SLUG, name: 'Dormant Tenant', is_active: false },
    ],
  });
});

afterEach(() => {
  vi.useRealTimers();
  world.close();
  vi.restoreAllMocks();
});

/** A signed-in client of a tenant_admin of the compat tenant (minted with that tenant role). */
async function tenantAdmin(): Promise<SupabaseClient> {
  const res = await world.admin({ op: 'mint', email: 'compat-tenant-admin@example.test', roles: ['tenant_admin'], tenantId: TENANT_ID });
  expect(res.status).toBe(200);
  const m = (await res.json()) as { access_token: string; refresh_token: string };
  const sb = await world.client('anon');
  const { error } = await sb.auth.setSession({ access_token: m.access_token, refresh_token: m.refresh_token });
  expect(error).toBeNull();
  return sb;
}

/** An RFQ of `customerId` with one part and its file: an rfq_files row whose file_path is `<number>/part-1/<name>`, and its object in R2. */
async function rfqWithFile(o: { customerId: string | null; number: string; name?: string; filePath?: string }): Promise<{ rfqId: string; path: string }> {
  const rfqId = crypto.randomUUID();
  const partId = crypto.randomUUID();
  const path = o.filePath ?? `${o.number}/part-1/${o.name ?? 'drawing.pdf'}`;
  await seedRows(world, {
    rfqs: [{ id: rfqId, rfq_number: o.number, customer_id: o.customerId, title: `${o.number} - Compat`, status: 'submitted', parts_details: [{ id: partId, product_name: 'Plate' }] }],
    rfq_files: [{ rfq_id: rfqId, part_id: partId, file_name: path.slice(path.lastIndexOf('/') + 1), file_path: path, file_type: 'application/pdf', file_size: 15 }],
  });
  world.r2.seed(`rfq-files/${path}`, '%PDF-1.4 compat', { contentType: 'application/pdf' });
  return { rfqId, path };
}

describe('buckets', () => {
  it('listBuckets: the registry with the bucket of each active tenant, for any principal', async () => {
    for (const role of ['anon', 'customer', 'staff'] as const) {
      const { data, error } = await (await world.client(role)).storage.listBuckets();
      expect(error).toBeNull();
      const ids = data!.map((b) => b.id);
      expect(ids).toEqual(expect.arrayContaining(['rfq-files', 'quote-files', 'documents', 'sitemaps', `tenant-${TENANT_SLUG}`]));
      expect(ids).not.toContain(`tenant-${INACTIVE_SLUG}`);
      expect(data!.find((b) => b.id === 'sitemaps')).toMatchObject({ public: true, owner: '' });
      expect(data!.find((b) => b.id === 'rfq-files')).toMatchObject({ public: false });
    }
  });

  it('createBucket: a known bucket and a tenant bucket answer {name} and change nothing; an unknown name is refused', async () => {
    const sb = await world.client('super_admin');
    const before = world.r2.keys();
    expect(await sb.storage.createBucket('rfq-files', { public: false })).toEqual({ data: { name: 'rfq-files' }, error: null });
    expect(await sb.storage.createBucket(`tenant-${TENANT_SLUG}`, { public: true, fileSizeLimit: 2097152 })).toEqual({ data: { name: `tenant-${TENANT_SLUG}` }, error: null });
    const unknown = await sb.storage.createBucket('compat-unknown-bucket', { public: true });
    expect(unknown.data).toBeNull();
    expect(unknown.error).toMatchObject({ message: 'Bucket is not configured' });
    expect((unknown.error as unknown as { status: number }).status).toBe(400);
    const dormant = await sb.storage.createBucket(`tenant-${INACTIVE_SLUG}-x`, { public: true });
    expect(dormant.error).not.toBeNull();
    expect(world.r2.keys()).toEqual(before);
  });

  it('getBucket of an unknown name: 404 Bucket not found', async () => {
    const { data, error } = await (await world.client('staff')).storage.getBucket('compat-unknown-bucket');
    expect(data).toBeNull();
    expect(error).toMatchObject({ message: 'Bucket not found' });
  });
});

describe('tenant logo upload (multipart, upsert) and the public URL', () => {
  it('the tenant admin uploads logo/ with upsert (replaces), a second upload without upsert is a duplicate', async () => {
    const sb = await tenantAdmin();
    const bucket = sb.storage.from(`tenant-${TENANT_SLUG}`);
    const first = await bucket.upload('logo/mark.png', new Blob([PNG], { type: 'image/png' }), { upsert: true, cacheControl: '600' });
    expect(first.error).toBeNull();
    expect(first.data).toMatchObject({ path: 'logo/mark.png', fullPath: `tenant-${TENANT_SLUG}/logo/mark.png` });
    const stored = world.r2.object(`tenant-${TENANT_SLUG}/logo/mark.png`)!;
    expect(stored.httpMetadata).toMatchObject({ contentType: 'image/png', cacheControl: 'max-age=600' });

    const replaced = await bucket.upload('logo/mark.png', new Blob([new Uint8Array([...PNG, 0])], { type: 'image/png' }), { upsert: true });
    expect(replaced.error).toBeNull();
    expect(world.r2.object(`tenant-${TENANT_SLUG}/logo/mark.png`)!.body).toHaveLength(PNG.length + 1);

    const duplicate = await bucket.upload('logo/mark.png', new Blob([PNG], { type: 'image/png' }));
    expect(duplicate.error).toMatchObject({ message: 'The resource already exists' });
    expect((duplicate.error as unknown as { statusCode: string }).statusCode).toBe('409');
  });

  it('outside logo/ and favicon/, a wrong type, a customer and the anonymous caller are refused; nothing is written', async () => {
    const sb = await tenantAdmin();
    const bucket = `tenant-${TENANT_SLUG}`;
    const elsewhere = await sb.storage.from(bucket).upload('docs/mark.png', new Blob([PNG], { type: 'image/png' }), { upsert: true });
    expect(elsewhere.error).not.toBeNull();
    const wrongType = await sb.storage.from(bucket).upload('logo/mark.html', new Blob(['<p>x</p>'], { type: 'text/html' }), { upsert: true });
    expect(wrongType.error).not.toBeNull();
    for (const role of ['customer', 'anon'] as const) {
      const refused = await (await world.client(role)).storage.from(bucket).upload('logo/mark.png', new Blob([PNG], { type: 'image/png' }), { upsert: true });
      expect(refused.error, role).not.toBeNull();
    }
    expect(world.r2.keys().filter((k) => k.startsWith(`${bucket}/`))).toEqual([]);
  });

  it('getPublicUrl is the same-origin public route; GET serves the bytes with nosniff, the CSP and the cache header', async () => {
    const sb = await tenantAdmin();
    const bucket = sb.storage.from(`tenant-${TENANT_SLUG}`);
    expect((await bucket.upload('favicon/icon.png', new Blob([PNG], { type: 'image/png' }), { upsert: true, cacheControl: '3600' })).error).toBeNull();
    const { data } = (await world.client('anon')).storage.from(`tenant-${TENANT_SLUG}`).getPublicUrl('favicon/icon.png');
    expect(data.publicUrl).toBe(`${BASE}/storage/v1/object/public/tenant-${TENANT_SLUG}/favicon/icon.png`);
    const res = await world.fetch(data.publicUrl);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox");
    expect(res.headers.get('cache-control')).toBe('max-age=3600');
    // a private bucket is not served on the public route; an unknown bucket is 404
    world.r2.seed('rfq-files/RFQ-01012026-1/part-1/drawing.pdf', '%PDF-1.4 compat', { contentType: 'application/pdf' });
    expect((await world.fetch(`${BASE}/storage/v1/object/public/rfq-files/RFQ-01012026-1/part-1/drawing.pdf`)).status).toBe(400);
    expect((await world.fetch(`${BASE}/storage/v1/object/public/compat-unknown-bucket/a.png`)).status).toBe(404);
  });
});

describe('list, signed URLs and downloads (read rules of §4.10.1)', () => {
  it('list with search: staff sees the matching objects of a folder; a customer may not list rfq-files', async () => {
    await rfqWithFile({ customerId: world.customerId, number: 'RFQ-01012026-1' });
    world.r2.seed('rfq-files/RFQ-01012026-1/part-1/notes.txt', 'notes', { contentType: 'text/plain' });
    const staff = (await world.client('staff')).storage.from('rfq-files');
    const all = await staff.list('RFQ-01012026-1/part-1');
    expect(all.error).toBeNull();
    expect(all.data!.map((o) => o.name).sort()).toEqual(['drawing.pdf', 'notes.txt']);
    const found = await staff.list('RFQ-01012026-1/part-1', { limit: 100, search: 'draw' });
    expect(found.data!.map((o) => o.name)).toEqual(['drawing.pdf']);
    expect(found.data![0].metadata).toMatchObject({ size: 15, mimetype: 'application/pdf' });
    const folders = await staff.list('RFQ-01012026-1');
    expect(folders.data!.map((o) => [o.name, o.id])).toEqual([['part-1', null]]);
    const customer = await (await world.client('customer')).storage.from('rfq-files').list('RFQ-01012026-1/part-1');
    expect(customer.data ?? []).toEqual([]);
  });

  it('createSignedUrl: the URL works without auth; a tampered token and another key are refused', async () => {
    const { path } = await rfqWithFile({ customerId: world.customerId, number: 'RFQ-01012026-2' });
    const { data, error } = await (await world.client('staff')).storage.from('rfq-files').createSignedUrl(path, 60);
    expect(error).toBeNull();
    expect(data!.signedUrl.startsWith(`${BASE}/storage/v1/object/sign/rfq-files/${path}?token=`)).toBe(true);
    const res = await world.fetch(data!.signedUrl);
    expect([res.status, await res.text()]).toEqual([200, '%PDF-1.4 compat']);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');

    const token = new URL(data!.signedUrl).searchParams.get('token')!;
    const tampered = await world.fetch(`${BASE}/storage/v1/object/sign/rfq-files/${path}?token=${withOtherSignature(token)}`);
    expect([tampered.status, await tampered.json()]).toEqual([400, { statusCode: '400', error: 'InvalidJWT', message: 'invalid signature' }]);
    world.r2.seed('rfq-files/RFQ-01012026-2/part-1/other.pdf', '%PDF other', { contentType: 'application/pdf' });
    const otherKey = await world.fetch(`${BASE}/storage/v1/object/sign/rfq-files/RFQ-01012026-2/part-1/other.pdf?token=${token}`);
    expect(otherKey.status).toBe(400);
  });

  it('an expired signed URL: 400 jwt expired', async () => {
    const { path } = await rfqWithFile({ customerId: world.customerId, number: 'RFQ-01012026-3' });
    const { data } = await (await world.client('staff')).storage.from('rfq-files').createSignedUrl(path, 1);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 5_000);
    const res = await world.fetch(data!.signedUrl);
    vi.useRealTimers();
    expect([res.status, await res.json()]).toEqual([400, { statusCode: '400', error: 'InvalidJWT', message: 'jwt expired' }]);
  });

  it('download: staff any object; a customer its own file path only; another customer, a path outside the RFQ number and anon are refused', async () => {
    const own = await rfqWithFile({ customerId: world.customerId, number: 'RFQ-01012026-4' });
    const foreign = await rfqWithFile({ customerId: null, number: 'RFQ-01012026-5' });
    // an own rfq_files row whose path does not start with its RFQ number or id (FPATH, checked again on download)
    const outside = await rfqWithFile({ customerId: world.customerId, number: 'RFQ-01012026-6', filePath: 'RFQ-01012026-5/part-1/drawing.pdf' });

    const staff = (await world.client('staff')).storage.from('rfq-files');
    for (const p of [own.path, foreign.path]) expect(await (await staff.download(p)).data?.text(), p).toBe('%PDF-1.4 compat');

    const customer = (await world.client('customer')).storage.from('rfq-files');
    expect(await (await customer.download(own.path)).data?.text()).toBe('%PDF-1.4 compat');
    expect((await customer.download(foreign.path)).error).not.toBeNull();
    expect((await customer.download(outside.path)).error).not.toBeNull();
    const signed = await customer.createSignedUrl(own.path, 60);
    expect(signed.error).toBeNull();
    expect((await customer.createSignedUrl(foreign.path, 60)).error).not.toBeNull();

    const anon = (await world.client('anon')).storage.from('rfq-files');
    expect((await anon.download(own.path)).error).not.toBeNull();
    // quote-files and documents: staff only
    world.r2.seed('documents/compat/spec.pdf', '%PDF doc', { contentType: 'application/pdf' });
    expect(await (await staff.download('missing/none.pdf')).error).not.toBeNull();
    expect(await (await (await world.client('staff')).storage.from('documents').download('compat/spec.pdf')).data?.text()).toBe('%PDF doc');
    expect((await (await world.client('customer')).storage.from('documents').download('compat/spec.pdf')).error).not.toBeNull();
    expect((await (await world.client('partner')).storage.from('documents').download('compat/spec.pdf')).error).not.toBeNull();
  });

  it('download and sign as a partner: the file of an RFQ with an order of the partner; a file of an RFQ without one is refused', async () => {
    const mine = await rfqWithFile({ customerId: null, number: 'RFQ-01012026-7' });
    const other = await rfqWithFile({ customerId: null, number: 'RFQ-01012026-8' });
    await seedRows(world, { orders: [{ rfq_id: mine.rfqId, partner_id: world.partnerId, status: 'new', title: 'Compat partner order', currency: 'EUR', total_amount: 10 }] });
    const sb = await world.client('partner');
    // the partner selects the rfq_files row of its order's RFQ (PRFQ) and no row of the other RFQ
    const rows = await sb.from('rfq_files').select('file_path');
    expect(rows.error).toBeNull();
    expect(rows.data!.map((r) => r.file_path)).toEqual([mine.path]);

    const files = sb.storage.from('rfq-files');
    expect(await (await files.download(mine.path)).data?.text()).toBe('%PDF-1.4 compat');
    const signed = await files.createSignedUrl(mine.path, 60);
    expect(signed.error).toBeNull();
    const res = await world.fetch(signed.data!.signedUrl);
    expect([res.status, await res.text()]).toEqual([200, '%PDF-1.4 compat']);

    expect((await files.download(other.path)).error).not.toBeNull();
    expect((await files.createSignedUrl(other.path, 60)).error).not.toBeNull();
    expect((await files.list('RFQ-01012026-7/part-1')).data ?? []).toEqual([]);

    // a file of the order that belongs to no part is not on the partner's page, and is refused as well
    const general = 'RFQ-01012026-7/purchase-order.pdf';
    await seedRows(world, { rfq_files: [{ rfq_id: mine.rfqId, file_name: 'purchase-order.pdf', file_path: general, file_type: 'application/pdf', file_size: 15 }] });
    world.r2.seed(`rfq-files/${general}`, '%PDF-1.4 compat', { contentType: 'application/pdf' });
    expect((await files.download(general)).error).not.toBeNull();
    expect((await files.createSignedUrl(general, 60)).error).not.toBeNull();
  });
});
