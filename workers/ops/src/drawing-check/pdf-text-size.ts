// How much text a PDF shows, in bytes (roadmap WP 10.1): the reader is billed for the text of a page as well as for its
// picture, so a small file full of (invisible) text could cost far more than a drawing. Counted is what the pages draw, in
// the copy with the first pages only (../pdf/trim.ts).
//
// Rules
//   - Counted are the strings in the contents of the pages, of a form (XObject) once for every time it is drawn, also inside
//     another form, of the appearance of annotations, and replacement texts (ActualText).
//   - A font may turn one sign into several letters (ToUnicode); the longest such text raises the whole count.
//   - Text in a repeated pattern or in the glyphs of a drawn font is refused (Infinity): how often it shows is not known.
//   - Refused as well: more than SCAN_MAX unpacked in all, a form that draws itself, a packing that cannot be read.
//   - Inline pictures are skipped up to their EI, so their bytes are not taken for text.
//   - The count is an estimate against abuse, not an invoice: programs may read a broken file differently. What a check
//     really cost is always added to the month.

import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFStream, PDFString, type PDFContext, type PDFObject } from 'pdf-lib';
import { safeToOpen, unpack } from '../pdf/guard';

const SCAN_MAX = 30_000_000;
/** Of one stream that is not plain Flate or is damaged: it is unpacked in one piece. */
const WHOLE_MAX = 16_000_000;

class Refused extends Error {}
const name = (s: string): PDFName => PDFName.of(s);

const enum Mode { Plain, Word, Name, Comment, Text, Less, Hex, Picture }
const isSpace = (b: number): boolean => b === 0x20 || b === 0x0a || b === 0x0d || b === 0x09 || b === 0x0c || b === 0;
const isDelimiter = (b: number): boolean => b === 0x28 || b === 0x29 || b === 0x3c || b === 0x3e || b === 0x5b || b === 0x5d || b === 0x7b || b === 0x7d || b === 0x2f || b === 0x25;
const isHexDigit = (b: number): boolean => (b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x46) || (b >= 0x61 && b <= 0x66);

/** Reads the operators of a content stream piece by piece. */
class ContentReader {
  /** Bytes in strings. */
  text = 0;
  /** Names drawn with Do, and names of marked content (BDC, DP), with how often. */
  readonly draws = new Map<string, number>();
  readonly marks = new Map<string, number>();
  private mode = Mode.Plain;
  /** The first letters of the current word: no operator is longer than three. */
  private word = '';
  private lastName = '';
  private depth = 0;
  private escaped = false;
  private picture = false;
  /** The last three bytes of an inline picture. */
  private tail = 0;

  add(chunk: Uint8Array): void {
    for (const b of chunk) this.byte(b);
  }

  private byte(b: number): void {
    switch (this.mode) {
      case Mode.Text:
        if (this.escaped) this.escaped = false;
        else if (b === 0x5c) this.escaped = true;
        else if (b === 0x28) this.depth++;
        else if (b === 0x29) this.depth--;
        if (this.depth > 0) this.text++;
        else this.mode = Mode.Plain;
        return;
      case Mode.Hex:
        if (b === 0x3e) this.mode = Mode.Plain;
        else if (isHexDigit(b)) this.text += 0.5;
        return;
      case Mode.Picture:
        // White space, EI, white space.
        if (isSpace(b) && (this.tail & 0xffff) === 0x4549 && isSpace(this.tail >> 16)) this.mode = Mode.Plain;
        this.tail = ((this.tail << 8) | b) & 0xffffff;
        return;
      case Mode.Comment:
        if (b === 0x0a || b === 0x0d) this.mode = Mode.Plain;
        return;
      case Mode.Less:
        this.mode = Mode.Plain;
        if (b === 0x3c) return; // << opens a dictionary
        this.mode = Mode.Hex;
        return this.byte(b);
      case Mode.Name:
        if (!isSpace(b) && !isDelimiter(b)) {
          if (this.lastName.length < 200) this.lastName += String.fromCharCode(b);
          return;
        }
        this.mode = Mode.Plain;
        break;
      case Mode.Word:
        if (!isSpace(b) && !isDelimiter(b)) {
          if (this.word.length < 4) this.word += String.fromCharCode(b);
          return;
        }
        this.mode = Mode.Plain;
        if (this.operator()) return;
        break;
      default:
    }
    if (isSpace(b)) return;
    if (b === 0x28) { this.mode = Mode.Text; this.depth = 1; } else if (b === 0x3c) this.mode = Mode.Less;
    else if (b === 0x2f) { this.mode = Mode.Name; this.lastName = ''; } else if (b === 0x25) this.mode = Mode.Comment;
    else if (!isDelimiter(b)) { this.mode = Mode.Word; this.word = String.fromCharCode(b); }
  }

  /** true: the bytes of an inline picture follow. */
  private operator(): boolean {
    const count = (m: Map<string, number>): void => void m.set(this.lastName, (m.get(this.lastName) ?? 0) + 1);
    if (this.word === 'Do') count(this.draws);
    else if (this.word === 'BDC' || this.word === 'DP') count(this.marks);
    else if (this.word === 'BI') this.picture = true;
    else if (this.word === 'ID' && this.picture) {
      this.picture = false;
      this.mode = Mode.Picture;
      this.tail = 0x202020;
      return true;
    }
    return false;
  }
}

const latin1 = (b: Uint8Array): string => new TextDecoder('latin1').decode(b);

/** Letters per byte of the text a font shows, from its table of glyphs to letters; at least 1. */
function lettersPerByte(cmap: string): number {
  let longest = 0;
  let shortest = Infinity;
  for (const m of cmap.matchAll(/<([0-9A-Fa-f\s]+)>/g)) {
    const bytes = Math.ceil(m[1].replace(/\s+/g, '').length / 2);
    if (bytes === 0) continue;
    longest = Math.max(longest, bytes);
    shortest = Math.min(shortest, bytes);
  }
  return longest === 0 ? 1 : Math.max(1, longest / 2 / shortest);
}

class TextCounter {
  private left = SCAN_MAX;
  private readonly forms = new Map<PDFRawStream, Map<PDFDict | null, number | 'open'>>();
  private readonly checked = new Set<PDFDict>();

  constructor(private readonly context: PDFContext) {}

  private dict(o: PDFObject | undefined): PDFDict | null {
    const d = o === undefined ? undefined : this.context.lookup(o);
    return d instanceof PDFDict ? d : d instanceof PDFStream ? d.dict : null;
  }
  private entry(resources: PDFDict | null, kind: string, key: string): PDFObject | undefined {
    return this.context.lookup(this.dict(resources?.get(name(kind)))?.get(name(key)));
  }
  private streams(o: PDFObject | undefined): PDFRawStream[] {
    const v = this.context.lookup(o);
    return (v instanceof PDFArray ? v.asArray().map((x) => this.context.lookup(x)) : [v]).filter((x): x is PDFRawStream => x instanceof PDFRawStream);
  }

  private spend(bytes: number): void {
    this.left -= bytes;
    if (this.left <= 0) throw new Refused();
  }
  private whole(s: PDFRawStream): Uint8Array {
    const bytes = unpack(s, Math.min(this.left, WHOLE_MAX));
    if (!bytes) throw new Refused();
    this.spend(bytes.byteLength);
    return bytes;
  }

  /** The streams as one, as a viewer reads the contents of a page. */
  private async read(streams: readonly PDFRawStream[], pieces = true): Promise<ContentReader> {
    const out = new ContentReader();
    for (const s of streams) {
      const flate = String(s.dict.lookup(name('Filter')) ?? '').replace(/[[\]\s]/g, '') === '/FlateDecode' && s.dict.get(name('DecodeParms')) === undefined;
      if (!flate || !pieces) out.add(this.whole(s));
      else {
        const reader = (new Response(s.contents.slice()).body as ReadableStream<Uint8Array>)
          .pipeThrough(new DecompressionStream('deflate') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            this.spend(value.byteLength);
            out.add(value);
          }
        } catch (error) {
          void reader.cancel().catch(() => undefined);
          if (error instanceof Refused) throw error;
          // Damaged for this decoder, but a more tolerant one may read on.
          return this.read(streams, false);
        }
      }
      out.add(new Uint8Array([0x0a]));
    }
    return out;
  }

  async count(streams: readonly PDFRawStream[], resources: PDFDict | null): Promise<number> {
    const content = await this.read(streams);
    let n = content.text;
    if (resources) await this.refuseHiddenText(resources);
    for (const [key, times] of content.draws) {
      const x = this.entry(resources, 'XObject', key);
      if (x instanceof PDFRawStream && x.dict.lookup(name('Subtype')) !== name('Image')) n += times * (await this.form(x, resources));
    }
    for (const [key, times] of content.marks) {
      const marked = this.entry(resources, 'Properties', key);
      if (!(marked instanceof PDFDict)) continue;
      const text = marked.lookup(name('ActualText'));
      if (text instanceof PDFString || text instanceof PDFHexString) n += times * text.asBytes().length;
    }
    return n;
  }

  /** The text of a form drawn once. Without resources of its own it uses those of the place where it is drawn. */
  private async form(x: PDFRawStream, outer: PDFDict | null): Promise<number> {
    const resources = this.dict(x.dict.get(name('Resources'))) ?? outer;
    const known = this.forms.get(x) ?? new Map<PDFDict | null, number | 'open'>();
    this.forms.set(x, known);
    const seen = known.get(resources);
    if (seen === 'open') throw new Refused();
    if (seen !== undefined) return seen;
    known.set(resources, 'open');
    const n = await this.count([x], resources);
    known.set(resources, n);
    return n;
  }

  private async refuseHiddenText(resources: PDFDict): Promise<void> {
    if (this.checked.has(resources)) return;
    this.checked.add(resources);
    const drawn: Array<[PDFObject | undefined, PDFDict]> = (this.dict(resources.get(name('Pattern')))?.values() ?? []).map((p) => [p, resources]);
    for (const f of this.dict(resources.get(name('Font')))?.values() ?? []) {
      const font = this.dict(f);
      for (const glyph of this.dict(font?.get(name('CharProcs')))?.values() ?? []) drawn.push([glyph, this.dict(font?.get(name('Resources'))) ?? resources]);
    }
    for (const [o, own] of drawn) for (const s of this.streams(o)) if ((await this.form(s, own)) > 0) throw new Refused();
  }

  async appearances(annotations: PDFObject | undefined): Promise<number> {
    let n = 0;
    const list = this.context.lookup(annotations);
    for (const a of list instanceof PDFArray ? list.asArray() : []) {
      const normal = this.context.lookup(this.dict(this.dict(a)?.get(name('AP')))?.get(name('N')));
      // One stream, or one per state of the annotation.
      for (const o of normal instanceof PDFRawStream ? [normal] : normal instanceof PDFDict ? normal.values() : []) for (const s of this.streams(o)) n += await this.form(s, null);
    }
    return n;
  }

  /** The largest lettersPerByte() of the fonts in the file. */
  fontFactor(): number {
    let factor = 1;
    const seen = new Set<PDFRawStream>();
    const visit = (o: PDFObject): void => {
      if (o instanceof PDFArray) o.asArray().forEach(visit);
      const d = o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : null;
      for (const [key, value] of d?.entries() ?? []) {
        if (key !== name('ToUnicode')) visit(value);
        else for (const s of this.streams(value)) {
          if (seen.has(s)) continue;
          seen.add(s);
          factor = Math.max(factor, lettersPerByte(latin1(this.whole(s))));
        }
      }
    };
    for (const [, o] of this.context.enumerateIndirectObjects()) visit(o);
    return factor;
  }

  contents(o: PDFObject | undefined, resources: PDFObject | undefined): Promise<number> {
    return this.count(this.streams(o), this.dict(resources));
  }
}

/** Counts until more than `stopAt` is found. Infinity: refused (rules in the header). */
export async function pdfTextBytes(pdf: Uint8Array, stopAt: number): Promise<number> {
  if (!(await safeToOpen(pdf))) return Infinity;
  const doc = await PDFDocument.load(pdf, { updateMetadata: false, throwOnInvalidObject: false });
  const counter = new TextCounter(doc.context);
  try {
    const factor = counter.fontFactor();
    let n = 0;
    for (const { node } of doc.getPages()) {
      n += factor * ((await counter.contents(node.get(name('Contents')), node.Resources())) + (await counter.appearances(node.get(name('Annots')))));
      if (n > stopAt) break;
    }
    return n;
  } catch (error) {
    if (error instanceof Refused) return Infinity;
    throw error;
  }
}
