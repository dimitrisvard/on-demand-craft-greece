// Images in the server-rendered HTML (SEO audit Phase 5.2): the same <img> React shows, with src, srcset, width,
// height, loading and a translated alt. Only Microns Hub's own workshop photos (docs/rebuild/IMAGES.md).

import { escapeHtml } from './inject';

export interface ImgRef {
  src: string;
  srcSet?: string;
  width: number;
  height: number;
}

/** A workshop photo by name: the 800 px WebP plus the 400 px copy when the photo is wider than 400 px. */
export function workshopPhoto(name: string, width: number, height: number): ImgRef {
  const src = `/images/workshop/${name}-800.webp`;
  return {
    src,
    srcSet: width > 400 ? `/images/workshop/${name}-400.webp 400w, ${src} ${width}w` : `${src} ${width}w`,
    width,
    height,
  };
}

export interface ImgOptions {
  /** The first image in view: loading="eager" and fetchpriority="high". */
  eager?: boolean;
  sizes?: string;
}

export function imgTag(p: ImgRef, alt: string, opts: ImgOptions = {}): string {
  const attrs = [
    `src="${escapeHtml(p.src)}"`,
    p.srcSet ? `srcset="${escapeHtml(p.srcSet)}"` : '',
    p.srcSet && opts.sizes ? `sizes="${escapeHtml(opts.sizes)}"` : '',
    `alt="${escapeHtml(alt)}"`,
    `width="${p.width}"`,
    `height="${p.height}"`,
    opts.eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"',
    'decoding="async"',
  ].filter(Boolean);
  return `<img ${attrs.join(' ')} />`;
}
