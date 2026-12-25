// PDF attachments for the model: only the first pages are sent (pages 1-5 by default), copied into a new document.
// Used by the intake extract step (IN); CAD files are never sent to the model.
//
// Rules
//   - PDFDocument.load with ignoreEncryption; an encrypted file is reported as 'encrypted' (its content streams
//     cannot be read), a file that does not load or has no page as 'unreadable'. Either way the card lists the file
//     as unreadable and nothing of it goes to the model.
//   - A page tree that leads to one of its nodes twice is 'unreadable': pdf-lib would follow every way through it, and a
//     file of 2 KB can have more ways than fit in the memory.
//   - The trimmed copy carries no metadata of the original (title, author, producer) and has fixed dates, so the
//     same input gives the same bytes (and the same LLM fixture hash).

import { PDFArray, PDFDict, PDFDocument, PDFName, type PDFObject } from 'pdf-lib';

export const TRIM_MAX_PAGES = 5;
const FIXED_DATE = new Date(Date.UTC(2000, 0, 1));

export type TrimResult =
  | { ok: true; bytes: Uint8Array; pages: number; total_pages: number; truncated: boolean }
  | { ok: false; reason: 'encrypted' | 'unreadable' };

/** Every node of the page tree has one parent. */
function isPageTree(doc: PDFDocument): boolean {
  const seen = new Set<PDFObject>();
  const open: Array<PDFObject | undefined> = [doc.catalog.get(PDFName.of('Pages'))];
  while (open.length > 0) {
    const node = doc.context.lookup(open.pop());
    const kids = node instanceof PDFDict ? node.lookup(PDFName.of('Kids')) : undefined;
    if (!node || !(kids instanceof PDFArray)) continue;
    if (seen.has(node)) return false;
    seen.add(node);
    for (const kid of kids.asArray()) open.push(kid);
  }
  return true;
}

export async function trimPdf(input: ArrayBuffer | Uint8Array, maxPages = TRIM_MAX_PAGES): Promise<TrimResult> {
  let source: PDFDocument;
  try {
    source = await PDFDocument.load(input, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  if (source.isEncrypted) return { ok: false, reason: 'encrypted' };
  try {
    if (!isPageTree(source)) return { ok: false, reason: 'unreadable' };
    const total = source.getPageCount();
    if (total === 0) return { ok: false, reason: 'unreadable' };
    const keep = Math.min(Math.max(1, Math.floor(maxPages)), total);
    const out = await PDFDocument.create({ updateMetadata: false });
    out.setCreationDate(FIXED_DATE);
    out.setModificationDate(FIXED_DATE);
    const pages = await out.copyPages(source, [...Array(keep).keys()]);
    for (const page of pages) out.addPage(page);
    const bytes = await out.save({ useObjectStreams: false });
    return { ok: true, bytes, pages: keep, total_pages: total, truncated: keep < total };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}

/** Standard base64 of bytes (for an LLM document block). */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}
