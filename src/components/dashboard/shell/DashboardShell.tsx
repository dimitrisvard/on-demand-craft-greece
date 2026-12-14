// One shell for every /dashboard/* route (rebuild Phase 6 items 1 and 2): sidebar, top bar with the command
// palette, breadcrumbs and section tabs. App.tsx mounts it once as a layout route, so it stays in place while the
// pages change; PersistentDashboardLayout inside a page then renders its children only (see ShellContext).
import { Suspense, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { I18nextProvider, useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import {
  BarChart3,
  Factory,
  FileText,
  Home,
  Inbox,
  Layers,
  LogOut,
  Menu,
  Package,
  Search,
  Settings,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Breadcrumbs } from '@/design/components/Breadcrumbs';
import '@/design/dashboard.css';
import { breadcrumbTrail, findActive, isDetailPage, visibleNav, type NavAccess, type NavGroup, type NavIcon } from './dashboardNav';
import { DashboardCommandPalette } from './DashboardCommandPalette';
import { useGrowthToolsFlag } from './useGrowthToolsFlag';

const LOGO = '/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e.png';

const ICONS: Record<NavIcon, LucideIcon> = {
  home: Home,
  requests: Inbox,
  orders: Package,
  customers: Users,
  suppliers: Factory,
  materials: Layers,
  content: FileText,
  analytics: BarChart3,
  settings: Settings,
  growth: Zap,
};

/** Entries whose sub-pages also show as tabs above the page (Settings has its own tabs inside the page). */
const PAGE_TABS = new Set(['requests', 'materials', 'content']);

interface ShellApi {
  /** A detail page names itself in the breadcrumb (for example the RFQ number). */
  setDetailLabel: (label: string | null) => void;
}
const ShellContext = createContext<ShellApi | null>(null);

/** True inside the dashboard shell: PersistentDashboardLayout then adds nothing. */
export function useInDashboardShell(): boolean {
  return useContext(ShellContext) !== null;
}

/** Sets the breadcrumb's last item for the current detail page; cleared when the page unmounts. */
export function useDashboardCrumb(label: string | null | undefined): void {
  const api = useContext(ShellContext);
  useEffect(() => {
    if (!api) return;
    api.setDetailLabel(label || null);
    return () => api.setDetailLabel(null);
  }, [api, label]);
}

function useNavAccess(): NavAccess {
  const { user, isAdmin } = useAuth();
  const isPartner = user?.role === 'partner_seller';
  const isTenantAdmin = user?.tenantRole === 'tenant_admin';
  const isStaff = isAdmin();
  const growthTools = useGrowthToolsFlag(!!user && isStaff && !isPartner);
  return { isPartner, isTenantAdmin, isStaff, growthTools };
}

function SidebarNav({ nav, onNavigate }: { nav: NavGroup[]; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const location = useLocation();
  const active = findActive(nav, location.pathname, location.search);
  return (
    <nav aria-label={t('dash_nav_label', 'Dashboard')} className="flex flex-col">
      {nav.map((group) => (
        <div key={group.id}>
          <p className="mh-dash-group">{t(group.labelKey, group.label)}</p>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {group.entries.map((entry) => {
              const Icon = ICONS[entry.icon];
              const isActive = active?.entry.id === entry.id;
              const exact = isActive && !active?.child;
              const showChildren = isActive && entry.children && entry.children.length > 1;
              return (
                <li key={entry.id}>
                  <Link
                    to={entry.to}
                    onClick={onNavigate}
                    className="mh-dash-link"
                    data-active={isActive ? 'true' : undefined}
                    aria-current={exact ? 'page' : isActive ? 'true' : undefined}
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{t(entry.labelKey, entry.label)}</span>
                  </Link>
                  {showChildren && (
                    <ul className="mh-dash-sub">
                      {entry.children!.map((child) => (
                        <li key={child.id}>
                          <Link
                            to={child.to}
                            onClick={onNavigate}
                            className="mh-dash-sublink"
                            aria-current={active?.child?.id === child.id ? 'page' : undefined}
                          >
                            {t(child.labelKey, child.label)}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function UserBlock() {
  const { t } = useTranslation();
  const { user, signOut } = useAuth();
  if (!user) return null;
  const initial = (user.email ?? '?').charAt(0).toUpperCase();
  return (
    <div className="mh-dash-me">
      <span className="mh-dash-avatar" aria-hidden="true">{initial}</span>
      <div className="min-w-0 flex-1">
        <p className="mh-dash-me-name m-0 truncate text-[13px] font-bold">{user.email}</p>
        {user.role && <p className="mh-dash-me-role m-0 text-[12.5px]">{t(`dash_role_${user.role}`, user.role.replace(/_/g, ' '))}</p>}
      </div>
      <button type="button" onClick={() => void signOut()} className="mh-dash-iconbtn inline-flex" aria-label={t('dash_sign_out', 'Sign out')} title={t('dash_sign_out', 'Sign out')}>
        <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
    </div>
  );
}

function SectionTabs({ nav }: { nav: NavGroup[] }) {
  const { t } = useTranslation();
  const location = useLocation();
  const active = findActive(nav, location.pathname, location.search);
  if (isDetailPage(location.pathname)) return null;
  if (!active || !PAGE_TABS.has(active.entry.id) || !active.entry.children || active.entry.children.length < 2) return null;
  return (
    <nav aria-label={t(active.entry.labelKey, active.entry.label)}>
      <ul className="mh-dash-tabs">
        {active.entry.children.map((child) => (
          <li key={child.id}>
            <Link to={child.to} className="mh-dash-tab" aria-current={active.child?.id === child.id ? 'page' : undefined}>
              {t(child.labelKey, child.label)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function ShellLoading() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[40vh] items-center justify-center" role="status">
      <span className="text-mh-muted">{t('dash_loading', 'Loading')}</span>
    </div>
  );
}

/** The shell around any children. */
/**
 * The admin dashboard is English only (owner, 14 Dec 2026), whatever language the public site or the portal
 * last used. Everything under the shell reads its texts from an i18next clone fixed to English; it shares the
 * loaded catalogues with the site, and changing language on the public site does not change it.
 */
let englishI18n: typeof i18n | null = null;
function dashboardI18n(): typeof i18n {
  if (!englishI18n) englishI18n = i18n.cloneInstance({ lng: 'en', fallbackLng: 'en' });
  return englishI18n;
}

export function DashboardShellFrame({ children }: { children: ReactNode }) {
  return (
    <I18nextProvider i18n={dashboardI18n()}>
      <DashboardShellFrameInner>{children}</DashboardShellFrameInner>
    </I18nextProvider>
  );
}

function DashboardShellFrameInner({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading } = useAuth();
  const access = useNavAccess();
  const nav = useMemo(() => visibleNav(access), [access.isPartner, access.isTenantAdmin, access.isStaff, access.growthTools]); // eslint-disable-line react-hooks/exhaustive-deps
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpenState] = useState(false);
  // Focus goes back to the control that opened the drawer or the palette when they close (WCAG 2.4.3).
  const returnFocus = useRef<HTMLElement | null>(null);
  const rememberFocus = () => {
    const el = document.activeElement;
    returnFocus.current = el instanceof HTMLElement && el !== document.body ? el : null;
  };
  const restoreFocus = (e: Event) => {
    const el = returnFocus.current;
    returnFocus.current = null;
    if (el && el.isConnected && el.offsetParent !== null) {
      e.preventDefault();
      el.focus();
    }
  };
  const setPaletteOpen = useCallback((next: boolean | ((open: boolean) => boolean)) => {
    setPaletteOpenState((open) => {
      const value = typeof next === 'function' ? next(open) : next;
      if (value && !open) rememberFocus();
      return value;
    });
  }, []);
  const openDrawer = () => {
    rememberFocus();
    setDrawerOpen(true);
  };
  const [detailLabel, setDetailLabel] = useState<string | null>(null);
  const api = useMemo<ShellApi>(() => ({ setDetailLabel }), []);

  useEffect(() => {
    if (!loading && !user) navigate('/login');
  }, [user, loading, navigate]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  const onKey = useCallback((e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      setPaletteOpen((o) => !o);
    }
  }, [setPaletteOpen]);
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onKey]);

  const trail = breadcrumbTrail(nav, location.pathname, location.search).map((c, i, all) => ({
    label: i === all.length - 1 && detailLabel ? detailLabel : t(c.labelKey, c.label),
    to: c.to,
  }));

  if (loading) {
    return (
      <div className="mh-dash flex min-h-screen items-center justify-center" role="status">
        <span className="text-mh-muted">{t('dash_loading', 'Loading')}</span>
      </div>
    );
  }

  const searchButton = (
    <button type="button" className="mh-dash-search" onClick={() => setPaletteOpen(true)} aria-haspopup="dialog">
      <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="truncate">{t('dash_search_placeholder', 'Search requests, orders, customers')}</span>
      <kbd className="mh-dash-kbd hidden sm:inline">Ctrl K</kbd>
    </button>
  );

  return (
    <ShellContext.Provider value={api}>
      <div className="mh-dash mh-dash-frame flex min-h-screen">
        <a href="#dash-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:bg-white focus:px-4 focus:py-2">
          {t('dash_skip', 'Skip to content')}
        </a>

        {/* Sidebar, 1024 px and wider */}
        <aside className="mh-dash-aside sticky top-0 hidden h-screen w-[240px] shrink-0 flex-col lg:flex">
          <div className="mh-dash-brand">
            <Link to="/dashboard" aria-label={t('dash_home_link', 'Dashboard home')}>
              <img src={LOGO} alt="Microns Hub" width={146} height={34} className="mh-dash-logo h-[40px] w-auto" />
            </Link>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4 pt-1">
            <SidebarNav nav={nav} />
          </div>
          <div className="px-3 pb-3">
            <UserBlock />
          </div>
        </aside>

        {/* Drawer below 1024 px */}
        <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
          <SheetContent
            side="left"
            className="mh-dash mh-dash-aside flex w-[280px] max-w-[85vw] flex-col gap-0 border-r-0 p-0 shadow-xl"
            onOpenAutoFocus={(e) => {
              // Start on the current menu entry (or the first one), never on the sign-out button.
              const root = e.currentTarget as HTMLElement | null;
              const target =
                root?.querySelector<HTMLElement>('nav a[aria-current="page"]') ??
                root?.querySelector<HTMLElement>('nav a[data-active="true"]') ??
                root?.querySelector<HTMLElement>('nav a');
              if (target) {
                e.preventDefault();
                target.focus();
              }
            }}
            onCloseAutoFocus={restoreFocus}
          >
            <SheetTitle className="sr-only">{t('dash_menu', 'Menu')}</SheetTitle>
            <SheetDescription className="sr-only">{t('dash_nav_label', 'Dashboard')}</SheetDescription>
            <div className="mh-dash-brand pr-14">
              <Link to="/dashboard" aria-label={t('dash_home_link', 'Dashboard home')}>
                <img src={LOGO} alt="Microns Hub" width={146} height={34} className="mh-dash-logo h-[40px] w-auto" />
              </Link>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4 pt-1">
              <SidebarNav nav={nav} onNavigate={() => setDrawerOpen(false)} />
            </div>
            <div className="px-3 pb-3">
              <UserBlock />
            </div>
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="mh-dash-top sticky top-0 z-30 flex min-h-[56px] items-center gap-3 px-4 lg:px-6">
            <button
              type="button"
              className="mh-dash-iconbtn inline-flex lg:hidden"
              onClick={openDrawer}
              aria-label={t('dash_menu_open', 'Open menu')}
              aria-expanded={drawerOpen}
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <Link to="/dashboard" className="inline-flex items-center sm:hidden" aria-label={t('dash_home_link', 'Dashboard home')}>
              <img src={LOGO} alt="Microns Hub" width={120} height={28} className="h-[36px] w-auto" />
            </Link>
            <div className="hidden min-w-0 flex-1 sm:block">{searchButton}</div>
            <button
              type="button"
              className="mh-dash-iconbtn ml-auto inline-flex sm:hidden"
              onClick={() => setPaletteOpen(true)}
              aria-label={t('dash_search_open', 'Search')}
              aria-haspopup="dialog"
            >
              <Search className="h-5 w-5" aria-hidden="true" />
            </button>
          </header>

          <main id="dash-main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
            <div className="mx-auto w-full max-w-7xl p-4 md:p-6">
              {trail.length >= 2 && (
                <Breadcrumbs items={trail} label={t('dash_breadcrumb', 'Breadcrumb')} className="mb-3 text-[13.5px]" />
              )}
              <SectionTabs nav={nav} />
              {children}
            </div>
          </main>
        </div>

        <DashboardCommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} onCloseAutoFocus={restoreFocus} nav={nav} searchCustomers={!access.isPartner} />
      </div>
    </ShellContext.Provider>
  );
}

/** Layout route for App.tsx: the shell stays mounted, only the page below it changes. */
export default function DashboardShell() {
  return (
    <DashboardShellFrame>
      <Suspense fallback={<ShellLoading />}>
        <Outlet />
      </Suspense>
    </DashboardShellFrame>
  );
}
