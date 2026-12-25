// One order of the customer (/customer/orders/:id; roadmap WP 8.1, flag portal.customer_area): its steps, the photos staff
// released, its parts, his purchase order when he accepted with one (WP 8.2) and "Reorder". A reorder is a new quote request: the page says that it is no order and names no price.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, RotateCcw } from 'lucide-react';
import { Breadcrumbs } from '@/design/components/Breadcrumbs';
import { useToast } from '@/hooks/use-toast';
import { LoadFailed } from '@/components/customer-portal/AreaPage';
import { AreaError, fetchOrder, fetchPhoto, reorder } from '@/components/customer-portal/areaApi';
import { PortalHelp } from '@/components/customer-portal/CustomerPortalLayout';
import { StatusPill } from '@/components/customer-portal/StatusPill';
import { formatDay } from '@/components/customer-portal/portalQuote';
import { openPurchaseFile } from '@/lib/purchaseTerms';
import type { AreaOrderDetail, OrderStep } from '../../../workers/shared/src/business/customer-area';

const CARD = 'rounded-[10px] bg-white border border-mh-rule p-5 md:p-6';
const H2 = 'm-0 font-bold text-[18px] tracking-[-0.01em] text-mh-graphite';
const ORDERS = '/customer/projects?tab=orders';

function Photo({ order, id, label }: { order: string; id: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    fetchPhoto(order, id).then((blob) => {
      if (gone) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    }).catch(() => undefined);
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [order, id]);
  return src ? <img src={src} alt={label} className="w-full rounded-[8px] border border-mh-rule" /> : <div className="aspect-[4/3] w-full rounded-[8px] border border-mh-rule bg-mh-paper" />;
}

export default function OrderPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const lang = i18n.language || 'en';
  const [order, setOrder] = useState<AreaOrderDetail | null>(null);
  const [problem, setProblem] = useState<'missing' | 'failed' | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  const load = useCallback(() => {
    let gone = false;
    setProblem(null);
    setOrder(null);
    fetchOrder(id).then((o) => { if (!gone) setOrder(o); }, (e) => { if (!gone) setProblem(e instanceof AreaError && e.status === 404 ? 'missing' : 'failed'); });
    return () => { gone = true; };
  }, [id]);
  useEffect(load, [load]);

  if (problem === 'failed') return <LoadFailed onRetry={load} />;
  if (problem === 'missing') {
    return (
      <div className={CARD}>
        <h1 className="mh-h3">{t('mh_area_order_missing', 'We could not find this order')}</h1>
        <p className="mt-2 mh-muted">{t('mh_area_order_missing_body', 'It may belong to another account. Sign in with the e-mail address you ordered with.')}</p>
        <Link to={ORDERS} className="mh-btn mh-btn-outline mh-btn-sm mt-4">{t('mh_area_back_orders', 'Back to your orders')}</Link>
      </div>
    );
  }
  if (!order) return <p className="mh-muted" role="status">{t('mh_portal_loading', 'Loading')}</p>;

  const step: Record<OrderStep, string> = {
    confirmed: t('mh_area_step_confirmed', 'Order confirmed'),
    in_production: t('mh_area_step_in_production', 'In production'),
    shipped: t('mh_pp_upd_is_shipped', 'Shipped'),
    delivered: t('mh_pp_upd_is_delivered', 'Delivered'),
  };
  const current = order.timeline.filter((s) => s.done).length - 1;

  const onReorder = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      const made = await reorder(order.id, lang);
      toast({ title: t('mh_area_reorder_done', 'We have your request {{number}}', { number: made.rfq_number ?? '' }), description: t('mh_area_reorder_done_body', 'We check the current price and send you a quote.') });
      navigate(`/customer/quotes/${made.rfq_id}`);
    } catch (e) {
      const many = e instanceof AreaError && e.code === 'too_many';
      toast({
        title: t('mh_area_reorder_failed', 'The request could not be created'),
        description: many ? t('mh_area_reorder_many', 'You have sent many requests today. Please try again tomorrow or write to us.') : t('mh_portal_err_retry', 'Please try again. If it keeps failing, write to us.'),
        variant: 'destructive',
      });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const onFile = (file: { id: string; name: string }) => openPurchaseFile(file.id, file.name)
    .catch(() => toast({ title: t('mh_area_file_failed', 'This file could not be opened. It may no longer be stored.'), variant: 'destructive' }));

  return (
    <div>
      <Breadcrumbs label={t('mh_portal_breadcrumb', 'Breadcrumb')} items={[{ label: t('mh_portal_nav_orders', 'Orders'), to: ORDERS }, { label: order.number }]} />
      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="mh-h1 !text-[clamp(28px,3.2vw,38px)] [overflow-wrap:anywhere]">{t('mh_area_order_title', 'Order {{number}}', { number: order.number })}</h1>
        {order.cancelled && <StatusPill tone="neutral">{t('mh_area_cancelled', 'Cancelled')}</StatusPill>}
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] items-start">
        <div className="min-w-0 space-y-6">
          {!order.cancelled && (
            <section className={CARD} aria-labelledby="mh-area-steps">
              <h2 id="mh-area-steps" className={H2}>{t('mh_portal_progress', 'Progress')}</h2>
              <ol className="list-none m-0 mt-4 p-0">
                {order.timeline.map((s, i) => (
                  <li key={s.step} aria-current={i === current ? 'step' : undefined} className="relative flex gap-4 pb-5 last:pb-0">
                    {i < order.timeline.length - 1 && <span aria-hidden="true" className={`absolute left-[11px] top-6 bottom-0 w-[2px] ${i < current ? 'bg-mh-teal' : 'bg-mh-rule'}`} />}
                    <span aria-hidden="true" className={`relative w-6 h-6 shrink-0 rounded-full border-[1.5px] inline-flex items-center justify-center ${s.done ? 'bg-mh-teal border-mh-teal text-white' : 'border-mh-rule-strong bg-white'}`}>{s.done && <Check className="w-3.5 h-3.5" strokeWidth={3} />}</span>
                    <div className="min-w-0">
                      <p className={`m-0 ${s.done ? 'font-semibold text-mh-graphite' : 'mh-muted'}`}>{step[s.step]}{s.done && <span className="sr-only"> ({t('mh_portal_step_done', 'done')})</span>}</p>
                      {s.at && <p className="m-0 mh-small mh-muted">{formatDay(s.at, lang)}</p>}
                      {s.mailed_at && <p className="m-0 mh-small mh-muted">{t('mh_area_mailed', 'E-mail sent to you on {{date}}', { date: formatDay(s.mailed_at, lang) })}</p>}
                      {s.step === 'shipped' && (order.carrier || order.tracking_number) && (
                        <p className="m-0 mh-small [overflow-wrap:anywhere]">
                          {[order.carrier && `${t('mh_pp_upd_carrier', 'Carrier')}: ${order.carrier}`, order.tracking_number && `${t('mh_pp_upd_tracking', 'Tracking number')}: ${order.tracking_number}`].filter(Boolean).join(', ')}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {order.photos.length > 0 && (
            <section className={CARD} aria-labelledby="mh-area-photos">
              <h2 id="mh-area-photos" className={H2}>{t('mh_pp_upd_photo', 'Photos from production')}</h2>
              <ul className="list-none m-0 mt-4 p-0 grid gap-4 sm:grid-cols-2">
                {order.photos.map((p) => (
                  <li key={p.id}>
                    <Photo order={order.id} id={p.id} label={`${t('mh_pp_upd_photo', 'Photos from production')}, ${formatDay(p.created_at, lang)}`} />
                    <p className="m-0 mt-1 mh-small mh-muted">{formatDay(p.created_at, lang)}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {order.parts.length > 0 && (
            <section className={CARD} aria-labelledby="mh-area-parts">
              <h2 id="mh-area-parts" className={H2}>{t('mh_portal_parts_heading', 'Parts')}</h2>
              <ul className="list-none m-0 mt-3 p-0">
                {order.parts.map((p, i) => (
                  <li key={i} className="py-3 border-t border-mh-rule flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0">
                      <p className="m-0 font-mono text-[14px] font-semibold [overflow-wrap:anywhere]">{p.name || t('mh_portal_part_n', 'Part {{n}}', { n: i + 1 })}</p>
                      {p.detail && <p className="m-0 mh-small mh-muted">{p.detail}</p>}
                    </div>
                    {p.quantity !== null && <p className="m-0 font-mono text-[14px]">{t('mh_portal_line_qty', 'Quantity: {{qty}}', { qty: p.quantity })}</p>}
                  </li>
                ))}
              </ul>
              {order.rfq_id && <Link to={`/customer/quotes/${order.rfq_id}`} className="mh-link inline-flex items-center min-h-[44px]">{t('mh_portal_view_request', 'View request')}<span className="sr-only"> {order.rfq_number}</span></Link>}
            </section>
          )}

          {order.purchase && (
            <section className={CARD} aria-labelledby="mh-area-po">
              <h2 id="mh-area-po" className={H2}>{t('mh_portal_po_title', 'Pay by invoice against our purchase order')}</h2>
              <p className="m-0 mt-3 [overflow-wrap:anywhere]">{t('mh_portal_po_number', 'Your purchase order number')}: <span className="font-mono font-semibold">{order.purchase.po_number}</span></p>
              <p className="m-0 mh-small mh-muted">{t('mh_portal_po_note', 'Payable within {{days}} days of the invoice.', { days: order.purchase.payment_days })}</p>
              {order.purchase.file && <button type="button" className="mh-link inline-flex items-center min-h-[44px] text-left [overflow-wrap:anywhere]" onClick={() => void onFile(order.purchase!.file!)}>{t('mh_portal_po_file', 'Purchase order as a file')}: {order.purchase.file.name}</button>}
            </section>
          )}
        </div>

        {(order.can_reorder || order.open_reorder) && (
          <section className={`${CARD} lg:sticky lg:top-[92px]`} aria-labelledby="mh-area-reorder">
            <h2 id="mh-area-reorder" className={H2}>{t('mh_area_reorder_title', 'Need these parts again?')}</h2>
            {order.open_reorder ? (
              <>
                <p className="m-0 mt-2 mh-muted">{t('mh_area_reorder_open', 'Your request {{number}} for the same parts is with us. You receive a quote.', { number: order.open_reorder.rfq_number ?? '' })}</p>
                <Link to={`/customer/quotes/${order.open_reorder.rfq_id}`} className="mh-btn mh-btn-outline w-full mt-4">{t('mh_portal_view_request', 'View request')}</Link>
              </>
            ) : (
              <>
                <p className="m-0 mt-2 mh-muted">{t('mh_area_reorder_body', 'We copy the parts, quantities and files into a new request. This is not an order yet: you first receive a quote with the current price.')}</p>
                <button type="button" className="mh-btn mh-btn-action w-full mt-4" disabled={busy} aria-busy={busy} onClick={() => void onReorder()}>
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />{t('mh_area_reorder', 'Reorder')}
                </button>
              </>
            )}
          </section>
        )}
      </div>
      <PortalHelp />
    </div>
  );
}
