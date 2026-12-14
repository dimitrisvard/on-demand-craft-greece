import React, { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Calendar, Clock, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import { translateUrlSlug } from "@/utils/urlSlugTranslator";
import { getSlugT } from "@/i18n";
import SEOMeta from "@/components/SEOMeta";
import NotFound from "@/pages/NotFound";
import { articleDocumentTitle } from "../../middleware/titles";
import { blogLang, useBlogData } from "@/hooks/useBlogData";
import { localizedPath } from "../../middleware/slugs";
import { blogArticlePath, blogCategoryPath, blogIndexPath, relatedArticles, usableImage } from "../../middleware/blog";
import { blogCategoryCopy, blogCopy } from "../../middleware/labels/blogLabels";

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

const BlogPost = () => {
  const { lang, slug } = useParams();
  const navigate = useNavigate();
  const { i18n, t } = useTranslation();
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const currentLang = lang || i18n.language || 'en';
  // Category, breadcrumb and related articles come from the same categorised list as the Worker (rebuild Phase 2 item 8).
  const listLang = blogLang(currentLang);
  const { data: blogList } = useBlogData(listLang);
  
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
  const findTranslation = async (otherSlug: string, language: string): Promise<string | null> => {
    try {
      const { data: source } = await supabase
        .from('articles')
        .select('translation_id')
        .eq('slug', otherSlug)
        .eq('status', 'published')
        .not('translation_id', 'is', null)
        .limit(1)
        .maybeSingle();
      if (!source?.translation_id) return null;
      const { data: sibling } = await supabase
        .from('articles')
        .select('slug')
        .eq('translation_id', source.translation_id)
        .eq('language', language)
        .eq('status', 'published')
        .limit(1)
        .maybeSingle();
      return sibling?.slug && sibling.slug !== otherSlug ? sibling.slug : null;
    } catch {
      return null;
    }
  };

  const fetchArticle = async () => {
    try {
      setLoading(true);
      
      // 1. Fetch the current article
      const { data: currentArticle, error } = await supabase
        .from('articles')
        .select('*')
        .eq('slug', slug)
        .eq('language', currentLang)
        .eq('status', 'published')
        .single();

      if (error || !currentArticle) {
        // Language switch on an article keeps the old language's slug (/de/blog/<en-slug>): follow the same article's
        // translation in this language when there is one, otherwise show not-found (review of rebuild Phase 2).
        const translated = await findTranslation(slug!, currentLang);
        if (translated) {
          navigate(`/${currentLang}/${getBlogSlug(currentLang)}/${translated}`, { replace: true });
          return;
        }
        throw error ?? new Error('Article not found');
      }
      setArticle(currentArticle);

      setMissing(false);
      // Head tags (hreflang, canonical, JSON-LD) come from the Worker only (rebuild Phase 2 item 2).
    } catch (error) {
      console.error('Error fetching article:', error);
      // A missing article shows the not-found page (the Worker answers 404 when seo.strict_404 is on); it no
      // longer redirects to the blog index (rebuild Phase 2 item 1).
      setArticle(null);
      setMissing(true);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-white">
        <div className="pt-14 pb-16 container-custom mx-auto px-4">
          <div className="max-w-3xl mx-auto space-y-8">
            <div className="h-8 w-32 bg-gray-100 rounded animate-pulse" />
            <div className="h-12 w-3/4 bg-gray-100 rounded animate-pulse" />
            <div className="h-96 w-full bg-gray-100 rounded animate-pulse" />
            <div className="space-y-4">
              <div className="h-4 w-full bg-gray-100 rounded animate-pulse" />
              <div className="h-4 w-full bg-gray-100 rounded animate-pulse" />
              <div className="h-4 w-2/3 bg-gray-100 rounded animate-pulse" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (missing) return <NotFound />;
  if (!article) return null;

  const copy = blogCopy(listLang);
  const listRow = blogList?.rows.find((r) => r.slug === article.slug);
  const category = listRow?.category ?? null;
  const categoryName = category ? blogCategoryCopy(listLang, category).name : null;
  const related = listRow && blogList ? relatedArticles(blogList.rows, listRow) : [];
  const heroImage = usableImage(article.featured_image);

  return (
    <div className="min-h-screen bg-white">
      <SEOMeta title={articleDocumentTitle(article)} />
      
      <article className="pt-14 pb-16">
        <div className="container-custom mx-auto px-4">
          <div className="max-w-3xl mx-auto">
            <nav aria-label={t('mh_breadcrumb', 'Breadcrumb')} className="mb-4">
              <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                <li><Link to={localizedPath(listLang, 'homepage')} className="hover:text-primary underline-offset-4 hover:underline">{t('home', 'Home')}</Link></li>
                <li aria-hidden="true">/</li>
                <li><Link to={blogIndexPath(listLang)} className="hover:text-primary underline-offset-4 hover:underline">{copy.blog}</Link></li>
                {category && categoryName && (
                  <>
                    <li aria-hidden="true">/</li>
                    <li><Link to={blogCategoryPath(listLang, category)} className="hover:text-primary underline-offset-4 hover:underline">{categoryName}</Link></li>
                  </>
                )}
                <li aria-hidden="true">/</li>
                <li aria-current="page" className="text-gray-900">{article.title}</li>
              </ol>
            </nav>

            <Button 
              variant="ghost" 
              className="mb-8 pl-0 hover:pl-0 hover:bg-transparent hover:text-primary transition-colors"
              onClick={() => navigate(`/${currentLang}/${getBlogSlug(currentLang)}`)}
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              {t('blog_back_to_blog', 'Back to Blog')}
            </Button>

            <div className="space-y-6 mb-8">
              <div className="flex items-center space-x-4 text-sm text-muted-foreground">
                <span className="flex items-center">
                  <Calendar className="h-4 w-4 mr-1" />
                  {new Date(article.created_at).toLocaleDateString(listLang, { year: 'numeric', month: 'long', day: 'numeric' })}
                </span>
                {/* Add reading time calculation here if desired */}
                <span className="flex items-center">
                  <Clock className="h-4 w-4 mr-1" />
                  {t('mh_blog_min_read', '{{n}} min read', { n: Math.max(1, Math.ceil(article.content.replace(/<[^>]*>/g, '').split(' ').length / 200)) })}
                </span>
                {article.author_name && (
                  <span>{copy.writtenBy} {article.author_name}</span>
                )}
              </div>
              {category && categoryName && (
                <p className="text-sm text-muted-foreground">
                  {copy.topic}: <Link to={blogCategoryPath(listLang, category)} className="text-primary underline underline-offset-4">{categoryName}</Link>
                </p>
              )}

              <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-gray-900 leading-tight">
                {article.title}
              </h1>
            </div>

            {heroImage && (
              <div className="mb-10 rounded-xl overflow-hidden shadow-md">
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

            {related.length > 0 && (
              <section className="prose prose-lg prose-blue max-w-none mt-12">
                <h2>{copy.related}</h2>
                <ul>
                  {related.map((r) => (
                    <li key={r.slug}><Link to={blogArticlePath(listLang, r.slug)}>{r.title}</Link></li>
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
