import React from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { useServicePage } from '@/lib/service-pages';
import { generateFAQPageSchema } from '@/lib/schema';
import { MhButton, SectionHeading, SpecTable, FaqList, CtaBand, Breadcrumbs } from '@/design';
import { serviceHeroPhoto, SERVICE_PHOTO_ALT } from '@/design/servicePhotos';
import { labelsFor, servicesIndexView, serviceHeadMeta, type ServicesIndexSectionId } from '../../middleware/labels/servicePageLabels';
import { localizedPath } from '../../middleware/slugs';
import { LANGUAGES, type Lang, type ServiceId } from '../../middleware/types';

const SITE_BASE_URL = 'https://www.micronshub.eu';

/**
 * Services index (rebuild Phase 4.2, mockup "Services"). Built from the shared view model in
 * middleware/labels/servicePageLabels.ts, which the Worker renderer (middleware/renderers/servicesIndex.ts)
 * uses too, so H1, ordered H2s, the selection table and the FAQ match the crawler HTML in every language.
 */
const Services = () => {
  const { t } = useTranslation();
  const { currentLanguage, getLocalizedPath } = useLanguage();
  const lang = ((LANGUAGES as readonly string[]).includes(currentLanguage) ? currentLanguage : 'en') as Lang;
  const { data: indexContent, isLoading } = useServicePage('index', currentLanguage);
  const labels = labelsFor(lang);
  const view = servicesIndexView(indexContent ?? null, labels, (k, d) => t(k, d));

  const canonicalUrl = `${SITE_BASE_URL}${localizedPath(lang, 'services-index')}`;
  const hreflangLinks = [
    ...LANGUAGES.map((l) => ({ lang: l as string, url: `${SITE_BASE_URL}${localizedPath(l, 'services-index')}` })),
    { lang: 'x-default', url: `${SITE_BASE_URL}${localizedPath('en', 'services-index')}` },
  ];

  if (isLoading) {
    return <main id="main" className="mh min-h-[70vh]" aria-busy="true" />;
  }

  const quote = getLocalizedPath('/quote');
  const contact = getLocalizedPath('/contact');
  const servicePath = (slug: string) => getLocalizedPath(`/services/${slug}`);
  const details = t('mh_details', 'Details');

  // Same ItemList as the Worker renderer: the six processes with their visible names and localized URLs.
  const itemListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: view.processes.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: p.name,
      url: `${SITE_BASE_URL}${localizedPath(lang, 'service-detail', p.slug as ServiceId)}`,
    })),
  };
  const head = serviceHeadMeta('index', indexContent, labels, (k, d) => t(k, d));
  const faqSchema = generateFAQPageSchema(view.faq);

  const sectionBody = (id: ServicesIndexSectionId): React.ReactNode => {
    switch (id) {
      case 'processes':
        return (
          <ul className="mh-ruled">
            {view.processes.map((p) => {
              const photo = serviceHeroPhoto(p.slug);
              const alt = SERVICE_PHOTO_ALT[p.slug];
              return (
                <li key={p.slug} className="grid gap-6 py-8 md:grid-cols-[260px_1fr] lg:grid-cols-[300px_1fr_auto] lg:gap-10">
                  <div className="aspect-[4/3] overflow-hidden">
                    {photo ? (
                      <img src={photo.src.replace('-1600.', '-800.')} width={800} height={500} alt={alt ? t(alt[0], alt[1]) : ''}
                        loading="lazy" decoding="async" className="mh-photo" />
                    ) : (
                      <div className="mh-placeholder w-full h-full font-display text-[22px] font-bold" aria-hidden="true">{p.name}</div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="mh-h3 m-0"><Link to={servicePath(p.slug)} className="text-mh-graphite no-underline hover:text-mh-teal">{p.name}</Link></h3>
                    <p className="m-0 mt-3 text-[17px]">{p.summary}</p>
                    <dl className="grid sm:grid-cols-2 gap-x-8 gap-y-3 m-0 mt-5">
                      <div><dt className="mh-small mh-muted">{labels.selectionBestFor}</dt><dd className="m-0 mt-0.5 font-semibold text-[15px]">{p.bestFor}</dd></div>
                      <div><dt className="mh-small mh-muted">{labels.selectionMaterials}</dt><dd className="m-0 mt-0.5 font-semibold text-[15px]">{p.materials}</dd></div>
                    </dl>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-3 md:col-start-2 lg:col-start-auto lg:flex-col lg:items-end lg:justify-start">
                    <MhButton to={servicePath(p.slug)} variant="outline" size="sm" className="lg:w-full">
                      <span aria-hidden="true">{details}</span><span className="sr-only">{`${details}: ${p.name}`}</span>
                    </MhButton>
                    <Link to={quote} className="mh-link text-[16px]">{view.cta.quote}</Link>
                  </div>
                </li>
              );
            })}
          </ul>
        );
      case 'selection':
        return (
          <>
            <SpecTable
              caption={labels.selectionTitle}
              columns={[
                { key: 'process', header: labels.selectionProcess },
                { key: 'bestFor', header: labels.selectionBestFor },
                { key: 'materials', header: labels.selectionMaterials },
              ]}
              rows={view.processes.map((p) => ({
                id: p.slug,
                process: <Link to={servicePath(p.slug)} className="mh-link">{p.name}</Link>,
                bestFor: p.bestFor,
                materials: p.materials,
              }))}
            />
          </>
        );
      case 'choose':
        return (
          <>
            <p className="mh-lead m-0">{labels.chooseText}</p>
            <div className="flex flex-wrap gap-3 mt-8">
              <MhButton to={quote}>{view.cta.quote}</MhButton>
              <MhButton to={getLocalizedPath('/industries')} variant="outline">{labels.industriesLink}</MhButton>
            </div>
          </>
        );
      case 'questions':
        return <FaqList items={view.faq.map((f) => ({ q: f.question, a: f.answer }))} />;
      default:
        return null;
    }
  };

  return (
    <main id="main" className="mh">
      <SEOMeta
        title={head?.title || view.h1}
        description={head?.description || view.intro}
        canonicalUrl={canonicalUrl}
        hreflangLinks={hreflangLinks}
      />
      <Helmet>
        <script type="application/ld+json">{JSON.stringify(itemListSchema)}</script>
        {faqSchema && <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>}
      </Helmet>

      <section className="pt-6 pb-12 md:pb-16 border-b border-mh-rule">
        <div className="mh-wrap">
          <Breadcrumbs
            label={t('mh_breadcrumb', 'Breadcrumb')}
            items={[{ label: t('home', 'Home'), to: getLocalizedPath('/') }, { label: view.h1 }]}
          />
          <div className="mt-8"><h1 className="mh-h1 max-w-[20ch]">{view.h1}</h1></div>
          <p className="mh-lead mt-6 mb-0">{view.intro}</p>
        </div>
      </section>

      {view.sections.map((s) => (
        <section key={s.id} id={s.id} aria-labelledby={`h-${s.id}`} className={`mh-section ${s.id === 'choose' ? 'mh-desk' : ''}`}>
          <div className="mh-wrap">
            <SectionHeading id={`h-${s.id}`} title={s.title} intro={s.id === 'selection' ? labels.selectionIntro : undefined} />
            {sectionBody(s.id)}
          </div>
        </section>
      ))}

      <CtaBand
        title={view.cta.title}
        text={view.cta.text}
        actions={<>
          <MhButton to={quote}>{view.cta.quote}</MhButton>
          <MhButton to={contact} variant="outline">{view.cta.engineer}</MhButton>
        </>}
      />
    </main>
  );
};

export default Services;
