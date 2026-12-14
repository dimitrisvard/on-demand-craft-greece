import { useCallback, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { getSlugT, isLanguage } from '@/i18n';
import { LAST_SHOWN_KEY } from './quotePopupRules';

// Same events as before the redesign, so the GA4 reports keep working.
function track(event: string) {
  const w = window as unknown as { gtag?: (...args: unknown[]) => void; dataLayer?: unknown[] };
  if (typeof w.gtag === 'function') {
    w.gtag('event', event);
  } else {
    w.dataLayer = w.dataLayer || [];
    w.dataLayer.push({ event });
  }
}

/**
 * Small, non-blocking quote card in the bottom-right corner (desktop only; QuotePopupSlot
 * decides when). No overlay, no scroll lock, no focus theft: it is a labelled region the
 * visitor can use or ignore. Escape or "Not now" closes it.
 */
export default function QuotePopup({ onDone }: { onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = isLanguage(i18n.language) ? i18n.language : 'en';
  const quoteSlug = getSlugT(lang)('url_slug_quote', { defaultValue: 'quote' });
  const to = `/${lang}/${quoteSlug}?utm_source=site&utm_medium=popup&utm_campaign=order_part_eu`;
  const cardRef = useRef<HTMLElement>(null);

  useEffect(() => {
    try { localStorage.setItem(LAST_SHOWN_KEY, String(Date.now())); } catch { /* storage blocked */ }
    track('quote_popup_shown');
  }, []);

  const close = useCallback(() => {
    track('quote_popup_closed');
    onDone();
  }, [onDone]);

  const convert = useCallback(() => {
    track('quote_popup_cta_click');
    onDone();
  }, [onDone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && cardRef.current?.contains(document.activeElement)) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  return (
    <aside
      ref={cardRef}
      aria-labelledby="mh-qp-title"
      className="mh fixed bottom-6 right-6 z-40 w-[360px] max-w-[calc(100vw-48px)] bg-white border border-mh-rule rounded-[14px] shadow-[0_18px_40px_-12px_rgba(15,23,42,0.28)] p-6"
    >
      <button
        type="button"
        onClick={close}
        aria-label={t('quote_popup_close', 'Close')}
        className="absolute top-2 right-2 inline-flex h-11 w-11 items-center justify-center rounded-lg text-mh-muted transition-colors duration-200 hover:bg-mh-paper hover:text-mh-graphite"
      >
        <X aria-hidden="true" className="h-5 w-5" />
      </button>
      {/* Not a heading: the card appears late and outside the page's content, so it must not change
          the page's heading outline (H1/H2 parity with the crawler HTML). The aside is labelled by it. */}
      <p id="mh-qp-title" className="mh-h3 pr-10 text-[22px]">
        {t('quote_popup_title', 'Need a custom part made?')}
      </p>
      <p className="mh-small mt-3 mb-5 text-mh-slate">
        {t('quote_popup_body', 'Upload a CAD file or drawing and we will prepare a quote. No account needed.')}
      </p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Link to={to} onClick={convert} className="mh-btn mh-btn-action mh-btn-sm">
          {t('quote_popup_cta', 'Request a quote')}
        </Link>
        <button type="button" onClick={close} className="mh-link mh-small bg-transparent border-0 p-0 cursor-pointer">
          {t('quote_popup_later', 'Not now')}
        </button>
      </div>
    </aside>
  );
}
