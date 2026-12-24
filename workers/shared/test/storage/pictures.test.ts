// Content check and cleaning of photos (src/storage/pictures.ts, roadmap WP 2.6).

import { describe, expect, it } from 'vitest';
import { cleanPicture, isPictureName, kindOfContent, MAX_PICTURE_BYTES, pictureBody } from '../../src/storage/pictures';
import { sample } from '../helpers/pictures';

const bytes = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));
const text = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join('');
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
    for (const name of ['jpeg', 'webp'] as const) {
      expect(cleanPicture(sample(name))).toMatchObject({ turned: true });
      const out = text(await clean(sample(name)));
      // The whole Exif block: one entry, 0x0112 = 6.
      expect(out).toContain('MM\0\x2a\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0');
    }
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
