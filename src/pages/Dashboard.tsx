// Dashboard home. The shell (sidebar, top bar, palette) comes from the /dashboard layout route in App.tsx.
// The old placeholder modules of this file (products, orders, calendar, notifications and settings cards with
// invented "Acme Corp" rows) are removed (rebuild Phase 6 item 4); their pages live in the menu.
import DashboardOverview from "@/components/dashboard/DashboardOverview";

const Dashboard = () => <DashboardOverview />;

export default Dashboard;
