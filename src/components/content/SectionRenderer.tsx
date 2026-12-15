import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Mail, Phone, MapPin } from 'lucide-react';
import { MhButton, SectionHeading, SpecTable, CapabilityGrid, FaqList, RuledLinks } from '@/design';
import { useLanguage } from '@/contexts/LanguageContext';
import type { ContentPageSection } from '@/hooks/useContentPage';
import { contentLabelsFor, photoFor, type PhotoRef, type ViewSection } from '../../../middleware/labels/contentPageLabels';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import { IconTile } from './HeroGrid';
import { industryIcon } from './industryIcons';
import { INDUSTRY_LINK_LABELS } from '../../../middleware/labels/industryLinks';
import { STANDARDS_LABELS } from '../../../middleware/labels/standardLinks';
import { useMaterialsText } from '@/lib/materialsText';

/**
 * One section of a content page in the design system (rebuild Phase 4, mockups About / Contact / OurWork /
 * Industries). It renders the sections of the shared view model (middleware/labels/contentPageLabels.ts), so
 * the visible H2s are the ones the Worker puts in the crawler HTML. Redesign of 14 Dec 2026: white cards with
 * hairline borders and 10px corners, lucide icon tiles, figures in Fira Code, no entrance animation, left-aligned.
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

/** Workshop photos stand in for the stock pictures of the rows; the alt text says what the photo shows (SEO audit
 *  Phase 5.2, the same text as the Worker HTML). */
function Photo({ photo }: { photo: PhotoRef }) {
  const { t } = useTranslation();
  return (
    <div className="aspect-[4/3] overflow-hidden rounded-[10px]">
      <img src={photo.src} srcSet={photo.srcSet} sizes="(min-width: 1024px) 400px, 100vw" alt={photo.alt ? t(photo.alt[0], photo.alt[1]) : ''} width={photo.width} height={photo.height} loading="lazy" decoding="async" className="mh-photo" />
    </div>
  );
}

/** IDs and numbers (VAT, register number, phone) in Fira Code: values with a digit and no lower-case letters. */
const isFigure = (v: string) => /\d/.test(v) && !/\p{Ll}/u.test(v);

function rowIcon(href?: string) {
  if (href?.startsWith('mailto:')) return Mail;
  if (href?.startsWith('tel:')) return Phone;
  return MapPin;
}

function RuledRows({ rows, stacked = false }: { rows: Array<{ label: string; value: string; href?: string }>; stacked?: boolean }) {
  return (
    <dl className={`m-0 divide-y divide-mh-rule ${stacked ? '' : 'mh-card px-5 sm:px-6'}`}>
      {rows.map((r) => {
        const Icon = stacked ? rowIcon(r.href) : null;
        const value = <span className={isFigure(r.value) ? 'mh-mono font-medium' : ''}>{r.value}</span>;
        return (
          <div key={r.label} className={`grid gap-1 py-4 ${stacked ? 'group relative min-h-[40px] pl-14 first:pt-0 last:pb-0' : 'sm:grid-cols-[minmax(160px,240px)_1fr] sm:gap-6'}`}>
            <dt className={`mh-small mh-muted ${stacked ? '' : 'sm:text-[15px] sm:leading-[27px]'}`}>
              {Icon && <IconTile className="absolute left-0 top-4 group-first:top-0 !w-10 !h-10 !rounded-[8px] [&_svg]:!w-5 [&_svg]:!h-5"><Icon /></IconTile>}
              {r.label}
            </dt>
            <dd className="m-0 font-semibold text-mh-graphite [overflow-wrap:anywhere]">
              {r.href ? <a href={r.href} className="mh-link">{value}</a> : value}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

const H3 = 'm-0 font-display font-bold text-[19px] leading-[1.3] tracking-[-0.01em] text-mh-graphite [hyphens:auto] [overflow-wrap:anywhere]';
const CARD = 'mh-card p-6';

interface Ctx { quoteHref: string; quoteLabel: string; industryQuote: string; lang: Lang; materialName: (slug: string) => string; messageSlot?: React.ReactNode }

function proseText(s: Extract<ViewSection, { kind: 'prose' | 'industry' }>, c: Ctx): React.ReactNode {
  return (
    <div className="max-w-[68ch]">
      {s.paragraphs.map((p, i) => <p key={i} className={`m-0 ${i ? 'mt-4' : ''} text-[17px] leading-[28px] text-mh-slate`}>{p}</p>)}
      {s.kind === 'industry' && s.links.guides.length > 0 && (
        <>
          <p className="m-0 mt-6 font-semibold text-mh-ink">{INDUSTRY_LINK_LABELS[c.lang].guides}</p>
          <ul className="m-0 mt-2 pl-5 list-disc">
            {s.links.guides.map((g) => <li key={g.href}><Link to={g.href} className="mh-link">{g.title}</Link></li>)}
          </ul>
        </>
      )}
      {s.kind === 'industry' && s.links.materials.length > 0 && (
        <>
          <p className="m-0 mt-4 font-semibold text-mh-ink">{INDUSTRY_LINK_LABELS[c.lang].materials}</p>
          <ul className="m-0 mt-2 pl-5 list-disc">
            {s.links.materials.map((m) => <li key={m.href}><Link to={m.href} className="mh-link">{c.materialName(m.slug)}</Link></li>)}
          </ul>
        </>
      )}
      {s.kind === 'industry' && s.links.standards.length > 0 && (
        <>
          <p className="m-0 mt-4 font-semibold text-mh-ink">{STANDARDS_LABELS[c.lang].title}</p>
          <ul className="m-0 mt-2 pl-5 list-disc">
            {s.links.standards.map((x) => (
              <li key={x.id}><a href={x.href} rel="noopener" hrefLang={x.hreflang} className="mh-link">{x.name}</a>, {x.publisher}: {x.title}</li>
            ))}
          </ul>
        </>
      )}
      {s.kind === 'industry' && (
        <p className="m-0 mt-6">
          <Link to={c.quoteHref} className="mh-link">
            {c.industryQuote}<span className="sr-only">{`: ${s.title}`}</span>
          </Link>
        </p>
      )}
    </div>
  );
}

function body(s: ViewSection, c: Ctx): React.ReactNode {
  switch (s.kind) {
    case 'prose':
    case 'industry':
      return (
        <div className={s.photo ? 'grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-14 items-start' : ''}>
          {proseText(s, c)}
          {s.photo && <Photo photo={s.photo} />}
        </div>
      );
    case 'list':
      if (s.ordered) {
        return (
          <ol className="list-none m-0 p-0 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {s.items.map((it, i) => (
              <li key={i} className={`${CARD} flex flex-col gap-4`}>
                <span className="inline-grid place-items-center w-10 h-10 rounded-[8px] bg-mh-tint text-mh-teal mh-mono font-semibold text-[15px] leading-none" aria-hidden="true">{i + 1}</span>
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
        <dl className="grid gap-5 sm:grid-cols-2 m-0">
          {s.items.map((it, i) => (
            <div key={i} className={CARD}>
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
        <ul className="list-none m-0 p-0 grid gap-5 md:grid-cols-2">
          {s.cards.map((card, i) => (
            <li key={`${card.title}-${i}`} className={`${CARD} relative ${card.href ? 'mh-card-link' : ''} ${card.photo ? 'grid grid-cols-[120px_1fr] gap-5' : ''}`}>
              {card.photo && <Photo photo={card.photo} />}
              <div className="min-w-0">
                <h3 className={H3}>
                  {card.href ? <Link to={card.href} className="text-mh-graphite no-underline hover:text-mh-teal after:absolute after:inset-0 after:rounded-[10px] after:content-['']">{card.title}</Link> : card.title}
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
          <ul className="list-none m-0 p-0 grid gap-5 md:grid-cols-2">
            {s.cases.map((cs, i) => (
              <li key={`${cs.title}-${i}`} className={`${CARD} grid grid-cols-[112px_1fr] sm:grid-cols-[160px_1fr] gap-5`}>
                {cs.photo ? <Photo photo={cs.photo} /> : <div className="mh-placeholder aspect-[4/3] px-2 text-center" aria-hidden="true">{cs.process}</div>}
                <div className="min-w-0">
                  <h3 className={H3}>{cs.title}</h3>
                  {cs.description && <p className="m-0 mt-2 text-[16px] leading-[26px]">{cs.description}</p>}
                  {cs.fields.length > 0 && (
                    <dl className="m-0 mt-3 grid gap-y-1.5">
                      {cs.fields.map((f, fi) => (
                        <div key={fi} className="grid grid-cols-[minmax(80px,auto)_1fr] gap-x-3">
                          <dt className="mh-small mh-muted">{f.label}</dt>
                          <dd className={`m-0 text-[15px] font-semibold text-mh-graphite ${isFigure(f.value) ? 'mh-mono' : ''}`}>{f.value}</dd>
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
          <p className="m-0 mt-5"><a href={s.mapHref} className="mh-link" rel="noopener noreferrer">{s.mapLabel}</a></p>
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
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 list-none m-0 p-0">
          {s.items.map((g) => (
            <li key={g.photo.src} className="mh-card overflow-hidden">
              <figure className="m-0">
                <div className="aspect-[4/3] overflow-hidden">
                  <img src={g.photo.src} srcSet={g.photo.srcSet} sizes="(min-width: 1024px) 400px, 100vw" alt={g.caption} width={g.photo.width} height={g.photo.height} loading="lazy" decoding="async" className="mh-photo !rounded-none" />
                </div>
                <figcaption className="px-5 py-4 text-[15px] font-semibold text-mh-graphite border-t border-mh-rule">{g.caption}</figcaption>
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
  const mtext = useMaterialsText(lang);
  return {
    lang,
    materialName: (slug: string) => mtext?.materials[slug as keyof typeof mtext.materials]?.name ?? slug,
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
  if (s.kind === 'industry') {
    const Icon = industryIcon(s.id);
    return (
      <section id={s.id} aria-labelledby={headingId} className="scroll-mt-24 py-2.5 md:py-3">
        <div className="mh-wrap">
          <div className={`mh-card p-6 sm:p-8 lg:p-10 grid gap-8 ${s.photo ? 'lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-14 lg:items-center' : ''}`}>
            <div className="min-w-0">
              <IconTile className="mb-5"><Icon /></IconTile>
              <SectionHeading id={headingId} title={s.title} />
              <div className="-mt-3 md:-mt-5">{proseText(s, c)}</div>
            </div>
            {s.photo && <Photo photo={s.photo} />}
          </div>
        </div>
      </section>
    );
  }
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
