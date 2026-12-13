import React from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import NotFound from '@/pages/NotFound';
import { BlogListingLayout } from '@/components/blog/BlogListingLayout';
import { blogLang, useBlogData } from '@/hooks/useBlogData';
import { localizedPath } from '../../middleware/slugs';
import { blogIndexPath, pageCount, parseBlogPage } from '../../middleware/blog';
import { blogCopy } from '../../middleware/labels/blogLabels';
import { pagedTitle, staticPageTitle } from '../../middleware/titles';

/**
 * Blog index /{lang}/{blog}?page=N (rebuild Phase 2 item 8, mockup "Blog"): one-line hero, newest article, ruled
 * list of 18 per page, topic links to the category pages, title search. Same rows, pages, H1 and H2s as the Worker
 * (middleware/renderers/blogIndex.ts). Replaces the old single page that rendered every article as an image card.
 */
const BlogIndex = () => {
  const { lang } = useParams();
  const { search } = useLocation();
  const { t } = useTranslation();
  const l = blogLang(lang);
  const c = blogCopy(l);
  const { page } = parseBlogPage(search);
  const { data } = useBlogData(l);
  const pages = pageCount(data?.rows.length ?? 0);

  if (data && data.ok && data.rows.length > 0 && page > pages) return <NotFound />;

  return (
    <BlogListingLayout
      lang={l}
      title={pagedTitle(staticPageTitle('blog-index', l), page, c.page)}
      h1={c.h1}
      intro={<p className="mh-lead m-0 max-w-[60ch]">{c.lead}</p>}
      crumbs={[
        { label: t('home', 'Home'), to: localizedPath(l, 'homepage') },
        { label: c.blog, to: blogIndexPath(l) },
      ]}
      current={null}
      listHeading={c.allArticles}
      rows={data ? data.rows : null}
      failed={!!data && !data.ok}
      page={page}
      pages={pages}
      pathFor={(n) => blogIndexPath(l, n)}
      featureNewest
    />
  );
};

export default BlogIndex;
