import React, { useEffect } from 'react';
import { Helmet } from 'react-helmet-async';

/**
 * Document title on client navigation, nothing else (rebuild Phase 2 item 2).
 *
 * The Worker (workers/site/src/seo/handler.ts) is the only source of canonical, hreflang, robots, description,
 * Open Graph tags and JSON-LD for every public /{lang} route; React must not add or change them, or the rendered
 * DOM would carry two canonicals and duplicate hreflang links. Callers compute `title` with the shared helpers in
 * middleware/titles.ts from the same row the Worker reads, so the client title equals the Worker title.
 *
 * `noindex`: pages that must not be indexed whatever URL they render on (not-found, sign-in, the terms placeholder)
 * set the one robots meta tag to "noindex" while they are shown and restore the Worker's value afterwards. The tag
 * is changed in place, never added, so the head keeps exactly one robots tag; canonical and hreflang stay untouched.
 *
 * The other props are accepted for compatibility with existing callers and ignored.
 */
interface SEOMetaProps {
  title?: string;
  description?: string;
  keywords?: string;
  canonicalUrl?: string;
  ogImage?: string;
  ogType?: string;
  hreflangLinks?: Array<{ lang: string; url: string }>;
  disableDefaultHreflang?: boolean;
  noindex?: boolean;
}

function useNoindex(active: boolean) {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    let tag = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const previous = tag ? tag.getAttribute('content') : null;
    const created = !tag;
    if (!tag) {
      tag = document.createElement('meta');
      tag.setAttribute('name', 'robots');
      document.head.appendChild(tag);
    }
    tag.setAttribute('content', 'noindex');
    return () => {
      if (!tag) return;
      if (created) tag.remove();
      else if (previous !== null) tag.setAttribute('content', previous);
    };
  }, [active]);
}

const SEOMeta: React.FC<SEOMetaProps> = ({ title, noindex = false }) => {
  useNoindex(noindex);
  if (!title) return null;
  return (
    <Helmet>
      <title>{title}</title>
    </Helmet>
  );
};

export default SEOMeta;
