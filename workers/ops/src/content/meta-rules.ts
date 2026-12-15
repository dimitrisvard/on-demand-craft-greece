// Title and description rules of the SEO work order 2026-12-15 (Phase 4.2 and 4.3, R4), shared by the English
// generator and the translator. Values are checked and re-asked, never cut.

import { BRAND_NAME } from './generate-prompt';

export const META_TITLE_MAX = 60;
export const META_DESCRIPTION_MIN = 130;
export const META_DESCRIPTION_MAX = 160;

/** The meta title by the rule of Phase 4.2, or null when it cannot be made to fit without rewriting. */
export function fitMetaTitle(raw: string, brand: string = BRAND_NAME): string | null {
  const t = raw.trim().replace(/\s+/g, ' ');
  if (!t || /(\.\.\.|…)/.test(t)) return null;
  const topic = t.replace(new RegExp(`\\s*[|–-]\\s*${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '').trim();
  if (!topic) return null;
  const branded = `${topic} | ${brand}`;
  if (branded.length <= META_TITLE_MAX) return branded;
  if (topic.length <= META_TITLE_MAX) return topic;
  return null;
}

/** A meta description by the rule of Phase 4.3: 130 to 160 characters, a full sentence, no ellipsis. */
export function metaDescriptionOk(d: string): boolean {
  const t = d.trim();
  return t.length >= META_DESCRIPTION_MIN && t.length <= META_DESCRIPTION_MAX && /[.!?]$/.test(t) && !/(\.\.\.|…)/.test(t);
}
