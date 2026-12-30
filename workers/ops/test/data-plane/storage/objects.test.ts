// Downloads, signed URLs and deletes of /storage/v1 (PHASE7_SPEC.md §4.10.1-§4.10.3): the read rule of each bucket
// per principal, the rfq-files rule (a visible rfq_files row whose path starts with its RFQ's id or number), the
// security headers on every object answer, signed-token checks and the delete rule.

import { describe, expect, it, vi } from 'vitest';
import { signObjectToken } from '../../../../shared/src/storage/compat/signed-url';
import { CONTEXTS, DENIED, harness, IDS, json, NOT_FOUND, SIGNING_SECRET, type ClassName } from './helpers';

const RFQ_OWN = { id: '0f0e0d0c-0b0a-4909-8807-060504030201', rfq_number: 'RFQ-01122026-1', customer_id: IDS.customer, parts_details: [{ id: 'part-1' }] };
const RFQ_FOREIGN = { id: '1a1b1c1d-1e1f-4a2b-8c2d-2e2f30313233', rfq_number: 'RFQ-01122026-2', customer_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' };
const OWN_PATH = 'RFQ-01122026-1/part-1/drawing.pdf';
const OWN_ID_PATH = `${RFQ_OWN.id}/part-2/model.step`;
const FOREIGN_PATH = 'RFQ-01122026-2/part-1/secret.pdf';

function rfqHarness() {
  const h = harness({
    data: {
      rfqs: [RFQ_OWN, RFQ_FOREIGN],
      rfqFiles: [
        { rfq_id: RFQ_OWN.id, file_path: OWN_PATH, part_id: 'part-1', file_name: 'drawing.pdf' },
        { rfq_id: RFQ_OWN.id, file_path: OWN_ID_PATH },
        { rfq_id: RFQ_FOREIGN.id, file_path: FOREIGN_PATH },
        // A row of the customer's own RFQ that points at another RFQ's object.
        { rfq_id: RFQ_OWN.id, file_path: FOREIGN_PATH },
      ],
      partnerRfqIds: [RFQ_OWN.id],
    },
  });
  h.r2.seed(`rfq-files/${OWN_PATH}`, '%PDF-own', { contentType: 'application/pdf' });
  h.r2.seed(`rfq-files/${OWN_ID_PATH}`, 'ISO-10303-21;', { contentType: 'application/step' });
  h.r2.seed(`rfq-files/${FOREIGN_PATH}`, '%PDF-foreign', { contentType: 'application/pdf' });
  return h;
}

describe('downloads from rfq-files', () => {
  it('a customer downloads the files of its own RFQ, by RFQ number and by RFQ id', async () => {
    const h = rfqHarness();
    const r = await h.run('GET', `object/rfq-files/${OWN_PATH}`, { as: 'customer' });
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('%PDF-own');
    const byId = await h.run('GET', `object/authenticated/rfq-files/${OWN_ID_PATH}`, { as: 'customer' });
    expect(byId.status).toBe(200);
    // The row lookup runs under the customer's own context; the RFQ lookups as the service principal. A key under
    // an RFQ number also reads the RFQs that carry that number, since the number counts only while it is the RFQ's
    // alone; a key under an RFQ id reads the RFQs whose number is that id, since the id counts only while no other RFQ
    // has it as its number.
    expect(h.engine.calls.map((c) => [c.table, c.principal, c.uid])).toEqual([
      ['rfq_files', 'user', IDS.customerUser],
      ['rfqs', 'service', null],
      ['rfqs', 'service', null],
      ['rfq_files', 'user', IDS.customerUser],
      ['rfqs', 'service', null],
      ['rfqs', 'service', null],
    ]);
    expect(h.engine.calls[2].where).toEqual([{ kind: 'cond', column: 'rfq_number', op: 'in', negate: false, value: [RFQ_OWN.rfq_number] }]);
    expect(h.engine.calls[5].where).toEqual([{ kind: 'cond', column: 'rfq_number', op: 'ilike', negate: false, value: RFQ_OWN.id }]);
  });

  it("files of other customers' RFQs are answered as missing", async () => {
    const h = rfqHarness();
    const r = await h.run('GET', `object/rfq-files/${FOREIGN_PATH}`, { as: 'customer' });
    expect(r.status).toBe(400);
    expect(await json(r)).toEqual(NOT_FOUND);
  });

  it('a visible row whose path does not start with its own RFQ id or number grants nothing', async () => {
    const h = rfqHarness();
    // The customer can select the row (rfq_id = its own RFQ), but its path belongs to another RFQ.
    const files = await h.engine.select('rfq_files', { select: [{ kind: 'column', name: 'file_path' }], where: [{ kind: 'cond', column: 'file_path', op: 'eq', negate: false, value: FOREIGN_PATH }], order: [], limit: null, offset: null, count: false, single: false, head: false }, CONTEXTS.customer);
    expect(files.rows).toHaveLength(1);
    for (const route of ['object', 'object/authenticated']) {
      const r = await h.run('GET', `${route}/rfq-files/${FOREIGN_PATH}`, { as: 'customer' });
      expect(r.status).toBe(400);
      expect(await json(r)).toEqual(NOT_FOUND);
    }
    const sign = await h.run('POST', `object/sign/rfq-files/${FOREIGN_PATH}`, { as: 'customer', json: { expiresIn: 60 } });
    expect(sign.status).toBe(400);
  });

  it('a partner downloads files of the parts of RFQs visible to it and nothing else', async () => {
    const h = rfqHarness();
    expect((await h.run('GET', `object/rfq-files/${OWN_PATH}`, { as: 'partner' })).status).toBe(200);
    expect((await h.run('GET', `object/rfq-files/${FOREIGN_PATH}`, { as: 'partner' })).status).toBe(400);
    // The file of its RFQ that belongs to no part.
    expect((await h.run('GET', `object/rfq-files/${OWN_ID_PATH}`, { as: 'partner' })).status).toBe(400);
  });

  it('staff download everything without a row lookup; anon nothing', async () => {
    const h = rfqHarness();
    const r = await h.run('GET', `object/rfq-files/${FOREIGN_PATH}`, { as: 'staff' });
    expect(r.status).toBe(200);
    expect(h.engine.calls).toEqual([]);
    const anon = await h.run('GET', `object/rfq-files/${OWN_PATH}`, { as: 'anon' });
    expect(anon.status).toBe(400);
    expect(await json(anon)).toEqual(NOT_FOUND);
    expect(h.engine.calls).toEqual([]);
  });

  it('a user context is built from the principal when the app passes none', async () => {
    const h = rfqHarness();
    const r = await h.run('GET', `object/rfq-files/${OWN_PATH}`, { as: 'customer', auth: 'none' });
    expect(r.status).toBe(200);
    expect(h.engine.contextCalls).toBe(1);
  });

  it('HEAD answers the same status without a body (storage-js exists())', async () => {
    const h = rfqHarness();
    const ok = await h.run('HEAD', `object/rfq-files/${OWN_PATH}`, { as: 'customer' });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-length')).toBe('8');
    expect(await ok.text()).toBe('');
    const denied = await h.run('HEAD', `object/rfq-files/${FOREIGN_PATH}`, { as: 'customer' });
    expect(denied.status).toBe(400);
    expect(await denied.text()).toBe('');
  });
});

describe('downloads from the other buckets', () => {
  const CASES: Array<[string, string, Record<ClassName, number>]> = [
    ['quote-files', 'q/a.pdf', { service: 200, anon: 400, customer: 400, partner: 400, staff: 200, admin: 200, super_admin: 200, tenant_admin: 400 }],
    ['documents', 'catalog-docs/a.pdf', { service: 200, anon: 400, customer: 400, partner: 400, staff: 200, admin: 200, super_admin: 200, tenant_admin: 400 }],
    ['sitemaps', 'sitemap-complete.xml', { service: 200, anon: 200, customer: 200, partner: 200, staff: 200, admin: 200, super_admin: 200, tenant_admin: 200 }],
    ['tenant-alpha', 'logo/mark.png', { service: 200, anon: 200, customer: 200, partner: 200, staff: 200, admin: 200, super_admin: 200, tenant_admin: 200 }],
  ];

  it.each(CASES)('%s: the read rule per principal', async (bucket, path, expected) => {
    const h = harness({ data: { tenants: [{ id: IDS.tenantA, slug: 'alpha' }] } });
    h.r2.seed(`${bucket}/${path}`, 'bytes', { contentType: 'application/pdf' });
    const got = {} as Record<ClassName, number>;
    for (const as of Object.keys(expected) as ClassName[]) got[as] = (await h.run('GET', `object/${bucket}/${path}`, { as })).status;
    expect(got).toEqual(expected);
  });

  it('a missing object and a refused one give the same answer', async () => {
    const h = harness();
    h.r2.seed('documents/a.pdf', 'x');
    const refused = await h.run('GET', 'object/documents/a.pdf', { as: 'customer' });
    const missing = await h.run('GET', 'object/documents/b.pdf', { as: 'staff' });
    expect([refused.status, await refused.text()]).toEqual([missing.status, await missing.text()]);
  });

  it('an unknown bucket is 404 and a traversal key 400 InvalidKey', async () => {
    const h = harness();
    expect((await h.run('GET', 'object/media/x.png', { as: 'staff' })).status).toBe(404);
    // A dot segment of its own is resolved by the URL parser; one hidden behind encoded slashes reaches the key check.
    const traversal = await h.run('GET', 'object/sitemaps/%2E%2E%2Frfq-files%2Fx.pdf', { as: 'staff' });
    expect(traversal.status).toBe(400);
    expect(await json(traversal)).toEqual({ statusCode: '400', error: 'InvalidKey', message: 'Invalid key' });
  });
});

describe('security headers on every object answer', () => {
  it('PDF without CSP; everything else with the sandbox CSP; nosniff always; private caching off the public route', async () => {
    const h = harness({ data: { tenants: [{ id: IDS.tenantA, slug: 'alpha' }] } });
    h.r2.seed('documents/a.pdf', '%PDF', { contentType: 'application/pdf', cacheControl: 'max-age=3600' });
    h.r2.seed('documents/a.html', '<script>1</script>', { contentType: 'text/html', cacheControl: 'max-age=3600' });
    h.r2.seed('tenant-alpha/logo/a.svg', '<svg/>', { contentType: 'image/svg+xml', cacheControl: 'max-age=3600' });
    const secret = SIGNING_SECRET;
    const token = await signObjectToken(secret, 'documents/a.html', 60, Math.floor(Date.now() / 1000));
    const answers: Array<[string, Response]> = [
      ['pdf', await h.run('GET', 'object/documents/a.pdf', { as: 'staff' })],
      ['html', await h.run('GET', 'object/authenticated/documents/a.html', { as: 'staff' })],
      ['html-signed', await h.run('GET', `object/sign/documents/a.html?token=${token}`)],
      ['svg-public', await h.run('GET', 'object/public/tenant-alpha/logo/a.svg')],
      ['svg-auth', await h.run('GET', 'object/tenant-alpha/logo/a.svg', { as: 'anon' })],
      ['svg-head', await h.run('HEAD', 'object/public/tenant-alpha/logo/a.svg')],
    ];
    for (const [name, r] of answers) {
      expect(r.status, name).toBe(200);
      expect(r.headers.get('x-content-type-options'), name).toBe('nosniff');
      expect(r.headers.get('content-security-policy'), name).toBe(name === 'pdf' ? null : "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    const byName = Object.fromEntries(answers);
    expect(byName.html.headers.get('content-disposition')).toBe(`attachment; filename="a.html"; filename*=UTF-8''a.html`);
    expect(byName['svg-public'].headers.get('content-disposition')).toBeNull();
    expect(byName['svg-public'].headers.get('cache-control')).toBe('max-age=3600');
    expect(byName.pdf.headers.get('cache-control')).toBe('private, no-store');
    expect(byName['html-signed'].headers.get('cache-control')).toBe('private, no-store');
  });

  it('?download asks for an attachment with the given or the stored name', async () => {
    const h = harness();
    h.r2.seed('sitemaps/sitemap-complete.xml', '<urlset/>', { contentType: 'application/xml' });
    const named = await h.run('GET', 'object/public/sitemaps/sitemap-complete.xml?download=map.xml');
    expect(named.headers.get('content-disposition')).toBe(`attachment; filename="map.xml"; filename*=UTF-8''map.xml`);
    const plain = await h.run('GET', 'object/public/sitemaps/sitemap-complete.xml?download=');
    expect(plain.headers.get('content-disposition')).toContain('filename="sitemap-complete.xml"');
  });
});

describe('public route', () => {
  it('serves public buckets only, without any principal check', async () => {
    const h = harness({ data: { tenants: [{ id: IDS.tenantA, slug: 'alpha' }] } });
    h.r2.seed('tenant-alpha/logo/a.png', 'png', { contentType: 'image/png' });
    h.r2.seed('rfq-files/RFQ-1/a.pdf', '%PDF', { contentType: 'application/pdf' });
    expect((await h.run('GET', 'object/public/tenant-alpha/logo/a.png')).status).toBe(200);
    const priv = await h.run('GET', 'object/public/rfq-files/RFQ-1/a.pdf', { as: 'staff' });
    expect(priv.status).toBe(400);
    expect(await json(priv)).toEqual(NOT_FOUND);
    expect((await h.run('GET', 'object/public/tenant-gamma/logo/a.png')).status).toBe(404);
    expect((await h.run('POST', 'object/public/tenant-alpha/logo/a.png', { as: 'super_admin', body: 'x' })).status).toBe(400);
  });

  it('reads tenants only for a tenant bucket', async () => {
    const h = harness();
    h.r2.seed('sitemaps/s.xml', '<x/>', { contentType: 'application/xml' });
    await h.run('GET', 'object/public/sitemaps/s.xml');
    expect(h.engine.calls).toEqual([]);
  });
});

describe('signed URLs', () => {
  it('signs a readable object: relative, unencoded signedURL; the URL then works without auth until it expires', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-06T10:00:00Z'));
      const h = rfqHarness();
      h.r2.seed('rfq-files/RFQ-01122026-1/part 1/Zeichnung ü.pdf', '%PDF-space', { contentType: 'application/pdf' });
      h.engine.data.rfqFiles.push({ rfq_id: RFQ_OWN.id, file_path: 'RFQ-01122026-1/part 1/Zeichnung ü.pdf' });
      const r = await h.run('POST', `object/sign/rfq-files/${encodeURI('RFQ-01122026-1/part 1/Zeichnung ü.pdf')}`, { as: 'customer', json: { expiresIn: 60 } });
      expect(r.status).toBe(200);
      const { signedURL } = (await json(r)) as { signedURL: string };
      expect(signedURL).toMatch(/^\/object\/sign\/rfq-files\/RFQ-01122026-1\/part 1\/Zeichnung ü\.pdf\?token=[\w-]+\.[\w-]+\.[\w-]+$/);
      // storage-js: encodeURI(storageUrl + signedURL); the browser follows it without auth headers.
      const followed = encodeURI(`https://www.micronshub.eu/storage/v1${signedURL}`).slice('https://www.micronshub.eu/storage/v1/'.length);
      const got = await h.run('GET', followed);
      expect(got.status).toBe(200);
      expect(await got.text()).toBe('%PDF-space');
      vi.setSystemTime(new Date('2026-12-06T10:01:00Z'));
      const late = await h.run('GET', followed);
      expect(late.status).toBe(400);
      expect(await json(late)).toEqual({ statusCode: '400', error: 'InvalidJWT', message: 'jwt expired' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a token works for exactly its key: not another object, path or bucket', async () => {
    const h = rfqHarness();
    h.r2.seed('quote-files/RFQ-01122026-1/part-1/drawing.pdf', '%PDF-quote', { contentType: 'application/pdf' });
    const r = await h.run('POST', `object/sign/rfq-files/${OWN_PATH}`, { as: 'customer', json: { expiresIn: 60 } });
    const token = ((await json(r)) as { signedURL: string }).signedURL.split('?token=')[1];
    expect((await h.run('GET', `object/sign/rfq-files/${OWN_PATH}?token=${token}`)).status).toBe(200);
    for (const other of [`rfq-files/${FOREIGN_PATH}`, `rfq-files/${OWN_ID_PATH}`, `quote-files/${OWN_PATH}`]) {
      const bad = await h.run('GET', `object/sign/${other}?token=${token}`);
      expect(bad.status).toBe(400);
      expect(await json(bad)).toEqual({ statusCode: '400', error: 'InvalidJWT', message: 'invalid signature' });
    }
    const tampered = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
    expect((await h.run('GET', `object/sign/rfq-files/${OWN_PATH}?token=${tampered}`)).status).toBe(400);
    expect((await h.run('GET', `object/sign/rfq-files/${OWN_PATH}`)).status).toBe(400);
  });

  it('refuses to sign what the caller may not read, and a missing object, with the same answer', async () => {
    const h = rfqHarness();
    const foreign = await h.run('POST', `object/sign/rfq-files/${FOREIGN_PATH}`, { as: 'customer', json: { expiresIn: 60 } });
    const missing = await h.run('POST', 'object/sign/rfq-files/RFQ-01122026-1/none.pdf', { as: 'staff', json: { expiresIn: 60 } });
    expect(foreign.status).toBe(400);
    expect(await json(foreign)).toEqual(NOT_FOUND);
    expect(await json(missing)).toEqual(NOT_FOUND);
    const anon = await h.run('POST', `object/sign/rfq-files/${OWN_PATH}`, { as: 'anon', json: { expiresIn: 60 } });
    expect(await json(anon)).toEqual(NOT_FOUND);
  });

  it('expiresIn must lie between 1 and 604,800 seconds', async () => {
    const h = rfqHarness();
    for (const expiresIn of [0, -5, 604_801, 'soon', null]) {
      const r = await h.run('POST', `object/sign/rfq-files/${OWN_PATH}`, { as: 'staff', json: { expiresIn } });
      expect(r.status).toBe(400);
      expect(((await json(r)) as { error: string }).error).toBe('InvalidRequest');
    }
    expect((await h.run('POST', `object/sign/rfq-files/${OWN_PATH}`, { as: 'staff', json: { expiresIn: 604_800 } })).status).toBe(200);
    expect((await h.run('POST', `object/sign/rfq-files/${OWN_PATH}`, { as: 'staff', json: { expiresIn: '60' } })).status).toBe(200);
  });

  it('without AUTH_JWT_SECRET signing and signed reads answer 503', async () => {
    const h = harness({ env: { AUTH_JWT_SECRET: undefined } });
    h.r2.seed('documents/a.pdf', '%PDF');
    const sign = await h.run('POST', 'object/sign/documents/a.pdf', { as: 'staff', json: { expiresIn: 60 } });
    expect(sign.status).toBe(503);
    const read = await h.run('GET', 'object/sign/documents/a.pdf?token=a.b.c');
    expect(read.status).toBe(503);
  });

  it('bulk signing is not offered', async () => {
    const r = await harness().run('POST', 'object/sign/rfq-files', { as: 'staff', json: { expiresIn: 60, paths: ['a.pdf'] } });
    expect(r.status).toBe(400);
    expect(((await json(r)) as { error: string }).error).toBe('NotSupported');
  });
});

describe('DELETE /storage/v1/object/<bucket>', () => {
  it('staff delete the named objects and get them back; missing names are skipped', async () => {
    const h = harness();
    h.r2.seed('documents/a.pdf', '%PDF', { contentType: 'application/pdf', customMetadata: { id: '9b2f5b0e-8f4c-4b55-9a51-0d8c1a2b3c4d' } });
    h.r2.seed('documents/dir/b.pdf', '%PDF');
    h.r2.seed('documents/keep.pdf', '%PDF');
    const r = await h.run('DELETE', 'object/documents', { as: 'staff', json: { prefixes: ['a.pdf', '/dir//b.pdf', 'none.pdf', '../keep.pdf'] } });
    expect(r.status).toBe(200);
    const rows = (await json(r)) as Array<Record<string, unknown>>;
    expect(rows.map((x) => x.name).sort()).toEqual(['a.pdf', 'dir/b.pdf']);
    expect(rows.find((x) => x.name === 'a.pdf')).toMatchObject({ bucket_id: 'documents', id: '9b2f5b0e-8f4c-4b55-9a51-0d8c1a2b3c4d', metadata: { size: 4, mimetype: 'application/pdf', httpStatusCode: 200 } });
    expect(h.r2.keys()).toEqual(['documents/keep.pdf']);
  });

  it('a principal the bucket refuses deletes nothing and gets []', async () => {
    const h = harness({ data: { tenants: [{ id: IDS.tenantA, slug: 'alpha' }] } });
    h.r2.seed('documents/a.pdf', '%PDF');
    h.r2.seed('tenant-alpha/logo/a.png', 'png');
    h.r2.seed('sitemaps/s.xml', '<x/>');
    for (const [as, bucket, name] of [['customer', 'documents', 'a.pdf'], ['anon', 'documents', 'a.pdf'], ['tenant_admin', 'tenant-alpha', 'logo/a.png'], ['staff', 'sitemaps', 's.xml']] as const) {
      const r = await h.run('DELETE', `object/${bucket}`, { as, json: { prefixes: [name] } });
      expect(r.status).toBe(200);
      expect(await json(r)).toEqual([]);
    }
    expect(h.r2.keys()).toEqual(['documents/a.pdf', 'sitemaps/s.xml', 'tenant-alpha/logo/a.png']);
    const sa = await h.run('DELETE', 'object/tenant-alpha', { as: 'super_admin', json: { prefixes: ['logo/a.png'] } });
    expect(((await json(sa)) as unknown[]).length).toBe(1);
    const svc = await h.run('DELETE', 'object/sitemaps', { as: 'service', json: { prefixes: ['s.xml'] } });
    expect(((await json(svc)) as unknown[]).length).toBe(1);
  });

  it('refuses a body without a list of names, and more than 1,000 names', async () => {
    const h = harness();
    for (const body of [{}, { prefixes: 'a.pdf' }, { prefixes: [1] }, { prefixes: Array.from({ length: 1001 }, (_, i) => `${i}.pdf`) }]) {
      const r = await h.run('DELETE', 'object/documents', { as: 'staff', json: body });
      expect(r.status).toBe(400);
      expect(((await json(r)) as { error: string }).error).toBe('InvalidRequest');
    }
  });

  it('a single-object DELETE with a path is not supported', async () => {
    const h = harness();
    h.r2.seed('documents/a.pdf', '%PDF');
    expect((await h.run('DELETE', 'object/documents/a.pdf', { as: 'staff' })).status).toBe(400);
    expect(h.r2.keys()).toEqual(['documents/a.pdf']);
  });
});

describe('anonymous writes', () => {
  it('are refused everywhere', async () => {
    const h = harness({ data: { tenants: [{ id: IDS.tenantA, slug: 'alpha' }] } });
    for (const [bucket, path] of [['rfq-files', 'RFQ-1/a.pdf'], ['quote-files', 'a.pdf'], ['documents', 'a.pdf'], ['sitemaps', 'a.xml'], ['tenant-alpha', 'logo/a.png']]) {
      const r = await h.run('POST', `object/${bucket}/${path}`, { as: 'anon', body: 'x', headers: { 'content-type': 'image/png', 'x-upsert': 'true' } });
      expect(r.status).toBe(403);
      expect(await json(r)).toEqual(DENIED);
    }
    expect(h.r2.keys()).toEqual([]);
  });
});
