import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MhBreadcrumbs } from './BlogListing';
import { legalCopy, formatLegalDate } from '../../../middleware/labels/legalLabels';

/**
 * Layout of the legal pages (legal notice, privacy policy, cookie policy, terms): breadcrumb, then a white card with
 * a readable prose column (68ch): H1, "last updated" date, then sections divided by hairlines. Same H1 and H2 order as the crawler
 * HTML (middleware/renderers/contentPage.ts for the row-backed pages, middleware/renderers/legalPage.ts otherwise).
 */
export function LegalDocument({
  lang, h1, homePath, path, updatedIso, lead, children, related,
}: {
  lang: string;
  h1: string;
  homePath: string;
  path: string;
  /** ISO date of the text (row updated_at or the policy's own date); nothing is shown when missing. */
  updatedIso?: string | null;
  lead?: React.ReactNode;
  children?: React.ReactNode;
  /** Related links of the row (cross_links), under the heading shared with the crawler HTML. */
  related?: Array<{ label: string; href: string }>;
}) {
  const { t } = useTranslation();
  const layout = legalCopy(lang).layout;
  const updated = updatedIso ? formatLegalDate(lang, updatedIso) : '';
  return (
    <main id="main" className="mh">
      <div className="mh-wrap pt-8 pb-20 md:pb-24">
        <MhBreadcrumbs items={[{ to: homePath, label: t('home', 'Home') }, { to: path, label: h1 }]} label={t('mh_breadcrumb', 'Breadcrumb')} />
        <article className="mh-card mt-6 max-w-[860px] px-5 py-8 sm:px-10 sm:py-10 lg:px-14 lg:py-12 [&>*]:max-w-[68ch]">
          <h1 className="mh-h1">{h1}</h1>
          {updated && (
            <p className="mh-small mh-muted mt-4 mb-0 [&_time]:font-mono [&_time]:text-[13px]">
              {layout.updated}: <time dateTime={updatedIso!.slice(0, 10)}>{updated}</time>
            </p>
          )}
          {lead && <div className="mt-6 space-y-4 text-[19px] leading-[30px] text-mh-slate">{lead}</div>}
          <div className="mt-10">{children}</div>
          {related && related.length > 0 && (
            <LegalSection heading={layout.relatedPages}>
              <ul className="list-none m-0 p-0">
                {related.map((l) => (
                  <li key={l.href} className="py-2">
                    <Link to={l.href} className="mh-link">{l.label}</Link>
                  </li>
                ))}
              </ul>
            </LegalSection>
          )}
        </article>
      </div>
    </main>
  );
}

/** One ruled section of a legal page: H2 and prose. */
export function LegalSection({ heading, children, id }: { heading: string; children?: React.ReactNode; id?: string }) {
  return (
    <section className="border-t border-mh-rule pt-7 pb-9 last:pb-0" aria-labelledby={id}>
      <h2 id={id} className="mh-h3">{heading}</h2>
      <div className="mt-4 space-y-4 text-mh-slate [&_p]:m-0">{children}</div>
    </section>
  );
}

/** A plain table with a slate header row and hairline rows in a rounded frame; scrolls sideways on narrow screens instead of squeezing. */
export function LegalTable({ caption, columns, rows, codeFirst = false }: {
  caption?: string;
  columns: string[];
  rows: string[][];
  /** Render the first cell as code (technical names such as cookie identifiers). */
  codeFirst?: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-[var(--mh-radius)] border border-mh-rule" role="region" aria-label={caption} tabIndex={0}>
      <table className="w-full border-collapse text-[15px] leading-[23px] text-left !my-0 !min-w-0 [&_tr:nth-child(n)]:!bg-transparent [&_tbody_tr:last-child_td]:!border-b-0">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {/* ! overrides the global !important table rules of src/styles/blog-content.css */}
            {columns.map((c) => <th key={c} scope="col" className="!border-0 !border-b !border-solid !border-mh-rule !bg-mh-desk !text-mh-slate !min-w-0 !px-4 !py-2.5 !text-[12px] !leading-[1.4] !font-bold !uppercase !tracking-[0.06em] !align-bottom !whitespace-normal">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j} className="!border-0 !border-b !border-solid !border-mh-rule !bg-white !min-w-0 !px-4 !py-3 !align-top">
                  {j === 0 && codeFirst ? <code className="text-[14px] [overflow-wrap:anywhere] sm:whitespace-nowrap">{cell}</code> : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
