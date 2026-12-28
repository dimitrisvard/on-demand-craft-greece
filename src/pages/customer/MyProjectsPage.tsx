// Portal projects list (/customer/projects, ?tab=orders; rebuild Phase 5, mockup PortalProjects). Every request with
// its plain-word status (portalQuote.ts, one mapping), filter by status, a notice for a quote that is ready, and the
// price only when one exists. Copying a request makes a new request without prices; only a request nobody has worked on (rfqs.status 'draft', shown as "Received") can be deleted.
// While portal.customer_area is on (roadmap WP 8.1), ?tab=orders lists the orders themselves (OrderList).
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Search, Tag, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { getMyCustomerIds } from '@/utils/myCustomer';
import { useToast } from '@/hooks/use-toast';
import { useSiteFlag } from '@/lib/siteFlags';
import OrderList from '@/components/customer-portal/OrderList';
import { StatusPill } from '@/components/customer-portal/StatusPill';
import { PortalHelp } from '@/components/customer-portal/CustomerPortalLayout';
import { fetchQuoteOffers } from '@/components/customer-portal/portalApi';
import {
  STATUS_TONE, formatDay, formatMoney, hasPrice, partsOf, partsWithoutPrices, portalStatusOf, sentParts, quoteTotals, requestName, statusLabel,
  totalPieces, type PortalRfq, type PortalStatus, type QuoteOffer,
  portalErrorText,
} from '@/components/customer-portal/portalQuote';

type Row = PortalRfq & Record<string, unknown>;
type Filter = 'all' | PortalStatus;

const FILTERS: readonly PortalStatus[] = ['received', 'reviewing', 'quote_ready', 'accepted', 'declined', 'expired'];
const PAGE = 20;

/** Columns a copy of a request keeps: the request's description, contact and delivery, never prices or status. */
const COPY_COLUMNS = [
  'company_name', 'customer_id', 'vat_id', 'address', 'city', 'zip_code', 'country', 'contact_first_name', 'contact_last_name',
  'contact_position', 'contact_email', 'contact_phone', 'mobile', 'general_notes', 'description', 'delivery_speed', 'currency',
] as const;

/** Steps shown under a request on its way to an order. */
const STEPS: readonly PortalStatus[] = ['received', 'reviewing', 'quote_ready', 'accepted'];

export default function MyProjectsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const ordersView = params.get('tab') === 'orders';
  const area = useSiteFlag('portal.customer_area').on;
  const [rows, setRows] = useState<Row[]>([]);
  const [offers, setOffers] = useState<Record<string, QuoteOffer>>({});
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const load = async () => {
    try {
      setLoading(true);
      // Only this user's requests: the server enforces it too, the filter keeps the page right in any deploy order.
      const customerIds = await getMyCustomerIds();
      if (customerIds.length === 0) {
        setRows([]);
        return;
      }
      const { data, error } = await supabase.from('rfqs').select('*').in('customer_id', customerIds).order('created_at', { ascending: false });
      if (error) throw error;
      const list = ((data as unknown as Row[]) || []);
      setRows(list);
      setOffers(await fetchQuoteOffers(list.filter((r) => r.status === 'sent' && hasPrice(r)).map((r) => r.id)));
    } catch (err) {
      toast({ title: t('mh_portal_load_failed', 'Your projects could not be loaded'), description: portalErrorText(err, t), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setShown(PAGE); }, [filter, query, ordersView]);
  useEffect(() => { if (ordersView) setFilter('all'); }, [ordersView]);

  const withStatus = useMemo(() => rows.map((r) => ({ row: r, status: portalStatusOf(r, offers[r.id]) })), [rows, offers]);
  const base = ordersView ? withStatus.filter((x) => x.status === 'accepted') : withStatus;
  const counts = useMemo(() => {
    const c: Record<PortalStatus, number> = { received: 0, reviewing: 0, quote_ready: 0, accepted: 0, declined: 0, expired: 0 };
    for (const x of withStatus) c[x.status] += 1;
    return c;
  }, [withStatus]);
  const visible = base.filter((x) => (filter === 'all' || x.status === filter) && (!query.trim() || `${x.row.rfq_number ?? ''} ${x.row.title ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())));
  const ready = withStatus.find((x) => x.status === 'quote_ready');

  const copyRequest = async (r: Row) => {
    try {
      const copy: Record<string, unknown> = { title: t('mh_portal_copy_title', '{{name}} (copy)', { name: requestName(r) }), status: 'draft' };
      for (const k of COPY_COLUMNS) if (r[k] !== undefined && r[k] !== null) copy[k] = r[k];
      copy.parts_details = partsWithoutPrices(partsOf(r));
      const { error } = await supabase.from('rfqs').insert(copy as never);
      if (error) throw error;
      toast({ title: t('mh_portal_copied', 'Copy saved as a new request') });
      await load();
    } catch (err) {
      toast({ title: t('mh_portal_copy_failed', 'The request could not be copied'), description: portalErrorText(err, t), variant: 'destructive' });
    }
  };

  const deleteDraft = async (id: string) => {
    try {
      const { error } = await supabase.from('rfqs').delete().eq('id', id);
      if (error) throw error;
      setRows((prev) => prev.filter((r) => r.id !== id));
      toast({ title: t('mh_portal_deleted', 'Request deleted') });
    } catch (err) {
      toast({ title: t('mh_portal_delete_failed', 'The request could not be deleted'), description: portalErrorText(err, t), variant: 'destructive' });
    } finally {
      setConfirmDelete(null);
    }
  };

  const chip = (value: Filter, label: string, count: number) => (
    <li key={value}>
      <button
        type="button"
        aria-pressed={filter === value}
        onClick={() => setFilter(value)}
        className={`inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full border font-semibold text-[14.5px] cursor-pointer transition-colors duration-150 ${filter === value ? 'bg-mh-graphite text-white border-mh-graphite' : 'bg-white text-mh-slate border-mh-rule-strong hover:border-mh-graphite hover:text-mh-graphite'}`}
      >
        {label}<span className={`font-mono text-[12px] font-semibold rounded-full px-1.5 py-0.5 ${filter === value ? 'bg-white/15 text-white' : 'bg-mh-desk text-mh-muted'}`}>{count}</span>
      </button>
    </li>
  );

  if (area && ordersView) return <OrderList />;

  return (
    <div>
      <h1 className="mh-h1 !text-[clamp(28px,3vw,36px)]">{ordersView ? t('mh_portal_orders_title', 'Your orders') : t('mh_portal_projects_title', 'Your projects')}</h1>
      <p className="mh-intro !mt-2 !text-[16px] mh-muted">{ordersView ? t('mh_portal_orders_lead', 'Every quote you accepted.') : t('mh_portal_projects_lead', 'Every request, quote and order in one place.')}</p>

      {!ordersView && ready && (
        <section className="mt-6 rounded-[10px] bg-white border border-mh-teal shadow-[0_10px_30px_-14px_rgba(3,105,161,0.35)] p-5 flex flex-wrap items-center justify-between gap-4" aria-labelledby="mh-portal-ready">
          <div className="flex items-start gap-4 min-w-0">
            <span className="w-[42px] h-[42px] shrink-0 rounded-[10px] bg-mh-tint text-mh-teal flex items-center justify-center" aria-hidden="true"><Tag className="w-5 h-5" /></span>
            <div className="min-w-0">
              <h2 id="mh-portal-ready" className="m-0 font-bold text-[17px] text-mh-graphite [overflow-wrap:anywhere]">{t('mh_portal_ready_title', 'Your quote for {{name}} is ready', { name: requestName(ready.row) })}</h2>
              <p className="m-0 mh-small mh-muted">
                {offers[ready.row.id] ? `${t('mh_portal_valid_until_date', 'Valid until {{date}}.', { date: formatDay(offers[ready.row.id].valid_until, lang) })} ` : ''}
                {t('mh_portal_ready_body', 'Accept it online to start production.')}
              </p>
            </div>
          </div>
          <Link to={`/customer/quotes/${ready.row.id}`} className="mh-btn mh-btn-action">{t('mh_portal_review_quote', 'Review quote')}<span className="sr-only"> {requestName(ready.row)}</span></Link>
        </section>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        {!ordersView && (
          <ul className="flex flex-wrap gap-2 list-none m-0 p-0" aria-label={t('mh_portal_filter_label', 'Show requests by status')}>
            {chip('all', t('mh_portal_filter_all', 'All'), withStatus.length)}
            {FILTERS.filter((s) => counts[s] > 0).map((s) => chip(s, statusLabel(s, t), counts[s]))}
          </ul>
        )}
        <label className="relative block w-full sm:w-[280px]">
          <span className="sr-only">{t('mh_portal_search', 'Search by request number')}</span>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-mh-muted" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('mh_portal_search', 'Search by request number')}
            className="w-full min-h-[44px] pl-9 pr-3 border border-mh-control rounded-[8px] bg-white text-[16px] transition-[border-color,box-shadow] duration-150 hover:border-mh-slate focus:outline-none focus-visible:outline-none focus:border-mh-teal focus:ring-[3px] focus:ring-mh-teal/30"
          />
        </label>
      </div>

      <div className="mt-6" aria-live="polite">
        {loading ? (
          <p className="mh-muted" role="status">{t('mh_portal_loading', 'Loading')}</p>
        ) : visible.length === 0 ? (
          <div className="rounded-[10px] bg-white border border-mh-rule p-6 md:p-8">
            <h2 className="m-0 font-bold text-[19px] text-mh-graphite">
              {rows.length === 0 ? t('mh_portal_empty_title', 'No requests yet') : ordersView ? t('mh_portal_empty_orders', 'No orders yet') : t('mh_portal_empty_filter', 'No requests match')}
            </h2>
            <p className="m-0 mt-2 mh-muted">{rows.length === 0 || ordersView ? t('mh_portal_empty_body', 'Upload your CAD files and an engineer prepares your quote.') : t('mh_portal_empty_filter_body', 'Change the filter or the search.')}</p>
            {(rows.length === 0 || ordersView) && <Link to="/customer/quote" className="mh-btn mh-btn-action mh-btn-sm mt-4">{t('mh_portal_start_quote', 'Start a new quote')}</Link>}
          </div>
        ) : (
          <ul className="list-none m-0 p-0 space-y-4">
            {visible.slice(0, shown).map(({ row: r, status }) => {
              const parts = sentParts(r);
              const totals = quoteTotals(r);
              const name = requestName(r);
              const stepAt = STEPS.indexOf(status);
              const summary = [
                t('mh_portal_parts_count', { count: parts.length, defaultValue_one: '{{count}} part', defaultValue_other: '{{count}} parts' }),
                totalPieces(r) > 0 ? t('mh_portal_pieces', { count: totalPieces(r), defaultValue_one: '{{count}} piece', defaultValue_other: '{{count}} pieces' }) : null,
                r.created_at ? t('mh_portal_sent_on_lower', 'sent {{date}}', { date: formatDay(r.created_at, lang) }) : null,
              ].filter(Boolean).join(', ');
              return (
                <li key={r.id} className={`overflow-hidden rounded-[10px] bg-white border transition-[border-color,box-shadow] duration-200 hover:shadow-[0_10px_30px_-14px_rgba(15,23,42,0.18)] ${status === 'quote_ready' ? 'border-mh-teal' : 'border-mh-rule'}`}>
                  <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <Link to={`/customer/quotes/${r.id}`} className="font-mono font-semibold text-[18px] text-mh-graphite no-underline hover:text-mh-teal hover:underline underline-offset-4 [overflow-wrap:anywhere]">{name}</Link>
                        <StatusPill tone={STATUS_TONE[status]}>{statusLabel(status, t)}</StatusPill>
                      </div>
                      <p className="m-0 mh-small mh-muted">{summary}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="sm:text-right">
                        {hasPrice(r) ? (
                          <>
                            <p className="m-0 font-mono font-semibold text-[18px] text-mh-graphite">{formatMoney(totals.net, r.currency, lang)}</p>
                            <p className="m-0 mh-small mh-muted">{t('mh_portal_excl_vat', 'excl. VAT')}</p>
                          </>
                        ) : (
                          <p className="m-0 mh-small mh-muted">{t('mh_portal_price_after', 'Price after review')}</p>
                        )}
                      </div>
                      {status === 'quote_ready' ? (
                        <Link to={`/customer/quotes/${r.id}`} className="mh-btn mh-btn-action mh-btn-sm">{t('mh_portal_review_quote', 'Review quote')}<span className="sr-only"> {name}</span></Link>
                      ) : (
                        <Link to={`/customer/quotes/${r.id}`} className="mh-btn mh-btn-outline mh-btn-sm">{t('mh_portal_view_request', 'View request')}<span className="sr-only"> {name}</span></Link>
                      )}
                    </div>
                  </div>
                  {stepAt >= 0 && (
                    <ol className="list-none m-0 px-5 py-3 border-t border-mh-rule bg-mh-paper flex flex-wrap gap-x-6 gap-y-2 mh-small" aria-label={t('mh_portal_progress', 'Progress')}>
                      {STEPS.map((s, i) => (
                        <li key={s} className={`inline-flex items-center gap-2 ${i <= stepAt ? 'font-semibold text-mh-graphite' : 'mh-muted'}`} aria-current={i === stepAt ? 'step' : undefined}>
                          <span aria-hidden="true" className={`w-[18px] h-[18px] rounded-full border-[1.5px] inline-flex items-center justify-center ${i < stepAt ? 'bg-mh-teal border-mh-teal text-white' : i === stepAt ? 'border-mh-teal bg-white' : 'border-mh-rule-strong bg-white'}`}>
                            {i < stepAt && <Check className="w-3 h-3" strokeWidth={3} />}
                            {i === stepAt && <span className="w-2 h-2 rounded-full bg-mh-teal" />}
                          </span>
                          {statusLabel(s, t)}
                          {i < stepAt && <span className="sr-only"> ({t('mh_portal_step_done', 'done')})</span>}
                        </li>
                      ))}
                    </ol>
                  )}
                  <div className="px-5 py-2 border-t border-mh-rule flex flex-wrap gap-x-5 mh-small">
                    <button type="button" className="mh-link bg-transparent border-0 p-0 cursor-pointer inline-flex items-center gap-1 min-h-[40px]" onClick={() => void copyRequest(r)}>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />{t('mh_portal_copy_request', 'Copy as a new request')}<span className="sr-only"> {name}</span>
                    </button>
                    {r.status === 'draft' && (confirmDelete === r.id ? (
                      <span className="inline-flex items-center gap-3">
                        <span>{t('mh_portal_delete_confirm', 'Delete this request?')}</span>
                        <button type="button" className="mh-link bg-transparent border-0 p-0 cursor-pointer min-h-[40px]" onClick={() => void deleteDraft(r.id)}>{t('mh_portal_delete_yes', 'Yes, delete')}</button>
                        <button type="button" className="mh-link bg-transparent border-0 p-0 cursor-pointer min-h-[40px]" onClick={() => setConfirmDelete(null)}>{t('mh_portal_cancel', 'Cancel')}</button>
                      </span>
                    ) : (
                      <button type="button" className="mh-link bg-transparent border-0 p-0 cursor-pointer inline-flex items-center gap-1 min-h-[40px]" onClick={() => setConfirmDelete(r.id)}>
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />{t('mh_portal_delete_draft', 'Delete request')}<span className="sr-only"> {name}</span>
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {!loading && visible.length > shown && (
          <button type="button" className="mh-btn mh-btn-outline mh-btn-sm mt-6" onClick={() => setShown((n) => n + PAGE)}>
            {t('mh_portal_show_more', 'Show more')}
          </button>
        )}
      </div>

      {ordersView && params.get('tab') && (
        <p className="mt-6"><button type="button" className="mh-link bg-transparent border-0 p-0 cursor-pointer" onClick={() => setParams({})}>{t('mh_portal_all_projects', 'Show all projects')}</button></p>
      )}

      <PortalHelp />
    </div>
  );
}
