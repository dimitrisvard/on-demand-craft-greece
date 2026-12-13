import React from 'react';
import SEOMeta from '@/components/SEOMeta';
import { useTranslation } from 'react-i18next';
import { rowTitle, staticPageTitle } from '../../../middleware/titles';
import ContentHero from '@/components/content/ContentHero';
import SectionRenderer from '@/components/content/SectionRenderer';
import FaqAccordion from '@/components/content/FaqAccordion';
import ContentSkeleton from '@/components/content/ContentSkeleton';
import { useContentPage } from '@/hooks/useContentPage';


const AboutPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { data, isLoading } = useContentPage('about');

  if (isLoading) return <ContentSkeleton />;

  return (
    <div className="min-h-screen">
      <SEOMeta title={data?.title ? rowTitle(data.title) : staticPageTitle('about', i18n.language)} />
      <ContentHero
        h1={data?.h1 || 'About Microns Hub'}
        tagline={data?.tagline}
        lead={data?.lead_paragraph}
      />
      {(data?.sections ?? []).map((s, i) => (
        <SectionRenderer key={i} section={s} index={i} />
      ))}
      <FaqAccordion items={data?.faq ?? []} />
    </div>
  );
};

export default AboutPage;
