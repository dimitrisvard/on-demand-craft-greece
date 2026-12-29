import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import PagePlaceholder from '@/components/PagePlaceholder';
import SEOMeta from '@/components/SEOMeta';
import NotFound from './NotFound';
import {
  Breadcrumbs, SectionHeading, SpecBlock, SpecTable, InPageNav, CapabilityGrid, FaqList, CtaBand, MhButton, RuledLinks,
} from '@/design';
import { materialView, type MaterialSectionId } from '../../middleware/labels/materialLabels';
import { localizedPath } from '../../middleware/slugs';
import type { Lang } from '../../middleware/types';
import { useMaterialsText } from '@/lib/materialsText';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';

/** Spec values in Fira Code (text unchanged; empty values stay empty so the table still omits them). */
const mono = (v: React.ReactNode) => (v === null || v === undefined || v === '' ? v : <span className="mh-mono">{v}</span>);

const SITE_BASE_URL = 'https://www.micronshub.eu';
// Sections on the desk ground; tables stay on the white sheet (their sticky first column is white).
const DESK_SECTIONS = new Set<MaterialSectionId>(['processing', 'applications', 'questions']);

/**
 * Material page (/{lang}/materials/<slug>, mockup "Material"). Body from the shared view model in
 * middleware/labels/materialLabels.ts, which the Worker renderer (middleware/renderers/materials.ts) also uses:
 * H1, ordered H2s and contents match the crawler HTML. Numbers: middleware/data/materials.ts; words: the language
 * file of the URL's language (middleware/data/materials-i18n/). Unknown slug or a language without material
 * pages: the 404 page.
 */
const MaterialPage: React.FC = () => {
  const { t } = useTranslation();
  const { slug = '', lang: langParam = 'en' } = useParams<{ slug: string; lang: string }>();
  const text = useMaterialsText(langParam);
  if (!text) return <PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>;
  const view = materialView(slug, langParam, text);
  if (!view) return <NotFound />;
  const lang = langParam as Lang;
  const l = view.labels;
  const m = view.text;
  const canonicalUrl = `${SITE_BASE_URL}${view.canonicalPath}`;
  const quote = localizedPath(lang, 'quote');
  const contact = localizedPath(lang, 'contact');

  const body = (id: MaterialSectionId): React.ReactNode => {
    switch (id) {
      case 'properties':
        return (
          <>
            <SpecTable
              caption={l.properties}
              columns={[
                { key: 'label', header: l.propertyHeader },
                { key: 'value', header: l.valueHeader },
                { key: 'basis', header: l.basisHeader },
              ]}
              rows={view.properties.map((p) => ({ id: p.id, label: p.label, value: mono(p.value), basis: p.basis }))}
            />
            <p className="mh-small mh-muted mt-4 mb-0 max-w-[70ch]">{l.propertiesNote}</p>
          </>
        );
      case 'designations':
        return (
          <>
            <SpecTable
              caption={l.designations}
              columns={[{ key: 'system', header: l.systemHeader }, { key: 'value', header: l.designationHeader }]}
              rows={view.designations.map((d) => ({ id: d.id, system: d.system, value: mono(d.value) }))}
            />
            {view.standards.length > 0 && (
              <>
                <p className="mt-8 mb-0 font-semibold">{view.standardsTitle}</p>
                <ul className="mt-2 mb-0 pl-5 list-disc">
                  {view.standards.map((x) => (
                    <li key={x.id}>
                      <a href={x.href} rel="noopener" hrefLang={x.hreflang} className="mh-link">{x.name}</a>, {x.publisher}: {x.title}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        );
      case 'processing':
        return (
          <div className="grid gap-6 lg:grid-cols-2 lg:gap-8 items-start">
            <ul className="mh-card m-0 px-6 py-2 list-none divide-y divide-mh-rule">
              {m.processingNotes.map((n) => <li key={n} className="py-4 text-[16px] leading-[27px] text-mh-slate">{n}</li>)}
            </ul>
            <div className="mh-card p-6 sm:p-8">
              <h3 className="mh-h3 m-0 !text-[20px]">{l.typicalTolerances}</h3>
              <p className="mt-3 mb-0 text-[16px] leading-[27px] text-mh-slate">{m.tolerances}</p>
              <h3 className="mh-h3 m-0 !mt-8 pt-6 border-t border-mh-rule !text-[20px]">{l.processesUsed}</h3>
              <ul className="list-none m-0 mt-4 p-0 flex flex-wrap gap-2">
                {view.processes.map((p) => (
                  <li key={p.id}>
                    <Link to={localizedPath(lang, 'service-detail', p.id)} className="inline-flex items-center min-h-[40px] px-3.5 rounded-[8px] border border-mh-rule-strong bg-white font-semibold text-[15px] text-mh-graphite no-underline transition-colors duration-200 hover:border-mh-teal hover:text-mh-teal">{p.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        );
      case 'finishes':
        return <CapabilityGrid items={m.finishes.map((f) => ({ title: f.name, text: f.note }))} />;
      case 'applications':
        return <CapabilityGrid items={m.applications.map((a) => ({ title: a.name, text: a.text }))} />;
      case 'design':
        return (
          <ul className="mh-card m-0 px-6 py-2 list-none divide-y divide-mh-rule max-w-[80ch]">
            {m.designNotes.map((n) => <li key={n} className="py-4 text-[16px] leading-[27px] text-mh-slate">{n}</li>)}
          </ul>
        );
      case 'compare':
        return (
          <>
            <p className="mh-intro mt-0 mb-6">{l.compareIntro}</p>
            <SpecTable
              caption={l.compare}
              columns={[
                { key: 'name', header: l.gradeHeader },
                { key: 'tensile', header: l.tensileHeader },
                { key: 'density', header: l.densityHeader },
                { key: 'rating', header: l.ratingHeader },
                { key: 'corrosion', header: l.corrosionHeader },
                { key: 'price', header: l.priceHeader },
              ]}
              rows={view.compare.map((c) => ({
                id: c.slug,
                name: c.href ? <Link to={c.href} className="mh-link">{c.name}</Link> : c.name,
                tensile: mono(c.tensile),
                density: mono(c.density),
                rating: c.rating,
                corrosion: c.corrosion,
                price: c.price,
              }))}
            />
          </>
        );
      case 'questions':
        return <FaqList items={m.faq.map((f) => ({ q: f.q, a: f.a }))} />;
      case 'others':
        return (
          <>
            {view.guides.length > 0 && (
              <>
                <p className="mt-0 mb-3 font-semibold">{view.guidesLabel}</p>
                <ul className="mt-0 mb-8 list-none p-0 grid gap-2">
                  {view.guides.map((g) => <li key={g.href}><Link to={g.href} className="mh-link">{g.title}</Link></li>)}
                </ul>
              </>
            )}
            <RuledLinks columns={2} items={view.others.map((o) => ({ to: o.href, label: o.name, meta: o.family }))} />
            <p className="mt-6 mb-0"><Link to={view.crumbs[1].href} className="mh-link">{l.allMaterials}</Link></p>
          </>
        );
      default:
        return null;
    }
  };

  return (
    <main id="main" className="mh">
      <SEOMeta
        title={view.title}
        description={view.description}
        canonicalUrl={canonicalUrl}
        hreflangLinks={view.alternates.map((a) => ({ lang: a.lang, url: `${SITE_BASE_URL}${a.path}` }))}
      />
      {/* No JSON-LD here: the Worker document carries BreadcrumbList and FAQPage (middleware/renderers/materials.ts). */}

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
            <MhButton to={quote}>{view.quoteLabel}</MhButton>
          </div>
          <div className="mt-10">
            <SpecBlock cells={view.spec} label={m.name} />
          </div>
        </div>
      </section>

      <InPageNav label={l.onThisPage} items={view.sections.map((s) => ({ id: s.id, label: s.title }))} />

      {view.sections.map((s) => (
        <section
          key={s.id}
          id={s.id}
          aria-labelledby={`h-${s.id}`}
          className={`mh-section scroll-mt-[48px] ${DESK_SECTIONS.has(s.id) ? 'mh-desk' : ''}`}
        >
          <div className="mh-wrap">
            <SectionHeading id={`h-${s.id}`} title={s.title} />
            {body(s.id)}
          </div>
        </section>
      ))}

      <CtaBand
        title={view.ctaTitle}
        text={view.ctaText}
        actions={<>
          <MhButton to={quote}>{l.quote}</MhButton>
          <MhButton to={contact} variant="outline">{l.engineer}</MhButton>
        </>}
      />
    </main>
  );
};

export default MaterialPage;
