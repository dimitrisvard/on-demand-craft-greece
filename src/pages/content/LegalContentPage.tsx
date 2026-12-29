import React from 'react';
import SEOMeta from '@/components/SEOMeta';
import ContentSkeleton from '@/components/content/ContentSkeleton';
import { useContentPage, type ContentPageSection } from '@/hooks/useContentPage';
import { useLanguage } from '@/contexts/LanguageContext';
import { LegalDocument, LegalSection, LegalTable } from '@/design';
import { rowTitle, contentFallbackTitle } from '../../../middleware/titles';
import { legalPath } from '../../../middleware/legal';
import PagePlaceholder from '@/components/PagePlaceholder';

/** One row section as legal prose. Same H2 for every section type as the crawler body (renderContentFromRow). */
function Section({ s, index }: { s: ContentPageSection; index: number }) {
  const id = `legal-s${index}`;
  return (
    <LegalSection heading={s.h2 ?? ''} id={id}>
      {s.intro && <p>{s.intro}</p>}
      {(s.paragraphs ?? []).map((p, i) => <p key={i}>{p}</p>)}
      {s.type === 'table' && s.columns && s.rows && <LegalTable caption={s.h2} columns={s.columns} rows={s.rows} />}
      {s.type === 'list' && s.items && (
        <dl className="m-0">
          {s.items.map((it, i) => (
            <div key={i} className="py-2 border-b border-mh-rule">
              {it.term && <dt className="font-semibold">{it.term}</dt>}
              <dd className="m-0">{it.description}</dd>
            </div>
          ))}
        </dl>
      )}
      {(s.type === 'grid' || s.type === 'cards') && (s.cards ?? []).map((c, i) => (
        <p key={i}><strong>{c.title}.</strong> {c.description}</p>
      ))}
      {s.type === 'cta' && s.body && <p>{s.body}</p>}
    </LegalSection>
  );
}

/**
 * Legal notice and privacy policy (content_pages rows), on the design system: readable 68ch prose, the row's
 * updated_at as "last updated", the row's related links. No FAQ, as in the crawler HTML.
 */
export default function LegalContentPage({ slug, fallbackH1 }: { slug: 'legal-notice' | 'privacy-policy'; fallbackH1: string }) {
  const { data, isLoading } = useContentPage(slug);
  const { currentLanguage } = useLanguage();

  if (isLoading) return <PagePlaceholder><ContentSkeleton /></PagePlaceholder>;

  const h1 = data?.h1 || fallbackH1;
  return (
    <>
      <SEOMeta title={data?.title ? rowTitle(data.title) : contentFallbackTitle(slug, currentLanguage)} />
      <LegalDocument
        lang={currentLanguage}
        h1={h1}
        homePath={`/${currentLanguage}`}
        path={legalPath(currentLanguage, slug)}
        updatedIso={data?.updated_at ?? null}
        lead={(data?.tagline || data?.lead_paragraph) ? (
          <>
            {data?.tagline && <p className="m-0 font-semibold">{data.tagline}</p>}
            {data?.lead_paragraph && <p className="m-0">{data.lead_paragraph}</p>}
          </>
        ) : undefined}
        related={data?.cross_links}
      >
        {(data?.sections ?? []).map((s, i) => <Section key={i} s={s} index={i} />)}
      </LegalDocument>
    </>
  );
}
