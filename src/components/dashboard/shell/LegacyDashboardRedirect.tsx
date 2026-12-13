// Old admin URLs (/orders, /rfq/:id, /customers, /partners, /calendar, /products, /rfq-management, ...) answer
// with a client-side redirect to their /dashboard/* path; parameters, query and hash are kept (dashboardNav.ts).
import { Navigate, useLocation } from 'react-router-dom';
import { legacyDashboardTarget } from './dashboardNav';

export default function LegacyDashboardRedirect() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={legacyDashboardTarget(pathname, search, hash) ?? '/dashboard'} replace />;
}
