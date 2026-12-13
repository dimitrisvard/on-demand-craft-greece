import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MhButton, SectionHeading, SpecTable, CapabilityGrid, FaqList, RuledLinks } from '@/design';
import { useLanguage } from '@/contexts/LanguageContext';
import type { ContentPageSection } from '@/hooks/useContentPage';
import { contentLabelsFor, photoFor, type PhotoRef, type ViewSection } from '../../../middleware/labels/contentPageLabels';
import { LANGUAGES, type Lang } from '../../../middleware/types';

/**
 * One section of a content page in the design system (rebuild Phase 4, mockups About / Contact / OurWork /
 * Industries). It renders the sections of the shared view model (middleware/labels/contentPageLabels.ts), so
 * the visible H2s are the ones the Worker puts in the crawler HTML. Ruled lists instead of card grids, condensed
 * headings, greyscale workshop photos, no entrance animation, left-aligned.
 *
 * Legacy callers (blog index) still pass a raw content_pages section; it is mapped to a view section here.
 */

interface Props {
  section: ViewSection | ContentPageSection;
  /** Position on the page (used for the stand-in photo of raw sections). */
  index?: number;
  /** Content for the contact page's "Send a message" block (the form). */
  messageSlot?: React.ReactNode;
  /** Shade the section background (desk colour). */
  shaded?: boolean;
}

function isView(s: ViewSection | ContentPageSection): s is ViewSection {
  return typeof (s as ViewSection).kind === 'string';
}

/** Raw row section to a view section, without the rule 8 filter (callers that need it use contentPageView). */
function fromRaw(s: ContentPageSection, i: number): ViewSection | null {
  const id = `section-${i + 1}`;
  const title = s.h2 ?? '';
  switch (s.type) {
    case 'prose': return { kind: 'prose', id, title, paragraphs: s.paragraphs ?? [], photo: photoFor(s.image_url, i) };
    case 'list': return { kind: 'list', id, title, intro: s.intro ?? '', ordered: false, items: (s.items ?? []).map((it) => ({ term: it.term ?? '', description: it.description })) };
    case 'table': return { kind: 'table', id, title, intro: s.intro ?? '', columns: s.columns ?? [], rows: s.rows ?? [] };
    case 'grid':
    case 'cards': return { kind: 'cards', id, title, intro: s.intro ?? '', cards: (s.cards ?? []).map((c, ci) => ({ title: c.title, description: c.description, meta: c.meta ?? '', href: c.href ?? '', photo: photoFor(c.image_url, ci) })) };
    default: return null;
  }
}

/** Workshop photos stand in for the stock pictures of the rows: illustrative, so decorative (alt=""). */
function Photo({ photo }: { photo: PhotoRef }) {
  return (
    <div className="aspect-[4/3] overflow-hidden">
      <img src={photo.src} alt="" width={photo.width} height={photo.height} loading="lazy" decoding="async" className="mh-photo" />
    </div>
  );
}

function RuledRows({ rows, stacked = false }: { rows: Array<{ label: string; value: string; href?: string }>; stacked?: boolean }) {
  return (
    <dl className="m-0 border-t-[1.5px] border-mh-graphite">
      {rows.map((r) => (
        <div key={r.label} className={`grid gap-1 border-b border-mh-rule py-3 ${stacked ? '' : 'sm:grid-cols-[minmax(160px,240px)_1fr] sm:gap-6'}`}>
          <dt className={`mh-small mh-muted ${stacked ? '' : 'sm:text-[15px] sm:leading-[27px]'}`}>{r.label}</dt>
          <dd className="m-0 font-semibold [overflow-wrap:anywhere]">
            {r.href ? <a href={r.href} className="mh-link">{r.value}</a> : r.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const H3 = 'm-0 font-display font-bold text-[21px] leading-[1.2] [hyphens:auto] [overflow-wrap:anywhere]';

interface Ctx { quoteHref: string; quoteLabel: string; industryQuote: string; messageSlot?: React.ReactNode }

function body(s: ViewSection, c: Ctx): React.ReactNode {
  switch (s.kind) {
    case 'prose':
    case 'industry':
      return (
        <div className={s.photo ? 'grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-14 items-start' : ''}>
          <div className="max-w-[68ch]">
            {s.paragraphs.map((p, i) => <p key={i} className={`m-0 ${i ? 'mt-4' : ''} text-[17px] leading-[28px]`}>{p}</p>)}
            {s.kind === 'industry' && (
              <p className="m-0 mt-6">
                <Link to={c.quoteHref} className="mh-link">
                  {c.industryQuote}<span className="sr-only">{`: ${s.title}`}</span>
                </Link>
              </p>
            )}
          </div>
          {s.photo && <Photo photo={s.photo} />}
        </div>
      );
    case 'list':
      if (s.ordered) {
        return (
          <ol className="mh-ruled grid md:grid-cols-2 lg:grid-cols-3 md:gap-x-10">
            {s.items.map((it, i) => (
              <li key={i} className="grid grid-cols-[44px_1fr] gap-x-3 py-5">
                <span className="font-display font-bold text-[28px] leading-none text-mh-teal mh-figures" aria-hidden="true">{i + 1}</span>
                <div>
                  <h3 className={H3}>{it.term}</h3>
                  <p className="m-0 mt-2 text-[16px] leading-[26px] mh-muted">{it.description}</p>
                </div>
              </li>
            ))}
          </ol>
        );
      }
      return (
        <dl className="grid sm:grid-cols-2 m-0 border-t-[1.5px] border-mh-graphite sm:gap-x-10">
          {s.items.map((it, i) => (
            <div key={i} className="border-b border-mh-rule py-5">
              {it.term && <dt className={H3}>{it.term}</dt>}
              <dd className="m-0 mt-2 text-[16px] leading-[26px] mh-muted">{it.description}</dd>
            </div>
          ))}
        </dl>
      );
    case 'table':
      return (
        <SpecTable
          caption={s.title}
          columns={s.columns.map((col, i) => ({ key: `c${i}`, header: col }))}
          rows={s.rows.map((r, ri) => ({ id: String(ri), ...Object.fromEntries(r.map((cell, ci) => [`c${ci}`, cell])) }))}
        />
      );
    case 'cards':
      return (
        <ul className="mh-ruled grid md:grid-cols-2 md:gap-x-10">
          {s.cards.map((card, i) => (
            <li key={`${card.title}-${i}`} className={`py-6 ${card.photo ? 'grid grid-cols-[120px_1fr] gap-5' : ''}`}>
              {card.photo && <Photo photo={card.photo} />}
              <div className="min-w-0">
                <h3 className={H3}>
                  {card.href ? <Link to={card.href} className="text-mh-graphite no-underline hover:text-mh-teal">{card.title}</Link> : card.title}
                </h3>
                {card.description && <p className="m-0 mt-2 text-[16px] leading-[26px]">{card.description}</p>}
                {card.meta && <p className="m-0 mt-2 mh-small mh-muted">{card.meta}</p>}
              </div>
            </li>
          ))}
        </ul>
      );
    case 'cases':
      return (
        <>
          <p className="m-0 mb-8 mh-small mh-muted max-w-[68ch]">{s.note}</p>
          <ul className="mh-ruled grid md:grid-cols-2 md:gap-x-10">
            {s.cases.map((cs, i) => (
              <li key={`${cs.title}-${i}`} className="grid grid-cols-[112px_1fr] sm:grid-cols-[160px_1fr] gap-5 py-6">
                {cs.photo ? <Photo photo={cs.photo} /> : <div className="mh-placeholder aspect-[4/3] px-2 text-center" aria-hidden="true">{cs.process}</div>}
                <div className="min-w-0">
                  <h3 className={H3}>{cs.title}</h3>
                  {cs.description && <p className="m-0 mt-2 text-[16px] leading-[26px]">{cs.description}</p>}
                  {cs.fields.length > 0 && (
                    <dl className="m-0 mt-3 grid gap-y-1.5">
                      {cs.fields.map((f, fi) => (
                        <div key={fi} className="grid grid-cols-[minmax(80px,auto)_1fr] gap-x-3">
                          <dt className="mh-small mh-muted">{f.label}</dt>
                          <dd className="m-0 text-[15px] font-semibold">{f.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      );
    case 'audience':
      return <CapabilityGrid items={s.items.map((it) => ({ title: it.title, text: it.text }))} />;
    case 'where':
      return <p className="mh-lead m-0">{s.text}</p>;
    case 'who':
      return <p className="m-0 text-[17px] leading-[28px] max-w-[68ch]">{s.text}</p>;
    case 'company':
    case 'direct':
      return (
        <>
          <RuledRows rows={s.rows} stacked={s.kind === 'direct'} />
          <p className="m-0 mt-5"><a href={s.mapHref} className="mh-link" rel="noopener noreferrer" target="_blank">{s.mapLabel}</a></p>
        </>
      );
    case 'message':
      return c.messageSlot ?? null;
    case 'price':
      return (
        <>
          <p className="m-0 text-[17px] leading-[28px]">{s.text}</p>
          <div className="mt-6"><MhButton to={c.quoteHref}>{c.quoteLabel}</MhButton></div>
        </>
      );
    case 'gallery':
      return (
        <ul className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 list-none m-0 p-0">
          {s.items.map((g) => (
            <li key={g.photo.src}>
              <figure className="m-0">
                <div className="aspect-[4/3] overflow-hidden">
                  <img src={g.photo.src} alt={g.caption} width={g.photo.width} height={g.photo.height} loading="lazy" decoding="async" className="mh-photo" />
                </div>
                <figcaption className="mh-small mt-3">{g.caption}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
      );
    case 'faq':
      return <FaqList items={s.items.map((f) => ({ q: f.question, a: f.answer }))} firstOpen={false} />;
    case 'related':
      return <RuledLinks columns={2} items={s.links.map((l) => ({ to: l.href, label: l.label }))} />;
    default:
      return null;
  }
}

/** Section body without the surrounding section and heading (the contact page lays its blocks out in columns). */
export function SectionBody({ section, messageSlot }: { section: ViewSection; messageSlot?: React.ReactNode }) {
  const c = useCtx(messageSlot);
  return <>{body(section, c)}</>;
}

function useCtx(messageSlot?: React.ReactNode): Ctx {
  const { t } = useTranslation();
  const { currentLanguage, getLocalizedPath } = useLanguage();
  const lang = ((LANGUAGES as readonly string[]).includes(currentLanguage) ? currentLanguage : 'en') as Lang;
  return {
    quoteHref: getLocalizedPath('/quote'),
    quoteLabel: t('mh_get_quote', 'Get a quote') as string,
    industryQuote: contentLabelsFor(lang).industryQuote,
    messageSlot,
  };
}

const SectionRenderer: React.FC<Props> = ({ section, index = 0, messageSlot, shaded }) => {
  const c = useCtx(messageSlot);
  const s = isView(section) ? section : fromRaw(section, index);
  if (!s) return null;
  const content = body(s, c);
  if (content === null) return null;
  const headingId = `h-${s.id}`;
  return (
    <section id={s.id} aria-labelledby={headingId} className={`mh-section scroll-mt-24 border-b border-mh-rule last:border-b-0 ${shaded ? 'mh-desk' : ''}`}>
      <div className="mh-wrap">
        <SectionHeading id={headingId} title={s.title} intro={'intro' in s && s.intro ? s.intro : undefined} />
        {content}
      </div>
    </section>
  );
};

export default SectionRenderer;
