// The deliberate differences of the rebuilt sitemap from the live generator version 19 (rebuild Phase 2 item 4),
// applied to the oracle's output, so the byte-equality tests keep checking everything else:
//   - the image namespace on <urlset>;
//   - no /quote-request entries;
//   - static lastmod from the page's row (pageDates) or, for the blog index, the newest article of its language,
//     and no <lastmod> at all where neither exists (version 19 wrote the generation day);
//   - the workshop photo of each service page as <image:image>, and an article's featured image unless it is on an
//     amazonaws host (the dead article bucket);
//   - after the static pages, the five blog category pages for every language with articles (rebuild Phase 2 item 8);
//   - /{lang}/cookie-policy after the privacy-policy pages: the same entry shape, priority 0.2, no lastmod (SEO work
//     order 2026-12-15, Phase 3.2).
import { BLOG_CATEGORY_SLUGS, PAGE_IMAGES, SITEMAP_LANGUAGES, SLUGS, STATIC_PAGES, encodeSitemapUrl, type PageDates } from '../../../src/content/sitemap-xml';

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
  for (const r of rows) if (r.featured_image && !/^https?:\/\/([^/]*\.)?amazonaws\.com\//i.test(r.featured_image)) articleImage.set(`/${r.slug}</loc>`, r.featured_image);
  const langs = SITEMAP_LANGUAGES.filter((l) => rows.some((r) => (r.language || '').trim().toLowerCase() === l));
  const catUrl = (l: string, c: string) => encodeSitemapUrl(`${SITE}/${l}/${SLUGS[l].blog}/category/${c}`);
  const categories = BLOG_CATEGORY_SLUGS.flatMap((c) => langs.map((l) => {
    const links = langs.length > 1
      ? '\n' + [...langs.map((x) => `    <xhtml:link rel="alternate" hreflang="${x}" href="${catUrl(x, c)}"/>`),
        ...(langs.includes('en') ? [`    <xhtml:link rel="alternate" hreflang="x-default" href="${catUrl('en', c)}"/>`] : [])].join('\n')
      : '';
    return `\n  <url>\n    <loc>${catUrl(l, c)}</loc>${newest[l] ? `\n    <lastmod>${newest[l]}</lastmod>` : ''}\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>${links}\n  </url>`;
  })).join('');
  const lastStatic = `privacyPolicy|${SITEMAP_LANGUAGES[SITEMAP_LANGUAGES.length - 1]}`;
  const cookies: string[] = [];
  const cookieFrom = (privacyBlock: string): string => {
    let b = privacyBlock.replace(/\n$/, '').replace(/\n    <lastmod>[^<]*<\/lastmod>/, '').replace('<priority>0.3</priority>', '<priority>0.2</priority>');
    for (const l of SITEMAP_LANGUAGES) b = b.split(encodeSitemapUrl(`${SITE}/${l}/${SLUGS[l].privacyPolicy}`)).join(encodeSitemapUrl(`${SITE}/${l}/cookie-policy`));
    return '\n' + b;
  };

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
      if (key === 'privacyPolicy') cookies.push(cookieFrom(block));
      if (`${key}|${lang}` === lastStatic) out += cookies.join('') + categories;
    } else {
      for (const [suffix, src] of articleImage) {
        if (block.includes(suffix)) out = out.replace(/\n  <\/url>$/, `${img(src)}\n  </url>`);
      }
    }
    return out + (nl ?? '');
  });
  return xml;
}
