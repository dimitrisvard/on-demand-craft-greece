// Dashboard navigation model (rebuild Phase 6, items 1 and 2): one menu for every /dashboard/* route, the
// active-entry rule, the breadcrumb trail and the redirects of the old admin URLs. Pure data and functions (no
// React, no aliases) so the rules can be unit tested.
//
// Visibility keeps the role rules of the old sidebar exactly (nothing is shown to a role that could not see it
// before): production partners see Home, Requests, Orders and Analytics; tenant admins do not see Content
// (articles), the growth tools or the agent pages; the agent pages need a staff role (isAdmin()).

export interface NavAccess {
  /** user_roles.role === 'partner_seller' */
  isPartner: boolean;
  /** user_tenant_roles.role === 'tenant_admin' */
  isTenantAdmin: boolean;
  /** AuthContext.isAdmin(): admin, sales_rep, production_manager or accountant */
  isStaff: boolean;
  /** feature flag dashboard.growth_tools (feature_flags row, staff read) */
  growthTools: boolean;
}

export type NavIcon =
  | 'home'
  | 'requests'
  | 'orders'
  | 'customers'
  | 'suppliers'
  | 'materials'
  | 'content'
  | 'analytics'
  | 'settings'
  | 'growth';

export interface NavLink {
  id: string;
  /** i18n key and English default */
  labelKey: string;
  label: string;
  /** Target path, may carry a query (?tab=...). */
  to: string;
  /** Path prefixes this entry owns. A prefix matches the path itself or the path followed by '/'. */
  match: string[];
  /** When set, the entry only matches if every listed query parameter has this value. */
  query?: Record<string, string>;
  /** Exact match only (no sub-paths). */
  exact?: boolean;
  visible?: (a: NavAccess) => boolean;
}

export interface NavEntry extends NavLink {
  icon: NavIcon;
  /** Sub-pages: shown under the entry in the sidebar when it is active, and as tabs above the page. */
  children?: NavLink[];
}

export interface NavGroup {
  id: string;
  labelKey: string;
  label: string;
  entries: NavEntry[];
  visible?: (a: NavAccess) => boolean;
}

const notPartner = (a: NavAccess) => !a.isPartner;
const internalOnly = (a: NavAccess) => !a.isPartner && !a.isTenantAdmin;
const agentPages = (a: NavAccess) => !a.isPartner && !a.isTenantAdmin && a.isStaff;
/** Growth tools (Lead Feed ... Xometry Queue): only with the feature flag dashboard.growth_tools on. */
const growthTool = (rule: (a: NavAccess) => boolean) => (a: NavAccess) => a.growthTools && rule(a);

export const DASHBOARD_NAV: NavGroup[] = [
  {
    id: 'work',
    labelKey: 'dash_group_work',
    label: 'Work',
    entries: [
      { id: 'home', icon: 'home', labelKey: 'dash_nav_home', label: 'Home', to: '/dashboard', match: ['/dashboard'], exact: true },
      {
        id: 'requests',
        icon: 'requests',
        labelKey: 'dash_nav_requests',
        label: 'Requests and quotes',
        to: '/dashboard/requests',
        match: ['/dashboard/requests', '/dashboard/rfq-inbox', '/dashboard/approvals'],
        children: [
          { id: 'requests-all', labelKey: 'dash_nav_requests_all', label: 'All requests', to: '/dashboard/requests', match: ['/dashboard/requests'] },
          { id: 'rfq-inbox', labelKey: 'dash_nav_rfq_inbox', label: 'RFQ inbox', to: '/dashboard/rfq-inbox', match: ['/dashboard/rfq-inbox'], visible: agentPages },
          { id: 'approvals', labelKey: 'dash_nav_approvals', label: 'Approvals', to: '/dashboard/approvals', match: ['/dashboard/approvals'], visible: agentPages },
        ],
      },
      { id: 'orders', icon: 'orders', labelKey: 'dash_nav_orders', label: 'Orders', to: '/dashboard/orders', match: ['/dashboard/orders'] },
      { id: 'customers', icon: 'customers', labelKey: 'dash_nav_customers', label: 'Customers', to: '/dashboard/customers', match: ['/dashboard/customers'], visible: notPartner },
    ],
  },
  {
    id: 'supply',
    labelKey: 'dash_group_supply',
    label: 'Supply',
    visible: notPartner,
    entries: [
      { id: 'suppliers', icon: 'suppliers', labelKey: 'dash_nav_suppliers', label: 'Suppliers', to: '/dashboard/suppliers', match: ['/dashboard/suppliers'] },
      {
        id: 'materials',
        icon: 'materials',
        labelKey: 'dash_nav_materials',
        label: 'Materials and pricing',
        to: '/dashboard/materials',
        match: ['/dashboard/materials', '/dashboard/inventory'],
        children: [
          { id: 'materials-catalog', labelKey: 'dash_nav_materials_catalog', label: 'Material catalog', to: '/dashboard/materials', match: ['/dashboard/materials'] },
          { id: 'materials-admin', labelKey: 'dash_nav_materials_admin', label: 'Manage materials', to: '/dashboard/materials/admin', match: ['/dashboard/materials/admin'] },
          { id: 'inventory', labelKey: 'dash_nav_inventory', label: 'Inventory', to: '/dashboard/inventory', match: ['/dashboard/inventory'] },
        ],
      },
    ],
  },
  {
    id: 'growth',
    labelKey: 'dash_group_growth',
    label: 'Growth',
    visible: notPartner,
    entries: [
      {
        id: 'content',
        icon: 'content',
        labelKey: 'dash_nav_content',
        label: 'Content and SEO',
        to: '/dashboard/blog',
        match: ['/dashboard/blog', '/dashboard/auto-blog', '/dashboard/seo'],
        children: [
          { id: 'articles', labelKey: 'dash_nav_articles', label: 'Articles', to: '/dashboard/blog', match: ['/dashboard/blog'], visible: internalOnly },
          { id: 'article-queue', labelKey: 'dash_nav_article_queue', label: 'Article queue and review', to: '/dashboard/auto-blog', match: ['/dashboard/auto-blog'], visible: internalOnly },
          { id: 'seo', labelKey: 'dash_nav_seo', label: 'SEO', to: '/dashboard/seo', match: ['/dashboard/seo'], visible: notPartner },
        ],
      },
      { id: 'leads', icon: 'growth', labelKey: 'dash_nav_leads', label: 'Lead Feed', to: '/dashboard/leads', match: ['/dashboard/leads'], visible: growthTool(internalOnly) },
      { id: 'company-scanner', icon: 'growth', labelKey: 'dash_nav_company_scanner', label: 'Company Scanner', to: '/dashboard/company-scanner', match: ['/dashboard/company-scanner'], visible: growthTool(internalOnly) },
      { id: 'tenders', icon: 'growth', labelKey: 'dash_nav_tenders', label: 'Tender Monitor', to: '/dashboard/tenders', match: ['/dashboard/tenders'], visible: growthTool(internalOnly) },
      { id: 'radar', icon: 'growth', labelKey: 'dash_nav_radar', label: 'Radar', to: '/dashboard/radar', match: ['/dashboard/radar'], visible: growthTool(agentPages) },
      { id: 'funded-startups', icon: 'growth', labelKey: 'dash_nav_funded_startups', label: 'Funded Startups', to: '/dashboard/funded-startups', match: ['/dashboard/funded-startups'], visible: growthTool(internalOnly) },
      { id: 'email-marketing', icon: 'growth', labelKey: 'dash_nav_email_marketing', label: 'Email Marketing', to: '/dashboard/email-marketing', match: ['/dashboard/email-marketing'], visible: growthTool(notPartner) },
      { id: 'xometry', icon: 'growth', labelKey: 'dash_nav_xometry', label: 'Xometry Queue', to: '/dashboard/xometry', match: ['/dashboard/xometry'], visible: growthTool(internalOnly) },
    ],
  },
  {
    id: 'insight',
    labelKey: 'dash_group_insight',
    label: 'Insight',
    entries: [
      { id: 'analytics', icon: 'analytics', labelKey: 'dash_nav_analytics', label: 'Analytics', to: '/dashboard/analytics', match: ['/dashboard/analytics'] },
      {
        id: 'settings',
        icon: 'settings',
        labelKey: 'dash_nav_settings',
        label: 'Settings',
        to: '/dashboard/settings',
        match: ['/dashboard/settings', '/dashboard/tenants'],
        visible: notPartner,
        children: [
          { id: 'settings-account', labelKey: 'dash_nav_settings_account', label: 'Account', to: '/dashboard/settings?tab=account', match: ['/dashboard/settings'], query: { tab: 'account' } },
          { id: 'settings-legal', labelKey: 'dash_nav_settings_legal', label: 'Company and legal', to: '/dashboard/settings?tab=legal', match: ['/dashboard/settings'], query: { tab: 'legal' } },
          { id: 'settings-notifications', labelKey: 'dash_nav_settings_notifications', label: 'Notifications', to: '/dashboard/settings?tab=notifications', match: ['/dashboard/settings'], query: { tab: 'notifications' } },
          { id: 'settings-integrations', labelKey: 'dash_nav_settings_integrations', label: 'Integrations', to: '/dashboard/settings?tab=integrations', match: ['/dashboard/settings'], query: { tab: 'integrations' } },
          { id: 'tenants', labelKey: 'dash_nav_tenants', label: 'Tenants', to: '/dashboard/tenants', match: ['/dashboard/tenants'] },
          { id: 'automation-flags', labelKey: 'dash_nav_automation_flags', label: 'Automation flags', to: '/dashboard/approvals?tab=switches', match: ['/dashboard/approvals'], query: { tab: 'switches' }, visible: agentPages },
        ],
      },
    ],
  },
];

/** The menu as one role sees it: hidden entries, children and empty groups removed. */
export function visibleNav(access: NavAccess, nav: NavGroup[] = DASHBOARD_NAV): NavGroup[] {
  const ok = (v?: (a: NavAccess) => boolean) => (v ? v(access) : true);
  const out: NavGroup[] = [];
  for (const g of nav) {
    if (!ok(g.visible)) continue;
    const entries: NavEntry[] = [];
    for (const e of g.entries) {
      if (!ok(e.visible)) continue;
      if (e.children) {
        const children = e.children.filter((c) => ok(c.visible));
        if (children.length === 0) continue;
        // The entry opens its first visible sub-page.
        entries.push({ ...e, to: children[0].to, children });
      } else {
        entries.push(e);
      }
    }
    if (entries.length > 0) out.push({ ...g, entries });
  }
  return out;
}

function prefixScore(link: NavLink, pathname: string, params: URLSearchParams): number {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (link.query) {
    for (const [k, v] of Object.entries(link.query)) if (params.get(k) !== v) return -1;
  }
  let best = -1;
  for (const m of link.match) {
    const hit = link.exact ? path === m : path === m || path.startsWith(`${m}/`);
    if (hit) best = Math.max(best, m.length);
  }
  // A query match is more specific than the same prefix without one.
  return best < 0 ? -1 : best * 10 + (link.query ? Object.keys(link.query).length : 0);
}

export interface ActiveNav {
  group: NavGroup;
  entry: NavEntry;
  child: NavLink | null;
}

/** The menu entry (and sub-page) a location belongs to: the most specific match wins. */
export function findActive(groups: NavGroup[], pathname: string, search = ''): ActiveNav | null {
  const params = new URLSearchParams(search);
  let best: { score: number; hit: ActiveNav } | null = null;
  for (const group of groups) {
    for (const entry of group.entries) {
      if (entry.children) {
        for (const child of entry.children) {
          const s = prefixScore(child, pathname, params);
          if (s >= 0 && (!best || s > best.score)) best = { score: s, hit: { group, entry, child } };
        }
      }
      const s = prefixScore(entry, pathname, params);
      if (s >= 0 && (!best || s > best.score)) best = { score: s, hit: { group, entry, child: null } };
    }
  }
  if (!best) return null;
  // No sub-page matched exactly: a tab child whose query parameter is absent is the page's default tab
  // (/dashboard/settings without ?tab= shows the Account tab).
  const hit = best.hit;
  if (!hit.child && hit.entry.children) {
    const loose = hit.entry.children.find(
      (c) => c.query && Object.keys(c.query).every((k) => !params.has(k)) && prefixScore({ ...c, query: undefined }, pathname, params) >= 0,
    );
    return { ...hit, child: loose ?? null };
  }
  return hit;
}

export interface Trail {
  labelKey: string;
  label: string;
  to?: string;
}

/** Detail pages under a section: the breadcrumb's last item. */
const DETAIL_PAGES: Array<{ re: RegExp; labelKey: string; label: string }> = [
  { re: /^\/dashboard\/requests\/[^/]+$/, labelKey: 'dash_crumb_request', label: 'Request' },
  { re: /^\/dashboard\/orders\/[^/]+$/, labelKey: 'dash_crumb_order', label: 'Order' },
  { re: /^\/dashboard\/blog\/new$/, labelKey: 'dash_crumb_new_article', label: 'New article' },
  { re: /^\/dashboard\/blog\/edit\/[^/]+$/, labelKey: 'dash_crumb_edit_article', label: 'Edit article' },
  { re: /^\/dashboard\/tenants\/[^/]+$/, labelKey: 'dash_crumb_tenant', label: 'Tenant' },
  { re: /^\/dashboard\/design$/, labelKey: 'dash_crumb_design', label: 'Design system' },
];

/** A record's own page (a request, an order, an article): no section tabs above it. */
export function isDetailPage(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return DETAIL_PAGES.some((d) => d.re.test(path));
}

/**
 * Breadcrumb trail: section, sub-page (when it is not the section's first page) and detail page. The caller
 * shows it only when it has two or more items (a section's own page needs no trail).
 */
export function breadcrumbTrail(groups: NavGroup[], pathname: string, search = ''): Trail[] {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const active = findActive(groups, path, search);
  const trail: Trail[] = [];
  const detail = DETAIL_PAGES.find((d) => d.re.test(path));
  if (active && active.entry.id !== 'home') {
    trail.push({ labelKey: active.entry.labelKey, label: active.entry.label, to: active.entry.to });
    if (active.child && active.entry.children && active.child !== active.entry.children[0]) {
      trail.push({ labelKey: active.child.labelKey, label: active.child.label, to: active.child.to });
    }
  } else if (detail) {
    trail.push({ labelKey: 'dash_nav_home', label: 'Home', to: '/dashboard' });
  }
  if (detail) trail.push({ labelKey: detail.labelKey, label: detail.label });
  return trail;
}

// ----- Old admin URLs -----

/**
 * Where an old admin URL lives now. Path parameters, the query string and the hash are kept, so deep links in
 * e-mails, Telegram cards and bookmarks keep working. Returns null for a path that is not an old admin URL.
 */
export function legacyDashboardTarget(pathname: string, search = '', hash = ''): string | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const params = new URLSearchParams(search);
  const withQuery = (to: string, p: URLSearchParams = params) => {
    const q = p.toString();
    return `${to}${q ? `?${q}` : ''}${hash}`;
  };
  const enc = (s: string) => encodeURIComponent(decodeURIComponentSafe(s));
  let m: RegExpMatchArray | null;

  if (path === '/orders' || path === '/calendar') return withQuery('/dashboard/orders');
  if ((m = path.match(/^\/orders\/([^/]+)$/))) return withQuery(`/dashboard/orders/${enc(m[1])}`);
  if (path === '/rfq' || path === '/dashboard/quotes' || path === '/dashboard/email-inbox') return withQuery('/dashboard/requests');
  if ((m = path.match(/^\/(?:rfq|rfq-details|dashboard\/rfq)\/([^/]+)$/))) return withQuery(`/dashboard/requests/${enc(m[1])}`);
  if (path === '/rfq-management') {
    const tab = params.get('tab');
    const rest = new URLSearchParams(params);
    rest.delete('tab');
    return withQuery(tab === 'orders' ? '/dashboard/orders' : '/dashboard/requests', rest);
  }
  if (path === '/customers') return withQuery('/dashboard/customers');
  if (path === '/partners') return withQuery('/dashboard/suppliers');
  if (path === '/products') return withQuery('/dashboard/materials');
  if (path === '/dashboard/notifications') {
    const p = new URLSearchParams(params);
    p.set('tab', 'notifications');
    return withQuery('/dashboard/settings', p);
  }
  return null;
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Old admin paths that App.tsx answers with a redirect (router patterns). */
export const LEGACY_DASHBOARD_ROUTES = [
  '/orders',
  '/orders/:id',
  '/calendar',
  '/rfq',
  '/rfq/:id',
  '/rfq-details/:id',
  '/rfq-management',
  '/customers',
  '/partners',
  '/products',
  '/dashboard/quotes',
  '/dashboard/email-inbox',
  '/dashboard/notifications',
  '/dashboard/rfq/:id',
] as const;
