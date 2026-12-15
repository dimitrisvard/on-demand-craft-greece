// Preview cards (SEO audit 2026-12-15, Phase 5.3): one 1200x630 image per page instead of the logo on every page.
//
// The card shows the page's own heading in its language, a short label (the topic of an article, the section of a
// main page), the logo, and a workshop photo of the topic as background (none for 3D printing, which has no own
// photo yet: no stock or generated photos). This module is pure: it lays out the SVG; ./render.ts turns it into a
// PNG with resvg-wasm and ./route.ts serves and caches it.
//
// The text never comes from the request: the route renders the page itself and takes the heading and the label
// from the SEO handler (handler.ts cardFor), so a card URL can only show what the page shows.

import widths from './widths.json';

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
export const CARD_VERSION = 'v1';
/** Path prefix of the card route: /og/v1/<page path>.png. */
export const CARD_PREFIX = `/og/${CARD_VERSION}`;

/** Background photos under public/og/bg/ (cropped to 1200x630 from /images/workshop/). */
export const CARD_BACKGROUNDS = [
  'workshop', 'cnc-machining', 'sheet-metal', 'injection-molding', 'surface-finishes', 'rapid-prototyping', 'materials',
] as const;
export type CardBackground = typeof CARD_BACKGROUNDS[number];

export interface CardSpec {
  /** The page's heading in its language (article title, page H1 or title without the brand). */
  heading: string;
  /** Short label above the heading (topic or section); empty for none. */
  label: string;
  /** Background photo, or null for a plain card. */
  background: CardBackground | null;
}

const PAD_X = 72;
const TEXT_WIDTH = CARD_WIDTH - 2 * PAD_X;
const MAX_LINES = 5;
const WIDTH_TABLE = widths as Record<string, number>;
const DEFAULT_ADVANCE = 556;

/** Advance width of a text in Liberation Sans Bold at the given size (px). */
export function textWidth(text: string, size: number): number {
  let units = 0;
  for (const ch of text) units += WIDTH_TABLE[ch] ?? DEFAULT_ADVANCE;
  return (units / 1000) * size;
}

/** Greedy word wrap into lines no wider than `max` px; a single word wider than the line stays on its own line. */
export function wrapLines(text: string, size: number, max = TEXT_WIDTH): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, size) > max) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** The largest font size (64, 56, 48, 42) at which the heading fits in four lines (five at the smallest). */
export function layoutHeading(text: string): { size: number; lines: string[] } {
  for (const size of [64, 56, 48]) {
    const lines = wrapLines(text, size);
    if (lines.length <= 4) return { size, lines };
  }
  const size = 42;
  const lines = wrapLines(text, size);
  if (lines.length <= MAX_LINES) return { size, lines };
  // Longer than any page heading today: keep five lines and end the last one on a whole word with an ellipsis.
  const kept = lines.slice(0, MAX_LINES);
  let last = kept[MAX_LINES - 1];
  while (last.includes(' ') && textWidth(`${last}…`, size) > TEXT_WIDTH) last = last.slice(0, last.lastIndexOf(' '));
  kept[MAX_LINES - 1] = `${last}…`;
  return { size, lines: kept };
}

function xml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Strip the brand suffix from a page title ("X | Microns Hub" -> "X"). */
export function headingFromTitle(title: string): string {
  return title.replace(/\s*[|–—-]\s*Microns Hub\s*$/i, '').trim() || title.trim();
}

export interface CardImages {
  /** data: URI of the background JPEG, required when spec.background is set. */
  background?: string;
  /** data: URI of the logo PNG (public/og/logo-card.png, 360x71). */
  logo: string;
}

const LOGO_W = 270;
const LOGO_H = Math.round((LOGO_W * 71) / 360);
const TEAL = '#14b8a6';

/** The card as an SVG document (fonts: Liberation Sans Bold, supplied to the renderer). */
export function cardSvg(spec: CardSpec, images: CardImages): string {
  const { size, lines } = layoutHeading(spec.heading);
  const lineHeight = Math.round(size * 1.18);
  const panelY = CARD_HEIGHT - 72 - (LOGO_H + 28);
  // The heading block sits above the logo panel; the label above the heading.
  const headingBottom = panelY - 44;
  const firstBaseline = headingBottom - (lines.length - 1) * lineHeight;
  const labelY = firstBaseline - size - 22;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">`,
    '<defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0" stop-color="#0f172a" stop-opacity="0.35"/>'
      + '<stop offset="0.45" stop-color="#0f172a" stop-opacity="0.72"/>'
      + '<stop offset="1" stop-color="#0f172a" stop-opacity="0.94"/></linearGradient></defs>',
    `<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#0f172a"/>`,
  ];
  if (spec.background && images.background) {
    parts.push(`<image x="0" y="0" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" preserveAspectRatio="xMidYMid slice" xlink:href="${images.background}"/>`);
    parts.push(`<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="url(#shade)"/>`);
  } else {
    parts.push(`<rect x="0" y="0" width="${CARD_WIDTH}" height="10" fill="${TEAL}"/>`);
  }
  if (spec.label) {
    parts.push(`<rect x="${PAD_X}" y="${labelY - 30}" width="6" height="38" fill="${TEAL}"/>`);
    parts.push(`<text x="${PAD_X + 20}" y="${labelY}" font-family="Liberation Sans" font-weight="700" font-size="30" fill="#5eead4">${xml(spec.label.toUpperCase())}</text>`);
  }
  lines.forEach((line, i) => {
    parts.push(`<text x="${PAD_X}" y="${firstBaseline + i * lineHeight}" font-family="Liberation Sans" font-weight="700" font-size="${size}" fill="#ffffff">${xml(line)}</text>`);
  });
  parts.push(`<rect x="${PAD_X}" y="${panelY}" width="${LOGO_W + 36}" height="${LOGO_H + 28}" rx="10" fill="#ffffff"/>`);
  parts.push(`<image x="${PAD_X + 18}" y="${panelY + 14}" width="${LOGO_W}" height="${LOGO_H}" xlink:href="${images.logo}"/>`);
  parts.push('</svg>');
  return parts.join('');
}

/** Short stable hash (FNV-1a, 32 bit, base 36) of everything a card depends on: names the cached object. */
export function cardHash(spec: CardSpec): string {
  const input = `${CARD_VERSION}\u0000${spec.heading}\u0000${spec.label}\u0000${spec.background ?? ''}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** Card background of a blog topic. */
export function backgroundForCategory(category: string): CardBackground {
  switch (category) {
    case 'cnc-machining': return 'cnc-machining';
    case 'sheet-metal': return 'sheet-metal';
    case 'injection-molding': return 'injection-molding';
    case 'materials-and-surfaces': return 'surface-finishes';
    default: return 'workshop';
  }
}

/** Card background of a service page; null for 3D printing (no own photo yet, see MANUAL.md). */
export function backgroundForService(service: string): CardBackground | null {
  if (service === '3d-printing') return null;
  return (CARD_BACKGROUNDS as readonly string[]).includes(service) ? (service as CardBackground) : 'workshop';
}

/**
 * The card address of a page path (/en/blog/x -> https://www.micronshub.eu/og/v1/en/blog/x.png). Non-ASCII
 * segments are percent-encoded, as in the canonical tag.
 */
export function cardUrl(siteBase: string, pagePath: string): string {
  const path = pagePath.split('?')[0].split('/').map((s) => {
    try { return encodeURIComponent(decodeURIComponent(s)); } catch { return encodeURIComponent(s); }
  }).join('/');
  return `${siteBase}${CARD_PREFIX}${path === '/' ? '' : path}.png`;
}

/** The page path of a card request path (/og/v1/en/blog/x.png -> /en/blog/x), or null when it is not one. */
export function pagePathOfCard(pathname: string): string | null {
  if (!pathname.startsWith(`${CARD_PREFIX}/`) || !pathname.endsWith('.png')) return null;
  const path = pathname.slice(CARD_PREFIX.length, -'.png'.length);
  if (!/^\/[a-z]{2}(\/|$)/.test(path) || path.includes('..') || path.includes('//')) return null;
  return path;
}
