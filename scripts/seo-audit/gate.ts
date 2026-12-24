// The regression gate of the SEO audit (roadmap WP 1.6): what turns a run red. Pure functions; audit.ts calls them.
//
// Every check says how many things are wrong (`bad`). The recorded baseline (baseline.json) says how many were accepted
// when it was written:
//   at_target     checks that must stay at 0
//   limits        checks that are open on purpose: at most this many, so they may get better but never worse
//   sitemap_urls  size of the sitemap at that time; below SITEMAP_MIN_SHARE of it the audit counts as broken, because
//                 an audit of an empty sitemap would find nothing wrong
// A check in neither list is reported and never fails a run: it depends on content that changes every day (a new
// article waits for its translations, a source is checked once a week), not on the code of a deploy.
//
// og_image: `bad` is the number of indexable pages without a preview picture, or with a picture that another page also
// shows, the language versions of one article excepted. The article photos of 18 December 2026 are shared by the 14
// versions of an article by design, so "distinct pictures / pages" (694 of 1,638) cannot reach one per page any more
// and falls with every new article; it stays in the report, the gate does not use it.

export interface Check {
  key: string;
  label: string;
  value: number | string;
  target: number | string;
  ok: boolean;
  /** How many things are wrong; 0 when ok. */
  bad: number;
}

export interface Baseline {
  at_target: readonly string[];
  limits: Readonly<Record<string, number>>;
  sitemap_urls: number;
}

export interface Regression {
  key: string;
  label: string;
  bad: number;
  limit: number;
}

export const SITEMAP_MIN_SHARE = 0.9;

/** Throws on a file that would let every run pass. */
export function readBaseline(raw: unknown): Baseline {
  const b = raw as Partial<Baseline> | null;
  if (!b || !Array.isArray(b.at_target) || b.at_target.length === 0) throw new Error('baseline: at_target is missing');
  const limits = b.limits ?? {};
  for (const [key, n] of Object.entries(limits)) if (!Number.isInteger(n) || n < 0) throw new Error(`baseline: limit of ${key} is not a number`);
  if (!Number.isInteger(b.sitemap_urls) || (b.sitemap_urls as number) <= 0) throw new Error('baseline: sitemap_urls is missing');
  return { at_target: b.at_target, limits, sitemap_urls: b.sitemap_urls as number };
}

/** The checks that are worse than recorded. A baseline key that the audit does not know is a regression as well: a
 *  renamed check must not drop out of the gate silently. */
export function regressions(checks: readonly Check[], b: Baseline): Regression[] {
  const byKey = new Map(checks.map((c) => [c.key, c]));
  const out: Regression[] = [];
  for (const key of new Set([...b.at_target, ...Object.keys(b.limits)])) {
    const limit = b.limits[key] ?? 0;
    const c = byKey.get(key);
    if (!c) out.push({ key, label: `${key} (not measured)`, bad: 1, limit });
    else if (c.bad > limit) out.push({ key, label: c.label, bad: c.bad, limit });
  }
  return out;
}

/** Smallest sitemap that counts as complete. */
export function sitemapMinimum(b: Pick<Baseline, 'sitemap_urls'>): number {
  return Math.floor(b.sitemap_urls * SITEMAP_MIN_SHARE);
}

export interface PreviewPage {
  url: string;
  ogImage: string | null;
  /** Pages of one group may share a picture: the language versions of one article. Any other page is its own group. */
  group: string;
}

/** The pages whose preview picture is missing or also shown by a page of another group. */
export function previewProblems(pages: readonly PreviewPage[]): string[] {
  const groups = new Map<string, Set<string>>();
  for (const p of pages) {
    if (!p.ogImage) continue;
    const g = groups.get(p.ogImage) ?? new Set<string>();
    g.add(p.group);
    groups.set(p.ogImage, g);
  }
  return pages.filter((p) => !p.ogImage || (groups.get(p.ogImage)?.size ?? 0) > 1).map((p) => p.url);
}
