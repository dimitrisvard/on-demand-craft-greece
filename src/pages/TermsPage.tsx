import React from 'react';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { LegalDocument, LegalSection } from '@/design';
import { legalCopy } from '../../middleware/labels/legalLabels';
import { legalPath } from '../../middleware/legal';
import { COMPANY } from '../../middleware/company';
import { withBrand } from '../../middleware/titles';

/**
 * Terms and conditions at /{lang}/terms: a placeholder until the owner supplies the text (manual item M-16).
 * noindex here and in the crawler HTML; not linked from the quote consent line until the real text is published.
 */
const TermsPage = () => {
  const { currentLanguage: lang } = useLanguage();
  const { terms: c } = legalCopy(lang);
  return (
    <>
      <SEOMeta title={withBrand(c.title)} noindex />
      <LegalDocument
        lang={lang}
        h1={c.h1}
        homePath={`/${lang}`}
        path={legalPath(lang, 'terms')}
        lead={<p className="m-0">{c.text}</p>}
      >
        <LegalSection heading={c.contactH2} id="terms-contact">
          <p>{COMPANY.legalName}</p>
          <p>{c.email}: <a href={`mailto:${COMPANY.email}`} className="mh-link">{COMPANY.email}</a></p>
          <p>{c.phone}: <a href={`tel:${COMPANY.telephoneE164}`} className="mh-link">{COMPANY.telephone}</a></p>
        </LegalSection>
      </LegalDocument>
    </>
  );
};

export default TermsPage;
