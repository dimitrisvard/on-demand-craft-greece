import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Ruler, ShieldCheck, Truck, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { useContentPage } from '@/hooks/useContentPage';
import { supabase } from '@/integrations/supabase/client';
import { translateUrlSlug } from '@/utils/urlSlugTranslator';
import { homeCopy, HOME_INDUSTRY_KEYS } from '../../middleware/labels/homeLabels';
import { DIRECT_MANUFACTURER_TEXT } from '../../middleware/labels/directManufacturer';
import type { Lang } from '../../middleware/types';
import { MATERIAL_SLUGS, materialPath, materialsIndexPath } from '../../middleware/data/materialSlugs';
import { useMaterialsText } from '@/lib/materialsText';
import { rowTitle, staticPageTitle } from '../../middleware/titles';
import {
  HeroSheet, MhButton, SectionHeading, CapabilityList, PartGallery, ProcessSteps, DimensionLine,
  RuledLinks, FaqList, CtaBand, SITE_FACTS, CONTACT, SERVICE_ICONS,
} from '@/design';
import { SERVICES_NAV } from '@/design/nav';

interface GuideRow { id: string; title: string; slug: string }

const ASIDE_LINK = 'mh-link inline-flex items-center gap-1.5 !underline decoration-[1.5px] underline-offset-4';
const Arrow = () => <ArrowRight className="w-4 h-4" aria-hidden="true" />;
const STEP_ICONS = [Upload, Ruler, ShieldCheck, Truck];

/** Home page (rebuild Phase 4, mockup "Home"). Copy comes from middleware/labels/homeLabels.ts, shared with the Worker. */
export default function HomePage() {
  const { t } = useTranslation();
  const { currentLanguage, getLocalizedPath } = useLanguage();
  const { data: home } = useContentPage('home');
  const c = homeCopy((k, d) => t(k, d));
  const materialsText = useMaterialsText(currentLanguage);
  const [guides, setGuides] = useState<GuideRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('articles')
      .select('id, title, slug')
      .eq('language', currentLanguage)
      .eq('status', 'published')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(3)
      .then(({ data }) => { if (!cancelled) setGuides((data as GuideRow[] | null) ?? []); });
    return () => { cancelled = true; };
  }, [currentLanguage]);

  const blogSlug = translateUrlSlug('blog', currentLanguage, t);
  const quote = getLocalizedPath('/quote');
  const tb = c.titleBlock;
  const madeIn = SITE_FACTS.madeInDetail ? `${tb.madeInValue}, ${SITE_FACTS.madeInDetail}` : tb.madeInValue;

  return (
    <main id="main" className="mh">
      <SEOMeta title={home?.title ? rowTitle(home.title) : staticPageTitle('homepage', currentLanguage)} />

      <HeroSheet
        title={c.h1}
        lead={c.lead}
        actions={<>
          <MhButton to={quote}>{c.ctaQuote}</MhButton>
          <MhButton to={getLocalizedPath('/our-work')} variant="outline">{c.ctaWork}</MhButton>
        </>}
        cells={[
          { label: tb.drawnBy, value: tb.drawnByValue },
          { label: tb.checkedBy, value: tb.checkedByValue },
          { label: tb.madeIn, value: madeIn },
          { label: tb.tolerance, value: SITE_FACTS.tolerance },
          { label: tb.quantity, value: tb.quantityValue },
          { label: tb.deliveredIn, value: SITE_FACTS.leadTime },
        ]}
      />

      <section className="mh-section" aria-labelledby="h-processes">
        <div className="mh-wrap">
          <SectionHeading id="h-processes" title={c.processes.title} intro={c.processes.intro}
            aside={<a href={getLocalizedPath('/services')} className={ASIDE_LINK}>{c.processes.compare}<Arrow /></a>} />
          <CapabilityList
            linkLabel={c.processes.details}
            items={SERVICES_NAV.map((s) => ({ to: getLocalizedPath(`/services/${s.slug}`), name: t(s.key, s.label), summary: t(s.descKey, s.desc), icon: SERVICE_ICONS[s.slug] }))}
          />
        </div>
      </section>

      <section className="pb-[88px] max-lg:pb-16 max-sm:pb-12" aria-labelledby="h-parts">
        <div className="mh-wrap">
          <SectionHeading id="h-parts" title={c.parts.title} intro={`${DIRECT_MANUFACTURER_TEXT[(currentLanguage as Lang) in DIRECT_MANUFACTURER_TEXT ? (currentLanguage as Lang) : 'en']} ${c.parts.intro}`}
            aside={<a href={getLocalizedPath('/our-work')} className={ASIDE_LINK}>{c.parts.more}<Arrow /></a>} />
          <PartGallery items={[
            { photo: 'milling-turning-52', caption: c.parts.captions.housing },
            { photo: 'sheet-metal-fabrication-28', caption: c.parts.captions.trays },
            { photo: 'milling-turning-47', caption: c.parts.captions.shaft },
            { photo: 'injection-molding-3', caption: c.parts.captions.mould },
            { photo: 'sheet-metal-fabrication-24', caption: c.parts.captions.profiles },
            { photo: 'milling-turning-44', caption: c.parts.captions.flanges },
          ]} />
        </div>
      </section>

      <section className="mh-section mh-dark" aria-labelledby="h-steps">
        <div className="mh-wrap">
          <SectionHeading id="h-steps" title={c.steps.title} />
          <ProcessSteps steps={c.steps.items} icons={STEP_ICONS} />
          {SITE_FACTS.leadTime && (
            <div className="mt-7"><DimensionLine value={SITE_FACTS.leadTime} startLabel={c.steps.start} endLabel={c.steps.end} /></div>
          )}
        </div>
      </section>

      <section className="mh-section" aria-labelledby="h-industries">
        <div className="mh-wrap">
          <SectionHeading id="h-industries" title={c.industries.title} intro={c.industries.intro}
            aside={<p className="m-0"><a href={getLocalizedPath('/industries')} className={ASIDE_LINK}>{c.industries.all}<Arrow /></a></p>} />
          {/* Each industry by its own section of the industries page (SEO work order Phase 6.2). */}
          <RuledLinks columns={4} items={HOME_INDUSTRY_KEYS.map(([k, d]) => ({ to: `${getLocalizedPath('/industries')}#${k}`, label: t(`industry_${k}`, d) }))} />
        </div>
      </section>

      <section className="mh-section" aria-labelledby="h-materials">
        <div className="mh-wrap">
          <SectionHeading id="h-materials" title={c.materials.title} intro={c.materials.intro}
            aside={<p className="m-0"><Link to={materialsIndexPath(currentLanguage)} className={ASIDE_LINK}>{c.materials.all}<Arrow /></Link></p>} />
          <RuledLinks columns={4} items={MATERIAL_SLUGS.map((m) => ({ to: materialPath(m, currentLanguage), label: materialsText?.materials[m]?.name ?? m }))} />
        </div>
      </section>

      {SITE_FACTS.testimonials.length > 0 && (
        <section className="pb-[88px]" aria-labelledby="h-quotes">
          <div className="mh-wrap">
            <SectionHeading id="h-quotes" title={t('mh_home_quotes_title', 'What customers say')} />
            <ul className="grid gap-5 md:grid-cols-3 list-none m-0 p-0">
              {SITE_FACTS.testimonials.map((q) => (
                <li key={q.name} className="mh-card p-6">
                  <blockquote className="m-0 border-l-[3px] border-mh-teal pl-4 text-[17px] leading-[28px] font-medium text-mh-graphite">{q.quote}</blockquote>
                  <p className="mh-small mh-muted mt-4 mb-0">{q.name}, {q.role}, {q.company}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {guides.length > 0 && (
        <section className="pb-[88px] max-lg:pb-16 max-sm:pb-12" aria-labelledby="h-guides">
          <div className="mh-wrap">
            <SectionHeading id="h-guides" title={c.guides.title}
              aside={<a href={`/${currentLanguage}/${blogSlug}`} className={ASIDE_LINK}>{c.guides.all}<Arrow /></a>} />
            <RuledLinks items={guides.map((g) => ({ to: `/${currentLanguage}/${blogSlug}/${g.slug}`, label: g.title, action: c.guides.read }))} />
          </div>
        </section>
      )}

      <section className="pb-[88px] max-lg:pb-16 max-sm:pb-12" aria-labelledby="h-faq">
        <div className="mh-wrap grid gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-14">
          <div>
            <h2 id="h-faq" className="mh-h2">{c.faq.title}</h2>
            <p className="mt-4 text-[17px] text-mh-slate">{c.faq.introBefore} <a href={`mailto:${CONTACT.email}`} className="mh-link">{CONTACT.email}</a> {c.faq.introAfter}</p>
          </div>
          <FaqList items={c.faq.items.map((f) => ({ q: f.q, a: f.a }))} />
        </div>
      </section>

      <CtaBand
        title={c.cta.title}
        text={c.cta.text}
        actions={<>
          <MhButton to={quote}>{c.ctaQuote}</MhButton>
          <MhButton to={getLocalizedPath('/contact')} variant="outline">{c.cta.engineer}</MhButton>
        </>}
      />
    </main>
  );
}
