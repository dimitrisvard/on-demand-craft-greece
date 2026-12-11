import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

const COOKIE_CONSENT_KEY = 'cookie_consent_choice';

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

  useEffect(() => {
    const consent = localStorage.getItem(COOKIE_CONSENT_KEY);
    if (!consent) {
      setVisible(true);
    }
  }, []);

  const handleConsent = (choice: 'accepted' | 'declined') => {
    localStorage.setItem(COOKIE_CONSENT_KEY, choice);
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div style={bannerStyle} role="dialog" aria-modal="false" aria-label="Cookie consent banner">
      <div style={{ flex: '1 1 320px', marginRight: 24, minWidth: 220, maxWidth: 600 }}>
        {t('cookie_consent_message')}
        {' '}
        <Link to="/cookie-policy" style={linkStyle}>{t('cookie_policy_link')}</Link>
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