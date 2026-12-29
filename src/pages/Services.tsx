import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { useServicePage } from '@/lib/service-pages';
import { withBrand, staticPageTitle } from '../../middleware/titles';
import { MhButton, SectionHeading, SpecTable, FaqList, CtaBand, Breadcrumbs } from '@/design';
import { serviceHeroPhoto, SERVICE_PHOTO_ALT } from '@/design/servicePhotos';
import { labelsFor, servicesIndexView, serviceHeadMeta, type ServicesIndexSectionId } from '../../middleware/labels/servicePageLabels';
import { LANGUAGES, BLOG_CATEGORIES, type Lang, type ServiceId } from '../../middleware/types';
import { materialsIndexPath } from '../../middleware/data/materialSlugs';
import { blogCategoryPath } from '../../middleware/blog';
import { blogCopy, blogCategoryCopy } from '../../middleware/labels/blogLabels';
import { HERO_CLS, HeroGrid, IconTile } from '@/components/content/HeroGrid';
import { serviceIcon } from '@/components/content/serviceIcons';
import { subPageLinks } from '../../middleware/labels/serviceSubLabels';
import { useServiceSubsText } from '@/lib/serviceSubsText';
import PagePlaceholder from '@/components/PagePlaceholder';

/**
 * Services index (rebuild Phase 4.2, mockup "Services"). Built from the shared view model in
 * middleware/labels/servicePageLabels.ts, which the Worker renderer (middleware/renderers/servicesIndex.ts)
 * uses too, so H1, ordered H2s, the selection table and the FAQ match the crawler HTML in every language.
 */
const Services = () => {
  const { t } = useTranslation();
  const { currentLanguage, getLocalizedPath } = useLanguage();
  const lang = ((LANGUAGES as readonly string[]).includes(currentLanguage) ? currentLanguage : 'en') as Lang;
  const subTexts = useServiceSubsText(lang);
  const { data: indexContent, isLoading } = useServicePage('index', currentLanguage);
  const labels = labelsFor(lang);
  const view = servicesIndexView(indexContent ?? null, labels, (k, d) => t(k, d));

  if (isLoading) {
    return <PagePlaceholder><main id="main" className="mh min-h-[70vh]" aria-busy="true" /></PagePlaceholder>;
  }

  const quote = getLocalizedPath('/quote');
  const contact = getLocalizedPath('/contact');
  const servicePath = (slug: string) => getLocalizedPath(`/services/${slug}`);
  const details = t('mh_details', 'Details');

  const head = serviceHeadMeta('index', indexContent, labels, (k, d) => t(k, d));

  const sectionBody = (id: ServicesIndexSectionId): React.ReactNode => {
    switch (id) {
      case 'processes':
        return (
          <ul className="list-none m-0 p-0 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {view.processes.map((p) => {
              const photo = serviceHeroPhoto(p.slug);
              const alt = SERVICE_PHOTO_ALT[p.slug];
              const Icon = serviceIcon(p.slug);
              return (
                <li key={p.slug} className="mh-card mh-card-link relative flex flex-col overflow-hidden">
                  <div className="aspect-[16/10] overflow-hidden border-b border-mh-rule">
                    {photo ? (
                      <img src={photo.src.replace('-1600.', '-800.')} width={800} height={500} alt={alt ? t(alt[0], alt[1]) : ''}
                        loading="lazy" decoding="async" className="mh-photo !rounded-none" />
                    ) : (
                      <div className="mh-placeholder !rounded-none relative w-full h-full bg-[linear-gradient(180deg,#fff_0%,var(--mh-desk)_100%)] font-display text-[20px] font-bold text-mh-muted" aria-hidden="true">
                        <HeroGrid />
                        <span className="relative">{p.name}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-6">
                    <div className="flex items-center gap-3">
                      <IconTile className="!w-10 !h-10 !rounded-[8px] [&_svg]:!w-5 [&_svg]:!h-5"><Icon /></IconTile>
                      <h3 className="mh-h3 m-0 !text-[20px]"><Link to={servicePath(p.slug)} className="text-mh-graphite no-underline hover:text-mh-teal after:absolute after:inset-0 after:content-['']">{p.name}</Link></h3>
                    </div>
                    <p className="m-0 mt-3 text-[16px] leading-[26px] text-mh-slate">{p.summary}</p>
                    <dl className="grid gap-3 m-0 mt-5 pt-4 border-t border-mh-rule flex-1">
                      <div><dt className="text-[12px] font-bold uppercase tracking-[0.06em] mh-muted">{labels.selectionBestFor}</dt><dd className="m-0 mt-1 font-semibold text-[15px] text-mh-graphite">{p.bestFor}</dd></div>
                      <div><dt className="text-[12px] font-bold uppercase tracking-[0.06em] mh-muted">{labels.selectionMaterials}</dt><dd className="m-0 mt-1 font-semibold text-[15px] text-mh-graphite">{p.materials}</dd></div>
                    </dl>
                    {subPageLinks(p.slug as ServiceId, lang, subTexts ?? null).length > 0 && (
                      <ul className="relative z-10 m-0 mt-4 p-0 list-none flex flex-wrap gap-x-4 gap-y-1">
                        {subPageLinks(p.slug as ServiceId, lang, subTexts ?? null).map((x) => (
                          <li key={x.id}><Link to={x.href} className="mh-link text-[15px]">{x.name}</Link></li>
                        ))}
                      </ul>
                    )}
                    <div className="relative z-10 flex flex-wrap items-center gap-x-5 gap-y-3 mt-6">
                      <MhButton to={servicePath(p.slug)} variant="outline" size="sm">
                        <span aria-hidden="true">{details}</span><span className="sr-only">{`${details}: ${p.name}`}</span>
                      </MhButton>
                      <Link to={quote} className="mh-link text-[15px] inline-flex items-center min-h-[40px]">{view.cta.quote}</Link>
                    </div>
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
          <div className="mh-card p-6 sm:p-8 lg:p-10">
            <p className="mh-lead m-0">{labels.chooseText}</p>
            <div className="flex flex-wrap gap-3 mt-8">
              <MhButton to={quote}>{view.cta.quote}</MhButton>
              <MhButton to={getLocalizedPath('/industries')} variant="outline">{labels.industriesLink}</MhButton>
            </div>
            {/* Materials hub and the five blog topics (SEO work order Phase 6.2); the Worker renderer prints the same. */}
            <p className="mt-8 mb-0"><Link to={materialsIndexPath(lang)} className="mh-link">{labels.allMaterials}</Link></p>
            <p className="mt-6 mb-0 font-semibold">{blogCopy(lang).topics}</p>
            <ul className="mt-3 mb-0 grid gap-2 sm:grid-cols-2 list-none p-0">
              {BLOG_CATEGORIES.map((c) => <li key={c}><Link to={blogCategoryPath(lang, c)} className="mh-link">{blogCategoryCopy(lang, c).name}</Link></li>)}
            </ul>
          </div>
        );
      case 'questions':
        return <FaqList items={view.faq.map((f) => ({ q: f.question, a: f.answer }))} />;
      default:
        return null;
    }
  };

  return (
    <main id="main" className="mh">
      <SEOMeta title={head?.title ? withBrand(head.title) : staticPageTitle('services-index', lang)} />

      <section className={HERO_CLS}>
        <HeroGrid />
        <div className="mh-wrap relative pt-6 pb-12 md:pb-16">
          <Breadcrumbs
            label={t('mh_breadcrumb', 'Breadcrumb')}
            items={[{ label: t('home', 'Home'), to: getLocalizedPath('/') }, { label: view.h1 }]}
          />
          <div className="mt-8 md:mt-10"><h1 className="mh-h1 max-w-[20ch]">{view.h1}</h1></div>
          <p className="mh-lead mt-5 mb-0">{view.intro}</p>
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
