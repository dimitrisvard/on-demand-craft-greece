import { Lang, LANGUAGES, PageMeta, SITE_BASE, OG_LOCALE } from './types';

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * A path as it is printed in canonical, og:url and hreflang: non-ASCII characters percent-encoded (the Finnish
 * service slugs hold ö), so the head and the sitemap print the same address (SEO work order 2026-12-15, 3.2).
 * Already-encoded sequences and ASCII are left as they are.
 */
export function encodePath(path: string): string {
  return path.replace(/[^\x00-\x7F]+/g, (c) => encodeURIComponent(c));
}

export function buildHreflangTags(pathFor: (lang: Lang) => string): string {
  const tags: string[] = [];
  for (const l of LANGUAGES) {
    tags.push(`<link rel="alternate" hreflang="${l}" href="${SITE_BASE}${encodePath(pathFor(l))}" />`);
  }
  tags.push(`<link rel="alternate" hreflang="x-default" href="${SITE_BASE}${encodePath(pathFor('en'))}" />`);
  return tags.join('\n    ');
}

export interface RewriteInput {
  meta: PageMeta;
  lang: Lang;
  canonicalPath: string;
  hreflangTags: string;
  jsonLdBlocks?: string[];
  bodyHtml?: string;
  /** The site header for the first picture (renderers/firstHeader.ts); only together with bodyHtml. */
  headerHtml?: string;
  /** robots meta content; default index,follow,max-image-preview:large,max-snippet:-1. */
  robots?: string;
  /** Pages with the website assistant (roadmap WP 3.3). Left out while it is off: the HTML is then unchanged. */
  chatPages?: string;
}

export function rewriteHtml(html: string, input: RewriteInput): string {
  const { meta, lang, canonicalPath, hreflangTags, jsonLdBlocks = [], bodyHtml, headerHtml = '', robots, chatPages } = input;
  let result = html;

  result = result.replace(/<html\s+lang="[^"]*"/, `<html lang="${lang}"`);
  result = result.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(meta.title)}</title>`);
  result = result.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`
  );

  result = result.replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`);
  result = result.replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`);
  result = result.replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:url" content="${SITE_BASE}${encodePath(canonicalPath)}" />`);
  result = result.replace(/<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:type" content="${meta.ogType}" />`);
  result = result.replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:image" content="${escapeHtml(meta.image)}" />`);
  result = result.replace(/<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/,
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`);
  result = result.replace(/<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="twitter:description" content="${escapeHtml(meta.description)}" />`);
  result = result.replace(/<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/,
    `<meta name="twitter:image" content="${escapeHtml(meta.image)}" />`);

  const injections = [
    `<link rel="canonical" href="${SITE_BASE}${encodePath(canonicalPath)}" />`,
    ...(hreflangTags ? [hreflangTags] : []),
    // Global robots directive. Shell has no <meta name="robots"> so injecting
    // here guarantees it lands on every SSR response.
    `<meta name="robots" content="${robots ?? 'index,follow,max-image-preview:large,max-snippet:-1'}" />`,
    // Open Graph locale for the active language; the shell only sets og:url,
    // og:title etc., so og:locale is new to this injection pass.
    `<meta property="og:locale" content="${OG_LOCALE[lang]}" />`,
    ...(meta.imageAlt ? [
      `<meta property="og:image:alt" content="${escapeHtml(meta.imageAlt)}" />`,
      `<meta name="twitter:image:alt" content="${escapeHtml(meta.imageAlt)}" />`,
    ] : []),
    ...(chatPages ? [`<meta name="mh-chat" content="${escapeHtml(chatPages)}" />`] : []),
  ];
  for (const block of jsonLdBlocks) {
    injections.push(`<script type="application/ld+json">\n    ${block}\n    </script>`);
  }
  result = result.replace('</head>', `    ${injections.join('\n    ')}\n  </head>`);

  if (bodyHtml) result = injectSeoBody(result, lang, bodyHtml, headerHtml);

  return result;
}

/** Pattern B: the SSR body sits OUTSIDE <div id="root"> as <article id="seo-content">, after the header of the site. */
function injectSeoBody(html: string, lang: Lang, bodyHtml: string, headerHtml: string): string {
  // Pattern B: SSR content sits OUTSIDE <div id="root">.
  // IMPORTANT: Do NOT use the "hidden" HTML attribute here. The hidden attr
  // tells crawlers (including Googlebot first-pass) to ignore the element,
  // which defeats the entire purpose of SSR body injection. Instead we use
  // a MutationObserver to hide the block via CSS once React renders into #root.
  // For crawlers that don't execute JS, the SSR block remains fully visible
  // and indexable.
  // The observer script runs right after <body> opens, BEFORE the browser
  // has parsed <div id="root"> further down in the body. An older version
  // of this block looked up #root immediately and bailed with `if(!r)return;`
  // because #root didn't exist yet — which meant the observer never attached
  // and #seo-content stayed visible to real users forever. Defer attach()
  // to DOMContentLoaded (or run immediately if parse is already done) so
  // #root is guaranteed to exist when we reach for it. Handle the race
  // where React mounted before the listener fires by checking
  // r.children.length on first attempt and hiding immediately.
  // The first header (#mh-first-header) goes at the same moment: React's own header is then at its place.
  const block = `
    ${headerHtml}
    <article id="seo-content" lang="${lang}">
      ${bodyHtml}
    </article>
    <script>
    (function(){
      function hide(){
        ['mh-first-header','seo-content'].forEach(function(id){
          var s=document.getElementById(id);
          if(s)s.style.display='none';
        });
      }
      function attach(){
        var r=document.getElementById('root');
        if(!r)return;
        if(r.children.length>0){hide();return;}
        var o=new MutationObserver(function(){
          if(r.children.length>0){hide();o.disconnect();}
        });
        o.observe(r,{childList:true});
      }
      if(document.readyState==='loading'){
        document.addEventListener('DOMContentLoaded',attach);
      }else{
        attach();
      }
    })();
    </script>`;
  // A function, not a string: "$1" in an article (a price, a formula) is a pattern in a replacement string.
  return html.replace(/<body[^>]*>/, (body) => body + block);
}

/**
 * 404 document (seo.strict_404 on): language, title, description and the not-found body; robots noindex; no
 * canonical, no hreflang and no structured data (a missing page has no alternates).
 */
export function rewriteNotFoundHtml(html: string, input: { lang: Lang; title: string; description: string; bodyHtml: string; headerHtml?: string }): string {
  let result = html;
  result = result.replace(/<html\s+lang="[^"]*"/, `<html lang="${input.lang}"`);
  result = result.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(input.title)}</title>`);
  result = result.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${escapeHtml(input.description)}" />`,
  );
  result = result.replace('</head>', `    <meta name="robots" content="noindex" />\n  </head>`);
  return injectSeoBody(result, input.lang, input.bodyHtml, input.headerHtml ?? '');
}
