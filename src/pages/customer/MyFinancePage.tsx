// /customer/finance is kept as a URL (rebuild rule 1) but hidden from the portal bar until an invoice exists for the
// customer (CustomerPortalLayout PORTAL_HAS_INVOICES). There is no invoice store yet, so the page shows no figures.
import { useTranslation } from 'react-i18next';
import { CONTACT } from '@/design/facts';

const MyFinancePage = () => {
  const { t } = useTranslation();
  return (
    <div>
      <h1 className="mh-h1 !text-[clamp(28px,3vw,36px)]">{t('mh_portal_finance_title', 'Invoices')}</h1>
      <div className="mt-6 rounded-[10px] bg-white border border-mh-rule p-6 md:p-8">
        <p className="m-0 font-semibold text-mh-graphite">{t('mh_portal_finance_none', 'There are no invoices in your account.')}</p>
        <p className="m-0 mt-2 mh-muted">
          {t('mh_portal_finance_help', 'Questions about an invoice or a payment:')}{' '}
          <a href={`mailto:${CONTACT.email}`} className="mh-link">{CONTACT.email}</a>
        </p>
      </div>
    </div>
  );
};

export default MyFinancePage;
