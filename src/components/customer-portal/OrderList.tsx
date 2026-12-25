// "Orders" of the portal while portal.customer_area is on (roadmap WP 8.1): every order of the customer with a link to its page,
// also one that staff entered without a request.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PortalHelp } from '@/components/customer-portal/CustomerPortalLayout';
import { LoadFailed } from '@/components/customer-portal/AreaPage';
import { StatusPill } from '@/components/customer-portal/StatusPill';
import { fetchOrders } from '@/components/customer-portal/areaApi';
import { formatDay } from '@/components/customer-portal/portalQuote';
import { orderPath, type AreaOrder } from '../../../workers/shared/src/business/customer-area';

export default function OrderList() {
  const { t, i18n } = useTranslation();
  const [orders, setOrders] = useState<AreaOrder[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    fetchOrders().then(setOrders, () => setFailed(true));
  }, []);
  useEffect(load, [load]);
  return (
    <div>
      <h1 className="mh-h1 !text-[clamp(28px,3vw,36px)]">{t('mh_portal_orders_title', 'Your orders')}</h1>
      {failed ? <LoadFailed onRetry={load} /> : !orders ? (
        <p className="mt-6 mh-muted" role="status">{t('mh_portal_loading', 'Loading')}</p>
      ) : orders.length === 0 ? (
        <div className="mt-6 rounded-[10px] bg-white border border-mh-rule p-6 md:p-8">
          <h2 className="m-0 font-bold text-[19px] text-mh-graphite">{t('mh_portal_empty_orders', 'No orders yet')}</h2>
          <p className="m-0 mt-2 mh-muted">{t('mh_portal_empty_body', 'Upload your CAD files and an engineer prepares your quote.')}</p>
          <Link to="/customer/quote" className="mh-btn mh-btn-action mh-btn-sm mt-4">{t('mh_portal_start_quote', 'Start a new quote')}</Link>
        </div>
      ) : (
        <ul className="list-none m-0 mt-6 p-0 space-y-4">
          {orders.map((o) => (
            <li key={o.id} className="rounded-[10px] bg-white border border-mh-rule p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Link to={orderPath(o.id)} className="font-mono font-semibold text-[18px] text-mh-graphite no-underline hover:text-mh-teal hover:underline underline-offset-4 [overflow-wrap:anywhere]">{o.number}</Link>
                  {o.cancelled && <StatusPill tone="neutral">{t('mh_area_cancelled', 'Cancelled')}</StatusPill>}
                </div>
                <p className="m-0 mh-small mh-muted">{[o.created_at && formatDay(o.created_at, i18n.language), o.rfq_number].filter(Boolean).join(', ')}</p>
              </div>
              <Link to={orderPath(o.id)} className="mh-btn mh-btn-outline mh-btn-sm">{t('mh_area_view_order', 'View order')}<span className="sr-only"> {o.number}</span></Link>
            </li>
          ))}
        </ul>
      )}
      <PortalHelp />
    </div>
  );
}
