import React, { useEffect } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import PagePlaceholder from '@/components/PagePlaceholder';
import SEOMeta from '@/components/SEOMeta';
import { Breadcrumbs, SectionHeading, SpecTable, InPageNav, CtaBand, MhButton } from '@/design';
import NotFound from './NotFound';
import { materialsIndexView } from '../../middleware/labels/materialLabels';
import { localizedPath } from '../../middleware/slugs';
import type { Lang } from '../../middleware/types';
import { useMaterialsText } from '@/lib/materialsText';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';

/** Spec values in Fira Code (text unchanged; empty values stay empty so the table still omits them). */
const mono = (v: React.ReactNode) => (v === null || v === undefined || v === '' ? v : <span className="mh-mono">{v}</span>);

const SITE_BASE_URL = 'https://www.micronshub.eu';

/**
 * Materials explorer (/{lang}/materials): family, then grade with key properties, then a link to the material
 * page. The content comes from middleware/labels/materialLabels.ts and the language file of the URL's language
 * (middleware/data/materials-i18n/), which the Worker renderer (middleware/renderers/materials.ts) uses too, so
 * the H1 and the ordered H2s match the crawler HTML. A language without material pages shows the 404 page.
 */
const MaterialsIndex: React.FC = () => {
  const { t } = useTranslation();
  const { lang = 'en' } = useParams<{ lang: string }>();
  const text = useMaterialsText(lang);
  const view = text ? materialsIndexView(lang, text) : null;
  const { hash } = useLocation();

  // Links from the service pages point at a family section (#aluminium). The page renders after the lazy
  // chunk loads, so jump to the section once it exists.
  useEffect(() => {
    if (!hash) return;
    const el = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (el) el.scrollIntoView();
  }, [hash, view !== null]);

  if (!text) return <PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>;
  if (!view) return <NotFound />;
  const l = view.labels;
  const canonicalUrl = `${SITE_BASE_URL}${view.canonicalPath}`;
  const families = view.sections.filter((s) => s.rows);

  return (
    <main id="main" className="mh">
      <SEOMeta
        title={view.title}
        description={view.description}
        canonicalUrl={canonicalUrl}
        hreflangLinks={view.alternates.map((a) => ({ lang: a.lang, url: `${SITE_BASE_URL}${a.path}` }))}
      />
      {/* No JSON-LD here: the Worker document carries BreadcrumbList and ItemList (middleware/renderers/materials.ts). */}

      <section className={HERO_CLS}>
        <HeroGrid />
        <div className="mh-wrap relative pt-6 pb-12 md:pb-16">
          <Breadcrumbs label={t('mh_breadcrumb', 'Breadcrumb')} items={view.crumbs.map((c, i) => ({ label: c.label, to: i < view.crumbs.length - 1 ? c.href : undefined }))} />
          <h1 className="mh-h1 !mt-8 md:!mt-10 max-w-[20ch]">{view.h1}</h1>
          <p className="mh-lead mt-5 mb-0 max-w-[60ch]">{view.lead}</p>
        </div>
      </section>

      <InPageNav label={l.onThisPage} items={view.sections.map((s) => ({ id: s.id, label: s.title }))} />

      {view.sections.map((s, i) => (
        <section
          key={s.id}
          id={s.id}
          aria-labelledby={`h-${s.id}`}
          className={`mh-section scroll-mt-[48px] ${i % 2 === 1 ? 'mh-desk' : ''}`}
        >
          <div className="mh-wrap">
            <SectionHeading id={`h-${s.id}`} title={s.title} intro={s.intro} />
            {s.rows ? (
              <SpecTable
                caption={s.title}
                columns={[
                  { key: 'name', header: l.gradeHeader },
                  { key: 'designation', header: l.designationHeader },
                  { key: 'density', header: l.densityHeader },
                  { key: 'tensile', header: l.tensileHeader },
                  { key: 'maxTemp', header: l.maxTempHeader },
                  { key: 'rating', header: l.ratingHeader },
                ]}
                rows={s.rows.map((r) => ({
                  id: r.slug,
                  name: <Link to={r.href} className="mh-link">{r.name}</Link>,
                  designation: r.designation,
                  density: mono(r.density),
                  tensile: mono(r.tensile),
                  maxTemp: mono(r.maxTemp),
                  rating: r.rating,
                }))}
              />
            ) : (
              <div className="mh-card p-6 sm:p-8 max-w-[76ch]">
                {view.readingText.map((p) => <p key={p} className="m-0 mb-4 last:mb-0 text-[17px] leading-[28px] text-mh-slate">{p}</p>)}
              </div>
            )}
          </div>
        </section>
      ))}

      <CtaBand
        title={view.ctaTitle}
        text={view.ctaText}
        actions={<>
          <MhButton to={localizedPath(lang as Lang, 'quote')}>{l.quote}</MhButton>
          <MhButton to={localizedPath(lang as Lang, 'contact')} variant="outline">{l.engineer}</MhButton>
        </>}
      />
    </main>
  );
};

export default MaterialsIndex;
