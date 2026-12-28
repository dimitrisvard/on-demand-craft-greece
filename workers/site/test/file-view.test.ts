// Stored RFQ files on the site's own address (src/api/file-view.ts; QA of 28 Dec 2026, P0-1 and P1-3).
import { describe, expect, it } from 'vitest';
import { disposition, FILE_PATH, fileLinks, handleFileView } from '../src/api/file-view';
import { pathForLog, signClaim } from '../src/api/signed-claim';

const SECRET = ['file', 'view', 'test', 'value'].join('-');
const NOW = 1_800_000_000;
const ORIGIN = 'https://www.micronshub.eu';

class MemBucket {
  constructor(private readonly files: Record<string, string>, private readonly broken = false) {}
  async head(key: string) {
    if (this.broken) throw new Error('store down');
    return key in this.files ? { size: this.files[key].length } : null;
  }
  async get(key: string, o?: { range?: { offset?: number; length?: number; suffix?: number } }) {
    if (this.broken) throw new Error('store down');
    if (!(key in this.files)) return null;
    const all = this.files[key];
    const r = o?.range;
    const part = !r ? all : r.suffix !== undefined ? all.slice(-r.suffix) : all.slice(r.offset ?? 0, r.length === undefined ? undefined : (r.offset ?? 0) + r.length);
    return { size: all.length, body: new Blob([part]).stream() };
  }
}

const env = (files: Record<string, string>, broken = false) => ({ PRIVATE_FILES: new MemBucket(files, broken) as unknown as R2Bucket, R2_SECRET_ACCESS_KEY: SECRET });
const files = { 'rfq/RFQ-1/p/part.step': 'ISO-10303-21;', 'rfq/RFQ-1/p/drawing.pdf': '%PDF-1.7 x', 'rfq/RFQ-1/p/page.html': '<script>1</script>' };
const get = (url: string, init: RequestInit = {}, now = NOW, e = env(files)) => handleFileView(new Request(url, init), e, now);

describe('links', () => {
  it('are on the site itself, read the file, and stop working when they expire or are changed', async () => {
    const { viewUrl, downloadUrl } = await fileLinks(SECRET, ORIGIN, 'RFQ-1/p/part.step', NOW + 60, 'Halter ä.step');
    for (const u of [viewUrl, downloadUrl]) expect(u.startsWith(`${ORIGIN}${FILE_PATH}`)).toBe(true);
    const res = await get(viewUrl);
    expect([res?.status, await res?.text()]).toEqual([200, 'ISO-10303-21;']);
    expect(await get(viewUrl, {}, NOW + 61)).toBeNull();
    expect(await get(`${viewUrl}x`)).toBeNull();
    expect(await get(viewUrl, { method: 'POST' })).toBeNull();
    // A token of another use of the same secret opens nothing here.
    expect(await get(`${ORIGIN}${FILE_PATH}${await signClaim('upload', SECRET, { k: 'RFQ-1/p/part.step', e: NOW + 60 })}`)).toBeNull();
  });

  it('the download keeps the customer\'s file name', async () => {
    const { downloadUrl } = await fileLinks(SECRET, ORIGIN, 'RFQ-1/p/drawing.pdf', NOW + 60, 'Halter ä.pdf');
    const h = (await get(downloadUrl))?.headers;
    expect(h?.get('content-disposition')).toBe(`attachment; filename="Halter _.pdf"; filename*=UTF-8''Halter%20%C3%A4.pdf`);
    expect(h?.get('content-type')).toBe('application/octet-stream');
    expect(disposition('attachment', 'a"\r\nX: y/../b.step')).toBe('attachment; filename="aX y..b.step"');
  });

  it('only a PDF opens in the page; HTML from a stranger never does', async () => {
    const view = async (key: string) => (await get((await fileLinks(SECRET, ORIGIN, key, NOW + 60)).viewUrl))?.headers;
    const pdf = await view('RFQ-1/p/drawing.pdf');
    expect([pdf?.get('content-type'), pdf?.get('content-disposition')]).toEqual(['application/pdf', 'inline; filename="drawing.pdf"']);
    const html = await view('RFQ-1/p/page.html');
    expect([html?.get('content-type'), html?.get('content-disposition')]).toEqual(['application/octet-stream', 'attachment; filename="page.html"']);
    for (const h of [pdf, html]) expect([h?.get('x-content-type-options'), h?.get('cache-control'), h?.get('access-control-allow-origin')]).toEqual(['nosniff', 'private, no-store', null]);
    expect(html?.get('content-security-policy')).toContain('sandbox');
  });

  it('answers HEAD and one byte range; a missing file is 404, a failing store 503', async () => {
    const { viewUrl } = await fileLinks(SECRET, ORIGIN, 'RFQ-1/p/part.step', NOW + 60);
    const head = await get(viewUrl, { method: 'HEAD' });
    expect([head?.status, head?.headers.get('content-length'), await head?.text()]).toEqual([200, '13', '']);
    const range = async (r: string) => {
      const res = await get(viewUrl, { headers: { range: r } });
      return [res?.status, res?.headers.get('content-range'), await res?.text()];
    };
    expect(await range('bytes=0-2')).toEqual([206, 'bytes 0-2/13', 'ISO']);
    expect(await range('bytes=4-')).toEqual([206, 'bytes 4-12/13', '10303-21;']);
    expect(await range('bytes=-3')).toEqual([206, 'bytes 10-12/13', '21;']);
    expect(await range('bytes=99-')).toEqual([416, 'bytes */13', '']);
    const gone = (await fileLinks(SECRET, ORIGIN, 'RFQ-1/none.step', NOW + 60)).viewUrl;
    expect((await get(gone))?.status).toBe(404);
    expect((await get(viewUrl, {}, NOW, env(files, true)))?.status).toBe(503);
  });

  it('a token never reaches a log line', () => {
    expect(pathForLog('/api/file/abc.def')).toBe('/api/file/<token>');
  });
});
