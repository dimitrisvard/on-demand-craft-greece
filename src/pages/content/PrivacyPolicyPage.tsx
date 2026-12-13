import React from 'react';
import ContentPageLayout from '@/components/content/ContentPageLayout';

/** Privacy policy: the row as written (no claim filter on legal text), in the design system. */
const PrivacyPolicyPage: React.FC = () => (
  <ContentPageLayout
    slug="privacy-policy"
    fallbackH1="Privacy Policy"
    fallbackTitle="Privacy Policy | Microns Hub"
    fallbackDescription='How Microns Hub processes personal data under Regulation (EU) 2016/679 (GDPR).'
  />
);

export default PrivacyPolicyPage;
