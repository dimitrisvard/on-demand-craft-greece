// Content check and cleaning of photos (src/storage/pictures.ts, roadmap WP 2.6).

import { describe, expect, it } from 'vitest';
import { cleanPicture, isPictureName, kindOfContent, MAX_HEIC_ENTRIES, MAX_PICTURE_BYTES, MAX_PIECES, pictureBody } from '../../src/storage/pictures';
import { sample } from '../helpers/pictures';

const bytes = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));
const text = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join('');
const crc32 = (b: Uint8Array): number => {
  let c = -1;
  for (const x of b) {
    c ^= x;
    for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
};
const clean = async (b: Uint8Array): Promise<Uint8Array> => {
  const r = cleanPicture(b);
  if (!r.ok) throw new Error(r.error);
  const out = new Uint8Array(await new Response(pictureBody(r.chunks)).arrayBuffer());
  expect(out.length).toBe(r.size);
  return out;
};

describe('kindOfContent', () => {
  it('names a file by its bytes', () => {
    for (const kind of ['jpeg', 'png', 'webp', 'heic'] as const) expect(kindOfContent(sample(kind))).toBe(kind);
    expect(kindOfContent(bytes('%PDF-1.7\n'))).toBe('pdf');
    expect(kindOfContent(bytes('ISO-10303-21;\nHEADER;'))).toBe('step');
    expect(kindOfContent(bytes('  0\r\nSECTION\r\n  2\r\nHEADER'))).toBe('dxf');
    expect(kindOfContent(bytes('999\nmade by x\n0\nSECTION\n2\n'))).toBe('dxf');
    expect(kindOfContent(bytes('\n999\n\n 999\r\n999\r\n\n  0\nSECTION\n'))).toBe('dxf');
    for (const t of ['0\nSECTION', '999\n0\nSECTION\n', '1\nSECTION\n', '999\n']) expect(kindOfContent(bytes(t)), t).toBeNull();
  });

  it('knows nothing else: SVG, HTML, scripts, GIF, AVIF, an empty file', () => {
    for (const t of ['<svg xmlns="http://www.w3.org/2000/svg"/>', '<?xml version="1.0"?><svg/>', '<!doctype html><script>1</script>', '%!PS', 'GIF89a......', '', ' %PDF-1.7']) {
      expect(kindOfContent(bytes(t)), t).toBeNull();
      expect(cleanPicture(bytes(t))).toEqual({ ok: false, error: 'not_a_picture' });
    }
    expect(kindOfContent(sample('avif'))).toBeNull();
    expect(cleanPicture(bytes('%PDF-1.7'))).toEqual({ ok: false, error: 'not_a_picture' });
  });
});

describe('cleanPicture', () => {
  it.each(['jpeg', 'progressive', 'png', 'webp', 'heic'] as const)('%s: nothing hidden is left, and cleaning twice changes nothing', async (name) => {
    expect(text(sample(name))).toContain('HIDDEN');
    const r = cleanPicture(sample(name));
    // HEVC codes whole blocks of 64; the crop to 48 is another property.
    expect(r).toMatchObject({ ok: true, width: 64, height: name === 'heic' ? 64 : 48, type: `image/${name === 'progressive' ? 'jpeg' : name}` });
    const out = await clean(sample(name));
    expect(text(out)).not.toMatch(/HIDDEN|xmpmeta/);
    expect(await clean(out.slice())).toEqual(out);
  });

  it('keeps how the photo is turned, and says so', async () => {
    for (const name of ['jpeg', 'png', 'webp'] as const) {
      expect(cleanPicture(sample(name))).toMatchObject({ turned: true });
      const out = text(await clean(sample(name)));
      // The whole Exif block: one entry, 0x0112 = 6.
      expect(out).toContain('MM\0\x2a\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0');
    }
  });

  it('PNG: the orientation is a chunk of its own with a valid checksum, before the picture data', async () => {
    const out = await clean(sample('png'));
    const at = text(out).indexOf('eXIf');
    expect(at).toBe(37);
    const v = new DataView(out.buffer);
    expect(v.getUint32(at - 4)).toBe(26);
    expect(v.getUint32(at + 30)).toBe(crc32(out.subarray(at, at + 30)));
  });

  it('drops what lies behind the picture: a second photo, a film, a page', async () => {
    for (const name of ['jpeg', 'png', 'webp'] as const) {
      const alone = await clean(sample(name));
      const tail = bytes('<html>HIDDEN</html>');
      const more = new Uint8Array([...sample(name), ...tail]);
      expect(await clean(more)).toEqual(alone);
    }
    const mdat = new Uint8Array([0, 0, 0, 14, ...bytes('mdatHIDDEN')]);
    const moov = new Uint8Array([0, 0, 0, 14, ...bytes('moovHIDDEN')]);
    expect(text(await clean(new Uint8Array([...sample('heic'), ...mdat, ...moov])))).not.toContain('HIDDEN');
  });

  it('refuses a file it cannot follow, whatever is cut or changed, and never throws', () => {
    for (const name of ['jpeg', 'png', 'webp', 'heic'] as const) {
      const whole = sample(name);
      expect(cleanPicture(whole.slice(0, 40)).ok).toBe(false);
      for (let i = 0; i < whole.length; i += 3) {
        const broken = sample(name);
        broken[i] ^= 0xff;
        cleanPicture(broken);
        cleanPicture(sample(name).slice(0, i));
      }
    }
  });

  describe('a small or crafted file costs little', () => {
    const quick = (b: Uint8Array) => {
      const start = performance.now();
      const r = cleanPicture(b);
      expect(performance.now() - start).toBeLessThan(5000);
      return r;
    };
    const repeat = (head: Uint8Array, part: Uint8Array, times: number, tail: Uint8Array): Uint8Array => {
      const out = new Uint8Array(head.length + part.length * times + tail.length);
      out.set(head);
      for (let i = 0; i < times; i++) out.set(part, head.length + i * part.length);
      out.set(tail, head.length + part.length * times);
      return out;
    };

    it('a DXF of empty comments is told apart at once', () => {
      const start = performance.now();
      expect(kindOfContent(bytes('999\n\n\n\n'.repeat(600)))).toBeNull();
      expect(performance.now() - start).toBeLessThan(1000);
    });

    it('HEIC: places that take no byte in the file', () => {
      const u16 = (n: number) => [n >> 8, n & 255];
      const box = (type: string, body: number[]) => [0, 0, ...u16(body.length + 8), ...bytes(type), ...body];
      const heic = (items: number, extents: number) => {
        const infe = box('infe', [2, 0, 0, 0, 0, 1, 0, 0, ...bytes('hvc1'), 0]);
        const iloc = box('iloc', [0, 0, 0, 0, 0, 0, ...u16(items), ...Array.from({ length: items }, () => [0, 1, 0, 0, ...u16(extents)]).flat()]);
        const meta = box('meta', [0, 0, 0, 0, ...box('iinf', [0, 0, 0, 0, 0, 1, ...infe]), ...iloc, ...box('iprp', [])]);
        return new Uint8Array([...box('ftyp', [...bytes('heic'), 0, 0, 0, 0]), ...meta]);
      };
      expect(quick(heic(1, 1)).ok).toBe(true);
      expect(quick(heic(20, 65_535))).toEqual({ ok: false, error: 'unreadable' });
      expect(quick(heic(1, MAX_HEIC_ENTRIES)).ok).toBe(true);
      expect(quick(heic(2, MAX_HEIC_ENTRIES))).toEqual({ ok: false, error: 'unreadable' });
    });

    it('JPEG and PNG of millions of empty parts', () => {
      const jpeg = sample('jpeg');
      expect(quick(repeat(jpeg.subarray(0, 2), new Uint8Array([0xff, 0xc4, 0, 2]), 2_000_000, jpeg.subarray(2)))).toEqual({ ok: false, error: 'unreadable' });
      const png = sample('png');
      const empty = (type: string) => new Uint8Array([0, 0, 0, 0, ...bytes(type), 0, 0, 0, 0]);
      expect(quick(repeat(png.subarray(0, 33), empty('IDAT'), 1_000_000, png.subarray(33)))).toEqual({ ok: false, error: 'unreadable' });
      // Kept and dropped in turn: every kept one is a piece.
      const pair = new Uint8Array([...empty('IDAT'), ...empty('tEXt')]);
      expect(quick(repeat(png.subarray(0, 33), pair, MAX_PIECES + 1, png.subarray(33)))).toEqual({ ok: false, error: 'unreadable' });
    });

    it('a large PNG in the usual small chunks stays one piece', () => {
      const png = sample('png');
      const r = quick(repeat(png.subarray(0, 33), new Uint8Array([0, 0, 0, 0, ...bytes('IDAT'), 0, 0, 0, 0]), 20_000, png.subarray(33)));
      expect(r.ok && r.chunks.length).toBeLessThan(8);
    });
  });

  it('limits: size in bytes and in pixels', () => {
    const big = new Uint8Array(MAX_PICTURE_BYTES + 1);
    big.set(sample('jpeg'));
    expect(cleanPicture(big)).toEqual({ ok: false, error: 'too_large' });
    const bomb = sample('png');
    bomb.set([0, 1, 0, 0, 0, 1, 0, 0], 16);
    expect(cleanPicture(bomb)).toEqual({ ok: false, error: 'too_large' });
  });
});

it('isPictureName: the names that go through the check', () => {
  expect(['a.JPG', 'b.jpeg', 'c.png', 'd.webp', 'e.HEIC'].every(isPictureName)).toBe(true);
  expect(['a.svg', 'b.html', 'c.gif', 'd.tif', 'jpg', 'x.jpg.svg'].some(isPictureName)).toBe(false);
});
