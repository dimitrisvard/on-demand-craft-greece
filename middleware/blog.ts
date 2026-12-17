// Blog index, category pages, pagination and related articles (rebuild Phase 2 item 8). Pure functions shared by
// the Worker SEO handler (workers/site/src/seo/handler.ts), its Vercel mirror (middleware.ts) and the React pages
// (src/pages/BlogIndex.tsx, BlogCategory.tsx, BlogPost.tsx), so the crawler HTML and the visible page list the same
// articles, in the same order, on the same page.
//
// Categories: the articles table has no silo column (the silo lives on article_titles, which is staff-only), so an
// article's category is derived from the English slug of its translation group (EN_OVERRIDES first, then keyword
// scores). Every language of one article lands in the same category. Category slugs stay English in every language
// (there is no translated slug for them in middleware/slugs.ts or the url_slug_* keys).
import type { Lang, ServiceId, BlogCategory } from './types';
import { BLOG_CATEGORIES } from './types';
import { localizedPath } from './slugs';

export { BLOG_CATEGORIES };
export type { BlogCategory };

export const BLOG_PAGE_SIZE = 18;

/** Related articles at the end of an article: up to this many, same category. */
export const RELATED_MAX = 6;

// BLOG_CATEGORIES (./types.ts): the five silos of the content engine (workers/ops/src/content/generate-en.ts
// SILO_ROTATION), in that order.

/** Service page each category links to; null = the services index (there is no casting service page). */
export const CATEGORY_SERVICE: Record<BlogCategory, ServiceId | null> = {
  'cnc-machining': 'cnc-machining',
  'casting': null,
  'sheet-metal': 'sheet-metal',
  'injection-molding': 'injection-molding',
  'materials-and-surfaces': 'surface-finishes',
};

export function isBlogCategory(slug: string): slug is BlogCategory {
  return (BLOG_CATEGORIES as readonly string[]).includes(slug);
}

// ─── Classification ─────────────────────────────────────────────────────────────

// English slugs whose keyword score picks the wrong silo (checked by hand against the 199 English articles live on
// 13 Dec 2026). New articles are scored by the rules below.
const EN_OVERRIDES: Record<string, BlogCategory> = {
  'high-speed-machining-hsm-surface-finish-benefits-for-aluminum-molds': 'cnc-machining',
  'heat-treating-cast-aluminum-t6-temper-explained-for-structural-parts': 'casting',
  'cnc-machining-post-casting-holding-tight-tolerances-on-cast-faces': 'casting',
  'wall-thickness-uniformity-preventing-shrinkage-defects-in-production': 'casting',
  'insert-molding-encapsulating-threaded-brass-inserts': 'injection-molding',
  'ejector-pin-marks-negotiating-safe-zones-on-cosmetic-surfaces': 'injection-molding',
  'soft-tooling-aluminum-vs-hard-tooling-steel-lifecycle-costs': 'injection-molding',
  'electroless-nickel-plating-uniform-coverage-for-internal-threads': 'materials-and-surfaces',
  'brass-c360-why-it-s-the-king-of-high-speed-screw-machining': 'materials-and-surfaces',
  'tool-steel-selection-d2-vs-a2-for-stamping-dies': 'materials-and-surfaces',
  'g10-fr4-garolite-machining-composite-materials-for-electrical-insulation': 'materials-and-surfaces',
  'tungsten-carbide-vs-ceramic-inserts-cutting-tool-material-selection': 'materials-and-surfaces',
  'pvdf-kynar-machining-chemical-resistance-for-semiconductor-wet-benches': 'materials-and-surfaces',
  'powder-metallurgy-vs-wrought-when-sintered-parts-beat-machined-ones': 'materials-and-surfaces',
  'embossing-and-lancing-adding-structural-features-to-flat-panels': 'sheet-metal',
  'fiber-laser-vs-co2-laser-cut-quality-differences-in-reflective-metals': 'sheet-metal',
  'progressive-die-stamping-when-your-volumes-justify-dedicated-tooling': 'sheet-metal',
  'brushed-vs-mirror-finish-stainless-scratch-visibility-and-maintenance': 'materials-and-surfaces',
  'galvanic-corrosion-in-mixed-metal-assemblies-isolation-strategies': 'materials-and-surfaces',
  'adaptive-clearing-toolpaths-reducing-cycle-time-in-hardened-steel-pockets': 'cnc-machining',
  'copper-alloy-castings-challenges-of-high-temperature-pouring': 'casting',
  'flash-and-parting-line-placement-minimizing-secondary-finishing-costs': 'casting',
  'simulation-driven-gating-design-predicting-cold-shuts-before-first-shot': 'casting',
  'designing-cored-holes-minimum-diameters-and-depth-to-width-ratios': 'casting',
  'zinc-zamak-alloys-3-5-7-choosing-the-right-grade-for-decorative-hardware': 'casting',
};

const RULES: Record<BlogCategory, RegExp[]> = {
  'casting': [/cast(ing|ings|s)?\b/, /die-cast/, /thixo/, /nadca/, /a380/, /a356/, /impregnation/, /\bdies?\b/, /foundry/, /cold-shut/, /zamak/],
  'injection-molding': [/injection/, /mold(ing|ed|s)?\b/, /mould/, /overmold/, /runner/, /\bgate\b/, /snap-fit/, /living-hinge/,
    /sink-marks/, /knit-line/, /weld-lines/, /resins?\b/, /\bspi\b/, /regrind/, /side-actions/, /core/, /tonnage/, /cycle-time/,
    /cooling/, /\biml\b/, /boss/, /bioplastic/, /multi-shot/, /structural-foam/, /\brim\b/, /cleanroom/, /plastic/, /warpage/, /draft/],
  'sheet-metal': [/sheet/, /bend/, /k-factor/, /\bpem\b/, /tab-and-slot/, /enclosure/, /panel/, /busbar/, /laser-cutting/, /waterjet/,
    /v-groov/, /vent/, /spot-weld/, /rivet/, /deep-draw/, /spinning/, /punch/, /hemm/, /grain-direction/, /nesting/, /louver/,
    /clinch/, /perforat/, /spring-back/, /countersink/, /weld/, /galvani[sz]ed/, /oil-canning/, /deburring-standards/, /\bemi\b/, /stamping/, /lancing/, /emboss/],
  'cnc-machining': [/cnc/, /machin/, /milling/, /turning/, /lathe/, /fixtur/, /tool-wear/, /undercut/, /chatter/, /spline/, /hobbing/,
    /edm/, /g-code/, /tolerance/, /knurl/, /as9100/, /thread/, /drill/, /chamfer/, /fillet/, /5-axis/, /holes?\b/, /insert/],
  'materials-and-surfaces': [/steel/, /alumin/, /titanium/, /brass/, /copper/, /peek/, /ultem/, /nylon/, /\bpom\b/, /delrin/, /acet/,
    /hdpe/, /uhmw/, /inconel/, /hastelloy/, /g10/, /pvdf/, /magnesium-az/, /beryllium/, /anodi[sz]/, /passivation/, /plating/, /oxide/,
    /alodine/, /nitriding/, /cerakote/, /coating/, /cryogenic/, /heat-treat/, /blasting/, /polish/, /roughness/, /carbide/,
    /powder-metallurgy/, /phosphate/, /chrome/, /stress-reliev/, /grade/, /alloy/, /vapor/, /corrosion/],
};

// Tie-break order (a casting article mentions machining, a molding article mentions plastics ...).
const TIE_ORDER: BlogCategory[] = ['casting', 'injection-molding', 'sheet-metal', 'cnc-machining', 'materials-and-surfaces'];

/** Category of an article from an (ideally English) slug. Unknown topics default to CNC machining. */
export function classifyArticleSlug(slug: string): BlogCategory {
  const s = (slug || '').toLowerCase();
  const fixed = EN_OVERRIDES[s];
  if (fixed) return fixed;
  let best: BlogCategory = 'cnc-machining';
  let bestScore = 0;
  for (const cat of TIE_ORDER) {
    const score = RULES[cat].reduce((n, re) => n + (re.test(s) ? 1 : 0), 0);
    if (score > bestScore) { best = cat; bestScore = score; }
  }
  return best;
}

// ─── Rows ───────────────────────────────────────────────────────────────────────

/** One published article of a language, as the blog list query returns it (newest first). */
export interface BlogListRow {
  title: string;
  slug: string;
  excerpt: string | null;
  created_at: string;
  featured_image: string | null;
  translation_id: string | null;
}

/** translation_id -> English slug of the group. */
export type EnglishIndex = Record<string, string>;

/** Select list and order of the per-language list (Worker, middleware.ts and React use the same query). */
export const BLOG_LIST_SELECT = 'title,slug,excerpt,created_at,featured_image,translation_id';
export const BLOG_LIST_QUERY = `status=eq.published&select=${BLOG_LIST_SELECT}&order=created_at.desc,id.desc&limit=1000`;
/** English slugs by translation group, for the categories of the other languages. */
export const BLOG_EN_INDEX_QUERY = 'language=eq.en&status=eq.published&translation_id=not.is.null&select=translation_id,slug&order=created_at.desc,id.desc&limit=1000';

export function englishIndexFromRows(rows: ReadonlyArray<{ translation_id: string | null; slug: string }>): EnglishIndex {
  const out: EnglishIndex = {};
  for (const r of rows) if (r.translation_id && !out[r.translation_id]) out[r.translation_id] = r.slug;
  return out;
}

export function articleCategory(row: { slug: string; translation_id: string | null }, enIndex: EnglishIndex): BlogCategory {
  const en = row.translation_id ? enIndex[row.translation_id] : undefined;
  return classifyArticleSlug(en ?? row.slug);
}

/** The list of one language with its category, in list order. */
export interface CategorisedRow extends BlogListRow { category: BlogCategory }

export function categorise(rows: readonly BlogListRow[], enIndex: EnglishIndex): CategorisedRow[] {
  return rows.map((r) => ({ ...r, category: articleCategory(r, enIndex) }));
}

/** The categorised list of one language as the listing pages use it. */
export interface BlogData {
  rows: CategorisedRow[];
  // false when the list could not be read (failed lookup or timeout): render without a list, never a 404
  ok: boolean;
  /** translation_id -> English slug, used to rank articles language-neutrally (service page guides). */
  enIndex?: EnglishIndex;
}

export const BLOG_LIST_TIMEOUT_MS = 2500;

/**
 * The list of a language with categories. fetchList / fetchEnIndex resolve to null on a failed lookup. English
 * needs no second query (its own rows are the English index). The whole read is bounded by BLOG_LIST_TIMEOUT_MS.
 */
export async function loadBlogData(
  lang: string,
  fetchList: () => Promise<BlogListRow[] | null>,
  fetchEnIndex: () => Promise<EnglishIndex | null>,
): Promise<BlogData> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), BLOG_LIST_TIMEOUT_MS); });
  try {
    const work = Promise.all([fetchList(), lang === 'en' ? Promise.resolve({} as EnglishIndex) : fetchEnIndex()]);
    const got = await Promise.race([work, timeout]);
    if (!got) return { rows: [], ok: false };
    const [list, enIndex] = got;
    if (!list || !enIndex) return { rows: [], ok: false };
    const index = lang === 'en' ? englishIndexFromRows(list) : enIndex;
    return { rows: categorise(list, index), ok: true, enIndex: index };
  } catch {
    return { rows: [], ok: false };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * A featured image the page may show: an absolute https URL or a site path, never the dead article bucket on
 * Amazon S3 (odc-articles.s3.eu-north-1.amazonaws.com, suspended) or any other amazonaws host.
 */
export function usableImage(url: string | null | undefined): string | null {
  const v = (url || '').trim();
  if (!v) return null;
  if (v.startsWith('/') && !v.startsWith('//')) return v;
  let host: string;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:') return null;
    host = u.hostname.toLowerCase();
  } catch {
    return null;
  }
  if (host === 'amazonaws.com' || host.endsWith('.amazonaws.com')) return null;
  return v;
}

// ─── Pagination ─────────────────────────────────────────────────────────────────

/**
 * The page number of a ?page=N query. `canonical` is false for anything that is not the canonical spelling of a
 * page above 1 (page=1, page=01, page=abc, page=0): those show page 1 and canonicalise to the address without ?page.
 */
export function parseBlogPage(search: string): { page: number; canonical: boolean } {
  const raw = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('page');
  if (raw === null) return { page: 1, canonical: true };
  if (!/^[1-9][0-9]{0,4}$/.test(raw)) return { page: 1, canonical: false };
  const n = Number(raw);
  return n === 1 ? { page: 1, canonical: false } : { page: n, canonical: true };
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / BLOG_PAGE_SIZE));
}

export function pageSlice<T>(items: readonly T[], page: number): T[] {
  const start = (page - 1) * BLOG_PAGE_SIZE;
  return items.slice(start, start + BLOG_PAGE_SIZE);
}

/** Page numbers to show: first, last, current and its neighbours; 'gap' for skipped runs. */
export function pageNumbers(page: number, pages: number): Array<number | 'gap'> {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: Array<number | 'gap'> = [];
  let prev = 0;
  for (const n of sorted) {
    if (n - prev === 2) out.push(n - 1);
    else if (n - prev > 2) out.push('gap');
    out.push(n);
    prev = n;
  }
  return out;
}

function withPage(path: string, page: number): string {
  return page > 1 ? `${path}?page=${page}` : path;
}

export function blogIndexPath(lang: Lang, page = 1): string {
  return withPage(localizedPath(lang, 'blog-index'), page);
}

export function blogCategoryPath(lang: Lang, category: BlogCategory, page = 1): string {
  return withPage(`${localizedPath(lang, 'blog-index')}/category/${category}`, page);
}

export function blogArticlePath(lang: Lang, slug: string): string {
  return localizedPath(lang, 'blog-article', slug);
}

// ─── Related articles ───────────────────────────────────────────────────────────

/**
 * Same-category neighbours of an article in list order (newest first): the articles just before and after it in
 * its category, alternating, up to `max`. Fewer when the category is small; never the article itself.
 */
/**
 * Related articles (SEO work order 2026-12-15, Phase 5.5): the same topic, ranked by the terms the titles share
 * (words of four or more letters, numbers such as 6061 or 2768), ties broken by closeness in the listing; topics with
 * fewer than `max` other articles are filled with the nearest neighbours. Deterministic, so React and the Worker list
 * the same six.
 */
export function relatedArticles(rows: readonly CategorisedRow[], current: { slug: string; category: BlogCategory }, max = RELATED_MAX): CategorisedRow[] {
  const same = rows.filter((r) => r.category === current.category);
  const at = same.findIndex((r) => r.slug === current.slug);
  const self = at >= 0 ? same[at] : null;
  const terms = (title: string): Set<string> =>
    new Set((title.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu) ?? []).filter((w) => w.length >= 4 || /\d/.test(w)));
  const mine = self ? terms(self.title) : new Set<string>();
  const scored = same
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.slug !== current.slug)
    .map(({ r, i }) => {
      let shared = 0;
      for (const w of terms(r.title)) if (mine.has(w)) shared++;
      return { r, shared, distance: at >= 0 ? Math.abs(i - at) : i };
    });
  scored.sort((a, b) => b.shared - a.shared || a.distance - b.distance || a.r.slug.localeCompare(b.r.slug));
  return scored.slice(0, max).map((x) => x.r);
}

// ─── Text helpers ───────────────────────────────────────────────────────────────

/** Meta description from running text: whole sentences up to `max` characters (code points), else a word cut + full stop. */
export function sentencesUpTo(text: string, max = 155): string {
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [text];
  let out = '';
  for (const s of sentences) {
    const next = (out + s).trim();
    if ([...next].length > max) break;
    out = next + ' ';
  }
  out = out.trim();
  if (out) return out;
  const words = text.split(/\s+/);
  let cut = '';
  for (const w of words) {
    if ([...(cut ? `${cut} ${w}` : w)].length > max - 1) break;
    cut = cut ? `${cut} ${w}` : w;
  }
  return `${cut.replace(/[,;:]$/, '')}.`;
}
