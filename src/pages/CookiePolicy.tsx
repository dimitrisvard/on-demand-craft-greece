import React from 'react';
import { Link } from 'react-router-dom';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { LegalDocument, LegalSection, LegalTable, MhButton } from '@/design';
import { openCookieSettings } from '@/components/CookieConsentBanner';
import { COOKIE_POLICY_UPDATED, cookieTables, legalCopy } from '../../middleware/labels/legalLabels';
import { legalPath } from '../../middleware/legal';
import { withBrand } from '../../middleware/titles';

/**
 * Cookie policy at /{lang}/cookie-policy (the old /cookie-policy is sent there by the language provider). Copy shared
 * with the crawler body (middleware/renderers/legalPage.ts), so H1 and H2s match in every language.
 */
const CookiePolicy = () => {
  const { currentLanguage: lang } = useLanguage();
  const { cookie: c } = legalCopy(lang);
  const tables = cookieTables(lang);
  const cols = [c.colName, c.colPurpose, c.colDuration];
  const rows = (list: typeof tables.necessary) => list.map((r) => [r.name, r.purpose, r.duration]);

  return (
    <>
      <SEOMeta title={withBrand(c.title)} />
      <LegalDocument
        lang={lang}
        h1={c.h1}
        homePath={`/${lang}`}
        path={legalPath(lang, 'cookie-policy')}
        updatedIso={COOKIE_POLICY_UPDATED}
        lead={<p className="m-0">{c.intro}</p>}
      >
        <LegalSection heading={c.necessaryH2} id="cp-necessary">
          <p>{c.necessaryText}</p>
          <LegalTable caption={c.necessaryH2} columns={cols} rows={rows(tables.necessary)} codeFirst />
        </LegalSection>
        <LegalSection heading={c.analyticsH2} id="cp-analytics">
          <p>{c.analyticsText}</p>
          <p>{c.analyticsRestricted}</p>
          <LegalTable caption={c.analyticsH2} columns={cols} rows={rows(tables.analytics)} codeFirst />
        </LegalSection>
        <LegalSection heading={c.changeH2} id="cp-change">
          <p>{c.changeText}</p>
          <div>
            <MhButton variant="outline" onClick={openCookieSettings}>{c.changeButton}</MhButton>
          </div>
        </LegalSection>
        <LegalSection heading={c.contactH2} id="cp-contact">
          <p>
            {c.contactText}{' '}
            <Link to={legalPath(lang, 'privacy-policy')} className="mh-link">{c.privacyLink}</Link>.
          </p>
        </LegalSection>
      </LegalDocument>
    </>
  );
};

export default CookiePolicy;
