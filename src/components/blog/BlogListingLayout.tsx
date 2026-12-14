import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import SEOMeta from '@/components/SEOMeta';
import {
  MhBreadcrumbs, BlogTopicNav, BlogFeatured, BlogArticleRows, BlogPagination, BlogSearch, CtaBand, MhButton, matchTitles,
  type BlogCrumb as Crumb,
} from '@/design';
import type { Lang } from '../../../middleware/types';
import { localizedPath } from '../../../middleware/slugs';
import { pageSlice, type BlogCategory, type CategorisedRow } from '../../../middleware/blog';
import { blogCopy } from '../../../middleware/labels/blogLabels';
import { homeCopy } from '../../../middleware/labels/homeLabels';

interface Props {
  lang: Lang;
  title: string;                 // document title
  h1: string;
  intro: React.ReactNode;        // lead (index) or introduction + service link (category)
  crumbs: Crumb[];
  current: BlogCategory | null;  // topic navigation state
  listHeading: string;           // H2 above the list
  rows: CategorisedRow[] | null; // every article of the listing, null while loading
  failed: boolean;               // the list could not be read
  page: number;
  pages: number;
  pathFor: (n: number) => string;
  featureNewest: boolean;        // page 1 of the index shows its first article large (H2)
}

/**
 * Shared page of the blog index and the category pages (rebuild Phase 2 item 8, mockup "Blog"). Headings follow the
 * Worker renderers (middleware/renderers/blogIndex.ts, blogCategory.ts): H1; [H2 newest article]; H2 list heading;
 * H2 quote band. 18 articles per page; the search box filters the titles of the whole listing.
 */
export function BlogListingLayout(p: Props) {
  const { t } = useTranslation();
  const c = blogCopy(p.lang);
  const h = homeCopy((k, d) => t(k, d));
  const [query, setQuery] = useState('');
  const searching = query.trim().length > 0;

  // ScrollToTop only reacts to the path; a ?page=N change keeps the path, so go to the top here (not on first render).
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) { firstPage.current = false; return; }
    window.scrollTo(0, 0);
  }, [p.page]);

  const slice = useMemo(() => (p.rows ? pageSlice(p.rows, p.page) : []), [p.rows, p.page]);
  const matches = useMemo(() => (p.rows && searching ? matchTitles(p.rows, query) : []), [p.rows, query, searching]);
  const featured = !searching && p.featureNewest && p.page === 1 ? slice[0] : undefined;
  const listed = searching ? matches : featured ? slice.slice(1) : slice;

  return (
    <main id="main" className="mh">
      <SEOMeta title={p.title} />

      <section className="bg-gradient-to-b from-white to-mh-paper border-b border-mh-rule">
        <div className="mh-wrap flex flex-col gap-4 pt-4 pb-8 sm:pb-12">
          <MhBreadcrumbs items={p.crumbs} label={t('mh_breadcrumb', 'Breadcrumb')} />
          <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
            <div className="flex flex-col gap-5 max-w-[760px]">
              <h1 className="mh-h1">{p.h1}</h1>
              {p.intro}
            </div>
            {p.rows && p.rows.length > 0 && (
              <BlogSearch
                value={query}
                onChange={setQuery}
                label={t('mh_blog_search_label', 'Search article titles')}
                placeholder={t('mh_blog_search_placeholder', 'Search articles')}
              />
            )}
          </div>
          <div className="pt-2"><BlogTopicNav lang={p.lang} current={p.current} /></div>
        </div>
      </section>

      <section className="mh-section !pt-8 sm:!pt-12">
        <div className="mh-wrap flex flex-col gap-10 sm:gap-12">
          {featured && <BlogFeatured lang={p.lang} row={featured} />}
          <div className="flex flex-col gap-6">
            <h2 className="mh-h2">{p.listHeading}</h2>
            <p className="m-0 mh-small mh-muted" aria-live="polite">
              {searching ? (matches.length > 0
                ? t('mh_blog_search_results', 'Articles with matching titles: {{count}}', { count: matches.length })
                : t('mh_blog_search_none', 'No article title matches your search.')) : ''}
            </p>
            {searching && (
              <div><MhButton variant="outline" size="sm" onClick={() => setQuery('')}>{t('mh_blog_search_clear', 'Clear search')}</MhButton></div>
            )}
            {p.rows === null ? (
              <ol className="list-none m-0 p-0 grid gap-3 sm:gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-label={t('mh_blog_loading', 'Loading articles')}>
                {Array.from({ length: 6 }, (_, i) => (
                  <li key={i} className="mh-card overflow-hidden flex items-center gap-4 p-3 sm:flex-col sm:items-stretch sm:gap-0 sm:p-0">
                    <span className="mh-desk shrink-0 w-[104px] h-[59px] rounded-[6px] sm:rounded-none sm:w-full sm:h-auto sm:aspect-video motion-safe:animate-pulse" />
                    <span className="flex-1 flex flex-col gap-2 sm:p-5"><span className="mh-desk h-5 rounded-[4px] motion-safe:animate-pulse" /><span className="mh-desk h-5 w-2/3 rounded-[4px] motion-safe:animate-pulse" /></span>
                  </li>
                ))}
              </ol>
            ) : listed.length > 0 ? (
              <BlogArticleRows lang={p.lang} rows={listed} />
            ) : !searching && !p.failed && !featured ? (
              <p className="mh-card m-0 p-6 text-[17px] text-mh-slate">{c.empty}</p>
            ) : null}
          </div>
          {!searching && <BlogPagination lang={p.lang} page={p.page} pages={p.pages} pathFor={p.pathFor} />}
        </div>
      </section>

      <CtaBand
        title={h.cta.title}
        text={h.cta.text}
        actions={<>
          <MhButton to={localizedPath(p.lang, 'quote')}>{h.ctaQuote}</MhButton>
          <MhButton to={localizedPath(p.lang, 'contact')} variant="outline">{h.cta.engineer}</MhButton>
        </>}
      />
    </main>
  );
}
