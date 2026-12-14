import React from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import SEOMeta from '../components/SEOMeta';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';

// Redesign 14 Dec 2026: page head on the grid ground, the text in a white card with a readable column.
const ROW = 'grid gap-1 sm:grid-cols-[220px_minmax(0,1fr)] sm:gap-6 py-3';
const LABEL = 'm-0 text-[15px] font-semibold text-mh-graphite';
const BLOCK = 'py-6 first:pt-0 last:pb-0';

interface ImpressumTranslation {
  legal_form_detail: string;
  register_detail: string;
  vat_detail: string;
  eu_dispute_text: string;
  consumer_dispute_text: string;
}

interface ImpressumSettings {
  id: string;
  operator_name: string;
  company_name: string;
  address_street: string;
  address_zip_city: string;
  address_country: string;
  phone: string;
  email: string;
  translations: Record<string, ImpressumTranslation>;
}

const fetchImpressumSettings = async (): Promise<ImpressumSettings | null> => {
  const { data, error } = await supabase
    .from('impressum_settings')
    .select('*')
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('Failed to load impressum settings:', error);
    return null;
  }
  return data as ImpressumSettings | null;
};

const ImpressumPage = () => {
  const { t } = useTranslation();
  const { currentLanguage: language } = useLanguage();

  const { data: settings } = useQuery({
    queryKey: ['impressum_settings'],
    queryFn: fetchImpressumSettings,
    staleTime: 5 * 60 * 1000, // cache for 5 minutes
  });

  // Resolve per-language translated fields:
  // 1. Try DB translations for current language
  // 2. Fall back to DB English translations
  // 3. Fall back to i18n translation keys
  const langTrans = settings?.translations?.[language] ?? settings?.translations?.['en'];

  const legalFormDetail = langTrans?.legal_form_detail ?? t('impressum_legal_form_detail');
  const registerDetail = langTrans?.register_detail ?? t('impressum_register_detail');
  const vatDetail = langTrans?.vat_detail ?? t('impressum_vat_detail');
  const euDisputeRaw = langTrans?.eu_dispute_text ?? t('impressum_eu_dispute_text');
  const consumerDisputeText = langTrans?.consumer_dispute_text ?? t('impressum_consumer_dispute_text');

  // Universal fields (with hardcoded defaults as fallback)
  const operatorName = settings?.operator_name ?? 'Dimitrios Vardalachakis';
  const companyName = settings?.company_name ?? 'MICRONS HUB DV Ε.Ε.';
  const addressStreet = settings?.address_street ?? 'Industrial Area Street B Number 4';
  const addressZipCity = settings?.address_zip_city ?? '71601 Heraklion';
  const addressCountry = settings?.address_country ?? 'Griechenland';
  const phone = settings?.phone ?? '+306970077401';
  const email = settings?.email ?? 'info@micronshub.eu';

  // Extract clickable URL from the EU dispute text
  const urlMatch = euDisputeRaw.match(/https?:\/\/[^\s]+/);
  const euUrl = urlMatch ? urlMatch[0] : 'https://ec.europa.eu/consumers/odr/';
  const euTextParts = euDisputeRaw.split(euUrl);

  return (
    <div className="mh min-h-screen bg-mh-paper">
      <SEOMeta
        title={`${t('impressum_title')} | Microns Hub`}
        description={t('impressum_title')}
      />

      <div className={HERO_CLS}>
        <HeroGrid />
        <div className="mh-wrap relative pt-10 pb-10 md:pt-14 md:pb-12">
          <h1 className="mh-h1">{t('impressum_title')}</h1>
        </div>
      </div>

      <div className="mh-wrap py-10 md:py-14">
        <div className="mh-card max-w-[860px] p-6 sm:p-10 divide-y divide-mh-rule text-[16px] leading-[27px] text-mh-slate [&_p]:m-0 [&_p]:[overflow-wrap:anywhere]">
          <section className={BLOCK}>
            <h2 className="mh-h3 !mb-3">{t('impressum_section5')}</h2>

            <div className={ROW}>
              <h3 className={LABEL}>{t('impressum_operator')}:</h3>
              <p>{operatorName}</p>
            </div>

            <div className={ROW}>
              <h3 className={LABEL}>{t('impressum_acting_under')}:</h3>
              <p>{companyName}</p>
            </div>

            <div className={ROW}>
              <h3 className={LABEL}>{t('impressum_address')}:</h3>
              <p>
                {addressStreet}<br />
                {addressZipCity}<br />
                {addressCountry}
              </p>
            </div>
          </section>

          <section className={BLOCK}>
            <div className={ROW}>
              <h3 className={LABEL}>{t('impressum_contact')}:</h3>
              <p>
                {t('impressum_phone', 'Phone')}: <span className="mh-mono">{phone}</span><br />
                {t('impressum_email', 'E-Mail')}:{' '}
                <a href={`mailto:${email}`} className="mh-link">
                  {email}
                </a>
              </p>
            </div>
          </section>

          <section className={BLOCK}>
            <div className={ROW}>
              <h3 className={LABEL}>{t('impressum_legal_form')}:</h3>
              <p>{legalFormDetail}</p>
            </div>

            <div className={ROW}>
              <h3 className={LABEL}>{t('impressum_register_entry')}:</h3>
              <p>{registerDetail}</p>
            </div>

            <div className={ROW}>
              <h3 className={LABEL}>{t('impressum_vat_id')}:</h3>
              <p>{vatDetail}</p>
            </div>
          </section>

          <section className={BLOCK}>
            <h3 className={`${LABEL} mb-2`}>{t('impressum_eu_dispute')}</h3>
            <p>
              {euTextParts[0]}
              <a
                href={euUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mh-link"
              >
                {euUrl}
              </a>
              {euTextParts[1]}
            </p>
          </section>

          <section className={BLOCK}>
            <h3 className={`${LABEL} mb-2`}>{t('impressum_consumer_dispute')}</h3>
            <p>{consumerDisputeText}</p>
          </section>
        </div>
      </div>
    </div>
  );
};

export default ImpressumPage;
