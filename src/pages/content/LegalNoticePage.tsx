import React from 'react';
import ContentPageLayout from '@/components/content/ContentPageLayout';

/** Legal notice: the row as written (no claim filter on legal text), in the design system. */
const LegalNoticePage: React.FC = () => (
  <ContentPageLayout
    slug="legal-notice"
    fallbackH1="Legal Notice"
    fallbackTitle="Legal Notice | Microns Hub"
    fallbackDescription="Legal notice for MICRONS HUB DV Ε.Ε. — VAT ID EL803129638, GEMI 190254227000, registered in Heraklion, Crete, Greece."
  />
);

export default LegalNoticePage;
