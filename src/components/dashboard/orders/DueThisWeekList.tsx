// Ruled list of the open orders due in the next seven days (and overdue ones), above the Orders table.
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { StatusMark } from '@/design/components/StatusMark';
import { ordersDueThisWeek, type DueOrderInput } from './dueThisWeek';

interface OrderRow extends DueOrderInput {
  po_number?: string | null;
  title?: string | null;
  customer_name?: string | null;
}

export function DueThisWeekList({ orders, now }: { orders: readonly OrderRow[]; now?: Date }) {
  const { t, i18n } = useTranslation();
  const due = ordersDueThisWeek(orders, now);
  const fmt = new Intl.DateTimeFormat(i18n.language || 'en', { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <section aria-labelledby="due-this-week" className="mb-6 border border-mh-rule bg-white">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-mh-rule px-5 py-3">
        <h2 id="due-this-week" className="mh-dash-h3 m-0">{t('dash_due_title', 'Due this week')}</h2>
        <span className="text-[14px] text-mh-muted">{t('dash_due_hint', 'Open orders by delivery date')}</span>
      </div>
      {due.length === 0 ? (
        <p className="m-0 px-5 py-4 text-[15px] text-mh-muted">{t('dash_due_empty', 'No open orders are due in the next seven days.')}</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {due.map(({ order, due: date, overdue }) => (
            <li key={order.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-mh-rule px-5 py-3 last:border-b-0">
              <span className="w-28 shrink-0">
                <StatusMark tone={overdue ? 'problem' : 'warning'}>
                  {overdue ? t('dash_due_overdue', 'Overdue') : fmt.format(date)}
                </StatusMark>
              </span>
              <Link to={`/dashboard/orders/${encodeURIComponent(order.id)}`} className="mh-link min-w-0 [overflow-wrap:anywhere]">
                {order.po_number || order.title || order.id}
              </Link>
              {order.customer_name && <span className="min-w-0 text-[15px] text-mh-muted [overflow-wrap:anywhere]">{order.customer_name}</span>}
              {overdue && <span className="text-[14px] text-mh-muted">{fmt.format(date)}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
