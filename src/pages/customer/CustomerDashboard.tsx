// Portal overview (/customer/dashboard; rebuild Phase 5). Greeting, "New quote", the latest requests with their
// plain-word status, and help. No "Place an Order" button: an order exists only once a priced quote is accepted.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { getMyCustomerIds } from '@/utils/myCustomer';
import { StatusPill } from '@/components/customer-portal/StatusPill';
import { PortalHelp } from '@/components/customer-portal/CustomerPortalLayout';
import { fetchQuoteOffers } from '@/components/customer-portal/portalApi';
import {
  STATUS_TONE, formatDay, formatMoney, hasPrice, sentParts, portalStatusOf, quoteTotals, requestName, statusLabel, type PortalRfq, type QuoteOffer,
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
      <h1 className="mh-h1 !text-[clamp(28px,3vw,36px)]">
        {firstName ? t('mh_portal_hello_name', 'Hello {{name}}', { name: firstName }) : t('mh_portal_hello', 'Your Microns Hub account')}
      </h1>
      <p className="mh-intro !mt-2 !text-[16px] mh-muted">{t('mh_portal_overview_lead', 'Your requests, quotes and orders in one place.')}</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Link to="/customer/quote" className="mh-btn mh-btn-action"><Plus className="w-4 h-4" aria-hidden="true" />{t('mh_portal_new_quote', 'New quote')}</Link>
        <Link to="/customer/projects" className="mh-btn mh-btn-outline">{t('mh_portal_all_projects_btn', 'All projects')}</Link>
      </div>

      <section className="mt-8 overflow-hidden rounded-[10px] border border-mh-rule bg-white" aria-labelledby="mh-portal-latest">
        <h2 id="mh-portal-latest" className="m-0 border-b border-mh-rule px-4 py-3.5 text-[16px] font-bold tracking-[-0.01em] text-mh-graphite md:px-5">{t('mh_portal_latest', 'Latest requests')}</h2>
        {loading ? (
          <p className="m-0 px-4 py-5 mh-muted md:px-5" role="status">{t('mh_portal_loading', 'Loading')}</p>
        ) : rows.length === 0 ? (
          <p className="m-0 px-4 py-5 mh-muted md:px-5">{t('mh_portal_empty_body', 'Upload your CAD files and an engineer prepares your quote.')}</p>
        ) : (
          <ul className="m-0 list-none divide-y divide-mh-rule p-0">
            {rows.map((r) => {
              const status = portalStatusOf(r, offers[r.id]);
              return (
                <li key={r.id} className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 transition-colors duration-150 hover:bg-mh-paper md:px-5">
                  <div className="min-w-0">
                    <Link to={`/customer/quotes/${r.id}`} className="font-mono text-[14.5px] font-semibold text-mh-teal no-underline hover:underline underline-offset-4 [overflow-wrap:anywhere]">{requestName(r)}</Link>
                    <p className="m-0 mh-small mh-muted">
                      {t('mh_portal_parts_count', { count: sentParts(r).length, defaultValue_one: '{{count}} part', defaultValue_other: '{{count}} parts' })}
                      {r.created_at ? `, ${t('mh_portal_sent_on_lower', 'sent {{date}}', { date: formatDay(r.created_at, lang) })}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-6">
                    <StatusPill tone={STATUS_TONE[status]}>{statusLabel(status, t)}</StatusPill>
                    <span className={`mh-small w-[130px] text-right ${hasPrice(r) ? 'font-mono font-semibold text-mh-graphite' : 'mh-muted'}`}>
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
