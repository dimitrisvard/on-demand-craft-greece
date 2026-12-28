// VAT number and purchase order of a request or an order, for staff (roadmap WP 8.2).
//
// Rules
//   - Read from /functions/v1/purchase-terms, which answers staff only. Nothing is shown while both flags are off and nothing
//     was recorded; what was agreed with an order stays visible when they are off.
//   - The register's name and address stand next to the customer's own for a person to compare. The card changes no price and
//     no VAT rate, and says so.
//   - Whether an order was paid is recorded nowhere: the switch per customer is a person's decision. The server refuses it for a
//     customer without any order.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CARD } from '@/components/dashboard/orders/opsStyles';
import { fetchStaffPurchase, openPurchaseFile, staffPurchaseAction } from '@/lib/purchaseTerms';
import { vatFlagged, VAT_STATE_LABELS } from '../../../workers/shared/src/business/vat-number';

const when = (iso: string): string => `${iso.slice(0, 16).replace('T', ' ')} UTC`;

export default function PurchaseCard({ orderId, rfqId }: { orderId?: string; rfqId?: string }) {
  const at = orderId ? { order: orderId } : { rfq: rfqId ?? '' };
  const queryKey = ['purchase-terms', orderId ?? '', rfqId ?? ''];
  const { data: p, isError } = useQuery({ queryKey, queryFn: () => fetchStaffPurchase(at), retry: 1, enabled: !!(orderId || rfqId) });
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const note = useId();
  if (isError) return <p role="alert" className="m-0 text-sm text-mh-problem">The VAT check and the purchase order of this customer could not be read. Reload the page.</p>;
  if (!p || (!p.vat_check && !p.po_terms && !p.vat && !p.terms)) return null;

  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      const state = await staffPurchaseAction(body);
      queries.setQueryData(queryKey, state);
      if (state.no_answer) toast.info('The EU register did not answer. Try again later.');
      else toast.success(done);
    } catch {
      toast.error('That did not work. Reload the page and try again.');
    } finally {
      setBusy(false);
    }
  };
  const { vat, terms, customer } = p;
  const flagged = !!vat && vatFlagged(vat) && !vat.reviewed_at;
  const rows: Array<[string, string | null | undefined]> = [
    ['VAT number given', vat?.given || null],
    ['EU register', vat ? VAT_STATE_LABELS[vat.state] : null],
    ['Checked', vat?.checked_at ? when(vat.checked_at) : null],
    ['Consultation number', vat?.consultation_number],
    ['Name in the register', vat?.register?.name],
    ['Address in the register', vat?.register?.address],
    ['Looked at', vat?.reviewed_at ? when(vat.reviewed_at) : null],
    ["Customer's purchase order", terms?.po_number],
    ['Payment', terms ? `By invoice, within ${terms.payment_days} days` : null],
    ['Accepted', terms ? when(terms.accepted_at) : null],
  ];
  const shown = rows.filter((r): r is [string, string] => !!r[1]);
  return (
    <Card className={`${CARD} h-fit shadow-none`} data-testid="purchase-card">
      <CardHeader className="space-y-1 border-b border-mh-rule px-4 py-3.5">
        <CardTitle className="text-[15px] font-bold text-mh-graphite">VAT number and purchase order</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 px-4 pt-4">
        {flagged && <p className="m-0 text-sm font-semibold text-mh-problem">Look at the VAT number before the invoice is written. The order went ahead.</p>}
        {shown.length > 0 ? (
          <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-1.5 text-sm">
            {shown.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-mh-muted">{label}</dt>
                <dd className="whitespace-pre-line [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="m-0 text-sm text-mh-muted">Nothing is recorded yet. The VAT number is checked when the customer accepts.</p>
        )}
        {vat && <p className="m-0 text-sm text-mh-muted">The check changes no price and no VAT rate.</p>}
        <div className="flex flex-wrap gap-2">
          {terms?.file && (
            <Button type="button" size="sm" variant="outline" className="h-11" onClick={() => void openPurchaseFile(terms.file!.id, terms.file!.name).catch(() => toast.error('The file could not be opened'))}>
              Download the purchase order
            </Button>
          )}
          {vat && p.vat_check && p.order_id && (
            <Button type="button" size="sm" variant="outline" className="h-11" disabled={busy} onClick={() => void act({ action: 'recheck', order_id: p.order_id }, 'Checked again')}>Check again</Button>
          )}
          {flagged && p.order_id && (
            <Button type="button" size="sm" variant="outline" className="h-11" disabled={busy} onClick={() => void act({ action: 'reviewed', order_id: p.order_id }, 'Saved')}>I have looked at it</Button>
          )}
        </div>
        {rfqId && p.po_terms && (customer ? (
          <div className="border-t border-mh-rule pt-3">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm">
              <input
                type="checkbox" className="h-5 w-5 shrink-0 accent-[#0369A1]" checked={customer.allowed} disabled={busy || (customer.orders === 0 && !customer.allowed)} aria-describedby={note}
                onChange={(e) => void act({ action: 'allow', rfq_id: rfqId, allowed: e.target.checked }, 'Saved')}
              />
              This customer may pay by invoice against a purchase order
            </label>
            <p id={note} className="m-0 text-sm text-mh-muted">
              {customer.orders === 0 ? 'This customer has no order yet. A first order is paid as usual.' : `Orders of this customer: ${customer.orders}. Whether one is paid is not recorded here: allow it only when you know that one is.`}
            </p>
          </div>
        ) : <p className="m-0 border-t border-mh-rule pt-3 text-sm text-mh-muted">Payment against a purchase order can be allowed once the request belongs to a customer.</p>)}
      </CardContent>
    </Card>
  );
}
