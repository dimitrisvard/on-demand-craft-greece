import React from 'react';
import { Helmet } from 'react-helmet-async';

/**
 * Document title on client navigation, nothing else (rebuild Phase 2 item 2).
 *
 * The Worker (workers/site/src/seo/handler.ts) is the only source of canonical, hreflang, robots, description,
 * Open Graph tags and JSON-LD for every public /{lang} route; React must not add or change them, or the rendered
 * DOM would carry two canonicals and duplicate hreflang links. Callers compute `title` with the shared helpers in
 * middleware/titles.ts from the same row the Worker reads, so the client title equals the Worker title.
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
}

const SEOMeta: React.FC<SEOMetaProps> = ({ title }) => {
  if (!title) return null;
  return (
    <Helmet>
      <title>{title}</title>
    </Helmet>
  );
};

export default SEOMeta;
