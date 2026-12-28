// What an order costs the customer, always with its VAT as a separate, labelled line (QA report of 28 Dec 2026, P1-4: the
// order showed the quote's amount plus 24% as "Total Amount"). The columns are written by create_order_from_rfq
// (workers/shared/src/data/rpc/order-from-quote.ts); the rule is workers/shared/src/business/vat.ts.
import { MONO } from './opsStyles';

export interface OrderSale {
  total_amount?: number | null;
  sale_net?: number | null;
  sale_vat_rule?: string | null;
  sale_vat_rate?: number | null;
  sale_vat_amount?: number | null;
}

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Text of the VAT line; null for an order from before the amounts were stored apart. */
export function vatLabel(o: OrderSale): string | null {
  if (o.sale_net == null) return null;
  if (o.sale_vat_rule === 'greek') return `VAT ${round((o.sale_vat_rate ?? 0) * 100)}%`;
  if (o.sale_vat_rule === 'reverse_charge') return 'VAT (reverse charge: the customer accounts for it)';
  return 'VAT';
}

/** The columns to save after staff changed the net amount: the same VAT rule, a new VAT amount and a new total. */
export function withNet(o: OrderSale, net: number): Required<Pick<OrderSale, 'sale_net' | 'sale_vat_amount' | 'total_amount'>> {
  const vat = o.sale_vat_rule === 'greek' ? round(net * (o.sale_vat_rate ?? 0)) : o.sale_vat_rule === 'reverse_charge' ? 0 : null;
  return { sale_net: round(net), sale_vat_amount: vat, total_amount: round(net + (vat ?? 0)) };
}

export function OrderAmounts({ order, money }: { order: OrderSale; money: (n: number) => string }) {
  const label = vatLabel(order);
  const row = (name: string, value: string, strong = false) => (
    <div className="flex flex-wrap justify-between gap-x-4">
      <dt className="text-mh-muted">{name}</dt>
      <dd className={`m-0 text-mh-graphite ${MONO} ${strong ? 'font-semibold' : ''}`}>{value}</dd>
    </div>
  );
  if (label === null) {
    return (
      <dl className="m-0 max-w-md space-y-1 text-sm">
        {row('Total', money(order.total_amount ?? 0), true)}
        <p className="m-0 text-xs text-mh-muted">Made before 28 Dec 2026: this total can contain 24% VAT. Compare it with the quote.</p>
      </dl>
    );
  }
  return (
    <dl className="m-0 max-w-md space-y-1 text-sm">
      {row('Net amount (parts and delivery)', money(order.sale_net ?? 0))}
      {row(label, order.sale_vat_amount == null ? 'set on the invoice' : money(order.sale_vat_amount))}
      {row(order.sale_vat_rule === 'greek' ? 'Total incl. VAT' : 'Total', money(order.total_amount ?? 0), true)}
    </dl>
  );
}
