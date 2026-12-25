// The parts library (/customer/parts; roadmap WP 8.1, flag portal.customer_area): one entry per exact file that was quoted or
// ordered, its other files, the last price with day and quantity (never an offer) and where it was used.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Box, Download, Search } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { LoadFailed } from '@/components/customer-portal/AreaPage';
import { fetchParts, openPartFile } from '@/components/customer-portal/areaApi';
import { PortalHelp } from '@/components/customer-portal/CustomerPortalLayout';
import { formatDay, formatMoney } from '@/components/customer-portal/portalQuote';
import { orderPath, type LastPrice, type PartFile, type PartsAnswer } from '../../../workers/shared/src/business/customer-area';

const PAGE = 20;

export default function PartsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const { toast } = useToast();
  const [library, setLibrary] = useState<PartsAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const load = useCallback(() => {
    setFailed(false);
    fetchParts().then(setLibrary, () => setFailed(true));
  }, []);
  useEffect(load, [load]);

  const open = async (path: string) => {
    if (!(await openPartFile(path))) toast({ title: t('mh_area_file_failed', 'This file could not be opened. It may no longer be stored.'), variant: 'destructive' });
  };
  const priceLine = (p: LastPrice) => {
    const o = { price: formatMoney(p.unit_price, p.currency, lang), qty: p.quantity, date: formatDay(p.day, lang) };
    return p.source === 'order' ? t('mh_area_price_order', 'Last order, {{date}}: {{price}} each, quantity {{qty}}', o) : t('mh_area_price_quote', 'Last quote, {{date}}: {{price}} each, quantity {{qty}}', o);
  };
  // Two files of one name are different ones, for example two revisions of a drawing: say which request each came with.
  const fileButton = (f: PartFile, _i: number, all: PartFile[]) => (
    <li key={f.id}>
      <button type="button" className="mh-link bg-transparent border-0 p-0 cursor-pointer mh-small inline-flex items-center gap-1.5 min-h-[44px] text-left [overflow-wrap:anywhere]" onClick={() => void open(f.path)}>
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />{f.name}{f.rfq_number && all.some((x) => x.id !== f.id && x.name === f.name) ? ` (${f.rfq_number})` : ''}
      </button>
    </li>
  );

  const wanted = query.trim().toLowerCase();
  const parts = (library?.parts ?? []).filter((p) => !wanted || [p.file, ...p.other_files].some((f) => f.name.toLowerCase().includes(wanted)));
  return (
    <div>
      <h1 className="mh-h1 !text-[clamp(28px,3vw,36px)]">{t('mh_area_parts_title', 'Your parts')}</h1>
      <p className="mh-intro !mt-2 !text-[16px] mh-muted">{t('mh_area_parts_lead', 'Every part we have quoted or made for you, with its files and last price.')}</p>
      {failed ? <LoadFailed onRetry={load} /> : !library ? (
        <p className="mt-6 mh-muted" role="status">{t('mh_portal_loading', 'Loading')}</p>
      ) : (
        <>
          {library.pending > 0 && <p role="status" className="m-0 mt-4 mh-small">{t('mh_area_parts_pending', 'Some files are still being added. Please look again in a few minutes.')}</p>}
          {library.unavailable > 0 && <p className="m-0 mt-4 mh-small mh-muted">{t('mh_area_parts_unavailable', 'Some older files are not listed because they are no longer available.')}</p>}
          {library.parts.length === 0 ? (
            <div className="mt-6 rounded-[10px] bg-white border border-mh-rule p-6 md:p-8">
              <h2 className="m-0 font-bold text-[19px] text-mh-graphite">{t('mh_area_parts_empty', 'No parts yet')}</h2>
              <p className="m-0 mt-2 mh-muted">{t('mh_area_parts_empty_body', 'Parts appear here once we have quoted them.')}</p>
            </div>
          ) : (
            <>
              <label className="relative block w-full sm:w-[320px] mt-6">
                <span className="sr-only">{t('mh_area_parts_search', 'Search by file name')}</span>
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-mh-muted" aria-hidden="true" />
                <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} placeholder={t('mh_area_parts_search', 'Search by file name')}
                  className="w-full min-h-[44px] pl-9 pr-3 border border-mh-control rounded-[8px] bg-white text-[16px] transition-[border-color,box-shadow] duration-150 hover:border-mh-slate focus:outline-none focus-visible:outline-none focus:border-mh-teal focus:ring-[3px] focus:ring-mh-teal/30" />
              </label>
              <p className="m-0 mt-4 mh-small mh-muted">{t('mh_area_price_note', 'Last prices are for your information and are not an offer. Ask for a quote to get the current price.')}</p>
              <div aria-live="polite">
                {parts.length === 0 && <p className="mt-6">{t('mh_area_parts_none', 'No parts match')}</p>}
                <ul className="list-none m-0 mt-4 p-0 space-y-4">
                  {parts.slice(0, shown).map((p) => (
                    <li key={p.file.id} className="rounded-[10px] bg-white border border-mh-rule p-5 grid gap-x-6 gap-y-3 md:grid-cols-2">
                      <div className="flex gap-3 min-w-0">
                        <span className="w-10 h-10 shrink-0 rounded-[10px] bg-mh-tint text-mh-teal flex items-center justify-center" aria-hidden="true"><Box className="w-5 h-5" /></span>
                        <div className="min-w-0">
                          <h2 className="m-0 font-mono text-[15px] font-semibold text-mh-graphite [overflow-wrap:anywhere]">{p.file.name}</h2>
                          <ul className="list-none m-0 p-0" aria-label={t('mh_area_files', 'Files')}>{[p.file, ...p.other_files].map(fileButton)}</ul>
                        </div>
                      </div>
                      <div className="min-w-0">
                        <p className="m-0 font-semibold text-mh-graphite">{p.last_price ? priceLine(p.last_price) : t('mh_area_no_price', 'No single price for this file')}</p>
                        <ul className="list-none m-0 mt-1 p-0 mh-small" aria-label={t('mh_area_used_in', 'Used in')}>
                          {p.uses.slice(0, 5).map((u) => (
                            <li key={`${u.rfq_id}-${u.order_id}`} className="flex flex-wrap items-center gap-x-2">
                              <Link to={u.order_id ? orderPath(u.order_id) : `/customer/quotes/${u.rfq_id}`} className="mh-link inline-flex items-center min-h-[44px]">{(u.order_id ? u.order_number : u.rfq_number) ?? (u.order_id ? t('mh_area_view_order', 'View order') : t('mh_portal_view_request', 'View request'))}</Link>
                              <span className="mh-muted">{[formatDay(u.day, lang), u.quantity !== null && t('mh_portal_line_qty', 'Quantity: {{qty}}', { qty: u.quantity })].filter(Boolean).join(', ')}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
              {parts.length > shown && <button type="button" className="mh-btn mh-btn-outline mh-btn-sm mt-6" onClick={() => setShown((n) => n + PAGE)}>{t('mh_portal_show_more', 'Show more')}</button>}
            </>
          )}
        </>
      )}
      <PortalHelp />
    </div>
  );
}
