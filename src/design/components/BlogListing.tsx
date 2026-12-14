import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, ChevronRight, Search as SearchIcon } from 'lucide-react';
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
      <ol className="list-none m-0 p-0 flex flex-wrap items-center gap-x-1.5 text-[14px] text-mh-muted">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={c.to} className="inline-flex items-center gap-1.5 min-h-[44px]">
              {last
                ? <span aria-current="page" className="font-semibold text-mh-graphite">{c.label}</span>
                : <><Link to={c.to} className="text-mh-muted no-underline transition-colors duration-200 hover:text-mh-teal hover:underline underline-offset-4">{c.label}</Link><ChevronRight aria-hidden="true" className="w-3.5 h-3.5 shrink-0 text-[#64748B]" /></>}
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
              className={`inline-flex items-center min-h-[44px] px-4 rounded-full border text-[15px] font-semibold no-underline whitespace-nowrap transition-colors duration-200 ${i.on ? 'bg-mh-graphite border-mh-graphite text-white' : 'bg-white border-mh-rule-strong text-mh-graphite hover:border-mh-teal hover:text-mh-teal'}`}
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
      className={`block w-full h-full object-cover bg-mh-rule ${large ? '' : 'aspect-video'}`} />;
  }
  // The large tile shows the topic only: the title is the H2 right beside (or below) it.
  return (
    <div aria-hidden="true" className={`w-full h-full flex flex-col justify-end sm:justify-between gap-2 bg-gradient-to-br from-mh-tint to-mh-desk ${large ? 'p-8' : 'p-2 sm:p-4'}`}>
      <span className={`place-items-center rounded-[8px] bg-white text-mh-teal ${large ? 'grid w-[46px] h-[46px]' : 'hidden sm:grid sm:w-10 sm:h-10'}`}>
        <BookOpen className={large ? 'w-6 h-6' : 'w-5 h-5'} />
      </span>
      <span className={large
        ? 'font-display font-extrabold tracking-[-0.02em] text-[clamp(26px,2.6vw,36px)] leading-[1.05] text-mh-graphite [hyphens:auto] [overflow-wrap:anywhere]'
        : 'text-[11px] leading-[14px] sm:text-[14px] sm:leading-[18px] font-bold text-mh-graphite [overflow-wrap:anywhere]'}>{silo}</span>
    </div>
  );
}

/** The newest article of the listing (page 1): large tile, H2 title, excerpt. */
export function BlogFeatured({ lang, row }: { lang: Lang; row: CategorisedRow }) {
  const c = blogCopy(lang);
  return (
    <Link to={blogArticlePath(lang, row.slug)} className="mh-card mh-card-link flex flex-wrap overflow-hidden no-underline text-mh-graphite group">
      <div className={`flex-[1_1_420px] min-h-[240px] max-h-[440px] lg:min-h-[320px] overflow-hidden ${usableImage(row.featured_image) ? '' : 'hidden sm:block'}`}><ArticleVisual row={row} lang={lang} large /></div>
      <div className="flex-[1_1_420px] min-w-0 flex flex-col gap-4 p-6 sm:p-9">
        <p className="m-0 self-start inline-flex items-center gap-2 rounded-full bg-mh-tint px-3 py-1.5 text-[13px] leading-[18px] font-bold text-mh-teal-hover">
          <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-mh-teal shrink-0" />
          <span>{c.latest}, {blogCategoryCopy(lang, row.category).name}</span>
        </p>
        <h2 className="mh-h2 transition-colors duration-200 group-hover:text-mh-teal">{row.title}</h2>
        {row.excerpt && <p className="m-0 text-[17px] leading-[1.6] max-w-[68ch] text-mh-slate">{row.excerpt}</p>}
        <span className="mh-link self-start mt-auto inline-flex items-center gap-1.5 group-hover:underline underline-offset-4">{c.read}<ArrowRight aria-hidden="true" className="w-4 h-4" /></span>
      </div>
    </Link>
  );
}

/** Article cards: tile, title, silo, read link. Same order as the Worker list. Compact rows on phones, a grid of
 * cards from 640px. */
export function BlogArticleRows({ lang, rows }: { lang: Lang; rows: readonly CategorisedRow[] }) {
  const c = blogCopy(lang);
  return (
    <ol className="list-none m-0 p-0 grid gap-3 sm:gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((r) => (
        <li key={r.slug} className="flex">
          <Link to={blogArticlePath(lang, r.slug)} className="mh-card mh-card-link flex-1 min-w-0 overflow-hidden flex items-center gap-4 p-3 sm:flex-col sm:items-stretch sm:gap-0 sm:p-0 no-underline text-mh-graphite group">
            <span className="shrink-0 w-[104px] h-[59px] rounded-[6px] sm:rounded-none sm:w-full sm:h-auto sm:aspect-video overflow-hidden border-b-0 sm:border-b sm:border-mh-rule"><ArticleVisual row={r} lang={lang} /></span>
            <span className="flex-1 min-w-0 flex flex-col gap-2 sm:p-5">
              <span className="font-bold text-[16px] sm:text-[18px] leading-[1.35] tracking-[-0.01em] text-mh-graphite transition-colors duration-200 group-hover:text-mh-teal [overflow-wrap:anywhere]">{r.title}</span>
              {/* the typographic tile already shows the topic; keep it for screen readers after the title */}
              <span className={usableImage(r.featured_image) ? 'self-start rounded-[6px] border border-mh-rule bg-mh-paper px-2 py-1 text-[12.5px] leading-[16px] font-semibold text-mh-slate' : 'sr-only'}>{blogCategoryCopy(lang, r.category).name}</span>
            </span>
            <span aria-hidden="true" className="mh-link text-[15px] shrink-0 hidden md:inline-flex items-center gap-1.5 md:px-5 md:pb-5 md:mt-auto group-hover:underline underline-offset-4">{c.read}<ArrowRight className="w-4 h-4" /></span>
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
  const box = 'inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-3 rounded-[8px] border text-[16px] font-semibold no-underline transition-colors duration-200';
  return (
    <nav aria-label={c.pages}>
      <ul className="list-none m-0 p-0 flex flex-wrap items-center gap-2">
        {page > 1 && <li><Link to={pathFor(page - 1)} rel="prev" className={`${box} gap-1.5 bg-white border-mh-rule-strong text-mh-graphite hover:border-mh-teal hover:text-mh-teal`}><ArrowRight aria-hidden="true" className="w-4 h-4 rotate-180" />{c.previous}</Link></li>}
        {pageNumbers(page, pages).map((n, i) => (
          <li key={`${n}-${i}`}>
            {n === 'gap'
              ? <span className={`${box} border-transparent text-mh-muted`} aria-hidden="true">…</span>
              : n === page
                ? <span aria-current="page" className={`${box} mh-mono bg-mh-teal border-mh-teal text-white`}><span className="sr-only">{c.page} </span>{n}</span>
                : <Link to={pathFor(n)} className={`${box} mh-mono bg-white border-mh-rule-strong text-mh-graphite hover:border-mh-teal hover:text-mh-teal`}><span className="sr-only">{c.page} </span>{n}</Link>}
          </li>
        ))}
        {page < pages && <li><Link to={pathFor(page + 1)} rel="next" className={`${box} gap-1.5 bg-white border-mh-rule-strong text-mh-graphite hover:border-mh-teal hover:text-mh-teal`}>{c.next}<ArrowRight aria-hidden="true" className="w-4 h-4" /></Link></li>}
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
        className="w-full min-h-[48px] pl-10 pr-3 rounded-[8px] border border-mh-control bg-white text-[16px] text-mh-graphite placeholder:text-mh-muted transition-colors duration-200 hover:border-mh-graphite focus:border-mh-teal"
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
