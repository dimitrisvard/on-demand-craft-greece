import React from 'react';
import { useTranslation } from 'react-i18next';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { useServicePage } from '@/lib/service-pages';
import { withBrand, serviceFallbackTitle } from '../../middleware/titles';
import {
  MhButton, SectionHeading, SpecBlock, InPageNav, SpecTable, CapabilityGrid, FaqList, CtaBand, Breadcrumbs, CapabilityList,
} from '@/design';
import { serviceHeroPhoto, SERVICE_PHOTO_ALT } from '@/design/servicePhotos';
import { labelsFor, serviceDetailView, serviceHeadMeta, serviceViewTexts, type ServiceSectionId } from '../../middleware/labels/servicePageLabels';
import { standardsNamed, namesIso2768, STANDARDS_LABELS } from '../../middleware/labels/standardLinks';
import { PROTOTYPING_TABLE } from '../../middleware/labels/prototypingTable';
import { SUB_PAGES_TITLE, subPageLinks } from '../../middleware/labels/serviceSubLabels';
import { useServiceSubsText } from '@/lib/serviceSubsText';
import { materialHrefForServiceRow } from '../../middleware/data/materialSlugs';
import { Link } from 'react-router-dom';
import { serviceLinkSet, type LinkItem } from '../../middleware/serviceLinks';
import { useBlogData } from '@/hooks/useBlogData';
import { useMaterialsText } from '@/lib/materialsText';
import { LANGUAGES, type Lang, type ServiceId } from '../../middleware/types';
import { sketchCopy } from '../../middleware/labels/quoteLabels';
import { useSiteFlag } from '@/lib/siteFlags';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';
import PagePlaceholder from '@/components/PagePlaceholder';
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
  const sketches = useSiteFlag('quote.sketch_upload').on;
  const sketch = sketchCopy((k, d) => t(k, d));
  const { data: blog } = useBlogData(lang);
  const mtext = useMaterialsText(lang);
  // Same links as the Worker renderer (middleware/serviceLinks.ts, SEO work order Phase 6.2).
  const links = serviceLinkSet(lang, slug as ServiceId, blog, (s) => mtext?.materials[s]?.name ?? s, (k, d) => t(k, d));
  // Standards the page names, linked to their pool entries (middleware/labels/standardLinks.ts).
  const viewTexts = serviceViewTexts(view);
  const standards = standardsNamed(viewTexts, lang);
  // Sub-pages of this service (Phase 6.2), the same list the Worker renderer prints under the processes.
  const subTexts = useServiceSubsText(lang);
  const subs = subPageLinks(slug as ServiceId, lang, subTexts ?? null);
  const linkList = (items: LinkItem[]) => (
    <ul className="mt-3 mb-0 grid gap-2 sm:grid-cols-2 list-none p-0">
      {items.map((l) => <li key={l.href}><Link to={l.href} className="mh-link">{l.label}</Link></li>)}
    </ul>
  );

  if (isLoading) {
    return <PagePlaceholder><main id="main" className="mh min-h-[70vh]" aria-busy="true" /></PagePlaceholder>;
  }

  const quote = getLocalizedPath('/quote');
  const contact = getLocalizedPath('/contact');
  const photo = serviceHeroPhoto(slug);
  const alt = SERVICE_PHOTO_ALT[slug];
  // Head text after the rule 8 filter, the same function middleware/meta.ts uses for the crawler head.
  const head = serviceHeadMeta(slug, content, labels, (k, d) => t(k, d));

  const sectionBody = (id: ServiceSectionId): React.ReactNode => {
    switch (id) {
      case 'overview':
        return <p className="mh-lead m-0">{view.overview}</p>;
      case 'processes':
        return (
          <>
            <CapabilityGrid items={view.capabilities.map((c) => ({ title: c.label, text: c.detail }))} />
            {slug === 'rapid-prototyping' && (
              <div className="mt-8">
                <SpecTable
                  caption={PROTOTYPING_TABLE[lang].caption}
                  columns={[
                    { key: 'process', header: PROTOTYPING_TABLE[lang].headers[0] },
                    { key: 'best', header: PROTOTYPING_TABLE[lang].headers[1] },
                    { key: 'materials', header: PROTOTYPING_TABLE[lang].headers[2] },
                  ]}
                  rows={PROTOTYPING_TABLE[lang].rows.map(([process, best, materials]) => ({ id: process, process, best, materials }))}
                />
              </div>
            )}
            {subs.length > 0 && (
              <>
                <p className="mt-8 mb-0 font-semibold">{SUB_PAGES_TITLE[lang]}</p>
                {linkList(subs.map((x) => ({ href: x.href, label: x.name })))}
              </>
            )}
          </>
        );
      case 'materials':
        return (
          <>
          <SpecTable
            caption={labels.materials}
            columns={[
              { key: 'material', header: labels.materialHeader },
              { key: 'grade', header: labels.gradeHeader },
              { key: 'properties', header: labels.propertiesHeader },
              { key: 'uses', header: labels.commonUsesHeader },
            ]}
            rows={view.materials.map((m, i) => {
              // The material page in the page's language; the Worker renderer links the same rows.
              const href = materialHrefForServiceRow(slug, m, view.materialsSourceCount, lang);
              return { id: `${m.material}-${i}`, ...m, material: href ? <Link to={href} className="mh-link">{m.material}</Link> : m.material };
            })}
          />
          <p className="mt-8 mb-0 font-semibold">{labels.materialPagesTitle}</p>
          {linkList(links.materials)}
          <p className="mt-4 mb-0"><Link to={links.materialsHub} className="mh-link">{labels.allMaterials}</Link></p>
          </>
        );
      case 'tolerances':
        return (
          <>
          <SpecTable
            caption={labels.tolerances}
            columns={[
              { key: 'spec', header: labels.specHeader },
              { key: 'value', header: labels.valueHeader },
              { key: 'notes', header: labels.notesHeader },
            ]}
            rows={view.tolerances.map((x, i) => ({ id: `${x.spec}-${i}`, ...x }))}
          />
          {standards.length > 0 && (
            <>
              <p className="mt-8 mb-0 font-semibold">{STANDARDS_LABELS[lang].title}</p>
              <ul className="mt-2 mb-0 pl-5 list-disc">
                {standards.map((x) => (
                  <li key={x.id}>
                    <a href={x.href} rel="noopener" hrefLang={x.hreflang} className="mh-link">{x.name}</a>, {x.publisher}: {x.title}
                  </li>
                ))}
              </ul>
              {namesIso2768(viewTexts) && <p className="mt-4 mb-0">{STANDARDS_LABELS[lang].iso2768}</p>}
            </>
          )}
          </>
        );
      case 'applications':
        return (
          <>
            <CapabilityGrid items={view.applications.map((a) => ({ title: a.name, text: a.description }))} />
            <p className="mt-8 mb-0 font-semibold">{labels.industriesTitle}</p>
            {linkList(links.industries)}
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
            {links.guides.length > 0 && (
              <>
                <p className="mt-8 mb-0 font-semibold">{labels.guidesTitle}</p>
                {linkList(links.guides)}
              </>
            )}
            {links.relatedTopics.length > 0 && linkList(links.relatedTopics)}
            <p className="mt-6 mb-0"><Link to={links.topic} className="mh-link">{labels.topicLink}</Link></p>
          </>
        );
      default:
        return null;
    }
  };

  return (
    <main id="main" className="mh">
      <SEOMeta title={head?.title ? withBrand(head.title) : serviceFallbackTitle(slug as ServiceId, lang)} />

      <section className={HERO_CLS}>
        <HeroGrid />
        <div className="mh-wrap relative pt-6 pb-12 md:pb-16">
          <Breadcrumbs
            label={t('mh_breadcrumb', 'Breadcrumb')}
            items={[
              { label: t('home', 'Home'), to: getLocalizedPath('/') },
              { label: t('seo_services_title', 'Services'), to: getLocalizedPath('/services') },
              { label: view.h1 },
            ]}
          />
          <div className={`grid gap-10 mt-8 md:mt-10 ${photo ? 'lg:grid-cols-[1.05fr_0.95fr] lg:gap-14 lg:items-center' : ''}`}>
            <div className="min-w-0">
              <h1 className="mh-h1 max-w-[18ch]">{view.h1}</h1>
              {view.heroText && <p className="mh-lead mt-5 mb-0 max-w-[50ch]">{view.heroText}</p>}
              <div className="flex flex-wrap gap-3 mt-8">
                <MhButton to={quote}>{view.cta.quote}</MhButton>
                <MhButton to={contact} variant="outline">{view.cta.engineer}</MhButton>
              </div>
            </div>
            {photo && (
              <div className="aspect-[16/10] overflow-hidden rounded-[16px] border border-mh-rule shadow-[0_24px_60px_-20px_rgba(15,23,42,0.35)]">
                <img
                  src={photo.src}
                  srcSet={photo.srcSet}
                  sizes="(min-width: 1024px) 600px, 100vw"
                  width={photo.width}
                  height={photo.height}
                  alt={alt ? t(alt[0], alt[1]) : ''}
                  loading="eager"
                  {...{ fetchpriority: 'high' }}
                  decoding="async"
                  className="mh-photo !rounded-none"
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
        note={sketches ? <><strong className="block text-white">{sketch.title}</strong> {sketch.text}</> : undefined}
        actions={<>
          <MhButton to={quote}>{view.cta.quote}</MhButton>
          <MhButton to={contact} variant="outline">{view.cta.engineer}</MhButton>
        </>}
      />
    </main>
  );
};

export default ServicePage;
