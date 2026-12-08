// T2 profile 'data' (PHASE7_SPEC.md §5.5), real workerd on local D1 and R2 with the production token path (random
// AUTH_JWT_SECRET per run): what the browser and the public pages do against the same-origin data plane of the site.
//   - sign-in with an imported bcrypt hash ($2a$, cost 10, made at run time) through /auth/v1/token
//   - dashboard reads through /rest/v1 on the site origin (staff sees the rows, a customer does not)
//   - the quote form: create_public_rfq, an anonymous file reference and a direct order
//   - an RFQ number held by one RFQ: a staff update to a number another RFQ carries answers 409 23505 (in D1)
//   - tenant logo upload (multipart, upsert) and the public GET; a signed URL fetched without auth
//   - partner creation through the relative /functions/v1/create-partner-auth-user and sign-in as that partner
//   - a partner password reset through the relative /functions/v1/update-partner-password (staff session read in D1)
//   - the Realtime stub: join and heartbeat over the site (Node 22 WebSocket)
//   - /sitemap-complete.xml served from R2 (microns-storage) and an SEO page rendered from D1 rows

import bcrypt from 'bcryptjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_ANON_KEY } from '../../../shared/src/data/constants';
import { dataRows, ENABLED, mint, runtimePassword, siteClient, storagePut, t2Data, urls } from './helpers';

const TENANT_ID = '0e000000-0000-4000-8000-0000000000d1';
const TENANT_SLUG = 't2-data-tenant';
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1]);

/** A bcrypt hash as the Supabase export carries it: `$2a$`, cost 10 (bcryptjs writes `$2b$`; the hash is the same). */
function imported(password: string): string {
  const hash = bcrypt.hashSync(password, 10);
  return `$2a$${hash.slice(4)}`;
}

describe.skipIf(!ENABLED)('the data plane in workerd (T2, profile data)', () => {
  const u = urls();

  beforeAll(async () => {
    await t2Data(u, { op: 'seed', tables: { tenants: [{ id: TENANT_ID, slug: TENANT_SLUG, name: 'T2 Data Tenant', is_active: true }] }, ignoreDuplicates: true });
  });

  it('sign-in with an imported bcrypt hash; the session reads the own user', async () => {
    const email = 't2-data-imported@example.test';
    const password = runtimePassword('imported');
    await t2Data(u, { op: 'seed', tables: { auth_users: [{ email, encrypted_password: imported(password), email_confirmed_at: new Date().toISOString() }] } });
    const sb = await siteClient(u);
    const wrong = await sb.auth.signInWithPassword({ email, password: `${password}-x` });
    expect(wrong.error?.message).toBe('Invalid login credentials');
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    expect(error).toBeNull();
    expect(data.session?.token_type).toBe('bearer');
    expect((await sb.auth.getUser()).data.user?.email).toBe(email);
  });

  it('dashboard reads through /rest/v1 on the site origin: staff sees the rows, a customer none', async () => {
    const title = `t2 data lead ${crypto.randomUUID().slice(0, 8)}`;
    await t2Data(u, { op: 'seed', tables: { leads: [{ source: 'hackernews', external_id: `t2-${crypto.randomUUID().slice(0, 8)}`, title }] } });
    const staff = await siteClient(u, await mint(u, 't2-data-staff@example.test', ['sales_rep']));
    const { data, error } = await staff.from('leads').select('id, title, source').eq('title', title);
    expect(error).toBeNull();
    expect(data).toEqual([expect.objectContaining({ title, source: 'hackernews' })]);
    const counted = await staff.from('leads').select('id', { count: 'exact', head: true }).eq('title', title);
    expect([counted.error, counted.count]).toEqual([null, 1]);

    const customer = await siteClient(u, await mint(u, 't2-data-customer@example.test', ['customer']));
    const none = await customer.from('leads').select('id').eq('title', title);
    expect(none.data ?? []).toEqual([]);
  });

  it('the quote form: create_public_rfq, an anonymous file reference and a direct order', async () => {
    const anon = await siteClient(u);
    const { data, error } = await anon.rpc('create_public_rfq', {
      p_payload: { company_name: 'T2 Quote GmbH', country: 'DE', contact_first_name: 'Tia', contact_last_name: 'Two', contact_email: `t2-quote-${crypto.randomUUID().slice(0, 8)}@example.test`, is_order: true, parts: [{ material: 'steel', quantity: 3 }] },
    });
    expect(error).toBeNull();
    const rfq = (Array.isArray(data) ? data[0] : data) as { id: string; rfq_number: string; customer_id: string | null };
    expect(rfq.rfq_number).toMatch(/^ORD-\d{8}-\d+$/);
    const partId = crypto.randomUUID();
    const file = await anon.from('rfq_files').insert({ rfq_id: rfq.id, part_id: partId, file_name: 'bracket.step', file_path: `${rfq.rfq_number}/part-${partId}/bracket.step`, file_type: 'model/step', file_size: 2048 });
    expect(file.error).toBeNull();
    const order = await anon.from('orders').insert([{ customer_id: rfq.customer_id, rfq_id: rfq.id, status: 'new', total_amount: 0, currency: 'EUR', title: `${rfq.rfq_number} - T2 Quote GmbH` }]);
    expect(order.error).toBeNull();
    expect((await dataRows(u, 'rfq_files')).filter((r) => r.rfq_id === rfq.id)).toHaveLength(1);
    expect((await dataRows(u, 'orders')).filter((r) => r.rfq_id === rfq.id)).toHaveLength(1);
    // a second order for the same RFQ is refused
    expect((await anon.from('orders').insert([{ customer_id: rfq.customer_id, rfq_id: rfq.id, status: 'new', total_amount: 0, currency: 'EUR', title: 'again' }])).error?.code).toBe('42501');
  });

  it('an RFQ number is one RFQ\'s alone: staff giving a second RFQ a number another RFQ carries get 409 23505 in D1, nothing written', async () => {
    const anon = await siteClient(u);
    const created = await anon.rpc('create_public_rfq', { p_payload: { company_name: 'T2 Number GmbH', contact_email: `t2-number-${crypto.randomUUID().slice(0, 8)}@example.test` } });
    expect(created.error).toBeNull();
    const taken = ((Array.isArray(created.data) ? created.data[0] : created.data) as { rfq_number: string }).rfq_number;
    const staff = await siteClient(u, await mint(u, 't2-data-number-staff@example.test', ['sales_rep']));
    const blank = await staff.from('rfqs').insert({ company_name: 'T2 Unnumbered GmbH' }).select('id').single();
    expect(blank.error).toBeNull();
    const id = (blank.data as { id: string }).id;
    const refused = await staff.from('rfqs').update({ rfq_number: taken }).eq('id', id);
    expect([refused.status, refused.error?.code, refused.error?.message]).toEqual([409, '23505', 'duplicate key value violates unique constraint "rfqs_rfq_number_key"']);
    expect((await dataRows(u, 'rfqs')).find((r) => r.id === id)?.rfq_number ?? null).toBeNull();
    const free = `${taken}-staff`;
    expect((await staff.from('rfqs').update({ rfq_number: free }).eq('id', id)).error).toBeNull();
    expect((await dataRows(u, 'rfqs')).find((r) => r.id === id)?.rfq_number).toBe(free);
  });

  it('tenant logo upload as the browser sends it (storage-js multipart: the file in the part with the empty name, upsert)', async () => {
    const admin = await siteClient(u, await mint(u, 't2-data-tenant-admin@example.test', ['tenant_admin'], TENANT_ID));
    const bucket = admin.storage.from(`tenant-${TENANT_SLUG}`);
    const first = await bucket.upload('logo/browser.png', new Blob([PNG], { type: 'image/png' }), { upsert: true, cacheControl: '600' });
    expect(first.error).toBeNull();
    expect((await bucket.upload('logo/browser.png', new Blob([PNG], { type: 'image/png' }), { upsert: true })).error).toBeNull();
    const res = await fetch(bucket.getPublicUrl('logo/browser.png').data.publicUrl);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
  });

  it('tenant logo upload with a raw body (upsert) and the public GET with the security headers', async () => {
    const admin = await siteClient(u, await mint(u, 't2-data-tenant-admin-raw@example.test', ['tenant_admin'], TENANT_ID));
    const bucket = admin.storage.from(`tenant-${TENANT_SLUG}`);
    expect((await bucket.upload('logo/mark.png', PNG, { upsert: true, contentType: 'image/png', cacheControl: '600' })).error).toBeNull();
    expect((await bucket.upload('logo/mark.png', PNG, { upsert: true, contentType: 'image/png' })).error).toBeNull();
    const { data } = bucket.getPublicUrl('logo/mark.png');
    expect(data.publicUrl).toBe(`${u.site}/storage/v1/object/public/tenant-${TENANT_SLUG}/logo/mark.png`);
    const res = await fetch(data.publicUrl);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-type')).toBe('image/png');
    // a customer may not write the tenant bucket
    const customer = await siteClient(u, await mint(u, 't2-data-customer-logo@example.test', ['customer']));
    expect((await customer.storage.from(`tenant-${TENANT_SLUG}`).upload('logo/other.png', PNG, { upsert: true, contentType: 'image/png' })).error).not.toBeNull();
  });

  it('uploads sent without a declared length (a stream body): a storage-js form and a raw body are stored byte for byte', async () => {
    const admin = await mint(u, 't2-data-tenant-admin-stream@example.test', ['tenant_admin'], TENANT_ID);
    const image = new Uint8Array(300 * 1024);
    image.set(PNG);
    for (let i = PNG.byteLength; i < image.byteLength; i++) image[i] = (i * 31 + (i >>> 8)) & 0xff;
    const boundary = 't2DataStreamBoundary';
    const enc = new TextEncoder();
    const head = enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="cacheControl"\r\n\r\n600\r\n--${boundary}\r\nContent-Disposition: form-data; name=""; filename="blob"\r\nContent-Type: image/png\r\n\r\n`);
    const tail = enc.encode(`\r\n--${boundary}--\r\n`);
    const form = new Uint8Array(head.byteLength + image.byteLength + tail.byteLength);
    form.set(head, 0);
    form.set(image, head.byteLength);
    form.set(tail, head.byteLength + image.byteLength);
    /** POST `body` as a stream of uneven chunks, so no Content-Length is declared. */
    const send = (path: string, body: Uint8Array, contentType: string): Promise<Response> =>
      fetch(`${u.site}/storage/v1/object/tenant-${TENANT_SLUG}/${path}`, {
        method: 'POST',
        headers: { apikey: PUBLIC_ANON_KEY, authorization: `Bearer ${admin.access_token}`, 'content-type': contentType, 'x-upsert': 'true' },
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            for (let at = 0, size = 1; at < body.byteLength; at += size, size = Math.min(size * 7, 64 * 1024)) controller.enqueue(body.slice(at, at + size));
            controller.close();
          },
        }),
        duplex: 'half',
      } as RequestInit);
    for (const [path, body, type] of [
      ['logo/streamed-form.png', form, `multipart/form-data; boundary=${boundary}`],
      ['logo/streamed-raw.png', image, 'image/png'],
    ] as const) {
      const up = await send(path, body, type);
      expect([up.status, await up.text()]).toEqual([200, expect.stringContaining(`"Key":"tenant-${TENANT_SLUG}/${path}"`)]);
      const res = await fetch(`${u.site}/storage/v1/object/public/tenant-${TENANT_SLUG}/${path}`);
      expect(res.status).toBe(200);
      const stored = new Uint8Array(await res.arrayBuffer());
      expect(stored.byteLength).toBe(image.byteLength);
      expect(stored.findIndex((b, i) => b !== image[i])).toBe(-1);
    }
  });

  it('a signed URL of an rfq-files object works without auth; a tampered token is refused', async () => {
    const staff = await siteClient(u, await mint(u, 't2-data-staff-files@example.test', ['sales_rep']));
    const path = `RFQ-01012030-${Math.floor(Math.random() * 1e6)}/part-1/drawing.pdf`;
    await storagePut(u, `rfq-files/${path}`, '%PDF-1.4 t2', 'application/pdf');
    const { data, error } = await staff.storage.from('rfq-files').createSignedUrl(path, 120);
    expect(error).toBeNull();
    const res = await fetch(data!.signedUrl);
    expect([res.status, await res.text()]).toEqual([200, '%PDF-1.4 t2']);
    const bad = await fetch(`${data!.signedUrl.slice(0, -3)}xyz`);
    expect(bad.status).toBe(400);
    expect((await fetch(`${u.site}/storage/v1/object/rfq-files/${path}`, { headers: { apikey: PUBLIC_ANON_KEY } })).status).not.toBe(200);
  });

  it('partner creation through the relative /functions/v1/create-partner-auth-user and sign-in as that partner', async () => {
    const partnerId = crypto.randomUUID();
    const email = `t2-data-partner-${partnerId.slice(0, 8)}@example.test`;
    await t2Data(u, { op: 'seed', tables: { production_partners: [{ id: partnerId, email, company_name: 'T2 Partner GmbH', contact_name: 'Pia', active: true }] } });
    const minted = await mint(u, 't2-data-staff-partners@example.test', ['sales_rep']);
    const password = runtimePassword('partner');
    // partnerAuthUtils.ts: fetch('/functions/v1/create-partner-auth-user') with the session token and the anon key
    const res = await fetch(`${u.site}/functions/v1/create-partner-auth-user`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${minted.access_token}`, apikey: PUBLIC_ANON_KEY },
      body: JSON.stringify({ partnerId, password }),
    });
    expect([res.status, await res.json()]).toEqual([200, { success: true, message: 'Auth user created successfully' }]);
    const partner = await siteClient(u);
    const signIn = await partner.auth.signInWithPassword({ email, password });
    expect(signIn.error).toBeNull();
    const roles = (await dataRows(u, 'user_roles')).filter((r) => r.user_id === signIn.data.user!.id).map((r) => r.role);
    expect(roles).toEqual(['partner_seller']);
    const own = await partner.from('production_partners').select('id, email').eq('id', partnerId);
    expect(own.error).toBeNull();
  });

  it('partner password reset through the relative /functions/v1/update-partner-password: the old password is refused, the new one accepted', async () => {
    const partnerId = crypto.randomUUID();
    const email = `t2-data-reset-${partnerId.slice(0, 8)}@example.test`;
    await t2Data(u, { op: 'seed', tables: { production_partners: [{ id: partnerId, email, company_name: 'T2 Reset Partner GmbH', contact_name: 'Rhea', active: true }] } });
    const minted = await mint(u, 't2-data-staff-partner-reset@example.test', ['sales_rep']);
    const first = runtimePassword('partner-first');
    const next = runtimePassword('partner-next');
    // partnerAuthUtils.ts: fetch('/functions/v1/<name>') with the session token and the anon key
    const call = (name: string, body: Record<string, string>): Promise<Response> => fetch(`${u.site}/functions/v1/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${minted.access_token}`, apikey: PUBLIC_ANON_KEY },
      body: JSON.stringify(body),
    });
    const created = await call('create-partner-auth-user', { partnerId, password: first });
    expect([created.status, await created.json()]).toEqual([200, { success: true, message: 'Auth user created successfully' }]);
    const reset = await call('update-partner-password', { partnerId, newPassword: next });
    expect([reset.status, await reset.json()]).toEqual([200, { success: true, message: 'Password updated successfully' }]);
    const partner = await siteClient(u);
    expect((await partner.auth.signInWithPassword({ email, password: first })).error?.message).toBe('Invalid login credentials');
    const signIn = await partner.auth.signInWithPassword({ email, password: next });
    expect(signIn.error).toBeNull();
    expect(signIn.data.user?.email).toBe(email);
  });

  it('the Realtime stub over the site: join and heartbeat are acknowledged (Node 22 WebSocket)', async () => {
    const ws = new WebSocket(`${u.site.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${PUBLIC_ANON_KEY}&vsn=2.0.0`);
    const frames: unknown[][] = [];
    const next = (n: number): Promise<void> => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`no frame ${n}`)), 10_000);
      const poll = (): void => { if (frames.length >= n) { clearTimeout(t); resolve(); } else setTimeout(poll, 20); };
      poll();
    });
    ws.addEventListener('message', (e) => frames.push(JSON.parse(String(e.data)) as unknown[]));
    await new Promise<void>((resolve, reject) => { ws.addEventListener('open', () => resolve()); ws.addEventListener('error', () => reject(new Error('socket error'))); });
    ws.send(JSON.stringify(['1', '1', 'realtime:public:leads', 'phx_join', { config: { postgres_changes: [{ event: '*', schema: 'public', table: 'leads' }] } }]));
    await next(1);
    expect(frames[0]).toEqual(['1', '1', 'realtime:public:leads', 'phx_reply', { status: 'ok', response: {} }]);
    ws.send(JSON.stringify([null, '2', 'phoenix', 'heartbeat', {}]));
    await next(2);
    expect(frames[1]).toEqual([null, '2', 'phoenix', 'phx_reply', { status: 'ok', response: {} }]);
    ws.close();
  });

  it('/sitemap-complete.xml is served from R2 (microns-storage, sitemaps/sitemap-complete.xml)', async () => {
    const marker = `https://www.micronshub.eu/en/t2-data-${crypto.randomUUID().slice(0, 8)}`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${marker}</loc></url></urlset>\n`;
    await storagePut(u, 'sitemaps/sitemap-complete.xml', xml, 'application/xml');
    const res = await fetch(`${u.site}/sitemap-complete.xml`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(marker);
  });

  it('an SEO page rendered from D1 rows (a published article)', async () => {
    const slug = `t2-data-article-${crypto.randomUUID().slice(0, 8)}`;
    const title = 'T2 Data Article On Sheet Metal Bending';
    await t2Data(u, {
      op: 'seed',
      tables: { articles: [{ slug, language: 'en', status: 'published', title, meta_title: title, meta_description: 'A synthetic article of the T2 data profile.', content: '<p>Synthetic body of the T2 data profile.</p>', excerpt: 'Synthetic excerpt.' }] },
    });
    const res = await fetch(`${u.site}/en/blog/${slug}`, { headers: { accept: 'text/html' } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(title);
  });
});
