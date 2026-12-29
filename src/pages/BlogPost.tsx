import React, { useEffect, useState } from "react";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Calendar, Clock, ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import { translateUrlSlug } from "@/utils/urlSlugTranslator";
import { getSlugT } from "@/i18n";
import ChatArticleSlot from '@/components/chat/ChatArticleSlot';
import { chatMarker } from '@/components/chat/chatPages';
import SEOMeta from "@/components/SEOMeta";
import NotFound from "@/pages/NotFound";
import { articleDocumentTitle } from "../../middleware/titles";
import { blogLang, useBlogData } from "@/hooks/useBlogData";
import { localizedPath } from "../../middleware/slugs";
import { blogArticlePath, blogCategoryPath, blogIndexPath, relatedArticles, usableImage } from "../../middleware/blog";
import { blogCategoryCopy, blogCopy } from "../../middleware/labels/blogLabels";
import { articleCtaCopy, articleExtrasCopy, articleServiceSubs, articleSources, lastUpdatedDate } from "../../middleware/articleExtras";
import { ARTICLE_AUTHOR, authorCopy } from "../../middleware/author";
import { loadServiceSubsText, useServiceSubsText } from "@/lib/serviceSubsText";
import { loadToolsText, toolsOnPage, useToolsText } from "@/lib/tools";
import { articleTool } from "../../middleware/tools/articles";
import { toolPath } from "../../middleware/tools/slugs";
import { serverContentFor } from "@/lib/serverContent";
import PagePlaceholder from "@/components/PagePlaceholder";

interface Article {
  id: string;
  title: string;
  slug: string;
  content: string;
  excerpt: string;
  language: string;
  featured_image: string;
  featured_image_alt?: string;
  status: string;
  meta_title: string;
  meta_description: string;
  created_at: string;
  updated_at: string;
  author_id: string;
  author_name?: string | null;
  translation_id?: string;
}

/** Longest wait of an article for the texts of the lines below it. */
const LINES_WAIT_MS = 2000;

const BlogPost = () => {
  const { lang, slug } = useParams();
  const navigate = useNavigate();
  const { i18n, t } = useTranslation();
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(true);
  // missing: the data API answered that no such article exists (only this shows not-found + noindex).
  // loadFailed: the request itself failed (network, blocked by robots.txt for crawlers, server error).
  const [missing, setMissing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const location = useLocation();
  const currentLang = lang || i18n.language || 'en';
  // Category, breadcrumb and related articles come from the same categorised list as the Worker (rebuild Phase 2 item 8).
  const listLang = blogLang(currentLang);
  const { data: blogList } = useBlogData(listLang);
  // Service sub-pages that list this article as related (same as the Worker): their text file loads only then.
  const serviceSubIds = articleServiceSubs(article?.translation_id);
  const subText = useServiceSubsText(serviceSubIds.length > 0 ? listLang : '');
  // The live calculator of the topic, when the page names it as live (same as the Worker).
  const toolId = articleTool(article?.translation_id, toolsOnPage());
  const toolText = useToolsText(toolId ? listLang : '');
  
  // Get translated blog slug for current language
  const getBlogSlug = (langCode: string) => {
    const tForLang = getSlugT(langCode);
    return translateUrlSlug('blog', langCode, tForLang);
  };

  useEffect(() => {
    if (slug) {
      fetchArticle();
    }
  }, [slug, currentLang]);

  // Slug of the published translation in `language` of the article that has `otherSlug` in some other language.
  // Null only for a definite "none"; a failed request throws, so the caller does not mistake it for not-found.
  const findTranslation = async (otherSlug: string, language: string): Promise<string | null> => {
    const { data: source, error: sourceError } = await supabase
      .from('articles')
      .select('translation_id')
      .eq('slug', otherSlug)
      .eq('status', 'published')
      .not('translation_id', 'is', null)
      .limit(1)
      .maybeSingle();
    if (sourceError) throw sourceError;
    if (!source?.translation_id) return null;
    const { data: sibling, error: siblingError } = await supabase
      .from('articles')
      .select('slug')
      .eq('translation_id', source.translation_id)
      .eq('language', language)
      .eq('status', 'published')
      .limit(1)
      .maybeSingle();
    if (siblingError) throw siblingError;
    return sibling?.slug && sibling.slug !== otherSlug ? sibling.slug : null;
  };

  const fetchArticle = async () => {
    const asked = window.location.pathname;
    try {
      setLoading(true);
      setMissing(false);
      setLoadFailed(false);
      
      // 1. Fetch the current article. maybeSingle: no row is data null without an error, so `error` here always
      // means the request failed, never "no such article".
      const { data: currentArticle, error } = await supabase
        .from('articles')
        .select('*')
        .eq('slug', slug)
        .eq('language', currentLang)
        .eq('status', 'published')
        .limit(1)
        .maybeSingle();

      if (error) throw error;
      if (!currentArticle) {
        // Language switch on an article keeps the old language's slug (/de/blog/<en-slug>): follow the same article's
        // translation in this language when there is one, otherwise show not-found (review of rebuild Phase 2).
        const translated = await findTranslation(slug!, currentLang);
        if (translated) {
          navigate(`/${currentLang}/${getBlogSlug(currentLang)}/${translated}`, { replace: true });
          return;
        }
        // A definite "no such article": the not-found page (the Worker answers 404 when seo.strict_404 is on); it
        // no longer redirects to the blog index (rebuild Phase 2 item 1).
        setArticle(null);
        setMissing(true);
        return;
      }
      // With the calculator line or the assistant on, the texts of the lines above the assistant come first, so that they
      // are there when the article appears and nothing below them moves.
      const tool = articleTool(currentArticle.translation_id, toolsOnPage());
      if (tool || chatMarker()) {
        const lines = [
          tool && loadToolsText(blogLang(currentLang)),
          articleServiceSubs(currentArticle.translation_id).length > 0 && loadServiceSubsText(blogLang(currentLang)),
        ];
        await Promise.race([Promise.allSettled(lines), new Promise((done) => setTimeout(done, LINES_WAIT_MS))]);
        // Another article was opened in the meantime.
        if (window.location.pathname !== asked) return;
      }
      setArticle(currentArticle);
      // Head tags (hreflang, canonical, JSON-LD) come from the Worker only (rebuild Phase 2 item 2).
    } catch (error) {
      // The request failed (Googlebot obeys robots.txt and could not load /rest/v1/articles; or a network or
      // server error). That is not "no such article": keep the Worker's article and never set noindex here.
      console.error('Error fetching article:', error);
      setArticle(null);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <PagePlaceholder>
      <div className="min-h-screen bg-white">
        <div className="pt-14 pb-16 container-custom mx-auto px-4">
          <div className="max-w-3xl mx-auto space-y-8">
            <div className="h-8 w-32 bg-mh-desk rounded-[8px] motion-safe:animate-pulse" />
            <div className="h-12 w-3/4 bg-mh-desk rounded-[8px] motion-safe:animate-pulse" />
            <div className="h-96 w-full bg-mh-desk rounded-[10px] motion-safe:animate-pulse" />
            <div className="space-y-4">
              <div className="h-4 w-full bg-mh-desk rounded-[4px] motion-safe:animate-pulse" />
              <div className="h-4 w-full bg-mh-desk rounded-[4px] motion-safe:animate-pulse" />
              <div className="h-4 w-2/3 bg-mh-desk rounded-[4px] motion-safe:animate-pulse" />
            </div>
          </div>
        </div>
      </div>
      </PagePlaceholder>
    );
  }

  if (missing) return <NotFound />;
  if (loadFailed) {
    const serverHtml = serverContentFor(location.pathname);
    return (
      <div className="min-h-screen bg-white">
        <div className="pt-14 pb-16 container-custom mx-auto px-4">
          <div className="max-w-3xl mx-auto">
            {serverHtml ? (
              <div className="prose prose-lg prose-blue max-w-none" dangerouslySetInnerHTML={{ __html: serverHtml }} />
            ) : (
              <div role="alert" className="py-16 text-center">
                <p className="text-lg text-mh-slate">{t('mh_blog_load_failed', 'This article could not be loaded. Please check your connection and try again.')}</p>
                <Button className="mt-6 min-h-[44px] rounded-[8px] font-bold" onClick={() => fetchArticle()}>
                  {t('mh_try_again', 'Try again')}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
  if (!article) return null;

  const copy = blogCopy(listLang);
  const listRow = blogList?.rows.find((r) => r.slug === article.slug);
  const category = listRow?.category ?? null;
  const categoryName = category ? blogCategoryCopy(listLang, category).name : null;
  const related = listRow && blogList ? relatedArticles(blogList.rows, listRow) : [];
  const heroImage = usableImage(article.featured_image);
  // Phase 5.5 (SEO work order 2026-12-15): same as the Worker HTML (middleware/articleExtras.ts).
  const tr = (key: string, fallback: string) => t(key, fallback);
  const extras = articleExtrasCopy(tr);
  const updatedDay = lastUpdatedDate(article.created_at, article.updated_at);
  const sources = articleSources(article.content);
  const cta = articleCtaCopy(tr);

  return (
    <div className="min-h-screen bg-white">
      <SEOMeta title={articleDocumentTitle(article)} />
      
      <article className="pt-14 pb-16">
        <div className="container-custom mx-auto px-4">
          <div className="max-w-3xl mx-auto">
            <nav aria-label={t('mh_breadcrumb', 'Breadcrumb')} className="mb-4">
              <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-mh-muted">
                <li><Link to={localizedPath(listLang, 'homepage')} className="text-mh-muted transition-colors hover:text-mh-teal underline-offset-4 hover:underline">{t('home', 'Home')}</Link></li>
                <li aria-hidden="true">/</li>
                <li><Link to={blogIndexPath(listLang)} className="text-mh-muted transition-colors hover:text-mh-teal underline-offset-4 hover:underline">{copy.blog}</Link></li>
                {category && categoryName && (
                  <>
                    <li aria-hidden="true">/</li>
                    <li><Link to={blogCategoryPath(listLang, category)} className="text-mh-muted transition-colors hover:text-mh-teal underline-offset-4 hover:underline">{categoryName}</Link></li>
                  </>
                )}
                <li aria-hidden="true">/</li>
                <li aria-current="page" className="font-semibold text-mh-graphite">{article.title}</li>
              </ol>
            </nav>

            <Button 
              variant="ghost" 
              className="mb-8 -ml-1 h-11 px-1 rounded-[8px] font-bold text-mh-teal hover:bg-transparent hover:text-mh-teal-hover hover:underline underline-offset-4 transition-colors"
              onClick={() => navigate(`/${currentLang}/${getBlogSlug(currentLang)}`)}
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4 mr-2" />
              {t('blog_back_to_blog', 'Back to Blog')}
            </Button>

            <div className="space-y-6 mb-8">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-mh-muted">
                <span className="flex items-center font-mono tabular-nums">
                  <Calendar aria-hidden="true" className="h-4 w-4 mr-1.5 text-mh-teal" />
                  {new Date(article.created_at).toLocaleDateString(listLang, { year: 'numeric', month: 'long', day: 'numeric' })}
                </span>
                {/* Add reading time calculation here if desired */}
                <span className="flex items-center font-mono tabular-nums">
                  <Clock aria-hidden="true" className="h-4 w-4 mr-1.5 text-mh-teal" />
                  {t('mh_blog_min_read', '{{n}} min read', { n: Math.max(1, Math.ceil(article.content.replace(/<[^>]*>/g, '').split(' ').length / 200)) })}
                </span>
                {updatedDay && (
                  <span className="font-mono tabular-nums">
                    {extras.lastUpdated}: <time dateTime={article.updated_at}>{new Date(article.updated_at).toLocaleDateString(listLang, { year: 'numeric', month: 'long', day: 'numeric' })}</time>
                  </span>
                )}
                {article.author_name ? (
                  <span className="font-semibold text-mh-slate">{copy.writtenBy} {article.author_name}</span>
                ) : (
                  <span className="text-mh-slate">
                    {copy.writtenBy}{' '}
                    <a href={ARTICLE_AUTHOR.linkedin} rel="author noopener" target="_blank" className="font-semibold text-mh-teal underline-offset-4 hover:underline">{ARTICLE_AUTHOR.name}</a>
                  </span>
                )}
              </div>
              {category && categoryName && (
                <p className="text-sm text-mh-muted">
                  {copy.topic}: <Link to={blogCategoryPath(listLang, category)} className="inline-flex items-center rounded-full bg-mh-tint px-3 py-1 font-semibold text-mh-teal-hover no-underline transition-colors hover:bg-[#BAE6FD] hover:underline underline-offset-4">{categoryName}</Link>
                </p>
              )}

              <h1 className="text-4xl md:text-5xl font-extrabold tracking-[-0.025em] text-mh-graphite leading-[1.1]">
                {article.title}
              </h1>
            </div>

            {heroImage && (
              <div className="mb-10 rounded-[10px] overflow-hidden border border-mh-rule bg-mh-desk">
                <img 
                  src={heroImage} 
                  alt={article.featured_image_alt || article.title} 
                  width={1280}
                  height={720}
                  decoding="async"
                  className="w-full h-auto object-cover"
                />
              </div>
            )}

            <div 
              className="prose prose-lg prose-blue max-w-none"
              dangerouslySetInnerHTML={{ __html: article.content }}
            />

            {!article.author_name && (
              <aside className="article-author mt-12 rounded-[10px] border border-mh-rule bg-mh-paper p-6">
                <h2 className="m-0 text-[20px] font-extrabold tracking-[-0.02em] text-mh-graphite">{authorCopy(listLang).about}</h2>
                <p className="mt-3 mb-3 text-[16px] leading-[1.55] text-mh-slate">{authorCopy(listLang).bio}</p>
                <a href={ARTICLE_AUTHOR.linkedin} rel="author noopener" target="_blank" className="inline-flex min-h-[44px] items-center font-semibold text-mh-teal underline-offset-4 hover:underline">{authorCopy(listLang).profile}</a>
              </aside>
            )}

            {sources.length > 0 && (
              <section className="article-sources mt-12 border-t border-mh-rule pt-8">
                <h2 className="m-0 text-[22px] font-extrabold tracking-[-0.02em] text-mh-graphite">{extras.sources}</h2>
                <ol className="mt-4 pl-5 space-y-2 text-[15px] leading-[1.5] text-mh-slate">
                  {sources.map((x) => (
                    <li key={x.href} className="[overflow-wrap:anywhere]">
                      {x.publisher && <>{x.publisher}, </>}
                      {x.title && <><cite>{x.title}</cite>, </>}
                      <a href={x.href} rel="noopener" hrefLang={x.hreflang} className="text-mh-teal underline-offset-4 hover:underline">{x.href}</a>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <aside className="article-cta mt-12 rounded-[10px] bg-mh-graphite p-6 sm:p-8 text-white">
              <h2 className="m-0 text-[22px] sm:text-[26px] font-extrabold tracking-[-0.02em] leading-tight text-white">{cta.heading}</h2>
              <p className="mt-3 mb-5 text-[16px] leading-[1.55] text-[#E2E8F0]">{cta.text}</p>
              {subText && serviceSubIds.some((id) => subText[id]) && (
                <p className="article-services mt-0 mb-5 text-[16px] leading-[1.55] text-[#E2E8F0]">
                  {extras.relatedServices}:{' '}
                  {serviceSubIds.filter((id) => subText[id]).map((id, i) => (
                    <React.Fragment key={id}>{i > 0 && ', '}<Link to={localizedPath(listLang, 'service-sub', id)} className="font-semibold text-white underline underline-offset-2 hover:text-mh-teal">{subText[id].name}</Link></React.Fragment>
                  ))}
                </p>
              )}
              {toolId && toolText && (
                <p className="article-services mt-0 mb-5 text-[16px] leading-[1.55] text-[#E2E8F0]">
                  {toolText.ui.article}: <Link to={toolPath(listLang, toolId)} className="font-semibold text-white underline underline-offset-2 hover:text-mh-teal">{toolText.tools[toolId].name}</Link>
                </p>
              )}
              <Link to={localizedPath(listLang, 'quote')} className="inline-flex items-center min-h-[44px] rounded-[8px] bg-mh-teal px-5 font-bold text-white no-underline transition-colors hover:bg-mh-teal-hover">
                {cta.button}<ArrowRight aria-hidden="true" className="h-4 w-4 ml-2" />
              </Link>
            </aside>

            <ChatArticleSlot key={article.id} />

            {related.length > 0 && (
              <section className="mt-14 rounded-[10px] border border-mh-rule bg-mh-paper p-5 sm:p-8">
                <h2 className="m-0 text-[24px] sm:text-[28px] font-extrabold tracking-[-0.02em] leading-tight text-mh-graphite">{copy.related}</h2>
                <ul className="list-none m-0 mt-5 p-0 grid gap-3 sm:grid-cols-2">
                  {related.map((r) => (
                    <li key={r.slug} className="flex"><Link to={blogArticlePath(listLang, r.slug)} className="group flex flex-1 items-start justify-between gap-3 min-h-[44px] rounded-[10px] border border-mh-rule bg-white p-4 text-[16px] leading-[1.4] font-semibold text-mh-graphite no-underline cursor-pointer transition-[border-color,box-shadow,color] duration-200 hover:border-mh-teal hover:text-mh-teal hover:shadow-[0_10px_30px_-14px_rgba(3,105,161,0.35)] [overflow-wrap:anywhere]">{r.title}<ArrowRight aria-hidden="true" className="h-4 w-4 mt-1 shrink-0 text-mh-teal transition-transform duration-200 motion-safe:group-hover:translate-x-0.5" /></Link></li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </article>
    </div>
  );
};

export default BlogPost;
