import { useState, useEffect } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Users,
  FileText,
  Package,
  Factory,
  TrendingUp,
  DollarSign,
  Plus,
  Clock,
  UserPlus,
  FileCheck,
  ShoppingCart,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Area,
  AreaChart,
  Legend,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  LabelList,
} from "recharts";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "react-i18next";
import { formatMoney } from "@/components/customer-portal/portalQuote";
import { orderStatusLabel, requestStatusLabel, type Translate } from "@/components/partner-portal/partnerLabels";

/** "3 hours ago" in the page language (Intl, so no date library locale is bundled). */
function timeAgo(iso: string, lang: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const seconds = Math.round((then - Date.now()) / 1000);
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31536000], ["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60]];
  try {
    const rtf = new Intl.RelativeTimeFormat(lang || "en", { numeric: "auto" });
    for (const [unit, size] of steps) {
      if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
    }
    return rtf.format(0, "minute");
  } catch {
    return new Date(iso).toISOString().slice(0, 10);
  }
}

// Activity item type
interface ActivityItem {
  id: string;
  type: "rfq" | "order" | "customer";
  /** Request number, order title or customer name as stored; empty when the row has none. */
  name: string;
  status: string;
  company: string;
  timestamp: string;
}

// Status palette of the redesign (blue, green, amber, red, violet, slate); dark enough for the slice labels.
const ORDER_STATUS_COLORS: Record<string, string> = {
  new: "#0369A1",
  pending: "#B45309",
  in_progress: "#6D28D9",
  completed: "#047857",
  cancelled: "#B91C1C",
};

const RFQ_STATUS_COLORS: Record<string, string> = {
  draft: "#94A3B8",
  sent: "#0369A1",
  received: "#D97706",
  approved: "#059669",
  rejected: "#DC2626",
};

const DashboardOverview = () => {
  const [timeRange, setTimeRange] = useState<string>("30d");
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [stats, setStats] = useState<any>({
    customers: { total: 0, new: 0 },
    quotes: { total: 0, new: 0 },
    orders: { total: 0, new: 0 },
    productionOrders: { total: 0, inProduction: 0, finished: 0 },
    revenue: { total: 0 },
    costs: { total: 0, material: 0, labor: 0, vat: 0 },
  });
  const [salesData, setSalesData] = useState<any[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [orderStatusData, setOrderStatusData] = useState<any[]>([]);
  const [rfqPipelineData, setRfqPipelineData] = useState<any[]>([]);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const tr = t as unknown as Translate;
  const lang = i18n.language || "en";

  const isProductionPartner = user?.role === "partner_seller";

  const getStartDate = (range: string) => {
    const now = new Date();
    switch (range) {
      case "7d": return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
      case "30d": return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
      case "90d": return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 89);
      case "1y": return new Date(now.getFullYear() - 1, now.getMonth(), now.getDate() + 1);
      default: return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
    }
  };

  useEffect(() => {
    async function fetchStats() {
      setIsLoading(true);
      const startDate = getStartDate(timeRange);

      if (isProductionPartner) {
        const { data: partnerData } = await supabase
          .from("production_partners")
          .select("id")
          .eq("email", user?.email)
          .single();

        if (!partnerData) {
          setStats({ orders: { total: 0, new: 0 }, productionOrders: { total: 0, inProduction: 0, finished: 0 }, costs: { total: 0, material: 0, labor: 0, vat: 0 } });
          setSalesData([]);
          setIsLoading(false);
          return;
        }

        const ordersRes = await supabase
          .from("orders")
          .select("id,total_amount,total_with_vat,created_at,production_status")
          .eq("partner_id", partnerData.id);

        const orders = (ordersRes.data || []).filter((o) => new Date(o.created_at) >= startDate);
        const ordersThisMonth = orders.filter((o) => new Date(o.created_at).getMonth() === new Date().getMonth() && new Date(o.created_at).getFullYear() === new Date().getFullYear());
        const inProd = orders.filter((o) => o.production_status === "in_production");
        const finished = orders.filter((o) => o.production_status === "ready" || o.production_status === "completed");
        const totalCosts = orders.reduce((s, o) => s + (o.total_with_vat || 0), 0);

        setStats({
          orders: { total: orders.length, new: ordersThisMonth.length },
          productionOrders: { total: orders.length, inProduction: inProd.length, finished: finished.length },
          costs: { total: totalCosts, material: 0, labor: 0, vat: 0 },
        });
        buildChartData(orders, timeRange, true);
      } else {
        const [customersRes, rfqsRes, ordersRes] = await Promise.all([
          supabase.from("customers").select("id,created_at,company_name,email,first_name,last_name"),
          supabase.from("rfqs").select("id,created_at,title,status,company_name,rfq_number,customers(company_name)"),
          supabase.from("orders").select("id,total_amount,total_with_vat,created_at,production_status,status,title,customers(company_name)"),
        ]);

        const customers = (customersRes.data || []).filter((c) => new Date(c.created_at) >= startDate);
        const customersThisMonth = customers.filter((c) => new Date(c.created_at).getMonth() === new Date().getMonth() && new Date(c.created_at).getFullYear() === new Date().getFullYear());
        const rfqs = (rfqsRes.data || []).filter((q) => new Date(q.created_at) >= startDate);
        const rfqsThisMonth = rfqs.filter((q) => new Date(q.created_at).getMonth() === new Date().getMonth() && new Date(q.created_at).getFullYear() === new Date().getFullYear());
        const orders = (ordersRes.data || []).filter((o) => new Date(o.created_at) >= startDate);
        const ordersThisMonth = orders.filter((o) => new Date(o.created_at).getMonth() === new Date().getMonth() && new Date(o.created_at).getFullYear() === new Date().getFullYear());

        const inProd = orders.filter((o) => o.production_status === "in_production");
        const finished = orders.filter((o) => o.production_status === "ready" || o.production_status === "completed");
        const revenueThisMonth = ordersThisMonth.reduce((s, o) => s + (o.total_amount || 0), 0);
        const totalCosts = orders.reduce((s, o) => s + (o.total_with_vat || 0), 0);

        setStats({
          customers: { total: customers.length, new: customersThisMonth.length },
          quotes: { total: rfqs.length, new: rfqsThisMonth.length },
          orders: { total: orders.length, new: ordersThisMonth.length },
          productionOrders: { total: orders.length, inProduction: inProd.length, finished: finished.length },
          revenue: { total: revenueThisMonth },
          costs: { total: totalCosts, material: 0, labor: 0, vat: 0 },
        });

        buildChartData(orders, timeRange, false);

        // Order status distribution
        const statusCounts: Record<string, number> = {};
        orders.forEach((o) => {
          const s = o.status || "new";
          statusCounts[s] = (statusCounts[s] || 0) + 1;
        });
        setOrderStatusData(
          Object.entries(statusCounts).map(([name, value]) => ({
            status: name,
            value,
            color: ORDER_STATUS_COLORS[name] || "#64748B",
          }))
        );

        // RFQ pipeline
        const rfqCounts: Record<string, number> = {};
        (rfqsRes.data || []).forEach((r: any) => {
          const s = r.status || "draft";
          rfqCounts[s] = (rfqCounts[s] || 0) + 1;
        });
        setRfqPipelineData(
          ["draft", "sent", "received", "approved", "rejected"]
            .filter((s) => rfqCounts[s])
            .map((s) => ({
              status: s,
              count: rfqCounts[s] || 0,
              fill: RFQ_STATUS_COLORS[s],
            }))
        );

        // Recent activity feed
        const activityItems: ActivityItem[] = [];
        (rfqsRes.data || [])
          .slice(0, 8)
          .forEach((r: any) => {
            activityItems.push({
              id: `rfq-${r.id}`,
              type: "rfq",
              name: r.rfq_number || r.title || r.id.slice(0, 8),
              status: r.status || "",
              company: (r as any).customers?.company_name || r.company_name || "",
              timestamp: r.created_at,
            });
          });
        (ordersRes.data || [])
          .slice(0, 5)
          .forEach((o: any) => {
            activityItems.push({
              id: `order-${o.id}`,
              type: "order",
              name: o.title || o.id.slice(0, 8),
              status: o.status || "",
              company: o.customers?.company_name || "",
              timestamp: o.created_at,
            });
          });
        (customersRes.data || [])
          .slice(0, 5)
          .forEach((c: any) => {
            activityItems.push({
              id: `cust-${c.id}`,
              type: "customer",
              name: c.company_name || `${c.first_name || ""} ${c.last_name || ""}`.trim() || c.email || "",
              status: "",
              company: "",
              timestamp: c.created_at,
            });
          });
        activityItems.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        setActivities(activityItems.slice(0, 10));
      }

      setIsLoading(false);
    }
    fetchStats();
  }, [timeRange, isProductionPartner, user?.email]);

  function buildChartData(orders: any[], range: string, isPartner: boolean) {
    let chartData: any[] = [];
    const bucket = (o: any) => {
      const d = new Date(o.created_at);
      if (range === "1y") return `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, "0")}`;
      if (range === "90d") return `${d.getFullYear()}-W${Math.ceil((d.getDate() + 6 - d.getDay()) / 7)}`;
      return d.toISOString().slice(0, 10);
    };
    const buckets: Record<string, { revenue: number; costs: number }> = {};
    orders.forEach((o) => {
      const key = bucket(o);
      if (!buckets[key]) buckets[key] = { revenue: 0, costs: 0 };
      buckets[key].revenue += isPartner ? (o.total_with_vat || 0) : (o.total_amount || 0);
      buckets[key].costs += o.total_with_vat || 0;
    });
    chartData = Object.entries(buckets)
      .map(([label, v]) => ({ label, revenue: v.revenue, costs: v.costs }))
      .sort((a, b) => a.label.localeCompare(b.label));
    setSalesData(chartData);
  }

  const formatCurrency = (amount: number) => formatMoney(amount, "EUR", lang);

  // Texts are built while rendering (not stored with the data), so they follow a language change.
  const activityTitle = (a: ActivityItem) => {
    if (a.type === "rfq") return t("mh_dh_act_request", "Request {{name}}", { name: a.name });
    if (a.type === "order") return t("mh_dh_act_order", "Order {{name}}", { name: a.name });
    return a.name || t("mh_dh_customer", "Customer");
  };
  const activityText = (a: ActivityItem) => {
    if (a.type === "customer") return t("mh_dh_act_registered", "Registered as a customer");
    const what = a.type === "order"
      ? (a.status === "new" ? t("mh_dh_new_order", "New order") : t("mh_dh_act_status", "Status: {{status}}", { status: orderStatusLabel(tr, a.status) }))
      : t("mh_dh_act_status", "Status: {{status}}", { status: requestStatusLabel(tr, a.status) });
    return `${what} · ${a.company || t("mh_dh_unknown_company", "Company not given")}`; // i18n-ignore
  };
  const orderStatusChart = orderStatusData.map((d: any) => ({ ...d, name: orderStatusLabel(tr, d.status) }));
  const rfqPipelineChart = rfqPipelineData.map((d: any) => ({ ...d, name: requestStatusLabel(tr, d.status) }));
  const newCount = (n: number) => t("mh_dh_new_count", "New this month: {{count}}", { count: n });

  const activityIcon = (type: string) => {
    switch (type) {
      case "rfq": return <FileCheck aria-hidden="true" />;
      case "order": return <ShoppingCart aria-hidden="true" />;
      case "customer": return <UserPlus aria-hidden="true" />;
      default: return <Clock aria-hidden="true" />;
    }
  };

  const activityBg = (type: string) => {
    switch (type) {
      case "rfq": return "bg-mh-tint text-mh-teal";
      case "order": return "bg-[#ECFDF5] text-[#047857]";
      case "customer": return "bg-[#F5F3FF] text-[#6D28D9]";
      default: return "bg-mh-desk text-mh-slate";
    }
  };

  const tooltipStyle = { background: "#0F172A", border: 0, borderRadius: 8, boxShadow: "0 10px 30px -12px rgba(15,23,42,.5)", fontSize: 12.5, padding: "8px 10px" };
  const tooltipLabelStyle = { color: "#CBD5E1", fontFamily: MONO, fontSize: 11.5, marginBottom: 4 };
  const tooltipItemStyle = { color: "#fff", fontFamily: MONO, fontSize: 12.5, padding: 0 };
  const axisTick = { fontSize: 11, fill: "#64748B", fontFamily: MONO };

  return (
    <div className="space-y-4">
      {/* Page head */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="m-0 text-[24px] font-extrabold leading-tight tracking-[-0.02em] text-mh-graphite">{t("dash_nav_home", "Home")}</h1>
          <p className="m-0 mt-0.5 text-[14px] text-mh-muted">{t("mh_dh_lead", "Customers, requests, orders and revenue at a glance.")}</p>
        </div>
        <div className="flex items-center gap-3">
          <Tabs value={timeRange} onValueChange={setTimeRange}>
            <TabsList className="mh-dash-seg" aria-label={t("mh_dh_range", "Period")}>
              <TabsTrigger value="7d">{t("mh_dh_range_7d", "7 days")}</TabsTrigger>
              <TabsTrigger value="30d">{t("mh_dh_range_30d", "30 days")}</TabsTrigger>
              <TabsTrigger value="90d">{t("mh_dh_range_90d", "90 days")}</TabsTrigger>
              <TabsTrigger value="1y">{t("mh_dh_range_1y", "1 year")}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {/* Quick Actions — admin only */}
      {!isProductionPartner && (
        <div className="flex flex-wrap gap-2">
          <button onClick={() => navigate("/dashboard/customers")} className="mh-dash-qa">
            <Plus aria-hidden="true" /> {t("mh_dh_new_customer", "New customer")}
          </button>
          <button onClick={() => navigate("/dashboard/requests")} className="mh-dash-qa">
            <FileText aria-hidden="true" /> {t("mh_dh_create_quote", "Create a quote")}
          </button>
          <button onClick={() => navigate("/dashboard/orders")} className="mh-dash-qa">
            <Package aria-hidden="true" /> {t("mh_dh_new_order", "New order")}
          </button>
        </div>
      )}

      {/* Stat Cards */}
      <div className="grid grid-cols-12 gap-4">
        {!isProductionPartner && (
          <>
            <StatCard title={t("dash_nav_customers", "Customers")} value={stats.customers.total} sub={newCount(stats.customers.new)} icon={<Users />} color="blue" loading={isLoading} onClick={() => navigate("/dashboard/customers")} />
            <StatCard title={t("mh_dh_requests", "Quote requests")} value={stats.quotes.total} sub={newCount(stats.quotes.new)} icon={<FileText />} color="orange" loading={isLoading} onClick={() => navigate("/dashboard/requests")} />
            <StatCard title={t("mh_dh_revenue", "Revenue")} value={formatCurrency(stats.revenue.total)} sub={t("mh_dh_this_month", "This month")} icon={<TrendingUp />} color="emerald" loading={isLoading} onClick={() => navigate("/dashboard/orders")} />
          </>
        )}
        <StatCard title={t("dash_nav_orders", "Orders")} value={stats.orders.total} sub={newCount(stats.orders.new)} icon={<Package />} color="indigo" loading={isLoading} onClick={() => navigate("/dashboard/orders")} />
        <StatCard title={t("mh_pp_status_production", "In production")} value={stats.productionOrders.inProduction} sub={t("mh_dh_of_total", "All orders: {{count}}", { count: stats.productionOrders.total })} icon={<Factory />} color="amber" loading={isLoading} onClick={() => navigate("/dashboard/orders")} wide={!isProductionPartner} />
        <StatCard title={t("mh_pp_status_completed", "Completed")} value={stats.productionOrders.finished} sub={t("mh_dh_finished_orders", "Finished orders")} icon={<Package />} color="emerald" loading={isLoading} onClick={() => navigate("/dashboard/orders")} wide={!isProductionPartner} />
        <StatCard title={t("mh_dh_total_costs", "Total costs")} value={formatCurrency(stats.costs.total)} sub={t("mh_dh_in_period", "In the chosen period")} icon={<DollarSign />} color="rose" loading={isLoading} onClick={() => navigate("/dashboard/orders")} wide={!isProductionPartner} last={!isProductionPartner} />
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-12 gap-4">
        {/* Revenue vs Costs */}
        <div className={`mh-dash-card col-span-12 ${isProductionPartner ? "" : "xl:col-span-7"}`}>
          <div className="mh-dash-card-h">
            <div>
              <h3>{t("mh_dh_rev_costs", "Revenue and costs")}</h3>
              <p>{t("mh_dh_rev_costs_hint", "Order value and costs over time")}</p>
            </div>
          </div>
          <div className="mh-dash-card-b h-[300px]">
            {isLoading ? (
              <Skeleton className="h-full w-full" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={salesData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gRevenue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0369A1" stopOpacity={0.18} />
                      <stop offset="100%" stopColor="#0369A1" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={axisTick} axisLine={{ stroke: "#CBD5E1" }} tickLine={false} tickMargin={8} minTickGap={16} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} width={55} />
                  <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} cursor={{ stroke: "#CBD5E1", strokeWidth: 1 }} formatter={(v: any) => formatCurrency(Number(v))} />
                  <Legend verticalAlign="top" align="right" height={32} iconType="plainline" iconSize={14} wrapperStyle={{ fontSize: 12.5, fontWeight: 500 }} formatter={(value: string) => <span style={{ color: "#475569" }}>{value}</span>} />
                  <Area type="monotone" dataKey="revenue" stroke="#0369A1" fill="url(#gRevenue)" strokeWidth={2.5} dot={false} activeDot={{ r: 4.5, strokeWidth: 2, stroke: "#0369A1", fill: "#fff" }} name={t("mh_dh_revenue", "Revenue")} />
                  <Area type="monotone" dataKey="costs" stroke="#94A3B8" fill="none" strokeDasharray="5 4" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "#94A3B8", fill: "#fff" }} name={t("mh_dh_costs", "Costs")} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Order Status Distribution */}
        {!isProductionPartner && (
          <div className="mh-dash-card col-span-12 xl:col-span-5">
            <div className="mh-dash-card-h">
              <div>
                <h3>{t("mh_dh_order_status", "Orders by status")}</h3>
                <p>{t("mh_dh_order_status_hint", "Orders of the chosen period")}</p>
              </div>
            </div>
            <div className="mh-dash-card-b h-[300px]">
              {isLoading ? (
                <Skeleton className="h-full w-full" />
              ) : orderStatusData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={orderStatusChart} cx="50%" cy="50%" innerRadius="40%" outerRadius="60%" paddingAngle={2} dataKey="value" nameKey="name" label={({ name, value }) => `${name} (${value})`} labelLine={{ stroke: "#CBD5E1" }}>
                      {orderStatusChart.map((entry: any, idx: number) => (
                        <Cell key={idx} fill={entry.color} stroke="#fff" strokeWidth={2} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="mh-dash-empty">{t("mh_dh_no_orders", "No orders in this period")}</div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-12 gap-4">
        {/* RFQ Pipeline */}
        {!isProductionPartner && (
          <div className="mh-dash-card col-span-12 xl:col-span-5">
            <div className="mh-dash-card-h">
              <div>
                <h3>{t("mh_dh_pipeline", "Requests by status")}</h3>
                <p>{t("mh_dh_pipeline_hint", "Quote requests of the chosen period")}</p>
              </div>
            </div>
            <div className="mh-dash-card-b h-[280px]">
              {isLoading ? (
                <Skeleton className="h-full w-full" />
              ) : rfqPipelineData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rfqPipelineChart} layout="vertical" margin={{ top: 0, right: 36, left: 0, bottom: 0 }} barCategoryGap="28%">
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="name" tick={{ fontSize: 13, fill: "#334155", fontWeight: 600 }} axisLine={false} tickLine={false} width={104} />
                    <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} cursor={{ fill: "#F8FAFC" }} />
                    <Bar dataKey="count" name={t("mh_dh_requests", "Quote requests")} radius={[999, 999, 999, 999]} maxBarSize={10} background={{ fill: "#F1F5F9", radius: 999 } as any}>
                      {rfqPipelineChart.map((entry: any, idx: number) => (
                        <Cell key={idx} fill={entry.fill} />
                      ))}
                      <LabelList dataKey="count" position="right" offset={10} style={{ fontFamily: MONO, fontSize: 13, fontWeight: 600, fill: "#0F172A" }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="mh-dash-empty">{t("mh_dh_no_requests", "No requests in this period")}</div>
              )}
            </div>
          </div>
        )}

        {/* Recent Activity */}
        <div className={`mh-dash-card col-span-12 ${isProductionPartner ? "" : "xl:col-span-7"}`}>
          <div className="mh-dash-card-h">
            <div>
              <h3>{t("mh_dh_activity", "Recent activity")}</h3>
              <p>{t("mh_dh_activity_hint", "The latest requests, orders and new customers")}</p>
            </div>
          </div>
          <div className="max-h-[312px] overflow-y-auto">
            {isLoading ? (
              <div className="space-y-1 p-4">
                {[...Array(5)].map((_, i) => (
                  <div key={i} className="flex items-center gap-3 py-2">
                    <Skeleton className="h-7 w-7 rounded-full" />
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-3.5 w-3/4" />
                      <Skeleton className="h-3 w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : activities.length > 0 ? (
              <ul className="mh-dash-act">
                {activities.map((a) => (
                  <li key={a.id}>
                    <span className={`mh-dash-act-dot ${activityBg(a.type)}`}>{activityIcon(a.type)}</span>
                    <div className="min-w-0">
                      <p className="m-0 truncate text-[14px] font-bold text-mh-graphite">{activityTitle(a)}</p>
                      <p className="m-0 truncate text-[13px] text-mh-slate">{activityText(a)}</p>
                    </div>
                    <span className="mh-dash-act-time">
                      {timeAgo(a.timestamp, lang)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mh-dash-empty py-8">{t("mh_dh_no_activity", "No recent activity")}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// ── Stat Card ──────────────────────────
interface StatCardProps {
  title: string;
  value: string | number;
  sub: string;
  icon: React.ReactNode;
  color: string;
  loading: boolean;
  onClick: () => void;
  /** Second row of the admin view: three cards share the row at 1280 px and wider. */
  wide?: boolean;
  /** The odd card of the admin view takes a full row below 1280 px. */
  last?: boolean;
}

const MONO = "'Fira Code Variable', 'Fira Code', ui-monospace, Menlo, Consolas, monospace";

const StatCard = ({ title, value, sub, icon, loading, onClick, wide, last }: StatCardProps) => {
  const span = `${last ? "col-span-12" : "col-span-6"} ${last ? "md:col-span-12" : "md:col-span-4"} ${wide ? "xl:col-span-4" : "xl:col-span-3"}`;
  return (
    <div onClick={onClick} className={`mh-dash-card mh-dash-kpi ${span}`}>
      <div className="mh-dash-kpi-ic" aria-hidden="true">{icon}</div>
      {loading ? (
        <Skeleton className="mh-dash-kpi-v h-[30px] w-24" />
      ) : (
        <p className="mh-dash-kpi-v">{value}</p>
      )}
      <p className="mh-dash-kpi-s">{loading ? <Skeleton className="h-3 w-16" /> : sub}</p>
      <p className="mh-dash-kpi-title">{title}</p>
    </div>
  );
};

export default DashboardOverview;
