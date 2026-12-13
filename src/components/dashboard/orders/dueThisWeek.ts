// "Due this week" on the Orders page (rebuild Phase 6 item 4, replaces the calendar page): open orders whose
// delivery date falls in the next seven days, plus open orders whose date has already passed. Uses only the
// stored orders.delivery_date; an order without a date is not listed (no date is invented).

export interface DueOrderInput {
  id: string;
  delivery_date?: string | null;
  status?: string | null;
  production_status?: string | null;
}

export interface DueOrder<T extends DueOrderInput> {
  order: T;
  due: Date;
  overdue: boolean;
}

const DONE_STATUS = new Set(['completed', 'cancelled', 'canceled', 'delivered', 'shipped']);
const DONE_PRODUCTION = new Set(['completed', 'shipped', 'delivered']);
export const DUE_WINDOW_DAYS = 7;

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Calendar date of a stored value; a plain YYYY-MM-DD is read as a local date, not UTC midnight. */
function parseDue(value: string): Date | null {
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (plain) return new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3]));
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : startOfDay(d);
}

export function ordersDueThisWeek<T extends DueOrderInput>(orders: readonly T[], now: Date = new Date()): DueOrder<T>[] {
  const today = startOfDay(now);
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + DUE_WINDOW_DAYS);
  const out: DueOrder<T>[] = [];
  for (const order of orders) {
    if (!order.delivery_date) continue;
    if (order.status && DONE_STATUS.has(order.status)) continue;
    if (order.production_status && DONE_PRODUCTION.has(order.production_status)) continue;
    const due = parseDue(order.delivery_date);
    if (!due || due > end) continue;
    out.push({ order, due, overdue: due < today });
  }
  return out.sort((a, b) => a.due.getTime() - b.due.getTime());
}
