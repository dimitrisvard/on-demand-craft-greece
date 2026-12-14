import { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Package, Layers, ScanLine, Settings, AlertTriangle, ClipboardList } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiUnauthorized } from '@/utils/apiAuth';
import { Toaster } from '@/components/ui/toaster';
import { useInDashboardShell } from '@/components/dashboard/shell/DashboardShell';

const navItems = [
  { path: '/dashboard/inventory', label: 'Dashboard', icon: Package },
  { path: '/dashboard/inventory/sessions', label: 'Nesting Sessions', icon: Layers },
  { path: '/dashboard/inventory/receive', label: 'Receive Stock', icon: ClipboardList },
  { path: '/dashboard/inventory/scan', label: 'QR Scanner', icon: ScanLine },
  { path: '/dashboard/inventory/alerts', label: 'Alerts', icon: AlertTriangle },
  { path: '/dashboard/inventory/settings', label: 'Settings', icon: Settings },
];

export default function InventoryLayout({ children }: { children: ReactNode }) {
  const location = useLocation();
  const apiUnauthorized = useApiUnauthorized();
  const inShell = useInDashboardShell();

  return (
    <div className={inShell ? 'space-y-5' : 'min-h-screen bg-mh-paper'}>
      <div className={inShell ? 'rounded-[10px] border border-mh-rule bg-white p-1.5' : 'border-b border-mh-rule bg-white px-6 py-3'}>
        <div className="flex items-center gap-1 overflow-x-auto">
          {/* Inside the dashboard shell the sidebar and breadcrumb lead back; the old back link is not drawn. */}
          {!inShell && (
            <>
              <Link to="/dashboard" className="text-sm text-slate-500 hover:text-mh-slate whitespace-nowrap">
                Dashboard
              </Link>
              <div className="mx-3 h-4 w-px bg-mh-rule-strong" />
            </>
          )}
          {navItems.map(item => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path ||
              (item.path !== '/dashboard/inventory' && location.pathname.startsWith(item.path));
            return (
              <Link
                key={item.path}
                to={item.path}
                className={cn(
                  'flex min-h-[40px] items-center gap-2 rounded-lg px-3 text-[13.5px] font-semibold whitespace-nowrap transition-colors duration-150',
                  isActive
                    ? 'bg-mh-tint text-mh-teal'
                    : 'text-mh-muted hover:text-mh-graphite hover:bg-mh-desk'
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>
      <div className={inShell ? undefined : 'p-6'}>
        {apiUnauthorized && (
          <div role="alert" className="mb-4 flex items-center justify-between gap-4 rounded-[10px] border border-amber-200 bg-[#FFFBEB] px-4 py-3 text-sm text-[#92400E]">
            <span>Your session has expired, so the last request was refused.</span>
            <Link
              to={`/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`}
              className="font-medium underline whitespace-nowrap"
            >
              Sign in again
            </Link>
          </div>
        )}
        {children}
      </div>
      {/* Renders the toasts of every inventory page, including the label-opening errors. */}
      <Toaster />
    </div>
  );
}
