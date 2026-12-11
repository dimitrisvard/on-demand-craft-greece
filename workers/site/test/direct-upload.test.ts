// Same-origin upload fallback (src/api/direct-upload.ts). Secrets are built at run time; data is synthetic.

import { describe, expect, it } from 'vitest';
import { handleDirectUpload, signUploadClaim, verifyUploadClaim } from '../src/api/direct-upload';

const SECRET = ['direct', 'upload', 'test', 'value'].join('-');
const NOW = 1_800_000_000;

class MemBucket {
  objects = new Map<string, { body: Uint8Array; type?: string }>();
  async put(key: string, body: ReadableStream<Uint8Array>, o?: { httpMetadata?: { contentType?: string }; onlyIf?: unknown }) {
    if (o?.onlyIf && this.objects.has(key)) return null;
    const bytes = new Uint8Array(await new Response(body).arrayBuffer());
    this.objects.set(key, { body: bytes, type: o?.httpMetadata?.contentType });
    return { key };
  }
}

function env(bucket = new MemBucket()) {
  return { bucket, e: { PRIVATE_FILES: bucket as unknown as R2Bucket, R2_SECRET_ACCESS_KEY: SECRET } };
}

async function put(token: string, body: string, headers: Record<string, string>, e: ReturnType<typeof env>['e']) {
  return handleDirectUpload(new Request(`https://www.micronshub.eu/api/upload/${token}`, { method: 'PUT', body, headers }), e, NOW);
}

describe('direct upload token', () => {
  it('round-trips and refuses a changed, foreign or expired token', async () => {
    const claim = { k: 'RFQ-11122026-3/part-Part-1/a.step', t: 'model/step', l: 5, e: NOW + 300 };
    const token = await signUploadClaim(SECRET, claim);
    expect(await verifyUploadClaim(SECRET, token, NOW)).toEqual(claim);
    expect(await verifyUploadClaim('other-secret', token, NOW)).toBeNull();
    expect(await verifyUploadClaim(SECRET, token, NOW + 301)).toBeNull();
    const [body, mac] = token.split('.');
    expect(await verifyUploadClaim(SECRET, `${body}x.${mac}`, NOW)).toBeNull();
    expect(await verifyUploadClaim(SECRET, 'garbage', NOW)).toBeNull();
  });
});

describe('PUT /api/upload/<token>', () => {
  it('stores exactly the signed object under rfq/ and never overwrites it', async () => {
    const { bucket, e } = env();
    const token = await signUploadClaim(SECRET, { k: 'RFQ-1/part/a.step', t: 'model/step', l: 5, e: NOW + 300 });
    const ok = await put(token, 'hello', { 'content-type': 'model/step', 'content-length': '5' }, e);
    expect([ok.status, await ok.json()]).toEqual([200, { key: 'RFQ-1/part/a.step' }]);
    expect(new TextDecoder().decode(bucket.objects.get('rfq/RFQ-1/part/a.step')?.body)).toBe('hello');
    expect(bucket.objects.get('rfq/RFQ-1/part/a.step')?.type).toBe('model/step');
    const again = await put(token, 'hello', { 'content-type': 'model/step', 'content-length': '5' }, e);
    expect(again.status).toBe(409);
  });

  it('refuses a wrong type, a wrong length, a bad token and other methods', async () => {
    const { bucket, e } = env();
    const token = await signUploadClaim(SECRET, { k: 'RFQ-1/a.stl', t: 'model/stl', l: 3, e: NOW + 300 });
    expect((await put(token, 'abc', { 'content-type': 'text/plain', 'content-length': '3' }, e)).status).toBe(400);
    expect((await put(token, 'abcd', { 'content-type': 'model/stl', 'content-length': '4' }, e)).status).toBe(400);
    expect((await put('nope.nope', 'abc', { 'content-type': 'model/stl', 'content-length': '3' }, e)).status).toBe(403);
    const get = await handleDirectUpload(new Request(`https://www.micronshub.eu/api/upload/${token}`), e, NOW);
    expect(get.status).toBe(405);
    expect(bucket.objects.size).toBe(0);
  });
});
