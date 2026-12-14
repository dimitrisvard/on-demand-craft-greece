// Portal quote form (/customer/quote). /customer/order is kept as a URL but no longer places an "order" without a
// price (rebuild Phase 5): an order exists only once a priced quote is accepted (quote_accept), so it opens the
// quote form instead.
import { Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Toaster } from '@/components/ui/toaster';
import MultiStepQuoteForm from '@/components/quote-form/MultiStepQuoteForm';

const CustomerQuotePage = () => {
  const { t } = useTranslation();
  const location = useLocation();
  if (location.pathname.startsWith('/customer/order')) return <Navigate to="/customer/quote" replace />;

  return (
    <div>
      <h1 className="mh-h1 !text-[clamp(28px,3vw,36px)]">{t('mh_portal_quote_title', 'Request a quote')}</h1>
      <p className="mh-intro !mt-2 !text-[16px] mh-muted">{t('mh_portal_quote_lead', 'Upload your parts. An engineer checks every request and prepares your quote.')}</p>
      <div className="mt-6">
        <MultiStepQuoteForm skipCompanyStep />
      </div>
      <Toaster />
    </div>
  );
};

export default CustomerQuotePage;
