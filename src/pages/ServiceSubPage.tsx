import React from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import PagePlaceholder from '@/components/PagePlaceholder';
import SEOMeta from '@/components/SEOMeta';
import NotFound from './NotFound';
import { Breadcrumbs, SectionHeading, SpecTable, InPageNav, FaqList, CtaBand, MhButton, RuledLinks } from '@/design';
import { serviceSubView } from '../../middleware/labels/serviceSubLabels';
import { localizedPath, resolvePageType } from '../../middleware/slugs';
import { labelsFor } from '../../middleware/labels/servicePageLabels';
import { LANGUAGES, type Lang } from '../../middleware/types';
import { useServiceSubsText } from '@/lib/serviceSubsText';
import { useMaterialsText } from '@/lib/materialsText';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';

const SITE_BASE_URL = 'https://www.micronshub.eu';

/**
 * Service sub-page (/{lang}/<services>/<parent>/<sub>, SEO work order Phase 6.2). Body from the shared view model in
 * middleware/labels/serviceSubLabels.ts, which the Worker renderer (middleware/renderers/serviceSub.ts) also uses:
 * H1, ordered H2s and links match the crawler HTML. A path that is not a sub-page shows the 404 page.
 */
const ServiceSubPage: React.FC = () => {
  const { t } = useTranslation();
  const { lang: langParam = 'en' } = useParams<{ lang: string }>();
  const { pathname } = useLocation();
  const lang = ((LANGUAGES as readonly string[]).includes(langParam) ? langParam : 'en') as Lang;
  const text = useServiceSubsText(lang);
  const materials = useMaterialsText(lang);
  const route = resolvePageType(lang, pathname.split('/').filter(Boolean).slice(1).map((x) => decodeURIComponent(x)));
  if (!route || route.type !== 'service-sub' || !route.subId) return <NotFound />;
  if (text === undefined || !materials) return <PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>;
  const names = Object.fromEntries(Object.entries(materials.materials).map(([slug, m]) => [slug, m.name]));
  const view = serviceSubView(route.subId, lang, text, (k, d) => t(k, d), names);
  if (!view) return <NotFound />;
  const quote = localizedPath(lang, 'quote');
  const contact = localizedPath(lang, 'contact');
  const navItems = [
    ...view.sections.map((s) => ({ id: s.key, label: s.h2 })),
    { id: 'questions', label: view.labels.faq },
  ];

  return (
    <main id="main" className="mh">
      <SEOMeta
        title={view.title}
        description={view.description}
        canonicalUrl={`${SITE_BASE_URL}${view.canonicalPath}`}
        hreflangLinks={view.alternates.map((a) => ({ lang: a.lang, url: `${SITE_BASE_URL}${a.path}` }))}
      />
      {/* No JSON-LD here: the Worker document carries Service, BreadcrumbList and FAQPage (middleware/renderers/serviceSub.ts). */}

      <section className={HERO_CLS}>
        <HeroGrid />
        <div className="mh-wrap relative pt-6 pb-12 md:pb-16">
          <Breadcrumbs
            label={t('mh_breadcrumb', 'Breadcrumb')}
            items={view.crumbs.map((c, i) => ({ label: c.label, to: i < view.crumbs.length - 1 ? c.href : undefined }))}
          />
          <h1 className="mh-h1 !mt-8 md:!mt-10 max-w-[20ch]">{view.h1}</h1>
          <p className="mh-lead mt-5 mb-0 max-w-[60ch]">{view.lead}</p>
          <div className="flex flex-wrap gap-3 mt-8">
            <MhButton to={quote}>{view.cta.quote}</MhButton>
          </div>
        </div>
      </section>

      <InPageNav label={labelsFor(lang).onThisPage} items={navItems} />

      {view.sections.map((s) => (
        <section key={s.key} id={s.key} aria-labelledby={`h-${s.key}`} className="mh-section scroll-mt-[48px]">
          <div className="mh-wrap max-w-[80ch] lg:max-w-none">
            <SectionHeading id={`h-${s.key}`} title={s.h2} />
            {s.paragraphs.map((p) => <p key={p} className="mt-0 mb-4 text-[17px] leading-[29px] text-mh-slate max-w-[75ch]">{p}</p>)}
            {s.bullets && s.bullets.length > 0 && (
              <ul className="mh-card m-0 mt-2 px-6 py-2 list-none divide-y divide-mh-rule max-w-[80ch]">
                {s.bullets.map((b) => <li key={b} className="py-3 text-[16px] leading-[27px] text-mh-slate">{b}</li>)}
              </ul>
            )}
            {s.table && (
              <div className="mt-6">
                <SpecTable
                  caption={s.table.caption}
                  columns={s.table.head.map((h, i) => ({ key: `c${i}`, header: h }))}
                  rows={s.table.rows.map((r, ri) => ({ id: `r${ri}`, ...Object.fromEntries(r.map((c, ci) => [`c${ci}`, c])) }))}
                />
              </div>
            )}
            {s.materials && s.materials.length > 0 && (
              <>
                <h3 className="mh-h3 !text-[20px] mt-8 mb-4">{view.labels.materials}</h3>
                <RuledLinks columns={2} items={s.materials.map((m) => ({ to: m.href, label: m.name }))} />
              </>
            )}
            {s.standards && s.standards.length > 0 && (
              <>
                <h3 className="mh-h3 !text-[20px] mt-8 mb-4">{view.labels.standards}</h3>
                <ul className="m-0 p-0 list-none grid gap-2">
                  {s.standards.map((x) => (
                    <li key={x.id} className="text-[16px] leading-[27px] text-mh-slate">
                      <a href={x.href} rel="noopener" hrefLang={x.hreflang} className="mh-link">{x.name}</a>: {x.title} ({x.publisher})
                    </li>
                  ))}
                </ul>
                {view.labels.iso2768 && <p className="mh-small mh-muted mt-4 mb-0 max-w-[70ch]">{view.labels.iso2768}</p>}
              </>
            )}
          </div>
        </section>
      ))}

      <section id="questions" aria-labelledby="h-questions" className="mh-section mh-desk scroll-mt-[48px]">
        <div className="mh-wrap">
          <SectionHeading id="h-questions" title={view.labels.faq} />
          <FaqList items={view.faq} />
        </div>
      </section>

      {view.guides.length > 0 && (
        <section id="guides" aria-labelledby="h-guides" className="mh-section">
          <div className="mh-wrap">
            <SectionHeading id="h-guides" title={view.labels.guides} />
            <ul className="m-0 p-0 list-none grid gap-2">
              {view.guides.map((g) => <li key={g.href}><Link to={g.href} className="mh-link">{g.title}</Link></li>)}
            </ul>
          </div>
        </section>
      )}

      <section id="processes" aria-labelledby="h-processes" className="mh-section">
        <div className="mh-wrap">
          <SectionHeading id="h-processes" title={view.labels.siblings} />
          <RuledLinks columns={2} items={[{ to: view.parentLink.href, label: view.parentLink.label }, ...view.siblings.map((s) => ({ to: s.href, label: s.name }))]} />
        </div>
      </section>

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

export default ServiceSubPage;
