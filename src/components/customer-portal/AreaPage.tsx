// Frame of the pages of the customer area (roadmap WP 8.1) and of the design offices (WP 10.8). While the switch of a page is
// off its address is an unknown one, as before. Somebody who is not signed in comes back to the page after the sign-in.
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import CustomerPortalLayout from '@/components/customer-portal/CustomerPortalLayout';
import { useSiteFlag } from '@/lib/siteFlags';
import type { SiteFlagKey } from '../../../workers/shared/src/flags/registry';
import NotFound from '@/pages/NotFound';

export default function AreaPage({ children, flag = 'portal.customer_area' }: { children: ReactNode; flag?: SiteFlagKey }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const area = useSiteFlag(flag);
  if (!area.ready) {
    return (
      <div className="mh flex items-center justify-center min-h-screen" role="status">
        <span className="mh-muted">{t('mh_portal_loading', 'Loading')}</span>
      </div>
    );
  }
  if (!area.on) return <NotFound />;
  return <CustomerPortalLayout signInPath={`/login?returnTo=${encodeURIComponent(pathname)}`}>{children}</CustomerPortalLayout>;
}

/** What a page shows when its data did not arrive. */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="mt-6 rounded-[10px] bg-white border border-mh-rule p-6 md:p-8">
      <p className="m-0">{t('mh_area_load_failed', 'This could not be loaded. Please try again.')}</p>
      <button type="button" className="mh-btn mh-btn-outline mh-btn-sm mt-4" onClick={onRetry}>{t('mh_area_try_again', 'Try again')}</button>
    </div>
  );
}
