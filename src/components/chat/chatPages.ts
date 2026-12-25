// Where the website assistant stands (roadmap WP 3.3). Pure except chatMarker(); tests/frontend-api/chat-pages.test.ts.
//
//   chatMarker()                       pages the assistant is on for, as the Worker wrote it into the head
//                                      (<meta name="mh-chat">, workers/site/src/seo/handler.ts); null = off
//   chatPlacement(pathname, pages)     'article' = block below the article body, 'launcher' = button in the corner,
//                                      null = nothing
//
// Rules
//   - Without the marker nothing of the assistant is rendered, loaded or asked for.
//   - The same pages as answersOn() in workers/ops/src/chat/settings.ts, which decides again for every question. An
//     unknown value never means more pages.
//   - Never on the quote flow, legal pages, sign-in, dashboard and portals (the rule of the quote popup).
import { LANGUAGES, type Lang } from '../../../middleware/types';
import { legalPageForSegment } from '../../../middleware/legal';
import { resolvePageType } from '../../../middleware/slugs';
import { isPopupRoute } from '../quote-popup/quotePopupRules';

export type ChatPages = 'articles' | 'services' | 'all';
export type ChatPlacement = 'article' | 'launcher';

const SERVICE_TYPES: readonly string[] = ['services-index', 'service-detail', 'service-sub', 'materials-index', 'material-detail'];

export function chatMarker(): ChatPages | null {
  const v = typeof document === 'undefined' ? null : document.querySelector('meta[name="mh-chat"]')?.getAttribute('content') ?? null;
  return v === null ? null : v === 'all' || v === 'services' ? v : 'articles';
}

export function chatPlacement(pathname: string, pages: ChatPages | null): ChatPlacement | null {
  if (pages === null) return null;
  let segs: string[];
  try {
    segs = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  const lang = segs[0] as Lang;
  if (!(LANGUAGES as readonly string[]).includes(lang) || !isPopupRoute(pathname)) return null;
  // Czech legal pages have their own names.
  if (segs.length === 2 && legalPageForSegment(lang, segs[1]) !== null) return null;
  const type = resolvePageType(lang, segs.slice(1))?.type;
  if (type === undefined || type === 'other') return null;
  if (type === 'blog-article') return pages === 'services' ? null : 'article';
  if (SERVICE_TYPES.includes(type)) return pages === 'articles' ? null : 'launcher';
  return pages === 'all' ? 'launcher' : null;
}
