// A photo of an order as it may leave the house (roadmap WP 4.4): JPEG only, without the place, time and device that a
// phone writes into the file. Pure.

/** Segments that are kept beside the picture itself: JFIF, colour profile, Adobe colour transform. */
function keep(marker: number, data: Uint8Array): boolean {
  if (marker === 0xfe) return false; // comment
  if (marker < 0xe0 || marker > 0xef) return true;
  const starts = (text: string) => data.length >= text.length && [...text].every((c, i) => data[i] === c.charCodeAt(0));
  return (marker === 0xe0 && starts('JFIF')) || (marker === 0xe2 && starts('ICC_PROFILE')) || (marker === 0xee && starts('Adobe'));
}

/** The JPEG without metadata and without anything behind the picture; null when it is not a complete JPEG. */
export function cleanJpeg(b: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const out = new Uint8Array(b.length);
  out.set([0xff, 0xd8]);
  let n = 2;
  const copy = (from: number, to: number) => { out.set(b.subarray(from, to), n); n += to - from; };
  let i = 2;
  let frame = false;
  let scan = false;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; } // fill byte
    if (marker === 0xd9) {
      copy(i, i + 2);
      return frame && scan ? out.slice(0, n) : null;
    }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8) || i + 3 >= b.length) return null;
    const end = i + 2 + (b[i + 2] << 8) + b[i + 3];
    if (end < i + 4 || end > b.length) return null;
    if (keep(marker, b.subarray(i + 4, end))) copy(i, end);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) frame = true;
    i = end;
    if (marker !== 0xda) continue;
    // The coded picture runs to the next real marker.
    scan = true;
    while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0x00 && !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7))) i++;
    copy(end, i);
  }
  return null;
}
