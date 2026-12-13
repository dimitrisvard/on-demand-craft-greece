// Portal overview (/customer/dashboard; rebuild Phase 5). Greeting, "New quote", the latest requests with their
// plain-word status, and help. No "Place an Order" button: an order exists only once a priced quote is accepted.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { getMyCustomerIds } from '@/utils/myCustomer';
import { StatusMark } from '@/design/components/StatusMark';
import { PortalHelp } from '@/components/customer-portal/CustomerPortalLayout';
import { fetchQuoteOffers } from '@/components/customer-portal/portalApi';
import {
  STATUS_TONE, formatDay, formatMoney, hasPrice, partsOf, portalStatusOf, quoteTotals, requestName, statusLabel, type PortalRfq, type QuoteOffer,
} from '@/components/customer-portal/portalQuote';

const CustomerDashboard = () => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const { user } = useAuth();
  const [rows, setRows] = useState<PortalRfq[]>([]);
  const [offers, setOffers] = useState<Record<string, QuoteOffer>>({});
  const [loading, setLoading] = useState(true);

  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const firstName = (typeof meta.first_name === 'string' && meta.first_name) || (typeof meta.firstName === 'string' && meta.firstName) || '';

  useEffect(() => {
    (async () => {
      try {
        const customerIds = await getMyCustomerIds();
        if (customerIds.length === 0) return;
        const { data, error } = await supabase.from('rfqs').select('*').in('customer_id', customerIds).order('created_at', { ascending: false }).limit(5);
        if (error) throw error;
        const list = (data as unknown as PortalRfq[]) || [];
        setRows(list);
        setOffers(await fetchQuoteOffers(list.filter((r) => r.status === 'sent' && hasPrice(r)).map((r) => r.id)));
      } catch {
        setRows([]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div>
      <h1 className="mh-h1 !text-[clamp(32px,3.6vw,44px)]">
        {firstName ? t('mh_portal_hello_name', 'Hello {{name}}', { name: firstName }) : t('mh_portal_hello', 'Your Microns Hub account')}
      </h1>
      <p className="mh-intro mh-muted">{t('mh_portal_overview_lead', 'Your requests, quotes and orders in one place.')}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link to="/customer/quote" className="mh-btn mh-btn-action"><Plus className="w-4 h-4" aria-hidden="true" />{t('mh_portal_new_quote', 'New quote')}</Link>
        <Link to="/customer/projects" className="mh-btn mh-btn-outline">{t('mh_portal_all_projects_btn', 'All projects')}</Link>
      </div>

      <section className="mt-10" aria-labelledby="mh-portal-latest">
        <h2 id="mh-portal-latest" className="mh-h3">{t('mh_portal_latest', 'Latest requests')}</h2>
        {loading ? (
          <p className="mt-4 mh-muted" role="status">{t('mh_portal_loading', 'Loading')}</p>
        ) : rows.length === 0 ? (
          <p className="mt-4 mh-muted">{t('mh_portal_empty_body', 'Upload your CAD files and an engineer prepares your quote.')}</p>
        ) : (
          <ul className="mh-ruled mt-4 bg-white">
            {rows.map((r) => {
              const status = portalStatusOf(r, offers[r.id]);
              return (
                <li key={r.id} className="px-4 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Link to={`/customer/quotes/${r.id}`} className="font-semibold text-mh-graphite underline decoration-mh-turq underline-offset-4 hover:text-mh-teal [overflow-wrap:anywhere]">{requestName(r)}</Link>
                    <p className="m-0 mh-small mh-muted">
                      {t('mh_portal_parts_count', { count: partsOf(r).length, defaultValue_one: '{{count}} part', defaultValue_other: '{{count}} parts' })}
                      {r.created_at ? `, ${t('mh_portal_sent_on_lower', 'sent {{date}}', { date: formatDay(r.created_at, lang) })}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-6">
                    <StatusMark tone={STATUS_TONE[status]}>{statusLabel(status, t)}</StatusMark>
                    <span className="mh-small mh-figures w-[120px] text-right">
                      {hasPrice(r) ? formatMoney(quoteTotals(r).net, r.currency, lang) : t('mh_portal_price_after', 'Price after review')}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <PortalHelp />
    </div>
  );
};

export default CustomerDashboard;
