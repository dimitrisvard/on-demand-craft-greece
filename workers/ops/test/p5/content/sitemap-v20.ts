// The deliberate differences of the rebuilt sitemap from the live generator version 19 (rebuild Phase 2 item 4),
// applied to the oracle's output, so the byte-equality tests keep checking everything else:
//   - the image namespace on <urlset>;
//   - no /quote-request entries;
//   - static lastmod from the page's row (pageDates) or, for the blog index, the newest article of its language,
//     and no <lastmod> at all where neither exists (version 19 wrote the generation day);
//   - the workshop photo of each service page as <image:image>, and an article's featured image.
import { PAGE_IMAGES, SITEMAP_LANGUAGES, SLUGS, STATIC_PAGES, encodeSitemapUrl, type PageDates } from '../../../src/content/sitemap-xml';

type Row = { language?: string | null; updated_at?: string | null; created_at?: string | null; slug: string; featured_image?: string | null };

const SITE = 'https://www.micronshub.eu';

function day(ts: string | null | undefined): string | null {
  const d = (ts || '').split('T')[0];
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

function img(url: string): string {
  return `\n    <image:image>\n      <image:loc>${url}</image:loc>\n    </image:image>`;
}

export function v20FromV19(v19: string, rows: readonly Row[], pageDates: PageDates = {}): string {
  const newest: Record<string, string> = {};
  for (const r of rows) {
    const lang = (r.language || '').trim().toLowerCase();
    const d = day(r.updated_at || r.created_at);
    if (d && (!newest[lang] || d > newest[lang])) newest[lang] = d;
  }
  // loc -> [page key, lang] of every static page
  const staticLoc = new Map<string, [string, string]>();
  for (const page of STATIC_PAGES) {
    for (const lang of SITEMAP_LANGUAGES) staticLoc.set(encodeSitemapUrl(`${SITE}/${lang}${page.path(SLUGS[lang])}`), [page.key, lang]);
  }
  const articleImage = new Map<string, string>();
  for (const r of rows) if (r.featured_image) articleImage.set(`/${r.slug}</loc>`, r.featured_image);

  let xml = v19.replace('        xmlns:xhtml="http://www.w3.org/1999/xhtml">', '        xmlns:xhtml="http://www.w3.org/1999/xhtml"\n        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">');
  xml = xml.replace(/  <url>\n[\s\S]*?\n  <\/url>(\n)?/g, (block, nl: string | undefined) => {
    const loc = /<loc>([^<]*)<\/loc>/.exec(block)![1];
    if (loc.endsWith('/quote-request')) return '';
    const hit = staticLoc.get(loc.replace(/&amp;/g, '&'));
    let out = block.replace(/\n$/, '');
    if (hit) {
      const [key, lang] = hit;
      const lastmod = key === 'blog' ? newest[lang] : day(pageDates[lang]?.[key]);
      out = out.replace(/\n    <lastmod>[^<]*<\/lastmod>/, lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : '');
      if (PAGE_IMAGES[key]) out = out.replace(/\n  <\/url>$/, `${img(SITE + PAGE_IMAGES[key])}\n  </url>`);
    } else {
      for (const [suffix, src] of articleImage) {
        if (block.includes(suffix)) out = out.replace(/\n  <\/url>$/, `${img(src)}\n  </url>`);
      }
    }
    return out + (nl ?? '');
  });
  return xml;
}
