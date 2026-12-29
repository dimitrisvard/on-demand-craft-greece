import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/contexts/LanguageContext';
import { applyVisitConsent } from '@/lib/attribution';
import { cookieChoice, storeCookieChoice, watchCookieChoice, type CookieChoice } from '@/lib/cookieConsent';
import { applyGoogleConsent } from '@/lib/googleTag';
import { legalPath } from '../../middleware/legal';

const OPEN_SETTINGS_EVENT = 'mh:cookie-settings';

/** Shows the banner again (the cookie policy's "Change cookie settings" button). */
export function openCookieSettings(): void {
  window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT));
}

// Navy bar with the white primary and the outline-light secondary button (redesign, 14 Dec 2026).
const bannerStyle: React.CSSProperties = {
  position: 'fixed',
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 9999,
  background: '#0F172A',
  color: '#E2E8F0',
  padding: '20px 16px',
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 16,
  borderTop: '1px solid rgba(255,255,255,0.12)',
  boxShadow: '0 -12px 30px -14px rgba(15,23,42,0.4)',
  fontFamily: 'inherit',
  fontSize: '15px',
  lineHeight: 1.55,
};

const buttonStyle: React.CSSProperties = {
  minHeight: 44,
  padding: '0 20px',
  borderRadius: 8,
  border: '1.5px solid transparent',
  fontSize: '15px',
  fontWeight: 700,
  cursor: 'pointer',
  transition: 'background-color 0.2s, color 0.2s, border-color 0.2s',
};

const acceptStyle: React.CSSProperties = {
  ...buttonStyle,
  background: '#FFFFFF',
  color: '#0F172A',
  borderColor: '#FFFFFF',
};

const declineStyle: React.CSSProperties = {
  ...buttonStyle,
  background: 'transparent',
  color: '#fff',
  borderColor: 'rgba(255,255,255,0.5)',
};

const linkStyle: React.CSSProperties = {
  color: '#7DD3FC',
  textDecoration: 'underline',
  textDecorationThickness: 1.5,
  textUnderlineOffset: 3,
  fontWeight: 700,
  marginLeft: 4,
  transition: 'color 0.2s',
};

export const CookieConsentBanner: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { t } = useTranslation();
  const { currentLanguage } = useLanguage();

  useEffect(() => {
    if (cookieChoice() === null) setVisible(true);
    const open = () => setVisible(true);
    window.addEventListener(OPEN_SETTINGS_EVENT, open);
    // Chosen elsewhere: the question is answered here too.
    const stop = watchCookieChoice(() => { if (cookieChoice() !== null) setVisible(false); });
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, open);
      stop();
    };
  }, []);

  // What else sits at the bottom of the screen (messages, the "Continue" bar of the quote form) stays above the banner.
  useEffect(() => {
    const root = document.documentElement.style;
    const el = box.current;
    if (!visible || !el) return;
    const measure = () => root.setProperty('--mh-banner-h', `${el.offsetHeight}px`);
    measure();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    watch?.observe(el);
    return () => {
      watch?.disconnect();
      root.removeProperty('--mh-banner-h');
    };
  }, [visible]);

  const handleConsent = (choice: CookieChoice) => {
    storeCookieChoice(choice);
    applyVisitConsent();
    applyGoogleConsent();
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div ref={box} style={bannerStyle} className="mh-dark" role="dialog" aria-modal="false" aria-label={t('mh_cookie_banner_label', 'Cookie choice')}>
      <div style={{ flex: '1 1 320px', marginRight: 8, minWidth: 220, maxWidth: 640 }}>
        {t('cookie_consent_message')}
        {' '}
        <Link to={legalPath(currentLanguage, 'cookie-policy')} style={linkStyle}>{t('mh_cookie_banner_more', 'Read the cookie policy')}</Link>
      </div>
      <div style={{ display: 'flex', gap: 12, flexShrink: 0 }}>
        <button style={acceptStyle} onClick={() => handleConsent('accepted')}>{t('cookie_accept')}</button>
        <button style={declineStyle} onClick={() => handleConsent('declined')}>{t('cookie_decline')}</button>
      </div>
    </div>
  );
};

export default CookieConsentBanner;
