import React, { useMemo } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import NotFound from '@/pages/NotFound';
import { BlogListingLayout } from '@/components/blog/BlogListingLayout';
import { blogLang, useBlogData } from '@/hooks/useBlogData';
import { CATEGORY_SERVICE, blogCategoryPath, blogIndexPath, isBlogCategory, pageCount, parseBlogPage } from '../../middleware/blog';
import { blogCategoryCopy, blogCategoryTitle, blogCopy } from '../../middleware/labels/blogLabels';
import { localizedPath } from '../../middleware/slugs';
import { pagedTitle, withBrand } from '../../middleware/titles';
import { topicMaterialLinks } from '../../middleware/labels/blogTopicSeo';
import { MATERIALS_NAV } from '../../middleware/nav';
import { useMaterialsText } from '@/lib/materialsText';

/**
 * Blog category page /{lang}/{blog}/category/<slug>?page=N (rebuild Phase 2 item 8): introduction of the topic,
 * link to the matching service page, every article of the topic, 18 per page. Same H1, H2s and links as the Worker
 * (middleware/renderers/blogCategory.ts). Unknown category slugs show the not-found page (the Worker answers 404).
 */
const BlogCategory = () => {
  const { lang, category } = useParams();
  const { search } = useLocation();
  const { t } = useTranslation();
  const l = blogLang(lang);
  const valid = !!category && isBlogCategory(category);
  const { data } = useBlogData(l);
  const materialTexts = useMaterialsText(l);
  const rows = useMemo(() => (data && valid ? data.rows.filter((r) => r.category === category) : null), [data, valid, category]);

  if (!valid) return <NotFound />;
  const cat = category;
  const c = blogCopy(l);
  const copy = blogCategoryCopy(l, cat);
  const { page } = parseBlogPage(search);
  const pages = pageCount(rows?.length ?? 0);
  // same target as middleware/renderers/blogCategory.ts categoryServicePath (casting: the services index)
  const serviceId = CATEGORY_SERVICE[cat];
  const service = serviceId ? localizedPath(l, 'service-detail', serviceId) : localizedPath(l, 'services-index');
  if (data && data.ok && page > pages) return <NotFound />;
  // Same links as the Worker HTML (SEO audit Phase 5.6): materials hub and the topic's material pages.
  const mats = topicMaterialLinks(l, cat, t(MATERIALS_NAV.key, MATERIALS_NAV.label), (slug) => materialTexts?.materials[slug]?.name ?? slug);

  return (
    <BlogListingLayout
      lang={l}
      title={pagedTitle(withBrand(blogCategoryTitle(l, cat)), page, c.page)}
      h1={copy.name}
      intro={
        <div className="flex flex-col gap-4 max-w-[68ch] text-[17px] leading-[1.6] text-mh-slate">
          {copy.intro.map((para, i) => <p key={i} className="m-0">{para}</p>)}
          <p className="m-0"><Link to={service} className="mh-link font-semibold">{copy.service}</Link></p>
          <p className="m-0">
            <Link to={mats.hub.href} className="mh-link font-semibold">{mats.hub.label}</Link>:{' '}
            {mats.items.map((m, i) => (
              <React.Fragment key={m.href}>{i > 0 ? ', ' : ''}<Link to={m.href} className="mh-link">{m.label}</Link></React.Fragment>
            ))}
          </p>
        </div>
      }
      crumbs={[
        { label: t('home', 'Home'), to: localizedPath(l, 'homepage') },
        { label: c.blog, to: blogIndexPath(l) },
        { label: copy.name, to: blogCategoryPath(l, cat) },
      ]}
      current={cat}
      listHeading={c.inTopic}
      rows={rows}
      failed={!!data && !data.ok}
      page={page}
      pages={pages}
      pathFor={(n) => blogCategoryPath(l, cat, n)}
      featureNewest={false}
    />
  );
};

export default BlogCategory;
