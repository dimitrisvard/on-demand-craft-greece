// Content check of an uploaded file, and photos without their hidden data (roadmap WP 2.6). Reused by every upload that
// takes sketches or photos (WP 10.1, 10.6, 10.7).
//
//   kindOfContent(bytes)   what the file is, from its bytes: 'jpeg' 'png' 'webp' 'heic' 'pdf' 'step' 'dxf', or null
//   cleanPicture(bytes)    a JPEG, PNG, WebP or HEIC without metadata, and the content type to store and serve
//
// Rules
//   - The name and the type a browser sends decide nothing. SVG, HTML, GIF, AVIF and everything else answer null.
//   - Allow-list, not block-list: only the parts of a file that are needed to draw the picture are kept. Position, device,
//     time, maker notes, comments, XMP, embedded previews, further pictures and data behind the end of the picture go.
//     Kept: colour profile, pixel density, and the one number that says how the photo is turned.
//   - The pixels are not touched and nothing is decoded: no loss, little work. What can be read in the picture stays.
//   - HEIC addresses its data by file offset. Nothing is moved there: hidden data is overwritten in place.
//   - A file whose structure cannot be followed is refused. It is never stored "as it is".
//   - Runs in memory: the caller limits the size (MAX_PICTURE_BYTES) and hands its buffer over (WebP and HEIC change it).
//   - A small file cannot cost much: neighbouring parts are kept as one piece, and parts, pieces and HEIC entries are
//     counted (MAX_PARTS, MAX_PIECES, MAX_HEIC_ENTRIES). More than any camera or program writes is refused.

export type PictureKind = 'jpeg' | 'png' | 'webp' | 'heic';
export type ContentKind = PictureKind | 'pdf' | 'step' | 'dxf';

/** Largest picture: the 50 MB the quote form states for every file. A Worker has 128 MB. */
export const MAX_PICTURE_BYTES = 50 * 1024 * 1024;
/** Largest number of pixels (the largest phone photos have 200 million); more would only harm who opens it. */
export const MAX_PICTURE_PIXELS = 250_000_000;

/** Segments or chunks one file may have (a 50 MB PNG in chunks of 1 KB has 50,000). */
export const MAX_PARTS = 100_000;
/** Pieces the cleaned file may consist of; an untouched run of parts is one piece. */
export const MAX_PIECES = 4096;
/** HEIC: boxes on one level, and places of item data (a 200 megapixel photo has about 800 tiles). */
export const MAX_HEIC_ENTRIES = 4096;

export const PICTURE_TYPES: Readonly<Record<PictureKind, string>> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic' };
/** Names that go through the picture check. */
export const PICTURE_EXTENSIONS: readonly string[] = ['jpg', 'jpeg', 'png', 'webp', 'heic'];

export type CleanPicture =
  | { ok: true; kind: PictureKind; type: string; /** 0 when the file does not say. */ width: number; height: number; /** Stored on its side; viewers turn it by the orientation that stays in the file. */ turned: boolean; size: number; chunks: Uint8Array[] }
  | { ok: false; error: 'not_a_picture' | 'unreadable' | 'too_large' };

const ascii = (b: Uint8Array, at: number, n: number): string => String.fromCharCode(...b.subarray(at, at + n));
const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);

const HEIC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis']);

/** heic only: a file of the same family without a HEVC still picture (AVIF, video) is not one. */
function isHeic(b: Uint8Array): boolean {
  if (b.length < 16 || ascii(b, 4, 4) !== 'ftyp') return false;
  const end = Math.min(view(b).getUint32(0), 256, b.length);
  for (let at = 8; at + 4 <= end; at += at === 8 ? 8 : 4) if (HEIC_BRANDS.has(ascii(b, at, 4))) return true;
  return false;
}

/** DXF as text: comments (group 999), then the first section. Line by line: a pattern over all of it can be made to run for ever. */
function isTextDxf(head: string): boolean {
  const lines = head.split(/\r?\n/).map((l) => l.trim());
  let i = 0;
  const skipBlank = () => {
    while (lines[i] === '') i++;
  };
  for (skipBlank(); lines[i] === '999'; skipBlank()) i += 2;
  if (lines[i++] !== '0') return false;
  skipBlank();
  return lines[i] === 'SECTION' && i + 1 < lines.length;
}

/** What a file is, from its first bytes (rules in the header). */
export function kindOfContent(b: Uint8Array): ContentKind | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  if (isHeic(b)) return 'heic';
  if (ascii(b, 0, 5) === '%PDF-') return 'pdf';
  const head = ascii(b, 0, 4096).replace(/^\xEF\xBB\xBF/, '');
  if (/^\s*ISO-10303-21\s*;/.test(head)) return 'step';
  if (head.startsWith('AutoCAD Binary DXF') || isTextDxf(head)) return 'dxf';
  return null;
}

class Unreadable extends Error {}

/** The parts of `b` that stay, and new bytes between them, in order (limits in the header). */
class Pieces {
  readonly chunks: Uint8Array[] = [];
  private from = 0;
  private to = -1;
  private parts = 0;

  constructor(private readonly b: Uint8Array) {}

  /** Call once for every part of the file, kept or not. */
  count(): void {
    if (++this.parts > MAX_PARTS) throw new Unreadable();
  }

  keep(from: number, to: number): void {
    if (from === this.to) this.chunks[this.chunks.length - 1] = this.b.subarray(this.from, to);
    else {
      this.add(this.b.subarray(from, to));
      this.from = from;
    }
    this.to = to;
  }

  add(bytes: Uint8Array): void {
    if (this.chunks.length >= MAX_PIECES) throw new Unreadable();
    this.chunks.push(bytes);
    this.to = -1;
  }
}

/** Orientation 2 to 8 of a TIFF block (Exif), or 1 for none and anything odd. */
function orientationOf(tiff: Uint8Array): number {
  const order = ascii(tiff, 0, 2);
  if (tiff.length < 14 || (order !== 'II' && order !== 'MM')) return 1;
  const v = view(tiff);
  const le = order === 'II';
  const at = v.getUint32(4, le);
  if (at + 2 > tiff.length) return 1;
  const n = v.getUint16(at, le);
  for (let i = 0; i < n && at + 2 + (i + 1) * 12 <= tiff.length; i++) {
    const e = at + 2 + i * 12;
    if (v.getUint16(e, le) === 0x0112) {
      const value = v.getUint16(e + 8, le);
      return value >= 2 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

/** A TIFF block that says the orientation and nothing else (26 bytes; 14 bytes when it says nothing). */
function tiffWith(orientation: number): Uint8Array {
  return orientation === 1
    ? new Uint8Array([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0])
    : new Uint8Array([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
}

interface Picture {
  width: number;
  height: number;
  turned: boolean;
  chunks: Uint8Array[];
}

/** Markers that stay besides APP0 (JFIF), APP2 (ICC) and APP14 (Adobe): frames, tables, scans. */
const isFrame = (m: number): boolean => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
const JPEG_KEEP = (m: number): boolean => isFrame(m) || m === 0xc4 || m === 0xcc || (m >= 0xda && m <= 0xdf);

function cleanJpeg(b: Uint8Array): Picture {
  const v = view(b);
  const kept = new Pieces(b);
  let orientation = 1;
  let width = 0;
  let height = 0;
  let scans = 0;
  let at = 2;
  for (;;) {
    // To the next marker; 0xff may be repeated as filling.
    if (at >= b.length) break;
    kept.count();
    if (b[at] !== 0xff) throw new Unreadable();
    while (b[at] === 0xff) at++;
    const marker = b[at++];
    if (marker === undefined || marker === 0xd9) break;
    if (at + 2 > b.length) {
      if (scans > 0) break;
      throw new Unreadable();
    }
    const end = at + v.getUint16(at);
    if (end < at + 2 || end > b.length) {
      if (scans > 0) break;
      throw new Unreadable();
    }
    const body = b.subarray(at + 2, end);
    if (isFrame(marker) && body.length >= 6 && width === 0) {
      height = view(body).getUint16(1);
      width = view(body).getUint16(3);
    }
    if (marker === 0xe1 && ascii(body, 0, 6) === 'Exif\0\0') {
      if (orientation === 1) orientation = orientationOf(body.subarray(6));
    } else if (marker === 0xe0 && ascii(body, 0, 5) === 'JFIF\0' && body.length >= 12) {
      // Without the preview that may follow.
      kept.add(new Uint8Array([0xff, 0xe0, 0, 16, ...body.subarray(0, 12), 0, 0]));
    } else if (JPEG_KEEP(marker) || (marker === 0xe2 && ascii(body, 0, 12) === 'ICC_PROFILE\0') || (marker === 0xee && ascii(body, 0, 5) === 'Adobe')) {
      kept.keep(at - 2, end);
    }
    at = end;
    if (marker !== 0xda) continue;
    // Picture data up to the next marker that is neither an escaped 0xff nor a restart marker.
    scans++;
    for (;;) {
      const next = b.indexOf(0xff, at);
      if (next === -1 || next + 1 >= b.length) {
        at = b.length;
        break;
      }
      const m = b[next + 1];
      at = m === 0 || (m >= 0xd0 && m <= 0xd7) ? next + 2 : m === 0xff ? next + 1 : next;
      if (at === next) break;
    }
    kept.keep(end, at);
  }
  if (scans === 0 || width === 0) throw new Unreadable();
  const exif = orientation === 1 ? [] : [new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0]), tiffWith(orientation)];
  return { width, height, turned: orientation !== 1, chunks: [new Uint8Array([0xff, 0xd8]), ...exif, ...kept.chunks, new Uint8Array([0xff, 0xd9])] };
}

const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'sBIT', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT']);

/** CRC-32 as a PNG chunk has it. */
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of bytes) {
    c ^= x;
    for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

/** The eXIf chunk of a PNG that says the orientation and nothing else. */
function pngOrientation(orientation: number): Uint8Array {
  const tiff = tiffWith(orientation);
  const out = new Uint8Array(12 + tiff.length);
  out.set([0, 0, 0, tiff.length, 0x65, 0x58, 0x49, 0x66]);
  out.set(tiff, 8);
  view(out).setUint32(8 + tiff.length, crc32(out.subarray(4, 8 + tiff.length)));
  return out;
}

/** End of the signature and the chunk IHDR (always 13 bytes long). */
const PNG_HEAD = 33;

function cleanPng(b: Uint8Array): Picture {
  const v = view(b);
  if (b.length < 45 || v.getUint32(8) !== 13 || ascii(b, 12, 4) !== 'IHDR') throw new Unreadable();
  const kept = new Pieces(b);
  let orientation = 1;
  let data = false;
  for (let at = PNG_HEAD; ; ) {
    kept.count();
    if (at + 12 > b.length) throw new Unreadable();
    const end = at + 12 + v.getUint32(at);
    if (end > b.length) throw new Unreadable();
    const type = ascii(b, at + 4, 4);
    if (type === 'IDAT') data = true;
    if (type === 'eXIf' && orientation === 1) orientation = orientationOf(b.subarray(at + 8, end - 4));
    if (PNG_KEEP.has(type)) kept.keep(at, end);
    if (type === 'IEND') break;
    at = end;
  }
  if (!data) throw new Unreadable();
  const exif = orientation === 1 ? [] : [pngOrientation(orientation)];
  return { width: v.getUint32(16), height: v.getUint32(20), turned: orientation !== 1, chunks: [b.subarray(0, PNG_HEAD), ...exif, ...kept.chunks] };
}

const WEBP_KEEP = new Set(['VP8X', 'ICCP', 'ANIM', 'ANMF', 'ALPH', 'VP8 ', 'VP8L']);

function cleanWebp(b: Uint8Array): Picture {
  const v = view(b);
  const kept = new Pieces(b);
  let header: Uint8Array | null = null;
  let orientation = 1;
  let width = 0;
  let height = 0;
  let data = false;
  const riffEnd = Math.min(b.length, 8 + v.getUint32(4, true));
  for (let at = 12; at + 8 <= riffEnd; ) {
    kept.count();
    const type = ascii(b, at, 4);
    const size = v.getUint32(at + 4, true);
    const body = b.subarray(at + 8, at + 8 + size);
    if (body.length < size) throw new Unreadable();
    const next = at + 8 + size + (size % 2);
    if (type === 'VP8X' && size >= 10) {
      header = b.slice(at, at + 8 + size);
      width = 1 + (body[4] | (body[5] << 8) | (body[6] << 16));
      height = 1 + (body[7] | (body[8] << 8) | (body[9] << 16));
      kept.add(header);
    } else if (type === 'EXIF') {
      orientation = orientationOf(ascii(body, 0, 6) === 'Exif\0\0' ? body.subarray(6) : body);
    } else if (WEBP_KEEP.has(type)) {
      if (type === 'VP8 ' && size >= 10 && width === 0) {
        width = v.getUint16(at + 14, true) & 0x3fff;
        height = v.getUint16(at + 16, true) & 0x3fff;
      } else if (type === 'VP8L' && size >= 5 && width === 0) {
        const bits = v.getUint32(at + 9, true);
        width = 1 + (bits & 0x3fff);
        height = 1 + ((bits >>> 14) & 0x3fff);
      }
      if (type !== 'ICCP' && type !== 'ANIM' && type !== 'ALPH') data = true;
      // The filling byte behind an odd length says nothing: always 0, also where the file ends without it.
      if (size % 2 && next <= b.length) b[next - 1] = 0;
      kept.keep(at, Math.min(next, b.length));
      if (next > b.length) kept.add(new Uint8Array(1));
    }
    at = next;
  }
  if (!data || width === 0) throw new Unreadable();
  if (header) {
    header[8] &= ~0x0c; // no Exif, no XMP
    if (orientation !== 1) {
      header[8] |= 0x08;
      const tiff = tiffWith(orientation);
      kept.add(new Uint8Array([0x45, 0x58, 0x49, 0x46, tiff.length, 0, 0, 0, ...tiff]));
    }
  }
  const riff = b.slice(0, 12);
  view(riff).setUint32(4, 4 + kept.chunks.reduce((n, c) => n + c.length, 0), true);
  return { width, height, turned: orientation !== 1, chunks: [riff, ...kept.chunks] };
}

// ----- HEIC (ISO base media file: boxes in boxes) -----

interface Box {
  type: string;
  start: number;
  body: number;
  end: number;
}

function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const v = view(b);
  const out: Box[] = [];
  for (let at = from; at + 8 <= to; ) {
    let size = v.getUint32(at);
    let body = at + 8;
    if (size === 1) {
      if (at + 16 > to) throw new Unreadable();
      size = v.getUint32(at + 8) * 2 ** 32 + v.getUint32(at + 12);
      body = at + 16;
    } else if (size === 0) size = to - at;
    if (size < body - at || at + size > to || out.length >= MAX_HEIC_ENTRIES) throw new Unreadable();
    out.push({ type: ascii(b, at + 4, 4), start: at, body, end: at + size });
    at += size;
  }
  return out;
}

/** Item types that are pictures or say how pictures are put together. */
const HEIC_ITEMS = new Set(['hvc1', 'hvt1', 'grid', 'iovl', 'iden', 'tmap']);
/** Properties that hold free text or a time. */
const HEIC_TEXTS = new Set(['udes', 'altt', 'crtt', 'mdft', 'uuid']);

/** iinf: item id -> type. */
function itemTypes(b: Uint8Array, iinf: Box): Map<number, string> {
  const v = view(b);
  const out = new Map<number, string>();
  for (const e of boxes(b, iinf.body + (b[iinf.body] === 0 ? 6 : 8), iinf.end)) {
    const version = b[e.body];
    if (e.type !== 'infe' || version < 2) throw new Unreadable();
    const id = version === 2 ? v.getUint16(e.body + 4) : v.getUint32(e.body + 4);
    out.set(id, ascii(b, e.body + (version === 2 ? 8 : 10), 4));
  }
  return out;
}

/** iloc: where the data of each item lies; `inMeta` = counted from the box idat. */
function itemPlaces(b: Uint8Array, iloc: Box): Array<{ id: number; inMeta: boolean; offset: number; length: number }> {
  const v = view(b);
  let at = iloc.body;
  const version = b[at];
  if (version > 2) throw new Unreadable();
  const sizes = v.getUint16(at + 4);
  const width = (shift: number): number => (sizes >> shift) & 15;
  const uint = (bytes: number): number => {
    if (![0, 4, 8].includes(bytes) || at + bytes > iloc.end) throw new Unreadable();
    const n = bytes === 0 ? 0 : bytes === 4 ? v.getUint32(at) : v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4);
    at += bytes;
    return n;
  };
  const short = (): number => {
    if (at + 2 > iloc.end) throw new Unreadable();
    at += 2;
    return v.getUint16(at - 2);
  };
  at += 6;
  const count = version < 2 ? short() : uint(4);
  const out: Array<{ id: number; inMeta: boolean; offset: number; length: number }> = [];
  for (let i = 0; i < count; i++) {
    const id = version < 2 ? short() : uint(4);
    const method = version === 0 ? 0 : short() & 15;
    if (method > 1 || short() !== 0) throw new Unreadable(); // data of another item, or in another file
    const base = uint(width(4));
    const extents = short();
    // An extent may take no byte in the file at all, so the size of the file does not limit their number.
    if (out.length + extents > MAX_HEIC_ENTRIES) throw new Unreadable();
    for (let e = 0; e < extents; e++) {
      if (version > 0) uint(width(0));
      const offset = base + uint(width(12));
      out.push({ id, inMeta: method === 1, offset, length: uint(width(8)) });
    }
  }
  return out;
}

function cleanHeic(b: Uint8Array): Picture {
  const v = view(b);
  const top = boxes(b, 0, b.length);
  const meta = top.filter((x) => x.type === 'meta');
  if (meta.length !== 1) throw new Unreadable();
  const inner = boxes(b, meta[0].body + 4, meta[0].end);
  const one = (type: string): Box => {
    const found = inner.filter((x) => x.type === type);
    if (found.length !== 1) throw new Unreadable();
    return found[0];
  };
  const types = itemTypes(b, one('iinf'));
  const idat = inner.find((x) => x.type === 'idat');
  const places = itemPlaces(b, one('iloc')).map((p) => {
    const start = p.inMeta ? (idat?.body ?? NaN) + p.offset : p.offset;
    const end = start + p.length;
    if (!(end <= (p.inMeta ? (idat?.end ?? 0) : b.length))) throw new Unreadable();
    return { start, end, type: types.get(p.id) ?? '' };
  });
  if (!places.some((p) => p.type === 'hvc1' || p.type === 'hvt1')) throw new Unreadable();

  // Everything that is not the data of a picture is overwritten, also bytes no item points to.
  const keep = places.filter((p) => HEIC_ITEMS.has(p.type)).sort((x, y) => x.start - y.start);
  for (const area of [...top.filter((x) => x.type === 'mdat'), ...(idat ? [idat] : [])]) {
    let at = area.body;
    for (const k of keep) {
      if (k.end <= at || k.start >= area.end) continue;
      if (k.start > at) b.fill(0, at, k.start);
      at = Math.max(at, k.end);
    }
    if (at < area.end) b.fill(0, at, area.end);
  }
  // An empty but valid Exif block, so that a strict reader does not stumble over zeros.
  for (const p of places) {
    const tiff = tiffWith(1);
    if (p.type === 'Exif' && p.end - p.start >= 4 + tiff.length && !keep.some((k) => k.start < p.end && k.end > p.start)) b.set(tiff, p.start + 4);
  }
  // Boxes a still picture does not need: films behind the photo, maker boxes, XMP.
  for (const x of top) {
    if (['ftyp', 'meta', 'mdat'].includes(x.type)) continue;
    b.set([0x66, 0x72, 0x65, 0x65], x.start + 4);
    b.fill(0, x.body, x.end);
  }
  for (const x of inner) if (x.type === 'uuid' || x.type === 'xml ' || x.type === 'bxml') b.fill(0, x.body, x.end);

  let width = 0;
  let height = 0;
  const iprp = one('iprp');
  for (const ipco of boxes(b, iprp.body, iprp.end).filter((x) => x.type === 'ipco')) {
    for (const p of boxes(b, ipco.body, ipco.end)) {
      if (HEIC_TEXTS.has(p.type)) b.fill(0, p.body, p.end);
      if (p.type !== 'ispe' || p.end - p.body < 12) continue;
      const [w, h] = [v.getUint32(p.body + 4), v.getUint32(p.body + 8)];
      if (w * h > width * height) [width, height] = [w, h];
    }
  }
  const last = top[top.length - 1].end;
  return { width, height, turned: false, chunks: [b.subarray(0, last)] };
}

const CLEANERS: Readonly<Record<PictureKind, (b: Uint8Array) => Picture>> = { jpeg: cleanJpeg, png: cleanPng, webp: cleanWebp, heic: cleanHeic };

/** The picture without its hidden data, as pieces to write one after the other (rules in the header). */
export function cleanPicture(bytes: Uint8Array): CleanPicture {
  if (bytes.byteLength > MAX_PICTURE_BYTES) return { ok: false, error: 'too_large' };
  const kind = kindOfContent(bytes);
  if (kind === null || !(kind in CLEANERS)) return { ok: false, error: 'not_a_picture' };
  try {
    const p = CLEANERS[kind as PictureKind](bytes);
    if (p.width * p.height > MAX_PICTURE_PIXELS) return { ok: false, error: 'too_large' };
    return { ok: true, kind: kind as PictureKind, type: PICTURE_TYPES[kind as PictureKind], ...p, size: p.chunks.reduce((n, c) => n + c.length, 0) };
  } catch (error) {
    // A length that points outside the file throws RangeError.
    if (error instanceof Unreadable || error instanceof RangeError) return { ok: false, error: 'unreadable' };
    throw error;
  }
}

/** A body that sends the pieces without joining them; `done` runs when all are sent or nobody reads on. */
export function pictureBody(chunks: readonly Uint8Array[], done?: () => void): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) controller.enqueue(chunks[i++]);
      else {
        controller.close();
        done?.();
      }
    },
    cancel: () => done?.(),
  });
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

export const isPictureName = (name: string): boolean => PICTURE_EXTENSIONS.includes(extensionOf(name));
