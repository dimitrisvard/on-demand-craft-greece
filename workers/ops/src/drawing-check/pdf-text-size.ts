// How much text a PDF holds, in bytes (roadmap WP 10.1): the reader is billed for the text of a page as well as for its
// picture, so a small file full of (invisible) text could cost far more than a drawing. Counted are the strings of the
// content streams, in the copy with the first pages only (../pdf/trim.ts).
//
// Rules
//   - Streams are unpacked piece by piece and at most SCAN_MAX bytes in all, so a packed bomb does not fill the memory.
//   - Pictures, fonts and font tables are not counted. A stream packed in another way than Flate is not counted either;
//     the monthly cap still holds then, because the real cost of every check is added up.

import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';

const SCAN_MAX = 30_000_000;

/** Counts the bytes of the strings (...) and <...> in one content stream. */
class StringCounter {
  bytes = 0;
  private depth = 0;
  private escaped = false;
  private hex = false;
  private last = 0;

  add(chunk: Uint8Array): void {
    for (const b of chunk) {
      if (this.depth > 0) {
        if (this.escaped) this.escaped = false;
        else if (b === 0x5c) this.escaped = true;
        else if (b === 0x28) this.depth++;
        else if (b === 0x29) this.depth--;
        if (this.depth > 0) this.bytes++;
      } else if (this.hex) {
        if (b === 0x3e || (b === 0x3c && this.last === 0x3c)) this.hex = false;
        else this.bytes += 0.5;
      } else if (b === 0x28) this.depth = 1;
      else if (b === 0x3c) this.hex = true;
      this.last = b;
    }
  }
}

export async function pdfTextBytes(pdf: Uint8Array, stopAt: number): Promise<number> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false, throwOnInvalidObject: false });
  const counter = new StringCounter();
  let left = SCAN_MAX;
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    const get = (name: string): string => String(object.dict.lookup(PDFName.of(name)) ?? '');
    const subtype = get('Subtype');
    if ((subtype !== '' && subtype !== '/Form') || get('Length1') !== '' || get('N') !== '' || get('CMapName') !== '') continue;
    const filter = get('Filter').replace(/[[\]\s]/g, '');
    if (filter !== '' && filter !== '/FlateDecode') continue;
    let body = new Response(object.contents.slice()).body as ReadableStream<Uint8Array>;
    if (filter !== '') body = body.pipeThrough(new DecompressionStream('deflate') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
    const reader = body.getReader();
    const before = counter.bytes;
    let head = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (head === '') head = new TextDecoder('latin1').decode(value.subarray(0, 400));
        // The table from glyphs to letters of a font.
        if (/begincmap|CIDInit/.test(head)) break;
        counter.add(value);
        left -= value.byteLength;
        if (counter.bytes > stopAt || left <= 0) break;
      }
    } catch {
      // A damaged stream: what could be read has been counted.
    }
    if (/begincmap|CIDInit/.test(head)) counter.bytes = before;
    void reader.cancel().catch(() => undefined);
    if (counter.bytes > stopAt) return counter.bytes;
    if (left <= 0) return Infinity;
  }
  return counter.bytes;
}
