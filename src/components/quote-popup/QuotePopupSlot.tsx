import { lazy, Suspense, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  DESKTOP_QUERY, LAST_SHOWN_KEY, isArticlePath, isPopupRoute, scrolledPastHalf, shownRecently,
} from './quotePopupRules';
import { showQuoteCard, usePageCorner } from '@/lib/pageCorner';

// Loaded only when the card is about to appear, so mobile visitors and excluded routes never
// download it.
const QuotePopup = lazy(() => import('./QuotePopup'));

const DELAY_MS = 5500;

function readLastShown(): string | null {
  try { return localStorage.getItem(LAST_SHOWN_KEY); } catch { return null; }
}

// The cookie banner sits along the bottom edge: wait until it has been answered.
function cookieChoiceMade(): boolean {
  try { return localStorage.getItem('cookie_consent_choice') !== null; } catch { return false; }
}

function isDesktop(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DESKTOP_QUERY).matches;
}

/**
 * Decides whether the quote card may appear: desktop (>= 1024 px) only, at most once per seven
 * days, never on the quote flow, legal pages or dashboard and portal routes, and on an article
 * only after the reader scrolled past half of it. Not on a page where the visitor uses the website
 * assistant (roadmap WP 3.3).
 */
export default function QuotePopupSlot() {
  const { pathname } = useLocation();
  const [show, setShow] = useState(false);
  const chatHere = usePageCorner().chatPath === pathname;

  useEffect(() => {
    // Leaving for an excluded route (for example the quote page) ends this showing for good:
    // the seven-day timestamp was written when the card appeared.
    if (show) {
      if (!isPopupRoute(pathname) || chatHere) setShow(false);
      return;
    }
    if (chatHere || !isPopupRoute(pathname) || !isDesktop()) return;
    if (shownRecently(readLastShown(), Date.now())) return;

    // The cookie choice is checked when the card would appear, not here: on a first visit the
    // banner is answered after this effect ran, and the card should still be able to appear then.
    if (isArticlePath(pathname)) {
      const onScroll = () => {
        const doc = document.documentElement;
        if (scrolledPastHalf(window.scrollY, window.innerHeight, doc.scrollHeight) && cookieChoiceMade()) setShow(true);
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      return () => window.removeEventListener('scroll', onScroll);
    }

    // Timed pages: show after the delay, or once the banner is answered if that comes later.
    let t = 0;
    const tryShow = () => {
      if (cookieChoiceMade()) setShow(true);
      else t = window.setTimeout(tryShow, 1000);
    };
    t = window.setTimeout(tryShow, DELAY_MS);
    return () => window.clearTimeout(t);
  }, [pathname, show, chatHere]);

  const visible = show && !chatHere && isPopupRoute(pathname);
  useEffect(() => showQuoteCard(visible), [visible]);

  if (!visible) return null;

  return (
    <Suspense fallback={null}>
      <QuotePopup onDone={() => setShow(false)} />
    </Suspense>
  );
}
