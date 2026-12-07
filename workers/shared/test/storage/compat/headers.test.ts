// Headers of every object answer (PHASE7_SPEC.md §4.10.2): nosniff always; the sandbox CSP on everything but PDFs;
// attachments for types other than images, PDF and XML.

import { describe, expect, it } from 'vitest';
import { attachmentDisposition, mediaTypeEssence, OBJECT_CSP, objectHeaders } from '../../../src/storage/compat/headers';
import { createMemoryR2 } from './memory-r2';

async function headOf(contentType: string | undefined, key = 'bucket/folder/file.bin', cacheControl?: string): Promise<Headers> {
  const r2 = createMemoryR2({ now: () => Date.UTC(2026, 11, 6, 10, 0, 0) });
  r2.seed(key, 'abc', { contentType, cacheControl });
  const obj = await r2.binding.head(key);
  if (!obj) throw new Error('seed failed');
  return objectHeaders(obj, key);
}

describe('objectHeaders', () => {
  it('serves a PDF inline without a CSP', async () => {
    const h = await headOf('application/pdf', 'rfq-files/a/drawing.pdf');
    expect(h.get('content-type')).toBe('application/pdf');
    expect(h.get('x-content-type-options')).toBe('nosniff');
    expect(h.get('content-security-policy')).toBeNull();
    expect(h.get('content-disposition')).toBeNull();
  });

  it('sandboxes every image, an SVG included, and serves it inline', async () => {
    for (const type of ['image/png', 'image/svg+xml', 'image/jpeg', 'IMAGE/WEBP']) {
      const h = await headOf(type, 'tenant-alpha/logo/mark');
      expect(h.get('content-security-policy')).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox");
      expect(h.get('x-content-type-options')).toBe('nosniff');
      expect(h.get('content-disposition')).toBeNull();
    }
  });

  it('serves XML inline with the CSP', async () => {
    for (const type of ['application/xml', 'text/xml; charset=utf-8']) {
      const h = await headOf(type, 'sitemaps/sitemap-complete.xml');
      expect(h.get('content-security-policy')).toBe(OBJECT_CSP);
      expect(h.get('content-disposition')).toBeNull();
    }
  });

  it('sends every other type as an attachment with the CSP', async () => {
    for (const type of ['text/html', 'application/octet-stream', 'text/plain;charset=UTF-8', 'application/zip', 'application/pdfx', undefined]) {
      const h = await headOf(type, 'rfq-files/a/page.html');
      expect(h.get('content-security-policy')).toBe(OBJECT_CSP);
      expect(h.get('x-content-type-options')).toBe('nosniff');
      expect(h.get('content-disposition')).toBe(`attachment; filename="page.html"; filename*=UTF-8''page.html`);
    }
  });

  it('defaults the type, and carries length, ETag, Last-Modified and the stored Cache-Control', async () => {
    const h = await headOf(undefined, 'documents/a.bin', 'max-age=60');
    expect(h.get('content-type')).toBe('application/octet-stream');
    expect(h.get('content-length')).toBe('3');
    expect(h.get('etag')).toMatch(/^"[^"]+"$/);
    expect(h.get('last-modified')).toBe('Sun, 06 Dec 2026 10:00:00 GMT');
    expect(h.get('cache-control')).toBe('max-age=60');
    expect((await headOf('image/png')).get('cache-control')).toBe('max-age=3600');
  });

  it('falls back when a stored type or Cache-Control is not a valid header value (attachment, CSP)', async () => {
    const h = await headOf('text/html\r\nx-injected: 1', 'documents/a.html', 'max-age=1é');
    expect(h.get('content-type')).toBe('application/octet-stream');
    expect(h.get('x-injected')).toBeNull();
    expect(h.get('cache-control')).toBe('max-age=3600');
    expect(h.get('content-security-policy')).toBe(OBJECT_CSP);
    expect(h.get('content-disposition')).toContain('attachment');
  });
});

describe('attachmentDisposition', () => {
  it('gives an ASCII fallback and the UTF-8 name', () => {
    expect(attachmentDisposition('Zeichnung ü "1".pdf')).toBe(`attachment; filename="Zeichnung _ _1_.pdf"; filename*=UTF-8''Zeichnung%20%C3%BC%20%221%22.pdf`);
    expect(attachmentDisposition("it's (1).step")).toBe(`attachment; filename="it's (1).step"; filename*=UTF-8''it%27s%20%281%29.step`);
    expect(attachmentDisposition('')).toBe(`attachment; filename="download"; filename*=UTF-8''download`);
  });

  it('mediaTypeEssence drops parameters and case', () => {
    expect(mediaTypeEssence(' Text/XML ; charset=utf-8')).toBe('text/xml');
    expect(mediaTypeEssence(null)).toBe('');
  });
});
