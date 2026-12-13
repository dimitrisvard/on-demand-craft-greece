// Command palette search (rebuild Phase 6 item 1): find a request, an order or a customer by number or name.
// Reads the existing tables through the app's supabase client under the caller's own row rules; every query is
// limited and one failing table never hides the others.

export const PALETTE_LIMIT = 5;
export const PALETTE_MIN_CHARS = 2;

export type PaletteKind = 'request' | 'order' | 'customer';

export interface PaletteResult {
  kind: PaletteKind;
  id: string;
  title: string;
  subtitle: string;
  to: string;
}

/**
 * The search text reduced to characters that are safe inside a PostgREST or() filter: letters, digits, space,
 * '-', '_', '.', '@' and '+'. Commas, brackets, quotes, '%' and '*' would change the filter itself.
 */
export function sanitizeTerm(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[^\p{L}\p{N} \-_.@+]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

/** A minimal view of the supabase-js query builder, enough for these three reads (and for a test double). */
interface Answer {
  data: unknown;
  error: unknown;
}
interface Query extends PromiseLike<Answer> {
  or(filter: string): Query;
  order(column: string, opts: { ascending: boolean }): Query;
  limit(n: number): Query;
}
export interface PaletteClient {
  from(table: string): { select(columns: string): Query };
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : '');

function orFilter(columns: string[], term: string): string {
  return columns.map((c) => `${c}.ilike.%${term}%`).join(',');
}

async function rows(q: PromiseLike<Answer>): Promise<Row[]> {
  try {
    const { data, error } = await q;
    if (error || !Array.isArray(data)) return [];
    return data as Row[];
  } catch {
    return [];
  }
}

export interface PaletteScope {
  /** Customers are not searched for roles that cannot open the Customers page. */
  customers: boolean;
}

export async function searchDashboard(client: PaletteClient, raw: string, scope: PaletteScope): Promise<PaletteResult[]> {
  const term = sanitizeTerm(raw);
  if (term.length < PALETTE_MIN_CHARS) return [];

  const rfqQ = client
    .from('rfqs')
    .select('id, rfq_number, company_name, title, status')
    .or(orFilter(['rfq_number', 'company_name', 'title', 'contact_email'], term))
    .order('created_at', { ascending: false })
    .limit(PALETTE_LIMIT);
  const orderQ = client
    .from('orders')
    .select('id, po_number, from_rfq_number, title, status')
    .or(orFilter(['po_number', 'from_rfq_number', 'title'], term))
    .order('created_at', { ascending: false })
    .limit(PALETTE_LIMIT);
  const customerQ = scope.customers
    ? client
        .from('customers')
        .select('id, company_name, first_name, last_name, email')
        .or(orFilter(['company_name', 'email', 'first_name', 'last_name'], term))
        .order('created_at', { ascending: false })
        .limit(PALETTE_LIMIT)
    : null;

  const [rfqs, orders, customers] = await Promise.all([rows(rfqQ), rows(orderQ), customerQ ? rows(customerQ) : Promise.resolve([])]);

  const out: PaletteResult[] = [];
  for (const r of rfqs.slice(0, PALETTE_LIMIT)) {
    const id = str(r.id);
    if (!id) continue;
    out.push({
      kind: 'request',
      id,
      title: str(r.rfq_number) || str(r.title) || id,
      subtitle: [str(r.company_name), str(r.status)].filter(Boolean).join(', '),
      to: `/dashboard/requests/${encodeURIComponent(id)}`,
    });
  }
  for (const o of orders.slice(0, PALETTE_LIMIT)) {
    const id = str(o.id);
    if (!id) continue;
    out.push({
      kind: 'order',
      id,
      title: str(o.po_number) || str(o.title) || id,
      subtitle: [str(o.from_rfq_number), str(o.title) !== str(o.po_number) ? str(o.title) : '', str(o.status)].filter(Boolean).join(', '),
      to: `/dashboard/orders/${encodeURIComponent(id)}`,
    });
  }
  for (const c of customers.slice(0, PALETTE_LIMIT)) {
    const id = str(c.id);
    if (!id) continue;
    const person = [str(c.first_name), str(c.last_name)].filter(Boolean).join(' ');
    const title = str(c.company_name) || person || str(c.email) || id;
    out.push({
      kind: 'customer',
      id,
      title,
      subtitle: [person !== title ? person : '', str(c.email) !== title ? str(c.email) : ''].filter(Boolean).join(', '),
      to: `/dashboard/customers?q=${encodeURIComponent(str(c.company_name) || str(c.email) || person)}`,
    });
  }
  return out;
}
