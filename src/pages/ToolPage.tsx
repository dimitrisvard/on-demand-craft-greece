import React, { lazy, Suspense, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import PagePlaceholder from '@/components/PagePlaceholder';
import SEOMeta from '@/components/SEOMeta';
import { controlClass, Field } from '@/components/quote-form/fields';
import { Breadcrumbs, CtaBand, MhButton, SectionHeading, SpecTable } from '@/design';
import ToolsUnavailable from '@/components/content/ToolsUnavailable';
import ToolCards from '@/components/content/ToolCards';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';
import { useToolDef } from '@/lib/toolDefs';
import { useTools, useToolsText } from '@/lib/tools';
import { quoteHint, quoteQuery, valuesFrom } from '@/lib/toolValues';
import type { ToolRate } from '../../middleware/tools/rates';
import { isBendDataSlug } from '../../middleware/bend-data/slugs';
import { isDrawingCheckSlug } from '../../middleware/drawing-check/slugs';
import { localizedPath } from '../../middleware/slugs';
import { toolBySlug, toolsIndexPath } from '../../middleware/tools/slugs';
import { activeInputs, choiceLabel, fieldLabel, formatNumber, invalidInputs, printRange, runTool, toolCharts, toolView, type ToolView } from '../../middleware/tools/view';
import { withBrand } from '../../middleware/titles';
import type { Lang } from '../../middleware/types';
import NotFound from './NotFound';

const SITE_BASE_URL = 'https://www.micronshub.eu';
const NOTE_LIST = 'mh-card m-0 px-6 py-2 list-none divide-y divide-mh-rule max-w-[80ch]';

// Loaded only on their own address (roadmap WP 10.1 and 10.5).
const DrawingCheckPage = lazy(() => import('./DrawingCheckPage'));
const BendDataPage = lazy(() => import('./BendDataPage'));
const LOADING = <PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>;

/**
 * Calculator page (/{lang}/tools/<slug>, roadmap WP 7.6). Texts, example, formula, source and tables come from the
 * view model the Worker prints (middleware/tools/view.ts); here the inputs are live and the quote button carries the
 * entered values into the form (src/lib/toolValues.ts). A tool that is not live: the 404 page;
 * when that could not be asked: ToolsUnavailable.
 */
const ToolPage: React.FC = () => {
  const { slug = '', lang: param = 'en' } = useParams<{ slug: string; lang: string }>();
  const lang = param as Lang;
  if (isBendDataSlug(lang, slug)) return <Suspense fallback={LOADING}><BendDataPage lang={lang} /></Suspense>;
  return isDrawingCheckSlug(lang, slug) ? <Suspense fallback={LOADING}><DrawingCheckPage lang={lang} /></Suspense> : <Tool lang={lang} slug={slug} />;
};

const Tool: React.FC<{ lang: Lang; slug: string }> = ({ lang, slug }) => {
  const { t } = useTranslation();
  const text = useToolsText(lang);
  const tools = useTools();
  const id = toolBySlug(lang, slug);
  const live = id !== null && tools.live.includes(id);
  const def = useToolDef(live ? id : null);
  if (!text || !tools.ready || (live && !def)) return LOADING;
  const view = def && toolView(def, lang, text, tools.live, tools.rates, { home: t('home', 'Home'), materials: t('mh_nav_materials', 'Materials') });
  if (!view) return id && tools.failed ? <ToolsUnavailable title={withBrand(text.tools[id].title)} h1={text.tools[id].h1} /> : <NotFound />;
  return <Calculator key={`${lang}-${view.id}`} view={view} rates={tools.rates} />;
};

const Calculator: React.FC<{ view: ToolView; rates: readonly ToolRate[] }> = ({ view, rates }) => {
  const { t } = useTranslation();
  const { lang, text, def } = view;
  const { ui } = text;
  const [entered, setEntered] = useState<Record<string, string>>(() =>
    Object.fromEntries(def.inputs.map((i) => [i.id, i.kind === 'number' ? formatNumber(lang, Number(view.values[i.id]), 4, { trim: true }) : String(view.values[i.id])])));
  const values = useMemo(() => valuesFrom(def, entered), [def, entered]);
  const invalid = invalidInputs(def, values, rates);
  const result = runTool(def, values, rates, text, lang);
  // The table follows the entered angle and K-factor; while a value is not valid it stays on the example.
  const charts = invalid.length === 0 ? toolCharts(def, values, rates, text, lang) : view.charts;
  const set = (field: string, value: string) => setEntered((old) => {
    const next = { ...old, [field]: value };
    // A choice that the new value does not offer any more (a finish for another material) falls back to its first one.
    for (const i of def.inputs) {
      if (i.kind !== 'choice' || i.id === field) continue;
      const options = i.options(rates, valuesFrom(def, next));
      if (options.length > 0 && !options.includes(next[i.id])) next[i.id] = options[0];
    }
    return next;
  });
  const quote = `${localizedPath(lang, 'quote')}${quoteQuery(def, values, rates)}`;

  return (
    <main id="main" className="mh">
      <SEOMeta
        title={view.title}
        description={view.description}
        canonicalUrl={`${SITE_BASE_URL}${view.canonicalPath}`}
        hreflangLinks={view.alternates.map((a) => ({ lang: a.lang, url: `${SITE_BASE_URL}${a.path}` }))}
      />
      {/* No JSON-LD here: the Worker document carries it (middleware/renderers/tools.ts). */}

      <section className={HERO_CLS}>
        <HeroGrid />
        <div className="mh-wrap relative pt-6 pb-10 md:pb-14">
          <Breadcrumbs label={t('mh_breadcrumb', 'Breadcrumb')} items={view.crumbs.map((c, i) => ({ label: c.label, to: i < view.crumbs.length - 1 ? c.href : undefined }))} />
          <h1 className="mh-h1 !mt-8 md:!mt-10 max-w-[22ch]">{view.h1}</h1>
          <p className="mh-lead mt-5 mb-0 max-w-[60ch]">{view.lead}</p>
        </div>
      </section>

      <section className="mh-section !pt-10">
        <div className="mh-wrap grid grid-cols-1 gap-6 lg:grid-cols-2 items-start">
          <div id="values" className="mh-card p-5 sm:p-8">
            <h2 className="mh-h3 !m-0 !mb-5">{ui.inputs}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {activeInputs(def, values).map((i) => {
                const fid = `calc-${i.id}`;
                const bad = invalid.includes(i.id);
                return (
                  <Field key={i.id} id={fid} label={fieldLabel(text, i.id, i.kind === 'number' ? i.unit : '')} className={i.kind === 'choice' && def.inputs.length > 3 ? 'sm:col-span-2' : ''}>
                    {i.kind === 'number' ? (
                      <input
                        id={fid} type="text" inputMode={i.integer ? 'numeric' : 'decimal'} autoComplete="off" value={entered[i.id]}
                        onChange={(e) => set(i.id, e.target.value)} className={controlClass(bad)} aria-invalid={bad || undefined}
                        aria-describedby={bad ? `${fid}-range` : undefined}
                      />
                    ) : (
                      <select id={fid} value={entered[i.id]} onChange={(e) => set(i.id, e.target.value)} className={controlClass(bad)}>
                        {i.options(rates, values).map((o) => <option key={o} value={o}>{choiceLabel(i, o, text, lang)}</option>)}
                      </select>
                    )}
                    {bad && i.kind === 'number' && (
                      <p id={`${fid}-range`} className="m-0 text-[14px] font-semibold text-mh-problem">
                        {printRange(i, values, rates, text, lang)}
                      </p>
                    )}
                  </Field>
                );
              })}
            </div>
          </div>
          <div id="result" className="mh-card p-5 sm:p-8">
            <h2 className="mh-h3 !m-0 !mb-5">{ui.result}</h2>
            <div aria-live="polite">
              {result ? (
                <dl className="m-0 divide-y divide-mh-rule">
                  {result.map((r) => (
                    <div key={r.id} className={`flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 ${r.main ? '!pt-0' : ''}`}>
                      <dt className="text-[15px] text-mh-muted">{r.label}</dt>
                      <dd className={`m-0 mh-figures text-mh-graphite ${r.main ? 'text-[26px] leading-[32px] font-extrabold' : 'text-[17px] font-semibold'}`}>{r.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : <p className="m-0 text-[16px] text-mh-problem">{ui.invalid}</p>}
            </div>
            {def.notOffer && <p className="mt-4 mb-0 font-semibold">{ui.notOffer}</p>}
            <div className="mt-6">
              <MhButton to={quote} className="w-full sm:w-auto !px-4 !whitespace-normal text-center">{ui.quote}</MhButton>
              <p className="mh-small mh-muted mt-3 mb-0">{quoteHint(def, text)}</p>
            </div>
          </div>
        </div>
      </section>

      <section id="formula" aria-labelledby="h-formula" className="mh-section mh-desk">
        <div className="mh-wrap">
          <SectionHeading id="h-formula" title={ui.formula} />
          <ul className={NOTE_LIST}>
            {view.formula.map((f) => <li key={f} className="py-3 mh-mono text-[16px] [overflow-wrap:anywhere]">{f}</li>)}
          </ul>
          <p className="mt-5 mb-0 max-w-[76ch] text-[16px] leading-[27px] text-mh-slate">{view.texts.formula}</p>
          <p className="mt-5 mb-0 font-semibold">{ui.source}:</p>
          <ul className="mt-2 mb-0 pl-5 list-disc [overflow-wrap:anywhere]">
            {view.sources.map((s) => (
              <li key={s.name}>
                {s.href ? (s.internal ? <Link to={s.href} className="mh-link">{s.name}</Link> : <a href={s.href} rel="noopener" className="mh-link">{s.name}</a>) : s.name}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {charts.map((c, i) => (
        <section key={c.title} id={`table-${i + 1}`} aria-labelledby={`h-table-${i + 1}`} className="mh-section">
          {/* Column heads as they are: h7 is a shaft, H7 a hole. Numbers stay on one line, words may wrap. */}
          <div className="mh-wrap [&_thead_th]:!normal-case [&_dt]:!normal-case">
            <SectionHeading id={`h-table-${i + 1}`} title={c.title} />
            <SpecTable
              caption={c.title}
              columns={c.headers.map((header, k) => ({ key: `c${k}`, header }))}
              rows={c.rows.map((r) => ({ id: r[0], ...Object.fromEntries(r.map((v, k) => [`c${k}`, <span key={k} className={v.length > 16 ? 'break-words' : 'mh-mono whitespace-nowrap'}>{v}</span>])) }))}
            />
          </div>
        </section>
      ))}

      <section id="notes" aria-labelledby="h-notes" className="mh-section mh-desk">
        <div className="mh-wrap">
          <SectionHeading id="h-notes" title={ui.notes} />
          <ul className={NOTE_LIST}>
            {view.texts.notes.map((n) => <li key={n} className="py-4 text-[16px] leading-[27px] text-mh-slate">{n}</li>)}
          </ul>
        </div>
      </section>

      {view.others.length > 0 && (
        <section id="more" aria-labelledby="h-more" className="mh-section">
          <div className="mh-wrap">
            <SectionHeading id="h-more" title={ui.other} />
            <ToolCards tools={view.others} />
            <p className="mt-6 mb-0"><Link to={toolsIndexPath(lang)} className="mh-link">{ui.all}</Link></p>
          </div>
        </section>
      )}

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

export default ToolPage;
