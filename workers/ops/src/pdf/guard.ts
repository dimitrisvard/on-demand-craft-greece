// What a PDF of an unknown visitor may cost in memory and time before pdf-lib opens it (roadmap WP 10.1). pdf-lib unpacks
// every object stream completely while loading, so a file of 2 KB can ask for gigabytes; microns-ops has 128 MB for all
// its requests.
//
//   safeToOpen(bytes)    false: do not pass these bytes to PDFDocument.load (or trimPdf)
//   unpack(stream, max)  one stream unpacked, or null when it is larger than `max` or packed in an unknown way
//
// Rules
//   - The scan runs pdf-lib's own parser with the object streams taken out before they are unpacked, so it finds exactly
//     the streams the loader would unpack. Those are then unpacked by pdf-lib's own decoder with a limit on its buffer.
//   - Object and cross-reference streams may be plain or packed once with Flate, and what decides about them must be written in
//     the stream itself, not behind a reference. Nothing else is seen in practice.
//   - A stream the decoder cannot read is no danger: the loader stops at the same byte and handles it (a file with a
//     password is such a case and gets its own message from trimPdf).
//   - The trimmed copy is a new file: scan it again before it is loaded.

import { decodePDFRawStream, PDFArray, PDFDict, PDFName, PDFNumber, PDFParser, PDFRawStream, PDFRef, type PDFObject } from 'pdf-lib';

/** Object and cross-reference streams of one file, unpacked, in all. */
const UNPACK_MAX = 16_000_000;
/** Objects of one file (numbers, names, arrays, ...), in all. A drawing of five pages has some ten thousand. */
const OBJECTS_MAX = 300_000;
/** Bytes read to find the end of streams without a direct length, as a multiple of the file. */
const RESCAN_FACTOR = 4;
const FILTERS_MAX = 4;

const name = (s: string): PDFName => PDFName.of(s);
class TooLarge extends Error {}

/** pdf-lib's decoder for one filter, stopped as soon as its buffer would pass `max`. Throws what the decoder throws. */
function decodeWithin(stream: PDFRawStream, max: number): Uint8Array {
  const decoder = decodePDFRawStream(stream) as unknown as { decode(): Uint8Array; ensureBuffer?: (size: number) => Uint8Array };
  const grow = decoder.ensureBuffer;
  if (grow) {
    decoder.ensureBuffer = function (size) {
      if (size > max) throw new TooLarge();
      return grow.call(this, size);
    };
  }
  const out = decoder.decode();
  if (out.byteLength > max) throw new TooLarge();
  return out;
}

export function unpack(stream: PDFRawStream, max: number): Uint8Array | null {
  const { dict } = stream;
  const filter = dict.lookup(name('Filter'));
  const params = dict.lookup(name('DecodeParms'));
  const filters = filter instanceof PDFArray ? filter.asArray().map((f) => dict.context.lookup(f)) : filter instanceof PDFName ? [filter] : [];
  if (filters.length > FILTERS_MAX) return null;
  let bytes = stream.contents;
  try {
    for (const [i, f] of filters.entries()) {
      const p = params instanceof PDFArray ? params.lookup(i) : params;
      const predictor = p instanceof PDFDict ? p.lookup(name('Predictor')) : undefined;
      if (predictor instanceof PDFNumber && predictor.asNumber() > 1) return null;
      const one = dict.context.obj({}) as PDFDict;
      if (f) one.set(name('Filter'), f);
      if (p instanceof PDFDict) one.set(name('DecodeParms'), p);
      bytes = decodeWithin(PDFRawStream.of(one, bytes), max);
    }
  } catch {
    return null;
  }
  return bytes.byteLength > max ? null : bytes;
}

/** pdf-lib's parser without the unpacking: object and cross-reference streams are collected instead. */
class ScanParser extends PDFParser {
  readonly packed: PDFRawStream[] = [];
  refused = false;
  objects = 0;
  private rescanned = 0;

  constructor(private readonly file: Uint8Array) {
    super(file);
  }

  private refuse(): never {
    this.refused = true;
    // Ends the whole parse: otherwise the parser goes on behind the object that failed.
    (this as unknown as { throwOnInvalidObject: boolean }).throwOnInvalidObject = true;
    throw new TooLarge();
  }

  override parseObject(): PDFObject {
    if (this.refused || ++this.objects > OBJECTS_MAX) this.refuse();
    const object = super.parseObject();
    if (!(object instanceof PDFRawStream)) return object;
    const type = object.dict.get(name('Type'));
    if (type instanceof PDFRef) this.refuse();
    if (type !== name('ObjStm') && type !== name('XRef')) return object;
    this.packed.push(object);
    return this.context.obj(null);
  }

  protected override findEndOfStreamFallback(start: Parameters<PDFParser['findEndOfStreamFallback']>[0]): number {
    const from = this.bytes.offset();
    try {
      return super.findEndOfStreamFallback(start);
    } finally {
      this.rescanned += this.bytes.offset() - from;
      if (this.rescanned > RESCAN_FACTOR * this.file.byteLength) this.refuse();
    }
  }
}

/** Upper bound of the objects written in `bytes`: the starts of words, and every opening sign. */
function objectsIn(bytes: Uint8Array): number {
  let n = 0;
  let inWord = false;
  for (const b of bytes) {
    if (b <= 0x20 || b === 0x3e || b === 0x5d || b === 0x29) inWord = false;
    else if (b === 0x3c || b === 0x5b || b === 0x28 || b === 0x2f) {
      n++;
      inWord = b === 0x2f;
    } else if (!inWord) {
      n++;
      inWord = true;
    }
  }
  return n;
}

/** The numbers of a direct array, or null. */
function numbers(o: PDFObject | undefined): number[] | null {
  if (!(o instanceof PDFArray)) return null;
  const all = o.asArray();
  return all.every((x): x is PDFNumber => x instanceof PDFNumber) ? all.map((x) => (x as PDFNumber).asNumber()) : null;
}

/** The loader makes one entry per number the table claims, also for one that is not there. */
function tableEntries(dict: PDFDict): number {
  const widths = numbers(dict.get(name('W')));
  if (!widths || widths.some((w) => w > 8)) return Infinity;
  const index = dict.get(name('Index'));
  if (index === undefined) {
    const size = dict.get(name('Size'));
    return size instanceof PDFNumber ? size.asNumber() : Infinity;
  }
  return numbers(index)?.reduce((sum, v, i) => (i % 2 === 1 ? sum + Math.max(0, v) : sum), 0) ?? Infinity;
}

const flateOrPlain = (filter: PDFObject | undefined): boolean =>
  filter === undefined || filter === name('FlateDecode') || (filter instanceof PDFArray && filter.size() === 1 && filter.get(0) === name('FlateDecode'));

export async function safeToOpen(bytes: Uint8Array): Promise<boolean> {
  const parser = new ScanParser(bytes);
  try {
    await parser.parseDocument();
  } catch {
    // No PDF at all, or refused: the loader meets the first case with the same error.
  }
  if (parser.refused) return false;
  let left = UNPACK_MAX;
  let objects = parser.objects;
  let entries = 0;
  for (const s of parser.packed) {
    if (!flateOrPlain(s.dict.get(name('Filter')))) return false;
    if (s.dict.get(name('Type')) === name('XRef') && (entries += tableEntries(s.dict)) > OBJECTS_MAX) return false;
    let content: Uint8Array;
    try {
      content = decodeWithin(s, left);
    } catch (error) {
      if (error instanceof TooLarge) return false;
      continue;
    }
    left -= content.byteLength;
    if (s.dict.get(name('Type')) === name('ObjStm') && (objects += objectsIn(content)) > OBJECTS_MAX) return false;
  }
  return true;
}
