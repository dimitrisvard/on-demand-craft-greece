import React from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import PagePlaceholder from '@/components/PagePlaceholder';
import SEOMeta from '@/components/SEOMeta';
import { Breadcrumbs, CtaBand, MhButton, SectionHeading } from '@/design';
import ToolsUnavailable from '@/components/content/ToolsUnavailable';
import ToolCards from '@/components/content/ToolCards';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';
import { bendDataOnPage, useBendDataText } from '@/lib/bendData';
import { drawingCheckOnPage, useDrawingCheckText } from '@/lib/drawingCheck';
import { useTools, useToolsText } from '@/lib/tools';
import { bendDataLink } from '../../middleware/bend-data/view';
import { drawingCheckLink } from '../../middleware/drawing-check/view';
import { localizedPath } from '../../middleware/slugs';
import { toolsIndexView } from '../../middleware/tools/view';
import { withBrand } from '../../middleware/titles';
import type { Lang } from '../../middleware/types';
import NotFound from './NotFound';

const SITE_BASE_URL = 'https://www.micronshub.eu';

/**
 * List of the live calculators (/{lang}/tools, roadmap WP 7.6), from the view model the Worker prints
 * (middleware/tools/view.ts). Without a live calculator: the 404 page; when that could not
 * be asked: ToolsUnavailable.
 */
const ToolsIndex: React.FC = () => {
  const { t } = useTranslation();
  const { lang: param = 'en' } = useParams<{ lang: string }>();
  const lang = param as Lang;
  const text = useToolsText(lang);
  const tools = useTools();
  const checkText = useDrawingCheckText(drawingCheckOnPage() ? lang : null);
  const bendText = useBendDataText(bendDataOnPage() ? lang : null);
  if (!text || !tools.ready) return <PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>;
  const view = toolsIndexView(lang, text, tools.live, { home: t('home', 'Home'), materials: t('mh_nav_materials', 'Materials') });
  if (!view) return tools.failed ? <ToolsUnavailable title={withBrand(text.ui.indexTitle)} h1={text.ui.indexH1} /> : <NotFound />;
  const { ui } = text;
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
        <div className="mh-wrap relative pt-6 pb-12 md:pb-16">
          <Breadcrumbs label={t('mh_breadcrumb', 'Breadcrumb')} items={view.crumbs.map((c, i) => ({ label: c.label, to: i < view.crumbs.length - 1 ? c.href : undefined }))} />
          <h1 className="mh-h1 !mt-8 md:!mt-10 max-w-[20ch]">{view.h1}</h1>
          <p className="mh-lead mt-5 mb-0 max-w-[60ch]">{view.lead}</p>
        </div>
      </section>
      <section id="calculators" aria-labelledby="h-calculators" className="mh-section">
        <div className="mh-wrap">
          <SectionHeading id="h-calculators" title={ui.indexList} />
          <ToolCards tools={[...view.tools, ...(checkText ? [drawingCheckLink(lang, checkText)] : []), ...(bendText ? [bendDataLink(lang, bendText)] : [])]} />
        </div>
      </section>
      <CtaBand
        title={ui.ctaTitle}
        text={ui.ctaText}
        actions={<>
          <MhButton to={localizedPath(lang, 'quote')}>{t('mh_get_quote', 'Get a quote')}</MhButton>
          <MhButton to={localizedPath(lang, 'contact')} variant="outline">{ui.contact}</MhButton>
        </>}
      />
    </main>
  );
};

export default ToolsIndex;
