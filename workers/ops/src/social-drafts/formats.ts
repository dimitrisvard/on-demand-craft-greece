// Formats, platforms and links of the social drafts (roadmap WP 7.3). Pure.
//
// The links carry utm_source, utm_medium and utm_campaign, which the website stores with a request
// (workers/shared/src/business/attribution.ts), so a request can be traced to the platform and the format of the post.

/** In the order of the rotation. */
export const FORMATS = {
  design_tip: 'Design tip',
  cheat_sheet: 'Cheat sheet',
  numbers: 'Numbers graphic',
  costly_mistake: 'Costly mistake',
  quiz: 'Quiz',
} as const;
export type Format = keyof typeof FORMATS;
export const FORMAT_LIST = Object.keys(FORMATS) as Format[];

export type Platform = 'linkedin' | 'facebook' | 'instagram' | 'tiktok' | 'youtube';

const SLUG = /^[a-z0-9][a-z0-9-]*$/i;
export const usableSlug = (slug: unknown): slug is string => typeof slug === 'string' && SLUG.test(slug);

export function postLink(origin: string, slug: string, platform: Platform, format: Format): string {
  const url = new URL(`/en/blog/${encodeURIComponent(slug)}`, origin);
  url.searchParams.set('utm_source', platform);
  url.searchParams.set('utm_medium', 'social');
  url.searchParams.set('utm_campaign', `social_${format}`);
  return url.href;
}

/** On every card: the checks compare words and numbers, not meaning. */
export const SOCIAL_CARDS_NOTE = 'Written by AI from the article. Do all statements match the article?';
