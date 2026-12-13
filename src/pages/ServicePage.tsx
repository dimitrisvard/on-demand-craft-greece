import React from 'react';
import { Helmet } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { useServicePage } from '@/lib/service-pages';
import { generateServiceSchema, generateFAQPageSchema } from '@/lib/schema';
import {
  MhButton, SectionHeading, SpecBlock, InPageNav, SpecTable, CapabilityGrid, FaqList, CtaBand, Breadcrumbs, CapabilityList,
} from '@/design';
import { serviceHeroPhoto, SERVICE_PHOTO_ALT } from '@/design/servicePhotos';
import { labelsFor, serviceDetailView, serviceHeadMeta, type ServiceSectionId } from '../../middleware/labels/servicePageLabels';
import { localizedPath } from '../../middleware/slugs';
import { materialHrefForRowName } from '../../middleware/data/materialSlugs';
import { Link } from 'react-router-dom';
import { LANGUAGES, type Lang, type ServiceId } from '../../middleware/types';

const SITE_BASE_URL = 'https://www.micronshub.eu';
// Sections on the desk ground. Tables stay on the white sheet (their sticky first column is white).
const DESK_SECTIONS = new Set<ServiceSectionId>(['processes', 'questions']);

interface ServicePageProps {
  slug: string;
}

/**
 * Service page template (rebuild Phase 4.3, mockup "ServiceCNC"). The body comes from the shared view model
 * in middleware/labels/servicePageLabels.ts, which the Worker renderer (middleware/renderers/serviceDetail.ts)
 * uses too: H1, ordered H2s and section contents are the same in the visible page and the crawler HTML.
 * Only values present in the service_pages row are shown (rule 8); lead times are not rendered (M-09).
 */
const ServicePage: React.FC<ServicePageProps> = ({ slug }) => {
  const { t } = useTranslation();
  const { currentLanguage, getLocalizedPath } = useLanguage();
  const lang = ((LANGUAGES as readonly string[]).includes(currentLanguage) ? currentLanguage : 'en') as Lang;
  const { data: content, isLoading } = useServicePage(slug, currentLanguage);
  const labels = labelsFor(lang);
  const view = serviceDetailView(slug, content ?? null, labels, (k, d) => t(k, d));

  // Canonical and hreflang use the Worker's localized paths (middleware/slugs.ts), so both heads agree.
  const pathFor = (l: Lang) => localizedPath(l, 'service-detail', slug as ServiceId);
  const canonicalUrl = `${SITE_BASE_URL}${pathFor(lang)}`;
  const hreflangLinks = [
    ...LANGUAGES.map((l) => ({ lang: l as string, url: `${SITE_BASE_URL}${pathFor(l)}` })),
    { lang: 'x-default', url: `${SITE_BASE_URL}${pathFor('en')}` },
  ];

  if (isLoading) {
    return <main id="main" className="mh min-h-[70vh]" aria-busy="true" />;
  }

  const quote = getLocalizedPath('/quote');
  const contact = getLocalizedPath('/contact');
  const photo = serviceHeroPhoto(slug);
  const alt = SERVICE_PHOTO_ALT[slug];
  // Head text after the rule 8 filter, the same function middleware/meta.ts uses for the crawler head.
  const head = serviceHeadMeta(slug, content, labels, (k, d) => t(k, d));
  const serviceSchema = content
    ? generateServiceSchema({ ...content, meta_description: head?.description ?? view.heroText }, canonicalUrl)
    : null;
  const faqSchema = generateFAQPageSchema(view.faq);

  const sectionBody = (id: ServiceSectionId): React.ReactNode => {
    switch (id) {
      case 'overview':
        return <p className="mh-lead m-0">{view.overview}</p>;
      case 'processes':
        return <CapabilityGrid items={view.capabilities.map((c) => ({ title: c.label, text: c.detail }))} />;
      case 'materials':
        return (
          <SpecTable
            caption={labels.materials}
            columns={[
              { key: 'material', header: labels.materialHeader },
              { key: 'grade', header: labels.gradeHeader },
              { key: 'properties', header: labels.propertiesHeader },
              { key: 'uses', header: labels.commonUsesHeader },
            ]}
            rows={view.materials.map((m, i) => {
              // Material pages exist in English only (Phase 4.4); the Worker renderer links the same rows.
              const href = lang === 'en' ? materialHrefForRowName(m.material) : null;
              return { id: `${m.material}-${i}`, ...m, material: href ? <Link to={href} className="mh-link">{m.material}</Link> : m.material };
            })}
          />
        );
      case 'tolerances':
        return (
          <SpecTable
            caption={labels.tolerances}
            columns={[
              { key: 'spec', header: labels.specHeader },
              { key: 'value', header: labels.valueHeader },
              { key: 'notes', header: labels.notesHeader },
            ]}
            rows={view.tolerances.map((x, i) => ({ id: `${x.spec}-${i}`, ...x }))}
          />
        );
      case 'applications':
        return (
          <>
            <CapabilityGrid items={view.applications.map((a) => ({ title: a.name, text: a.description }))} />
            <p className="mt-6 mb-0"><a href={getLocalizedPath('/industries')} className="mh-link">{labels.industriesLink}</a></p>
          </>
        );
      case 'questions':
        return <FaqList items={view.faq.map((f) => ({ q: f.question, a: f.answer }))} />;
      case 'related':
        return (
          <>
            <CapabilityList
              linkLabel={t('mh_details', 'Details')}
              items={view.related.map((r) => ({ to: getLocalizedPath(`/services/${r.slug}`), name: r.label, summary: r.description }))}
            />
            <p className="mt-6 mb-0"><a href={getLocalizedPath('/services')} className="mh-link">{labels.allServices}</a></p>
          </>
        );
      default:
        return null;
    }
  };

  return (
    <main id="main" className="mh">
      <SEOMeta
        title={head?.title || view.h1}
        description={head?.description || view.heroText}
        canonicalUrl={canonicalUrl}
        hreflangLinks={hreflangLinks}
        ogImage={photo?.src}
      />
      <Helmet>
        {serviceSchema && <script type="application/ld+json">{JSON.stringify(serviceSchema)}</script>}
        {faqSchema && <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>}
      </Helmet>

      <section className="pt-6 pb-10 md:pb-14">
        <div className="mh-wrap">
          <Breadcrumbs
            label={t('mh_breadcrumb', 'Breadcrumb')}
            items={[
              { label: t('home', 'Home'), to: getLocalizedPath('/') },
              { label: t('seo_services_title', 'Services'), to: getLocalizedPath('/services') },
              { label: view.h1 },
            ]}
          />
          <div className={`grid gap-10 mt-8 ${photo ? 'lg:grid-cols-2 lg:items-center' : ''}`}>
            <div className="min-w-0">
              <h1 className="mh-h1 max-w-[18ch]">{view.h1}</h1>
              {view.heroText && <p className="mh-lead mt-6 mb-0 max-w-[44ch]">{view.heroText}</p>}
              <div className="flex flex-wrap gap-3 mt-8">
                <MhButton to={quote}>{view.cta.quote}</MhButton>
                <MhButton to={contact} variant="outline">{view.cta.engineer}</MhButton>
              </div>
            </div>
            {photo && (
              <div className="aspect-[16/10] overflow-hidden">
                <img
                  src={photo.src}
                  srcSet={photo.srcSet}
                  sizes="(min-width: 1024px) 600px, 100vw"
                  width={photo.width}
                  height={photo.height}
                  alt={alt ? t(alt[0], alt[1]) : ''}
                  loading="eager"
                  decoding="async"
                  className="mh-photo"
                />
              </div>
            )}
          </div>
          {view.spec.length > 0 && (
            <div className="mt-10">
              <SpecBlock cells={view.spec} />
            </div>
          )}
        </div>
      </section>

      <InPageNav label={labels.onThisPage} items={view.sections.map((s) => ({ id: s.id, label: s.title }))} />

      {view.sections.map((s) => (
        <section
          key={s.id}
          id={s.id}
          aria-labelledby={`h-${s.id}`}
          className={`mh-section scroll-mt-[48px] ${DESK_SECTIONS.has(s.id) ? 'mh-desk' : ''}`}
        >
          <div className="mh-wrap">
            <SectionHeading id={`h-${s.id}`} title={s.title} />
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

export default ServicePage;
