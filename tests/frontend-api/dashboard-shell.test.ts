// Dashboard shell rules (rebuild Phase 6): menu per role, active entry, breadcrumbs, old URL redirects, palette
// search and the "due this week" list.
import {
  DASHBOARD_NAV,
  LEGACY_DASHBOARD_ROUTES,
  breadcrumbTrail,
  findActive,
  legacyDashboardTarget,
  visibleNav,
  type NavAccess,
} from '@/components/dashboard/shell/dashboardNav';
import { PALETTE_LIMIT, sanitizeTerm, searchDashboard, type PaletteClient } from '@/components/dashboard/shell/paletteSearch';
import { ordersDueThisWeek } from '@/components/dashboard/orders/dueThisWeek';

const STAFF: NavAccess = { isPartner: false, isTenantAdmin: false, isStaff: true, growthTools: false };
const ids = (a: NavAccess) => visibleNav(a).flatMap((g) => g.entries.flatMap((e) => [e.id, ...(e.children ?? []).map((c) => `${e.id}/${c.id}`)]));

describe('visibleNav', () => {
  it('shows the work order menu to staff, growth tools hidden while the flag is off', () => {
    const groups = visibleNav(STAFF);
    expect(groups.map((g) => g.id)).toEqual(['work', 'supply', 'growth', 'insight']);
    expect(groups.flatMap((g) => g.entries.map((e) => e.label))).toEqual([
      'Home',
      'Requests and quotes',
      'Orders',
      'Customers',
      'Suppliers',
      'Materials and pricing',
      'Content and SEO',
      'Analytics',
      'Settings',
    ]);
    const settings = groups.find((g) => g.id === 'insight')!.entries.find((e) => e.id === 'settings')!;
    expect(settings.children!.map((c) => c.label)).toEqual([
      'Account',
      'Company and legal',
      'Notifications',
      'Integrations',
      'Tenants',
      'Automation flags',
    ]);
    const content = groups.find((g) => g.id === 'growth')!.entries[0];
    expect(groups.find((g) => g.id === 'growth')!.entries).toHaveLength(1);
    expect(content.children!.map((c) => c.label)).toEqual(['Articles', 'Article queue and review', 'SEO']);
  });

  it('shows the growth tools only with the flag on', () => {
    const on = visibleNav({ ...STAFF, growthTools: true });
    expect(on.find((g) => g.id === 'growth')!.entries.map((e) => e.label)).toEqual([
      'Content and SEO',
      'Lead Feed',
      'Company Scanner',
      'Tender Monitor',
      'Radar',
      'Funded Startups',
      'Email Marketing',
      'Xometry Queue',
    ]);
  });

  it('keeps the old partner limits: home, requests, orders, analytics only', () => {
    const partner = visibleNav({ isPartner: true, isTenantAdmin: false, isStaff: false, growthTools: true });
    expect(partner.flatMap((g) => g.entries.map((e) => e.id))).toEqual(['home', 'requests', 'orders', 'analytics']);
    // no agent pages for a partner
    expect(partner[0].entries.find((e) => e.id === 'requests')!.children!.map((c) => c.id)).toEqual(['requests-all']);
  });

  it('keeps the old tenant admin limits: no articles, no agent pages, no lead tools', () => {
    const tenant = ids({ isPartner: false, isTenantAdmin: true, isStaff: true, growthTools: true });
    expect(tenant).not.toContain('content/articles');
    expect(tenant).not.toContain('content/article-queue');
    expect(tenant).toContain('content/seo');
    expect(tenant).not.toContain('requests/rfq-inbox');
    expect(tenant).not.toContain('requests/approvals');
    expect(tenant).not.toContain('settings/automation-flags');
    expect(tenant).not.toContain('leads');
    expect(tenant).not.toContain('radar');
    expect(tenant).not.toContain('xometry');
    expect(tenant).toContain('email-marketing');
    expect(tenant).toContain('settings/tenants');
    // the Content entry opens its only visible page
    const content = visibleNav({ isPartner: false, isTenantAdmin: true, isStaff: true, growthTools: false }).find((g) => g.id === 'growth')!;
    expect(content.entries[0].to).toBe('/dashboard/seo');
  });

  it('agent pages need a staff role', () => {
    const notStaff = ids({ isPartner: false, isTenantAdmin: false, isStaff: false, growthTools: false });
    expect(notStaff).not.toContain('requests/rfq-inbox');
    expect(ids({ isPartner: false, isTenantAdmin: false, isStaff: false, growthTools: true })).not.toContain('radar');
    expect(notStaff).not.toContain('settings/automation-flags');
  });

  it('has no menu entry for deleted pages', () => {
    const all = JSON.stringify(DASHBOARD_NAV);
    for (const gone of ['/calendar', '/products', '/dashboard/notifications', '/dashboard/email-inbox']) {
      expect(all).not.toContain(`"${gone}"`);
    }
  });
});

describe('findActive', () => {
  const nav = visibleNav({ ...STAFF, growthTools: true });
  const at = (path: string, search = '') => {
    const a = findActive(nav, path, search);
    return a ? `${a.entry.id}${a.child ? `/${a.child.id}` : ''}` : null;
  };
  it('marks exactly one entry', () => {
    expect(at('/dashboard')).toBe('home');
    expect(at('/dashboard/')).toBe('home');
    expect(at('/dashboard/requests')).toBe('requests/requests-all');
    expect(at('/dashboard/requests/abc')).toBe('requests/requests-all');
    expect(at('/dashboard/rfq-inbox')).toBe('requests/rfq-inbox');
    expect(at('/dashboard/approvals')).toBe('requests/approvals');
    expect(at('/dashboard/approvals', '?tab=switches')).toBe('settings/automation-flags');
    expect(at('/dashboard/orders/42')).toBe('orders');
    expect(at('/dashboard/materials/admin')).toBe('materials/materials-admin');
    expect(at('/dashboard/materials/stainless-steel')).toBe('materials/materials-catalog');
    expect(at('/dashboard/inventory/scan/QR1')).toBe('materials/inventory');
    expect(at('/dashboard/blog/edit/9')).toBe('content/articles');
    expect(at('/dashboard/settings')).toBe('settings/settings-account');
    expect(at('/dashboard/settings', '?tab=legal')).toBe('settings/settings-legal');
    expect(at('/dashboard/settings', '?tab=seo')).toBe('settings');
    expect(at('/dashboard/tenants/7')).toBe('settings/tenants');
    expect(at('/dashboard/email-marketing/campaigns')).toBe('email-marketing');
    expect(at('/dashboard/design')).toBeNull();
    // prefix rule: /dashboard/ordersX is not Orders
    expect(at('/dashboard/ordersX')).toBeNull();
  });
});

describe('breadcrumbTrail', () => {
  const nav = visibleNav(STAFF);
  const labels = (p: string, s = '') => breadcrumbTrail(nav, p, s).map((c) => c.label);
  it('names section, sub-page and detail page', () => {
    expect(labels('/dashboard')).toEqual([]);
    expect(labels('/dashboard/requests')).toEqual(['Requests and quotes']);
    expect(labels('/dashboard/requests/abc')).toEqual(['Requests and quotes', 'Request']);
    expect(labels('/dashboard/orders/abc')).toEqual(['Orders', 'Order']);
    expect(labels('/dashboard/rfq-inbox')).toEqual(['Requests and quotes', 'RFQ inbox']);
    expect(labels('/dashboard/tenants/1')).toEqual(['Settings', 'Tenants', 'Tenant']);
    expect(labels('/dashboard/design')).toEqual(['Home', 'Design system']);
    const trail = breadcrumbTrail(nav, '/dashboard/requests/abc');
    expect(trail[0].to).toBe('/dashboard/requests');
    expect(trail[1].to).toBeUndefined();
  });
});

describe('legacyDashboardTarget', () => {
  it('maps every old admin URL and keeps parameters, query and hash', () => {
    expect(legacyDashboardTarget('/orders')).toBe('/dashboard/orders');
    expect(legacyDashboardTarget('/orders/ab-12', '?x=1', '#files')).toBe('/dashboard/orders/ab-12?x=1#files');
    expect(legacyDashboardTarget('/rfq/5f1c')).toBe('/dashboard/requests/5f1c');
    expect(legacyDashboardTarget('/rfq-details/5f1c')).toBe('/dashboard/requests/5f1c');
    expect(legacyDashboardTarget('/dashboard/rfq/5f1c')).toBe('/dashboard/requests/5f1c');
    expect(legacyDashboardTarget('/rfq')).toBe('/dashboard/requests');
    expect(legacyDashboardTarget('/rfq-management')).toBe('/dashboard/requests');
    expect(legacyDashboardTarget('/rfq-management', '?tab=orders&page=2')).toBe('/dashboard/orders?page=2');
    expect(legacyDashboardTarget('/customers', '?q=acme')).toBe('/dashboard/customers?q=acme');
    expect(legacyDashboardTarget('/partners')).toBe('/dashboard/suppliers');
    expect(legacyDashboardTarget('/calendar')).toBe('/dashboard/orders');
    expect(legacyDashboardTarget('/products')).toBe('/dashboard/materials');
    expect(legacyDashboardTarget('/dashboard/quotes')).toBe('/dashboard/requests');
    expect(legacyDashboardTarget('/dashboard/email-inbox')).toBe('/dashboard/requests');
    expect(legacyDashboardTarget('/dashboard/notifications')).toBe('/dashboard/settings?tab=notifications');
    expect(legacyDashboardTarget('/orders/')).toBe('/dashboard/orders');
    expect(legacyDashboardTarget('/en/about')).toBeNull();
    expect(legacyDashboardTarget('/customer/dashboard')).toBeNull();
  });

  it('re-encodes the id segment once', () => {
    expect(legacyDashboardTarget('/rfq/a%20b')).toBe('/dashboard/requests/a%20b');
    expect(legacyDashboardTarget('/rfq/%E0%A4%A')).toBe('/dashboard/requests/%25E0%25A4%25A');
  });

  it('every redirect route pattern has a target', () => {
    for (const r of LEGACY_DASHBOARD_ROUTES) {
      expect(legacyDashboardTarget(r.replace(':id', 'x1'))).not.toBeNull();
    }
  });
});

describe('palette search', () => {
  it('sanitizeTerm drops filter syntax', () => {
    expect(sanitizeTerm('  RFQ-0912,2026 ')).toBe('RFQ-0912 2026');
    expect(sanitizeTerm('a%b*c(d)"e\'')).toBe('a b c d e');
    expect(sanitizeTerm('Müller GmbH')).toBe('Müller GmbH');
    expect(sanitizeTerm('info@example.eu')).toBe('info@example.eu');
    expect(sanitizeTerm('x'.repeat(100))).toHaveLength(60);
  });

  function fakeClient(tables: Record<string, unknown[] | Error>) {
    const calls: Array<{ table: string; columns: string; or: string; limit: number }> = [];
    const client: PaletteClient = {
      from(table) {
        return {
          select(columns) {
            const call = { table, columns, or: '', limit: 0 };
            calls.push(call);
            const q = {
              or(f: string) {
                call.or = f;
                return q;
              },
              order() {
                return q;
              },
              limit(n: number) {
                call.limit = n;
                return q;
              },
              then(resolve: (v: { data: unknown; error: unknown }) => unknown, reject?: (e: unknown) => unknown) {
                const v = tables[table];
                if (v instanceof Error) return Promise.reject(v).then(resolve, reject);
                return Promise.resolve({ data: v ?? [], error: null }).then(resolve, reject);
              },
            };
            return q;
          },
        };
      },
    };
    return { client, calls };
  }

  it('queries requests, orders and customers with a limit and builds links', async () => {
    const { client, calls } = fakeClient({
      rfqs: [{ id: 'r1', rfq_number: 'RFQ-1', company_name: 'Muster GmbH', status: 'new' }],
      orders: [{ id: 'o1', po_number: 'PO-1', from_rfq_number: 'RFQ-1', title: 'Brackets', status: 'new' }],
      customers: [{ id: 'c1', company_name: 'Muster GmbH', first_name: 'Anna', last_name: 'Berg', email: 'a@muster.de' }],
    });
    const out = await searchDashboard(client, 'Muster', { customers: true });
    expect(calls.map((c) => c.table)).toEqual(['rfqs', 'orders', 'customers']);
    expect(calls.every((c) => c.limit === PALETTE_LIMIT)).toBe(true);
    expect(calls[0].or).toContain('rfq_number.ilike.%Muster%');
    expect(out.map((r) => r.to)).toEqual([
      '/dashboard/requests/r1',
      '/dashboard/orders/o1',
      '/dashboard/customers?q=Muster%20GmbH',
    ]);
    expect(out[0].title).toBe('RFQ-1');
    expect(out[2].subtitle).toBe('Anna Berg, a@muster.de');
  });

  it('skips customers when the role cannot open them, and survives a failing table', async () => {
    const { client, calls } = fakeClient({ rfqs: new Error('boom'), orders: [{ id: 'o1', po_number: 'PO-1' }] });
    const out = await searchDashboard(client, 'PO-1', { customers: false });
    expect(calls.map((c) => c.table)).toEqual(['rfqs', 'orders']);
    expect(out.map((r) => r.id)).toEqual(['o1']);
  });

  it('does not query for a one-character term', async () => {
    const { client, calls } = fakeClient({});
    expect(await searchDashboard(client, ' a ', { customers: true })).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

describe('ordersDueThisWeek', () => {
  const now = new Date(2026, 11, 13, 15, 0); // 13 Dec 2026, local
  it('lists open orders due in the next seven days and overdue ones, soonest first', () => {
    const out = ordersDueThisWeek(
      [
        { id: 'late', delivery_date: '2026-12-10', status: 'in_progress' },
        { id: 'today', delivery_date: '2026-12-13', status: 'new' },
        { id: 'edge', delivery_date: '2026-12-20', status: 'new' },
        { id: 'far', delivery_date: '2026-12-21', status: 'new' },
        { id: 'done', delivery_date: '2026-12-14', status: 'completed' },
        { id: 'shipped', delivery_date: '2026-12-14', status: 'new', production_status: 'completed' },
        { id: 'nodate', delivery_date: null, status: 'new' },
        { id: 'bad', delivery_date: 'not a date', status: 'new' },
        { id: 'iso', delivery_date: '2026-12-15T09:00:00', status: 'pending' },
      ],
      now,
    );
    expect(out.map((d) => d.order.id)).toEqual(['late', 'today', 'iso', 'edge']);
    expect(out.map((d) => d.overdue)).toEqual([true, false, false, false]);
  });
});

describe('isDetailPage', () => {
  it('knows the record pages', async () => {
    const { isDetailPage } = await import('@/components/dashboard/shell/dashboardNav');
    expect(isDetailPage('/dashboard/requests/abc')).toBe(true);
    expect(isDetailPage('/dashboard/orders/abc/')).toBe(true);
    expect(isDetailPage('/dashboard/requests')).toBe(false);
    expect(isDetailPage('/dashboard/inventory/scan')).toBe(false);
  });
});
