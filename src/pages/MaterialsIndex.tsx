import React, { useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SEOMeta from '@/components/SEOMeta';
import { Breadcrumbs, SectionHeading, SpecTable, InPageNav, CtaBand, MhButton } from '@/design';
import { materialLabels, materialsIndexView } from '../../middleware/labels/materialLabels';

const SITE_BASE_URL = 'https://www.micronshub.eu';

/**
 * Materials explorer (rebuild Phase 4.4, English only): family, then grade with key properties, then a link to
 * the material page. The content comes from middleware/labels/materialLabels.ts, which the Worker renderer
 * (middleware/renderers/materials.ts) uses too, so the H1 and the ordered H2s match the crawler HTML.
 */
const MaterialsIndex: React.FC = () => {
  const { t } = useTranslation();
  const l = materialLabels();
  const view = materialsIndexView();
  const { hash } = useLocation();
  const canonicalUrl = `${SITE_BASE_URL}${view.canonicalPath}`;
  const families = view.sections.filter((s) => s.rows);

  // Links from the service pages point at a family section (#aluminium). The page renders after the lazy
  // chunk loads, so jump to the section once it exists.
  useEffect(() => {
    if (!hash) return;
    const el = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (el) el.scrollIntoView();
  }, [hash]);

  const itemList = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: families.flatMap((s) => s.rows ?? []).map((r, i) => ({
      '@type': 'ListItem', position: i + 1, name: r.name, url: `${SITE_BASE_URL}${r.href}`,
    })),
  };
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: view.crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.label, item: `${SITE_BASE_URL}${c.href}` })),
  };

  return (
    <main id="main" className="mh">
      <SEOMeta
        title={view.title}
        description={view.description}
        canonicalUrl={canonicalUrl}
        hreflangLinks={[{ lang: 'en', url: canonicalUrl }, { lang: 'x-default', url: canonicalUrl }]}
      />
      <Helmet>
        <script type="application/ld+json">{JSON.stringify(breadcrumbLd)}</script>
        <script type="application/ld+json">{JSON.stringify(itemList)}</script>
      </Helmet>

      <section className="pt-6 pb-10 md:pb-14">
        <div className="mh-wrap">
          <Breadcrumbs label={t('mh_breadcrumb', 'Breadcrumb')} items={view.crumbs.map((c, i) => ({ label: c.label, to: i < view.crumbs.length - 1 ? c.href : undefined }))} />
          <h1 className="mh-h1 mt-8 max-w-[20ch]">{view.h1}</h1>
          <p className="mh-lead mt-6 mb-0 max-w-[60ch]">{view.lead}</p>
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
                  density: r.density,
                  tensile: r.tensile,
                  maxTemp: r.maxTemp,
                  rating: r.rating,
                }))}
              />
            ) : (
              <div className="max-w-[70ch]">
                {l.readingText.map((p) => <p key={p} className="m-0 mb-4 text-[17px] leading-[28px]">{p}</p>)}
              </div>
            )}
          </div>
        </section>
      ))}

      <CtaBand
        title={view.ctaTitle}
        text={view.ctaText}
        actions={<>
          <MhButton to="/en/quote">{l.quote}</MhButton>
          <MhButton to="/en/contact" variant="outline">{l.engineer}</MhButton>
        </>}
      />
    </main>
  );
};

export default MaterialsIndex;
