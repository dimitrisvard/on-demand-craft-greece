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
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-brand-primary"></div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Secondary navigation bar - sticky below the site header (78px) */}
      <nav aria-label={t('mh_pp_nav_label', 'Partner portal')} className="sticky top-[78px] z-40 bg-white border-b border-gray-200">
        <div className="container-custom">
          <div className="flex items-center justify-between h-14">
            {/* Navigation links */}
            <div className="flex items-center space-x-1">
              {portalNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = location.pathname === item.to || location.pathname.startsWith(item.to + '/');

                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={`flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md transition-colors duration-150 ${
                      isActive
                        ? 'text-brand-primary bg-brand-primary/5'
                        : 'text-gray-600 hover:text-brand-dark hover:bg-gray-100'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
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
            <ol className="flex items-center text-sm text-gray-500 space-x-1">
              {breadcrumbs.map((crumb, index) => {
                const isLast = index === breadcrumbs.length - 1;

                return (
                  <li key={index} className="flex items-center">
                    {index > 0 && <ChevronRight className="h-3.5 w-3.5 mx-1 text-gray-400 flex-shrink-0" />}
                    {crumb.href && !isLast ? (
                      <Link
                        to={crumb.href}
                        className="hover:text-brand-primary transition-colors"
                      >
                        {crumb.label}
                      </Link>
                    ) : (
                      <span className={isLast ? 'text-brand-dark font-medium' : ''}>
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
          <h1 className="text-2xl font-bold text-brand-dark mb-6">{title}</h1>
        )}

        {/* Page content */}
        {children}
      </main>
    </div>
  );
};

export default PartnerPortalLayout;
