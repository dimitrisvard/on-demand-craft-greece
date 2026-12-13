// Kept for the pages that still wrap themselves in it. The dashboard has one shell now
// (shell/DashboardShell.tsx, mounted once by App.tsx for every /dashboard/* route): inside it this component
// renders its children only; outside it (a page mounted elsewhere) it draws the same shell around them.
import type { ReactNode } from 'react';
import { DashboardShellFrame, useInDashboardShell } from './shell/DashboardShell';

interface PersistentDashboardLayoutProps {
  children: ReactNode;
}

const PersistentDashboardLayout = ({ children }: PersistentDashboardLayoutProps) => {
  const inShell = useInDashboardShell();
  if (inShell) return <>{children}</>;
  return <DashboardShellFrame>{children}</DashboardShellFrame>;
};

export default PersistentDashboardLayout;
