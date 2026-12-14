import React from 'react';
import { useTranslation } from 'react-i18next';
import { Breadcrumbs, type Crumb } from '@/design';
import { HERO_CLS, HeroGrid } from './HeroGrid';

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
 * Page head of a content page (design system): breadcrumbs, H1, one lead paragraph, left-aligned on a light
 * ground with the faint drawing grid of the template, a hairline rule below. No photo, no entrance animation.
 */
const ContentHero: React.FC<ContentHeroProps> = ({ h1, tagline, lead, crumbs, children }) => {
  const { t } = useTranslation();
  const text = lead || tagline;
  return (
    <section className={HERO_CLS}>
      <HeroGrid />
      <div className="mh-wrap relative pt-6 pb-12 md:pb-16">
        {crumbs && crumbs.length > 1 && <Breadcrumbs label={t('mh_breadcrumb', 'Breadcrumb')} items={crumbs} />}
        <div className="mt-8 md:mt-10"><h1 className="mh-h1 max-w-[22ch]">{h1}</h1></div>
        {text && <p className="mh-lead mt-5 mb-0">{text}</p>}
        {children && <div className="mt-8">{children}</div>}
      </div>
    </section>
  );
};

export default ContentHero;
