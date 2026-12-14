import React from 'react';
import { Link } from 'react-router-dom';
import { Search as SearchIcon } from 'lucide-react';
import type { Lang } from '../../../middleware/types';
import {
  BLOG_CATEGORIES, blogArticlePath, blogCategoryPath, blogIndexPath, pageNumbers, usableImage,
  type BlogCategory, type CategorisedRow,
} from '../../../middleware/blog';
import { blogCategoryCopy, blogCopy } from '../../../middleware/labels/blogLabels';

// Blog listing parts (rebuild Phase 2 item 8, mockup "Blog"): breadcrumb, topic links, the featured article, the
// ruled article rows, pagination and the title search. Labels come from middleware/labels/blogLabels.ts, shared with
// the Worker renderers (middleware/renderers/blogIndex.ts, blogCategory.ts), so link texts and headings match.

export interface Crumb { label: string; to: string }

/** Breadcrumb trail; the last item is the current page. */
export function MhBreadcrumbs({ items, label }: { items: Crumb[]; label: string }) {
  return (
    <nav aria-label={label}>
      <ol className="list-none m-0 p-0 flex flex-wrap items-center gap-x-2 text-[15px]">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={c.to} className="inline-flex items-center gap-2 min-h-[44px]">
              {last
                ? <span aria-current="page" className="font-semibold text-mh-graphite">{c.label}</span>
                : <><Link to={c.to} className="text-mh-muted no-underline hover:text-mh-teal hover:underline underline-offset-4">{c.label}</Link><span aria-hidden="true" className="text-mh-muted">/</span></>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** The blog index and the five category pages as links; the current one is filled. */
export function BlogTopicNav({ lang, current }: { lang: Lang; current: BlogCategory | null }) {
  const c = blogCopy(lang);
  const items = [
    { to: blogIndexPath(lang), label: c.allTopics, on: current === null },
    ...BLOG_CATEGORIES.map((cat) => ({ to: blogCategoryPath(lang, cat), label: blogCategoryCopy(lang, cat).name, on: current === cat })),
  ];
  return (
    <nav aria-label={c.topics}>
      <ul className="list-none -m-1 p-1 flex gap-2 overflow-x-auto sm:m-0 sm:p-0 sm:flex-wrap sm:overflow-visible">
        {items.map((i) => (
          <li key={i.to} className="shrink-0">
            <Link
              to={i.to}
              aria-current={i.on ? 'page' : undefined}
              className={`inline-flex items-center min-h-[44px] px-[14px] rounded-[4px] border-[1.5px] border-mh-graphite text-[15px] font-bold no-underline whitespace-nowrap ${i.on ? 'bg-mh-graphite text-white' : 'bg-white text-mh-graphite hover:bg-mh-desk'}`}
            >
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Image of a row: the article's own picture when it is usable, else a typographic tile (silo, or title + silo). */
function ArticleVisual({ row, lang, large = false }: { row: CategorisedRow; lang: Lang; large?: boolean }) {
  const img = usableImage(row.featured_image);
  const silo = blogCategoryCopy(lang, row.category).name;
  if (img) {
    // width/height reserve a 16:9 box before the picture arrives (no layout shift); CSS sizes it.
    return <img src={img} alt="" width={large ? 1280 : 640} height={large ? 720 : 360} loading="lazy" decoding="async"
      className={`block w-full h-full object-cover ${large ? '' : 'aspect-video'}`} />;
  }
  // The large tile shows the topic only: the title is the H2 right beside (or below) it.
  return (
    <div aria-hidden="true" className={`mh-desk w-full h-full flex flex-col justify-end border-l-[3px] border-l-mh-teal ${large ? 'p-8' : 'p-2'}`}>
      <span className={large
        ? 'font-display font-bold text-[clamp(26px,2.6vw,36px)] leading-[1.05] text-mh-graphite [hyphens:auto] [overflow-wrap:anywhere]'
        : 'text-[12px] leading-[15px] font-semibold text-mh-muted'}>{silo}</span>
    </div>
  );
}

/** The newest article of the listing (page 1): large tile, H2 title, excerpt. */
export function BlogFeatured({ lang, row }: { lang: Lang; row: CategorisedRow }) {
  const c = blogCopy(lang);
  return (
    <Link to={blogArticlePath(lang, row.slug)} className="flex flex-wrap no-underline text-mh-graphite border-[1.5px] border-mh-graphite group">
      <div className={`flex-[1_1_420px] min-h-[240px] lg:min-h-[320px] ${usableImage(row.featured_image) ? '' : 'hidden sm:block'}`}><ArticleVisual row={row} lang={lang} large /></div>
      <div className="flex-[1_1_420px] min-w-0 flex flex-col gap-4 p-6 sm:p-9">
        <p className="m-0 text-[15px] font-bold">{c.latest}, {blogCategoryCopy(lang, row.category).name}</p>
        <h2 className="mh-h2 group-hover:text-mh-teal">{row.title}</h2>
        {row.excerpt && <p className="m-0 text-[17px] leading-[1.6] max-w-[68ch]">{row.excerpt}</p>}
        <span className="mh-link self-start mt-auto">{c.read}</span>
      </div>
    </Link>
  );
}

/** Ruled rows: tile, title, silo, read link. Same order as the Worker list. */
export function BlogArticleRows({ lang, rows }: { lang: Lang; rows: readonly CategorisedRow[] }) {
  const c = blogCopy(lang);
  return (
    <ol className="mh-ruled">
      {rows.map((r) => (
        <li key={r.slug}>
          <Link to={blogArticlePath(lang, r.slug)} className="flex items-center gap-4 sm:gap-6 py-4 no-underline text-mh-graphite group">
            <span className="shrink-0 w-[96px] h-[54px] sm:w-[128px] sm:h-[72px] overflow-hidden"><ArticleVisual row={r} lang={lang} /></span>
            <span className="flex-1 min-w-0 flex flex-col gap-1">
              <span className="font-semibold text-[17px] sm:text-[18px] leading-[1.35] group-hover:text-mh-teal [overflow-wrap:anywhere]">{r.title}</span>
              {/* the typographic tile already shows the topic; keep it for screen readers after the title */}
              <span className={usableImage(r.featured_image) ? 'mh-small mh-muted' : 'sr-only'}>{blogCategoryCopy(lang, r.category).name}</span>
            </span>
            <span aria-hidden="true" className="mh-link text-[16px] shrink-0 hidden md:inline">{c.read}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

/** Previous, page numbers, next. pathFor(n) is the address of page n (same links as the Worker). */
export function BlogPagination({ lang, page, pages, pathFor }: { lang: Lang; page: number; pages: number; pathFor: (n: number) => string }) {
  if (pages <= 1) return null;
  const c = blogCopy(lang);
  const box = 'inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-3 rounded-[4px] text-[16px] font-semibold no-underline';
  return (
    <nav aria-label={c.pages}>
      <ul className="list-none m-0 p-0 flex flex-wrap items-center gap-2">
        {page > 1 && <li><Link to={pathFor(page - 1)} rel="prev" className={`${box} border-[1.5px] border-mh-graphite text-mh-graphite hover:bg-mh-desk`}>{c.previous}</Link></li>}
        {pageNumbers(page, pages).map((n, i) => (
          <li key={`${n}-${i}`}>
            {n === 'gap'
              ? <span className={`${box} text-mh-muted`} aria-hidden="true">…</span>
              : n === page
                ? <span aria-current="page" className={`${box} bg-mh-graphite text-white`}><span className="sr-only">{c.page} </span>{n}</span>
                : <Link to={pathFor(n)} className={`${box} text-mh-graphite hover:bg-mh-desk`}><span className="sr-only">{c.page} </span>{n}</Link>}
          </li>
        ))}
        {page < pages && <li><Link to={pathFor(page + 1)} rel="next" className={`${box} border-[1.5px] border-mh-graphite text-mh-graphite hover:bg-mh-desk`}>{c.next}</Link></li>}
      </ul>
    </nav>
  );
}

/** Search box over the article titles of the listing (client side). */
export function BlogSearch({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder: string }) {
  return (
    <div className="relative flex-[1_1_280px] max-w-[380px]">
      <label htmlFor="blog-search" className="sr-only">{label}</label>
      <SearchIcon aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-[18px] w-[18px] text-mh-muted" />
      <input
        id="blog-search"
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-h-[48px] pl-10 pr-3 rounded-[4px] border border-mh-control bg-white text-[16px] text-mh-graphite placeholder:text-mh-muted"
      />
    </div>
  );
}

/** Articles whose title contains every word of the query (case and accents ignored). */
export function matchTitles<T extends { title: string }>(rows: readonly T[], query: string): T[] {
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rows];
  return rows.filter((r) => { const t = norm(r.title); return words.every((w) => t.includes(w)); });
}
