import { Link, NavLink, useLocation, Navigate } from 'react-router-dom';
import { Briefcase, Package, Wallet, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';

interface PartnerPortalLayoutProps {
  children: React.ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
  title?: string;
}

// The Calendar entry is gone with the admin calendar page (rebuild Phase 6); partners see due dates in My Orders.
const portalNavItems = [
  { to: '/partner/jobs', key: 'mh_pp_nav_jobs', label: 'Job board', icon: Briefcase },
  { to: '/partner/orders', key: 'mh_pp_nav_orders', label: 'My orders', icon: Package },
  { to: '/partner/finance', key: 'mh_pp_nav_finance', label: 'Finance', icon: Wallet },
];

const PartnerPortalLayout = ({ children, breadcrumbs, title }: PartnerPortalLayoutProps) => {
  const location = useLocation();
  const { user, loading } = useAuth();
  const { t } = useTranslation();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin motion-reduce:animate-none rounded-full h-12 w-12 border-2 border-mh-rule border-t-mh-teal"></div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="min-h-screen bg-mh-desk font-sans text-mh-graphite">
      {/* Secondary navigation bar - sticky below the site header (78px) */}
      <nav aria-label={t('mh_pp_nav_label', 'Partner portal')} className="mh-dark sticky top-[78px] z-40 bg-mh-graphite border-b border-white/10">
        <div className="mh-wrap">
          <div className="flex items-center justify-between h-14">
            {/* Navigation links */}
            <div className="flex items-center gap-1 overflow-x-auto">
              {portalNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = location.pathname === item.to || location.pathname.startsWith(item.to + '/');

                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={`flex items-center gap-2 min-h-[40px] px-3.5 text-[14px] font-semibold rounded-[7px] whitespace-nowrap no-underline transition-colors duration-150 ${
                      isActive
                        ? 'text-white bg-[rgba(56,189,248,0.14)] shadow-[inset_0_-3px_0_#38BDF8]'
                        : 'text-[#CBD5E1] hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    <Icon className={`h-[18px] w-[18px] ${isActive ? 'text-[#38BDF8]' : ''}`} aria-hidden="true" />
                    <span className="sr-only sm:hidden">{t(item.key, item.label)}</span>
                    <span className="hidden sm:inline">{t(item.key, item.label)}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        </div>
      </nav>

      {/* Content area */}
      <main className="container-custom py-6">
        {/* Breadcrumbs */}
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav aria-label={t('mh_breadcrumb', 'Breadcrumb')} className="mb-4">
            <ol className="flex flex-wrap items-center text-[13.5px] text-mh-muted space-x-1">
              {breadcrumbs.map((crumb, index) => {
                const isLast = index === breadcrumbs.length - 1;

                return (
                  <li key={index} className="flex items-center">
                    {index > 0 && <ChevronRight className="h-3.5 w-3.5 mx-1 text-mh-control flex-shrink-0" aria-hidden="true" />}
                    {crumb.href && !isLast ? (
                      <Link
                        to={crumb.href}
                        className="text-mh-teal font-semibold hover:underline underline-offset-4 transition-colors"
                      >
                        {crumb.label}
                      </Link>
                    ) : (
                      <span className={isLast ? 'text-mh-graphite font-semibold' : ''}>
                        {crumb.label}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
        )}

        {/* Page title */}
        {title && (
          <h1 className="text-[24px] font-extrabold tracking-[-0.02em] text-mh-graphite mb-6">{title}</h1>
        )}

        {/* Page content */}
        {children}
      </main>
    </div>
  );
};

export default PartnerPortalLayout;
