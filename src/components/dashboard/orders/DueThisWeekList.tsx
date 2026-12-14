// Ruled list of the open orders due in the next seven days (and overdue ones), above the Orders table.
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { StatusMark } from '@/design/components/StatusMark';
import { ordersDueThisWeek, type DueOrderInput } from './dueThisWeek';
import { CARD, CARD_HEAD, CARD_TITLE } from './opsStyles';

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
    <section aria-labelledby="due-this-week" className={`${CARD} overflow-hidden`}>
      <div className={CARD_HEAD}>
        <h2 id="due-this-week" className={CARD_TITLE}>{t('dash_due_title', 'Due this week')}</h2>
        <span className="text-[12.5px] text-mh-muted">{t('dash_due_hint', 'Open orders by delivery date')}</span>
      </div>
      {due.length === 0 ? (
        <p className="m-0 px-4 py-4 text-sm text-mh-muted">{t('dash_due_empty', 'No open orders are due in the next seven days.')}</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {due.map(({ order, due: date, overdue }) => (
            <li key={order.id} className="flex min-h-[44px] flex-wrap items-center gap-x-6 gap-y-1 border-b border-mh-rule px-4 py-2.5 transition-colors last:border-b-0 hover:bg-mh-paper">
              <span className="w-28 shrink-0 font-mono text-[13px] tabular-nums">
                <StatusMark tone={overdue ? 'problem' : 'warning'}>
                  {overdue ? t('dash_due_overdue', 'Overdue') : fmt.format(date)}
                </StatusMark>
              </span>
              <Link to={`/dashboard/orders/${encodeURIComponent(order.id)}`} className="mh-link min-w-0 font-mono text-[13px] [overflow-wrap:anywhere]">
                {order.po_number || order.title || order.id}
              </Link>
              {order.customer_name && <span className="min-w-0 text-sm text-mh-slate [overflow-wrap:anywhere]">{order.customer_name}</span>}
              {overdue && <span className="font-mono text-[13px] text-mh-muted tabular-nums">{fmt.format(date)}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
