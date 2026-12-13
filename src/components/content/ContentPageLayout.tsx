import React from 'react';
import { Helmet } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';
import SEOMeta from '@/components/SEOMeta';
import { MhButton, CtaBand, SectionHeading } from '@/design';
import { useLanguage } from '@/contexts/LanguageContext';
import { useContentPage } from '@/hooks/useContentPage';
import { generateFAQPageSchema } from '@/lib/schema';
import ContentHero from './ContentHero';
import ContentSkeleton from './ContentSkeleton';
import SectionRenderer, { SectionBody } from './SectionRenderer';
import { contentHeadMeta, contentPageView, type ContentRowLike, type ViewSection } from '../../../middleware/labels/contentPageLabels';
import { labelsFor } from '../../../middleware/labels/servicePageLabels';
import { localizedContentSlug, localizedPath } from '../../../middleware/slugs';
import { LANGUAGES, type ContentPageSlug, type Lang, type PageType } from '../../../middleware/types';

const SITE = 'https://www.micronshub.eu';
const STATIC_TYPES: Record<string, PageType> = { about: 'about', contact: 'contact', 'our-work': 'our-work', industries: 'industries' };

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

  if (isLoading) return <ContentSkeleton />;

  const row = (data ?? null) as (ContentRowLike & { localized_slug?: string | null }) | null;
  const view = contentPageView(slug, row, lang, (k, d) => t(k, d) as string, fallbackH1 ? { fallbackH1 } : {});
  const head = contentHeadMeta(slug, row, lang);

  const staticType = STATIC_TYPES[slug];
  const pathFor = (l: Lang) => (staticType ? localizedPath(l, staticType) : `/${l}/${localizedContentSlug(l, slug, l === lang ? row?.localized_slug ?? null : null)}`);
  const canonicalUrl = `${SITE}${pathFor(lang)}`;
  const hreflangLinks = staticType
    ? [...LANGUAGES.map((l) => ({ lang: l as string, url: `${SITE}${pathFor(l)}` })), { lang: 'x-default', url: `${SITE}${pathFor('en')}` }]
    : undefined;

  const faq = view.sections.find((s) => s.kind === 'faq');
  const faqSchema = faq && faq.kind === 'faq' ? generateFAQPageSchema(faq.items) : null;
  const crumbs = [{ label: t('home', 'Home') as string, to: getLocalizedPath('/') }, { label: view.h1 }];

  const quote = getLocalizedPath('/quote');
  const contact = getLocalizedPath('/contact');

  const sectionsOut = slug === 'contact' ? <ContactBlocks sections={view.sections} messageSlot={messageSlot} /> : (
    view.sections.map((s, i) => <SectionRenderer key={s.id} section={s} index={i} shaded={s.kind === 'where' || s.kind === 'company'} />)
  );

  return (
    <main id="main" className="mh">
      <SEOMeta
        title={head?.title || fallbackTitle || view.h1}
        description={head?.description || fallbackDescription || view.lead}
        canonicalUrl={canonicalUrl}
        hreflangLinks={hreflangLinks}
      />
      {faqSchema && (
        <Helmet>
          <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>
        </Helmet>
      )}

      <ContentHero h1={view.h1} lead={view.lead} crumbs={crumbs} />

      {view.nav.length > 0 && (
        <nav aria-label={labelsFor(lang).onThisPage} className="pt-10">
          <div className="mh-wrap">
            <ul className="list-none m-0 p-0 grid sm:grid-cols-2 sm:gap-x-10 border-t-[1.5px] border-mh-graphite">
              {view.nav.map((n) => (
                <li key={n.id} className="border-b border-mh-rule">
                  <a href={`#${n.id}`} className="block py-3 font-semibold text-mh-graphite no-underline hover:text-mh-teal">{n.title}</a>
                </li>
              ))}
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
  const left: ViewSection[] = sections.filter((s) => s.kind === 'message');
  const right: ViewSection[] = sections.filter((s) => s.kind === 'price' || s.kind === 'direct');
  const rest = sections.filter((s) => s.kind !== 'message' && s.kind !== 'price' && s.kind !== 'direct');
  const block = (s: ViewSection, size: 'h2' | 'h3-look') => (
    <section key={s.id} id={s.id} aria-labelledby={`h-${s.id}`} className="scroll-mt-24">
      {size === 'h2'
        ? <SectionHeading id={`h-${s.id}`} title={s.title} />
        : <div className="mb-5"><h2 id={`h-${s.id}`} className="mh-h3">{s.title}</h2></div>}
      <SectionBody section={s} messageSlot={messageSlot} />
    </section>
  );
  return (
    <>
      <div className="mh-section">
        <div className="mh-wrap grid gap-14 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
          <div>{left.map((s) => block(s, 'h2'))}</div>
          <div className="flex flex-col gap-12 lg:border-l lg:border-mh-rule lg:pl-12">{right.map((s) => block(s, 'h3-look'))}</div>
        </div>
      </div>
      {rest.map((s, i) => <SectionRenderer key={s.id} section={s} index={i} shaded />)}
    </>
  );
}

export default ContentPageLayout;
