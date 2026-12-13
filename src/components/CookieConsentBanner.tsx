import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/contexts/LanguageContext';
import { legalPath } from '../../middleware/legal';

const COOKIE_CONSENT_KEY = 'cookie_consent_choice';
const OPEN_SETTINGS_EVENT = 'mh:cookie-settings';

/** Shows the banner again (the cookie policy's "Change cookie settings" button). */
export function openCookieSettings(): void {
  window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT));
}

/**
 * Tells the Google tag the visitor's choice (consent mode). index.html sets the default from the stored choice before
 * the tag loads: denied unless the visitor accepted, so analytics and advertising cookies are only set with consent.
 */
function updateGoogleConsent(choice: 'accepted' | 'declined'): void {
  const w = window as unknown as { gtag?: (...args: unknown[]) => void };
  if (typeof w.gtag !== 'function') return;
  const v = choice === 'accepted' ? 'granted' : 'denied';
  w.gtag('consent', 'update', { analytics_storage: v, ad_storage: v, ad_user_data: v, ad_personalization: v });
}

const bannerStyle: React.CSSProperties = {
  position: 'fixed',
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 9999,
  background: '#23282B',
  color: '#FFFFFF',
  padding: '24px 16px 20px 16px',
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'center',
  borderTop: '1px solid #3A4246',
  fontFamily: 'inherit',
  fontSize: '15px',
  lineHeight: 1.5,
};

const buttonStyle: React.CSSProperties = {
  padding: '10px 24px',
  borderRadius: 4,
  border: '2px solid transparent',
  fontSize: '1rem',
  cursor: 'pointer',
  transition: 'background 0.2s, color 0.2s, border 0.2s',
  marginRight: 8,
};

const acceptStyle: React.CSSProperties = {
  ...buttonStyle,
  background: '#FFFFFF',
  color: '#23282B',
  borderColor: '#FFFFFF',
  fontWeight: 600,
};

const declineStyle: React.CSSProperties = {
  ...buttonStyle,
  background: 'transparent',
  color: '#fff',
  border: '2px solid #FFFFFF',
  fontWeight: 600,
};

const linkStyle: React.CSSProperties = {
  color: '#FFFFFF',
  textDecoration: 'underline',
  textDecorationColor: '#00C4C4',
  textDecorationThickness: 2,
  textUnderlineOffset: 3,
  fontWeight: 600,
  marginLeft: 8,
  transition: 'color 0.2s',
};

export const CookieConsentBanner: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const { t } = useTranslation();
  const { currentLanguage } = useLanguage();

  useEffect(() => {
    let consent: string | null = null;
    try { consent = localStorage.getItem(COOKIE_CONSENT_KEY); } catch { /* storage blocked: ask */ }
    if (!consent) {
      setVisible(true);
    }
    const open = () => setVisible(true);
    window.addEventListener(OPEN_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, open);
  }, []);

  const handleConsent = (choice: 'accepted' | 'declined') => {
    try { localStorage.setItem(COOKIE_CONSENT_KEY, choice); } catch { /* storage blocked */ }
    updateGoogleConsent(choice);
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div style={bannerStyle} role="dialog" aria-modal="false" aria-label={t('mh_cookie_banner_label', 'Cookie choice')}>
      <div style={{ flex: '1 1 320px', marginRight: 24, minWidth: 220, maxWidth: 600 }}>
        {t('cookie_consent_message')}
        {' '}
        <Link to={legalPath(currentLanguage, 'cookie-policy')} style={linkStyle}>{t('cookie_policy_link')}</Link>
        {' '}{t('for_more_information', 'for more information.')}
      </div>
      <div style={{ display: 'flex', gap: 12, flexShrink: 0 }}>
        <button style={acceptStyle} onClick={() => handleConsent('accepted')}>{t('cookie_accept')}</button>
        <button style={declineStyle} onClick={() => handleConsent('declined')}>{t('cookie_decline')}</button>
      </div>
    </div>
  );
};

export default CookieConsentBanner; 