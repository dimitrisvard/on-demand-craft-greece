import React from 'react';
import { useTranslation } from 'react-i18next';
import SEOMeta from '@/components/SEOMeta';
import { MhButton, CtaBand, SectionHeading } from '@/design';
import { useLanguage } from '@/contexts/LanguageContext';
import { useContentPage } from '@/hooks/useContentPage';
import { ChevronRight } from 'lucide-react';
import { CallOptions } from '@/components/call/CallOptions';
import { callOfferOfPage } from '@/lib/callOffer';
import ContentHero from './ContentHero';
import { WhatsappLink } from '@/components/WhatsappLink';
import { IconTile } from './HeroGrid';
import { industryIcon } from './industryIcons';
import ContentSkeleton from './ContentSkeleton';
import SectionRenderer, { SectionBody } from './SectionRenderer';
import { contentHeadMeta, contentPageView, type ContentRowLike, type ViewSection } from '../../../middleware/labels/contentPageLabels';
import { labelsFor } from '../../../middleware/labels/servicePageLabels';
import { LANGUAGES, type ContentPageSlug, type Lang } from '../../../middleware/types';
import PagePlaceholder from '@/components/PagePlaceholder';


interface Props {
  slug: ContentPageSlug;
  /** The contact form, placed in the contact page's "Send a message" block. */
  messageSlot?: React.ReactNode;
  /** English fallbacks while the row is missing. */
  fallbackH1?: string;
  fallbackTitle?: string;
  fallbackDescription?: string;
}

/**
 * A content_pages page in the design system. Body from the shared view model, so the H1 and the ordered H2s
 * equal the Worker's crawler HTML (middleware/renderers/contentPage.ts) in every language, with or without a row.
 */
const ContentPageLayout: React.FC<Props> = ({ slug, messageSlot, fallbackH1, fallbackTitle, fallbackDescription }) => {
  const { t } = useTranslation();
  const { currentLanguage, getLocalizedPath } = useLanguage();
  const lang = ((LANGUAGES as readonly string[]).includes(currentLanguage) ? currentLanguage : 'en') as Lang;
  const { data, isLoading } = useContentPage(slug);

  if (isLoading) return <PagePlaceholder><ContentSkeleton /></PagePlaceholder>;

  const row = (data ?? null) as (ContentRowLike & { localized_slug?: string | null }) | null;
  const view = contentPageView(slug, row, lang, (k, d) => t(k, d) as string, fallbackH1 ? { fallbackH1 } : {});
  const head = contentHeadMeta(slug, row, lang);


  const crumbs = [{ label: t('home', 'Home') as string, to: getLocalizedPath('/') }, { label: view.h1 }];

  const quote = getLocalizedPath('/quote');
  const contact = getLocalizedPath('/contact');

  // Industry sections are cards stacked in one band; the other sections keep their own band each (same order).
  const firstOther = view.sections.findIndex((s) => s.kind !== 'industry');
  const industryCount = firstOther === -1 ? view.sections.length : firstOther;
  const render = (s: ViewSection, i: number) => <SectionRenderer key={s.id} section={s} index={i} shaded={s.kind === 'where' || s.kind === 'company'} />;
  const sectionsOut = slug === 'contact' ? <ContactBlocks sections={view.sections} messageSlot={messageSlot} /> : (
    <>
      {industryCount > 0 && <div className="py-8 md:py-12 border-b border-mh-rule">{view.sections.slice(0, industryCount).map(render)}</div>}
      {view.sections.slice(industryCount).map((s, i) => render(s, i + industryCount))}
    </>
  );

  return (
    <main id="main" className="mh">
      <SEOMeta
        title={head?.title || fallbackTitle || view.h1}
      />

      <ContentHero h1={view.h1} lead={view.lead} crumbs={crumbs} />

      {view.nav.length > 0 && (
        <nav aria-label={labelsFor(lang).onThisPage} className="pt-10 md:pt-14">
          <div className="mh-wrap">
            <ul className="list-none m-0 p-0 grid gap-2.5 grid-cols-2 sm:gap-3 lg:grid-cols-4">
              {view.nav.map((n) => {
                const Icon = slug === 'industries' ? industryIcon(n.id) : null;
                return (
                  <li key={n.id} className="flex">
                    <a
                      href={`#${n.id}`}
                      className="group flex flex-1 items-center gap-2.5 sm:gap-3 min-h-[56px] px-3 sm:px-4 py-3 text-[14px] sm:text-[16px] rounded-[10px] border border-mh-rule bg-white font-semibold text-mh-graphite no-underline transition-colors duration-200 hover:border-mh-teal hover:text-mh-teal"
                    >
                      {Icon && <IconTile className="!w-8 !h-8 sm:!w-10 sm:!h-10 !rounded-[8px] [&_svg]:!w-[18px] [&_svg]:!h-[18px] sm:[&_svg]:!w-5 sm:[&_svg]:!h-5"><Icon /></IconTile>}
                      <span className="flex-1 min-w-0 leading-[1.3] [hyphens:auto] break-words">{n.title}</span>
                      <ChevronRight aria-hidden="true" className="hidden sm:block w-[17px] h-[17px] shrink-0 text-mh-muted transition-colors duration-200 group-hover:text-mh-teal" />
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        </nav>
      )}

      {sectionsOut}

      {view.cta && (
        <CtaBand
          title={view.cta.title}
          text={view.cta.text}
          actions={<>
            <MhButton to={quote}>{view.cta.quote}</MhButton>
            <MhButton to={contact} variant="outline">{view.cta.engineer}</MhButton>
          </>}
        />
      )}
    </main>
  );
};

/** Contact: the form on the left, "Need a price?" and the direct contact details on the right, the FAQ below. */
function ContactBlocks({ sections, messageSlot }: { sections: ViewSection[]; messageSlot?: React.ReactNode }) {
  const callOffer = callOfferOfPage();
  const left: ViewSection[] = sections.filter((s) => s.kind === 'message');
  const right: ViewSection[] = sections.filter((s) => s.kind === 'price' || s.kind === 'direct');
  const rest = sections.filter((s) => s.kind !== 'message' && s.kind !== 'price' && s.kind !== 'direct');
  const block = (s: ViewSection, size: 'h2' | 'h3-look') => (
    <section key={s.id} id={s.id} aria-labelledby={`h-${s.id}`} className="mh-card scroll-mt-24 p-6 sm:p-8">
      {size === 'h2'
        ? <SectionHeading id={`h-${s.id}`} title={s.title} />
        : <div className="mb-5"><h2 id={`h-${s.id}`} className="mh-h3">{s.title}</h2></div>}
      {s.kind === 'direct' && callOffer && <CallOptions offer={callOffer} className="mb-6 pb-6 border-b border-mh-rule" />}
      <SectionBody section={s} messageSlot={messageSlot} />
      {s.kind === 'direct' && <WhatsappLink place="contact" />}
    </section>
  );
  return (
    <>
      <div className="mh-section">
        <div className="mh-wrap grid gap-6 items-start lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-8">
          <div>{left.map((s) => block(s, 'h2'))}</div>
          <div className="flex flex-col gap-6">{right.map((s) => block(s, 'h3-look'))}</div>
        </div>
      </div>
      {rest.map((s, i) => <SectionRenderer key={s.id} section={s} index={i} shaded />)}
    </>
  );
}

export default ContentPageLayout;
