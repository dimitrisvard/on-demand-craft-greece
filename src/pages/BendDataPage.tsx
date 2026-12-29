import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import PagePlaceholder from '@/components/PagePlaceholder';
import SEOMeta from '@/components/SEOMeta';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';
import ToolsUnavailable from '@/components/content/ToolsUnavailable';
import { Breadcrumbs, CtaBand, MhButton, SectionHeading, SpecTable } from '@/design';
import { useBendData, useBendDataText } from '@/lib/bendData';
import { toolsOnPage } from '@/lib/tools';
import type { BendData } from '../../middleware/bend-data/rules';
import type { BendDataText } from '../../middleware/bend-data/types';
import { bendDataView } from '../../middleware/bend-data/view';
import { localizedPath } from '../../middleware/slugs';
import { withBrand } from '../../middleware/titles';
import { toolPath } from '../../middleware/tools/slugs';
import type { Lang } from '../../middleware/types';
import NotFound from './NotFound';

const SITE_BASE_URL = 'https://www.micronshub.eu';

/**
 * Bend data for CAD programs (/{lang}/tools/<slug>, roadmap WP 10.5): downloads, table and how to use them, from the view
 * model the Worker prints (middleware/bend-data/view.ts, middleware/renderers/bendData.ts). Not live: the 404 page.
 */
export default function BendDataPage({ lang }: { lang: Lang }) {
  const { state, again } = useBendData();
  const text = useBendDataText(state === 'off' ? null : lang);
  if (state === 'off') return <NotFound />;
  if (state === 'loading' || !text) return <PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>;
  if (state === 'failed') return <ToolsUnavailable title={withBrand(text.ui.title)} h1={text.ui.h1} onRetry={again} />;
  return <Page lang={lang} data={state} text={text} />;
}

const Page: React.FC<{ lang: Lang; data: BendData; text: BendDataText }> = ({ lang, data, text }) => {
  const { t } = useTranslation();
  const { ui } = text;
  const view = bendDataView(lang, data, text);
  return (
    <main id="main" className="mh">
      <SEOMeta
        title={view.title}
        description={view.description}
        canonicalUrl={`${SITE_BASE_URL}${view.canonicalPath}`}
        hreflangLinks={view.alternates.map((a) => ({ lang: a.lang, url: `${SITE_BASE_URL}${a.path}` }))}
      />
      <section className={HERO_CLS}>
        <HeroGrid />
        <div className="mh-wrap relative pt-6 pb-10 md:pb-14">
          <Breadcrumbs label={t('mh_breadcrumb', 'Breadcrumb')} items={[{ label: t('home', 'Home'), to: localizedPath(lang, 'homepage') }, { label: ui.nav }]} />
          <h1 className="mh-h1 !mt-8 md:!mt-10 max-w-[22ch]">{ui.h1}</h1>
          <p className="mh-lead mt-5 mb-0 max-w-[60ch]">{ui.lead}</p>
          <p className="mh-small mh-muted mt-4 mb-0">{view.version}</p>
        </div>
      </section>

      <section id="files" aria-labelledby="h-files" className="mh-section !pt-10">
        <div className="mh-wrap">
          <SectionHeading id="h-files" title={ui.filesTitle} />
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 list-none m-0 p-0">
            {view.files.map((f, i) => (
              <li key={i} className="mh-card p-6 min-w-0">
                <h3 className="m-0 font-display font-bold text-[19px] leading-[1.25] text-mh-graphite [overflow-wrap:anywhere]">{f.name}</h3>
                <ul className="list-none m-0 mt-3 p-0">
                  {f.links.map((l) => (
                    <li key={l.href}>
                      <a href={l.href} download rel="nofollow" className="mh-link inline-flex min-h-[44px] items-center gap-2 text-[16px]">
                        <Download aria-hidden="true" className="h-4 w-4 shrink-0" />{l.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="table" aria-labelledby="h-table" className="mh-section mh-desk">
        <div className="mh-wrap [&_thead_th]:!normal-case [&_dt]:!normal-case">
          <SectionHeading id="h-table" title={ui.tableTitle} />
          <SpecTable
            caption={ui.tableTitle}
            columns={view.headers.map((header, k) => ({ key: `c${k}`, header }))}
            rows={view.rows.map((r, i) => ({ id: String(i), ...Object.fromEntries(r.map((v, k) => [`c${k}`, <span key={k} className={k === 0 || k === 2 ? '[overflow-wrap:anywhere]' : 'mh-mono whitespace-nowrap'}>{v}</span>])) }))}
          />
        </div>
      </section>

      <section id="how" aria-labelledby="h-how" className="mh-section">
        <div className="mh-wrap">
          <SectionHeading id="h-how" title={ui.howTitle} />
          <dl className="mh-card m-0 px-6 py-2 divide-y divide-mh-rule max-w-[80ch]">
            {view.how.map((h) => (
              <div key={h.name} className="py-4">
                <dt className="font-semibold text-mh-graphite">{h.name}</dt>
                <dd className="m-0 mt-1 text-[16px] leading-[26px] text-mh-slate">{h.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="notes" aria-labelledby="h-notes" className="mh-section mh-desk">
        <div className="mh-wrap">
          <SectionHeading id="h-notes" title={ui.notesTitle} />
          <ul className="mh-card m-0 px-6 py-2 list-none divide-y divide-mh-rule max-w-[80ch]">
            {text.notes.map((n) => <li key={n} className="py-4 text-[16px] leading-[27px] text-mh-slate">{n}</li>)}
          </ul>
          {toolsOnPage().includes('bend-allowance') && <p className="mt-6 mb-0"><Link to={toolPath(lang, 'bend-allowance')} className="mh-link">{ui.calculator}</Link></p>}
        </div>
      </section>

      <CtaBand title={ui.ctaTitle} text={ui.ctaText} actions={<MhButton to={localizedPath(lang, 'quote')}>{t('mh_get_quote', 'Get a quote')}</MhButton>} />
    </main>
  );
};
