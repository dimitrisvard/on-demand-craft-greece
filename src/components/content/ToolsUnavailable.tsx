import React from 'react';
import { useTranslation } from 'react-i18next';
import SEOMeta from '@/components/SEOMeta';
import { MhButton } from '@/design';
import { loadTools } from '@/lib/tools';

/**
 * Calculator page after a failed request (roadmap WP 7.6): nobody knows whether the tool is live, so this is neither the
 * 404 page nor noindex, only a button that asks again (`onRetry`; without it, the live calculators).
 */
const ToolsUnavailable: React.FC<{ title: string; h1: string; onRetry?: () => void }> = ({ title, h1, onRetry = () => { void loadTools(); } }) => {
  const { t } = useTranslation();
  return (
    <main id="main" className="mh min-h-[60vh]">
      <SEOMeta title={title} />
      <section className="mh-section">
        <div className="mh-wrap">
          <h1 className="mh-h1 max-w-[22ch]">{h1}</h1>
          <p role="alert" className="mh-lead mt-5 max-w-[60ch]">{t('mh_portal_err_retry', 'Please try again. If it keeps failing, write to us.')}</p>
          <MhButton className="mt-6" onClick={onRetry}>{t('mh_3d_retry', 'Try again')}</MhButton>
        </div>
      </section>
    </main>
  );
};

export default ToolsUnavailable;
