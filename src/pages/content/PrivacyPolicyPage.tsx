import React from 'react';
import SEOMeta from '@/components/SEOMeta';
import { rowTitle, contentFallbackTitle } from '../../../middleware/titles';
import i18n from '@/i18n';
import ContentHero from '@/components/content/ContentHero';
import SectionRenderer from '@/components/content/SectionRenderer';
import ContentSkeleton from '@/components/content/ContentSkeleton';
import { useContentPage } from '@/hooks/useContentPage';


const PrivacyPolicyPage: React.FC = () => {
  const { data, isLoading } = useContentPage('privacy-policy');

  if (isLoading) return <ContentSkeleton />;

  return (
    <div className="min-h-screen">
      <SEOMeta title={data?.title ? rowTitle(data.title) : contentFallbackTitle('privacy-policy', i18n.language)} />
      <ContentHero
        h1={data?.h1 || 'Privacy Policy'}
        tagline={data?.tagline}
        lead={data?.lead_paragraph}
      />
      {(data?.sections ?? []).map((s, i) => (
        <SectionRenderer key={i} section={s} index={i} />
      ))}
    </div>
  );
};

export default PrivacyPolicyPage;
