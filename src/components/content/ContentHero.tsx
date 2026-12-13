import React from 'react';
import { useTranslation } from 'react-i18next';
import { Breadcrumbs, type Crumb } from '@/design';

interface ContentHeroProps {
  h1: string;
  /** Kept for legacy callers; shown under the H1 only when there is no lead. */
  tagline?: string | null;
  lead?: string | null;
  /** Breadcrumb trail (home, then this page). Omitted: no breadcrumbs. */
  crumbs?: Crumb[];
  children?: React.ReactNode;
  /** Legacy props, ignored: the design system has no photo or full-height heroes on content pages. */
  backgroundImage?: string;
  height?: 'default' | 'full';
}

/**
 * Page head of a content page (design system): breadcrumbs, condensed H1, one lead paragraph, left-aligned on
 * the white sheet, a hairline rule below. No background photo, no overlay, no entrance animation.
 */
const ContentHero: React.FC<ContentHeroProps> = ({ h1, tagline, lead, crumbs, children }) => {
  const { t } = useTranslation();
  const text = lead || tagline;
  return (
    <section className="pt-6 pb-12 md:pb-16 border-b border-mh-rule">
      <div className="mh-wrap">
        {crumbs && crumbs.length > 1 && <Breadcrumbs label={t('mh_breadcrumb', 'Breadcrumb')} items={crumbs} />}
        <div className="mt-8"><h1 className="mh-h1 max-w-[22ch]">{h1}</h1></div>
        {text && <p className="mh-lead mt-6 mb-0">{text}</p>}
        {children && <div className="mt-8">{children}</div>}
      </div>
    </section>
  );
};

export default ContentHero;
