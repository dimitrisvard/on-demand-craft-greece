import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { LANGUAGES, type Lang } from '../../middleware/types';
import {
  BLOG_LIST_SELECT, englishIndexFromRows, loadBlogData, type BlogData, type BlogListRow,
} from '../../middleware/blog';

/** A supported language code, English otherwise. */
export function blogLang(lang: string | undefined): Lang {
  return (LANGUAGES as readonly string[]).includes(lang ?? '') ? (lang as Lang) : 'en';
}

/**
 * The published articles of a language with their categories, newest first: the same query and the same category
 * rules as the Worker (middleware/blog.ts BLOG_LIST_QUERY / BLOG_EN_INDEX_QUERY), so the visible list, its pages and
 * the crawler HTML list the same articles in the same order (rebuild Phase 2 item 8).
 */
export function useBlogData(lang: Lang): { data: BlogData | null; loading: boolean } {
  const [data, setData] = useState<BlogData | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    const fetchList = async (): Promise<BlogListRow[] | null> => {
      const { data: rows, error } = await supabase
        .from('articles')
        .select(BLOG_LIST_SELECT)
        .eq('language', lang)
        .eq('status', 'published')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(1000);
      return error || !rows ? null : (rows as unknown as BlogListRow[]);
    };
    const fetchEnIndex = async () => {
      const { data: rows, error } = await supabase
        .from('articles')
        .select('translation_id,slug')
        .eq('language', 'en')
        .eq('status', 'published')
        .not('translation_id', 'is', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(1000);
      return error || !rows ? null : englishIndexFromRows(rows as Array<{ translation_id: string | null; slug: string }>);
    };
    loadBlogData(lang, fetchList, fetchEnIndex).then((d) => { if (!cancelled) setData(d); });
    return () => { cancelled = true; };
  }, [lang]);

  return { data, loading: data === null };
}
