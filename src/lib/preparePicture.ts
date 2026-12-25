// A sketch or photo before it is uploaded (roadmap WP 2.6). Loaded on demand; no library.
//
//   const file = await preparePicture(chosen);   // null = not a picture we can take
//
// Rules
//   - Position, device and time data leave the photo here already (workers/shared/src/storage/pictures.ts). The server
//     removes them again and decides by itself: this step only makes the file easier to use.
//   - HEIC becomes JPEG where the browser can show HEIC (Safari 17 and later; no other browser can). Elsewhere it stays
//     HEIC: accepted, stored and offered as a download. A decoder would be more than a megabyte and is under the LGPL.
//   - A photo lying on its side is turned, and one that is too large for the reading of drawings is made smaller, as JPEG.
//     When the browser cannot do it, the photo stays as it is.
//   - One that is still larger than the server reads (MAX_SENT_BYTES) is refused: a huge HEIC this browser cannot show.
//   - The name gets the ending of what the file really is.
import { cleanPicture, type PictureKind } from '../../workers/shared/src/storage/pictures';

/** Limits of the reading (workers/ops/src/rfq-suggest/read.ts): 8,000 pixels a side, 9.5 MB as base64. */
export const MAX_SIDE = 8000;
export const MAX_READ_BYTES = 7_000_000;
/** The server's limit for a picture (workers/site/src/api/picture-memory.ts, MAX_CHECKED_BYTES). */
export const MAX_SENT_BYTES = 20 * 1024 * 1024;
/** Safari on iPhones draws at most 16.7 million pixels. */
export const MAX_DRAWN_PIXELS = 16_000_000;

/** Width and height to draw a picture with. */
export function drawnSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height), Math.sqrt(MAX_DRAWN_PIXELS / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

/** The picture drawn upright as JPEG, or null when this browser cannot show it. */
async function redraw(file: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const size = drawnSize(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(img, 0, 0, size.width, size.height);
    for (const quality of [0.92, 0.8, 0.6]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!blob || blob.type !== 'image/jpeg' || blob.size <= MAX_READ_BYTES || quality === 0.6) return blob?.type === 'image/jpeg' ? blob : null;
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const ENDINGS: Readonly<Record<PictureKind, RegExp>> = { jpeg: /\.jpe?g$/i, png: /\.png$/i, webp: /\.webp$/i, heic: /\.heic$/i };

export function pictureName(name: string, kind: PictureKind): string {
  return ENDINGS[kind].test(name) ? name : `${name.replace(/\.[^.]*$/, '') || 'photo'}.${kind === 'jpeg' ? 'jpg' : kind}`;
}

export async function preparePicture(file: File): Promise<File | null> {
  const picture = cleanPicture(new Uint8Array(await file.arrayBuffer()));
  if (!picture.ok) return null;
  const clean = new Blob(picture.chunks as BlobPart[], { type: picture.type });
  const large = Math.max(picture.width, picture.height) > MAX_SIDE || clean.size > MAX_READ_BYTES;
  const drawn = picture.kind === 'heic' || picture.turned || large ? await redraw(clean) : null;
  if ((drawn ?? clean).size > MAX_SENT_BYTES) return null;
  const kind = drawn ? 'jpeg' : picture.kind;
  return new File([drawn ?? clean], pictureName(file.name, kind), { type: drawn ? 'image/jpeg' : picture.type });
}

/** The picture as a JPEG file, or null when this browser cannot show it. For forms that take JPG but not WebP. */
export async function asJpeg(file: File): Promise<File | null> {
  const drawn = await redraw(file);
  return drawn && new File([drawn], pictureName(file.name, 'jpeg'), { type: 'image/jpeg' });
}

/** preparePicture for the pictures of a list, one after the other; `refused` = names of files that are none. */
export async function preparePictures(files: readonly File[], isPicture: (name: string) => boolean): Promise<{ files: File[]; refused: string[] }> {
  const out: File[] = [];
  const refused: string[] = [];
  for (const f of files) {
    const ready = isPicture(f.name) ? await preparePicture(f).catch(() => null) : f;
    if (ready) out.push(ready);
    else refused.push(f.name);
  }
  return { files: out, refused };
}
