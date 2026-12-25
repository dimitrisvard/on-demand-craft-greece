import React, { useState, useEffect } from "react";
import PersistentDashboardLayout from "@/components/dashboard/PersistentDashboardLayout";
import { LostReasonsCard } from "@/components/dashboard/LostReasonsCard";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  PieChart, 
  Pie, 
  Cell, 
  Legend
} from 'recharts';
import { format, subDays, startOfYear, endOfYear, parseISO, isWithinInterval } from "date-fns";
import { Loader2, TrendingUp, TrendingDown, DollarSign, ShoppingCart, Package, Calendar as CalendarIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { DateRange } from "react-day-picker";
import { cn } from "@/lib/utils";

// Types for our analytics data
interface RevenueData {
  date: string;
  revenue: number;
  costs: number;
  profit: number;
}

interface OrderStatusData {
  name: string;
  value: number;
  color: string;
}

interface ProductPerformanceData {
  name: string;
  sales: number;
  revenue: number;
}

interface CustomerGrowthData {
  date: string;
  newCustomers: number;
  activeCustomers: number;
}

const AnalyticsPage = () => {
  const [timeRange, setTimeRange] = useState("30d");
  const [dateRange, setDateRange] = useState<DateRange | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  
  // State for chart data
  const [revenueData, setRevenueData] = useState<RevenueData[]>([]);
  const [orderStatusData, setOrderStatusData] = useState<OrderStatusData[]>([]);
  const [productData, setProductData] = useState<ProductPerformanceData[]>([]);
  const [customerData, setCustomerData] = useState<CustomerGrowthData[]>([]);
  
  // Summary metrics
  const [metrics, setMetrics] = useState({
    totalRevenue: 0,
    revenueGrowth: 0,
    totalOrders: 0,
    orderGrowth: 0,
    avgOrderValue: 0,
    conversionRate: 0
  });

  useEffect(() => {
    if (timeRange !== 'custom') {
      setDateRange(undefined);
      fetchAnalyticsData();
    }
  }, [timeRange]);

  useEffect(() => {
    if (timeRange === 'custom' && dateRange?.from && dateRange?.to) {
      fetchAnalyticsData();
    }
  }, [dateRange]);

  const getDateFilter = () => {
    const now = new Date();
    
    if (timeRange === 'custom' && dateRange?.from) {
      return {
        start: dateRange.from,
        end: dateRange.to || dateRange.from
      };
    }

    switch (timeRange) {
      case '7d': return { start: subDays(now, 7), end: now };
      case '30d': return { start: subDays(now, 30), end: now };
      case '90d': return { start: subDays(now, 90), end: now };
      case 'ytd': return { start: startOfYear(now), end: now };
      case '1y': return { start: subDays(now, 365), end: now };
      default: return { start: subDays(now, 30), end: now };
    }
  };

  const fetchAnalyticsData = async () => {
    setIsLoading(true);
    const { start, end } = getDateFilter();
    const isoStartDate = start.toISOString();
    const isoEndDate = end.toISOString();

    try {
      // 1. Fetch Orders for Revenue & Status
      const { data: orders, error: ordersError } = await supabase
        .from('orders')
        .select('created_at, total_amount, total_with_vat, status, production_status, material_costs, working_hours_costs')
        .gte('created_at', isoStartDate)
        .lte('created_at', isoEndDate)
        .order('created_at', { ascending: true });

      if (ordersError) throw ordersError;

      // 2. Fetch Customers for Growth
      const { data: customers, error: customersError } = await supabase
        .from('customers')
        .select('created_at, status')
        .gte('created_at', isoStartDate)
        .lte('created_at', isoEndDate)
        .order('created_at', { ascending: true });

      if (customersError) throw customersError;

      // 3. Process Revenue Data
      const revenueMap = new Map<string, RevenueData>();
      
      orders?.forEach(order => {
        const date = format(parseISO(order.created_at), 'MMM dd');
        const existing = revenueMap.get(date) || { date, revenue: 0, costs: 0, profit: 0 };
        
        const revenue = order.total_amount || 0;
        // Estimating costs if not explicitly tracked
        const costs = (order.material_costs || 0) + (order.working_hours_costs || 0) || (revenue * 0.6); 
        
        existing.revenue += revenue;
        existing.costs += costs;
        existing.profit += (revenue - costs);
        
        revenueMap.set(date, existing);
      });

      const processedRevenueData = Array.from(revenueMap.values());

      // 4. Process Order Status Data
      const statusCounts = {
        new: 0,
        in_progress: 0,
        completed: 0,
        cancelled: 0
      };

      orders?.forEach(order => {
        const status = order.status || 'new';
        if (status in statusCounts) {
          statusCounts[status as keyof typeof statusCounts]++;
        }
      });

      const processedStatusData = [
        { name: 'New', value: statusCounts.new, color: '#0369A1' }, // Blue
        { name: 'In Progress', value: statusCounts.in_progress, color: '#B45309' }, // Amber
        { name: 'Completed', value: statusCounts.completed, color: '#047857' }, // Green
        { name: 'Cancelled', value: statusCounts.cancelled, color: '#B91C1C' }, // Red
      ].filter(item => item.value > 0);

      // 5. Process Customer Growth
      const customerMap = new Map<string, CustomerGrowthData>();
      let cumulativeCustomers = 0; // This should ideally start from total before date range
      
      customers?.forEach(customer => {
        const date = format(parseISO(customer.created_at), 'MMM dd');
        const existing = customerMap.get(date) || { date, newCustomers: 0, activeCustomers: 0 };
        
        existing.newCustomers++;
        cumulativeCustomers++;
        existing.activeCustomers = cumulativeCustomers; // simplified
        
        customerMap.set(date, existing);
      });
      
      const processedCustomerData = Array.from(customerMap.values());

      // 6. Calculate Metrics
      const totalRevenue = orders?.reduce((sum, order) => sum + (order.total_amount || 0), 0) || 0;
      const totalOrders = orders?.length || 0;
      const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

      setRevenueData(processedRevenueData);
      setOrderStatusData(processedStatusData);
      setCustomerData(processedCustomerData);
      setMetrics({
        totalRevenue,
        revenueGrowth: 0, // Needs comparison logic
        totalOrders,
        orderGrowth: 0, // Needs comparison logic
        avgOrderValue,
        conversionRate: 0 // Needs traffic data
      });

      // 7. Real Product Data (if available) or Empty State
      // We removed the dummy data here as requested.
      // If you have a way to link orders to products (e.g. order_items table), fetch it here.
      // For now, we'll leave it empty to ensure no fake data is shown.
      setProductData([]); 

    } catch (error) {
      console.error("Error fetching analytics:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0
    }).format(value);
  };

  return (
    <PersistentDashboardLayout>
      <div className="space-y-4 animate-fade-in">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-mh-graphite">Analytics Dashboard</h1>
            <p className="mt-0.5 text-mh-muted">Deep insights into your business performance.</p>
          </div>
          
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {timeRange === 'custom' && (
              <div className="grid gap-2">
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      id="date"
                      variant={"outline"}
                      className={cn(
                        "w-full sm:w-[260px] min-h-[40px] justify-start rounded-lg border-mh-rule-strong text-left font-mono font-normal",
                        !dateRange && "text-mh-muted"
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {dateRange?.from ? (
                        dateRange.to ? (
                          <>
                            {format(dateRange.from, "LLL dd, y")} -{" "}
                            {format(dateRange.to, "LLL dd, y")}
                          </>
                        ) : (
                          format(dateRange.from, "LLL dd, y")
                        )
                      ) : (
                        <span>Pick a date</span>
                      )}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="end">
                    <Calendar
                      initialFocus
                      mode="range"
                      defaultMonth={dateRange?.from}
                      selected={dateRange}
                      onSelect={setDateRange}
                      numberOfMonths={2}
                    />
                  </PopoverContent>
                </Popover>
              </div>
            )}

            <Select value={timeRange} onValueChange={setTimeRange}>
              <SelectTrigger className="w-full sm:w-[180px] min-h-[40px] rounded-lg border-mh-rule-strong bg-white">
                <SelectValue placeholder="Select range" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7d">Last 7 days</SelectItem>
                <SelectItem value="30d">Last 30 days</SelectItem>
                <SelectItem value="90d">Last 3 months</SelectItem>
                <SelectItem value="ytd">This Year (YTD)</SelectItem>
                <SelectItem value="1y">Last year</SelectItem>
                <SelectItem value="custom">Custom Range</SelectItem>
              </SelectContent>
            </Select>
            
            <Button variant="outline" onClick={fetchAnalyticsData} disabled={isLoading} className="min-h-[40px] rounded-lg border-mh-rule-strong bg-white font-bold text-mh-graphite hover:border-mh-graphite hover:bg-white">
               {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Refresh'}
            </Button>
          </div>
        </div>

        {/* Key Metrics Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard 
            title="Total Revenue" 
            value={formatCurrency(metrics.totalRevenue)} 
            trend={metrics.revenueGrowth} 
            icon={<DollarSign className="h-4 w-4" />}
            loading={isLoading}
          />
          <MetricCard 
            title="Total Orders" 
            value={metrics.totalOrders.toString()} 
            trend={metrics.orderGrowth} 
            icon={<ShoppingCart className="h-4 w-4" />}
            loading={isLoading}
          />
          <MetricCard 
            title="Avg. Order Value" 
            value={formatCurrency(metrics.avgOrderValue)} 
            trend={0} 
            icon={<Package className="h-4 w-4" />}
            loading={isLoading}
          />
          <MetricCard 
            title="Conversion Rate" 
            value={`${metrics.conversionRate}%`} 
            trend={0} 
            icon={<TrendingUp className="h-4 w-4" />}
            loading={isLoading}
            inverseTrend
          />
        </div>

        {/* Main Charts Section */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          
          {/* Revenue vs Costs Area Chart */}
          <Card className="col-span-1 lg:col-span-2 rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
              <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">Revenue & Costs Overview</CardTitle>
              <CardDescription className="text-[13px] text-[#64748B]">Financial performance over the selected period</CardDescription>
            </CardHeader>
            <CardContent className="h-[350px] p-4 pt-4 sm:p-5">
              {isLoading ? (
                <div className="h-full flex items-center justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-mh-teal" aria-hidden="true" />
                </div>
              ) : revenueData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={revenueData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0369A1" stopOpacity={0.18}/>
                        <stop offset="95%" stopColor="#0369A1" stopOpacity={0}/>
                      </linearGradient>
                      <linearGradient id="colorCosts" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#94A3B8" stopOpacity={0.12}/>
                        <stop offset="95%" stopColor="#94A3B8" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                    <XAxis 
                      dataKey="date" 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fill: '#475569', fontSize: 11, fontFamily: 'var(--mh-mono)' }} 
                      dy={10}
                    />
                    <YAxis 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fill: '#475569', fontSize: 11, fontFamily: 'var(--mh-mono)' }} 
                      tickFormatter={(value) => `€${value}`}
                    />
                    <Tooltip 
                      contentStyle={{ 
                        backgroundColor: 'white', 
                        borderRadius: '8px', 
                        border: '1px solid #e2e8f0',
                        boxShadow: '0 6px 20px -12px rgba(15, 23, 42, 0.35)',
                        fontFamily: 'var(--mh-mono)',
                        fontSize: 12
                      }}
                      formatter={(value: number) => [formatCurrency(value), '']}
                    />
                    <Legend verticalAlign="top" height={36} iconType="plainline" wrapperStyle={{ fontSize: 13, color: '#475569' }} />
                    <Area 
                      type="monotone" 
                      dataKey="revenue" 
                      name="Revenue" 
                      stroke="#0369A1" 
                      fillOpacity={1} 
                      fill="url(#colorRevenue)" 
                      strokeWidth={2.5}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="costs" 
                      name="Costs" 
                      stroke="#94A3B8" 
                      fillOpacity={1} 
                      fill="url(#colorCosts)" 
                      strokeWidth={2}
                      strokeDasharray="5 4"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center text-mh-muted">
                  <span className="mb-3 grid h-11 w-11 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><TrendingUp className="h-5 w-5" /></span>
                  <p>No revenue data available for this period</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Order Status Distribution */}
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
              <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">Order Status Distribution</CardTitle>
              <CardDescription className="text-[13px] text-[#64748B]">Breakdown of orders by current status</CardDescription>
            </CardHeader>
            <CardContent className="h-[300px] p-4 pt-4 sm:p-5">
              {isLoading ? (
                <div className="h-full flex items-center justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-mh-teal" aria-hidden="true" />
                </div>
              ) : orderStatusData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={orderStatusData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={80}
                      paddingAngle={2}
                      stroke="#FFFFFF"
                      dataKey="value"
                    >
                      {orderStatusData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip 
                       contentStyle={{ 
                        backgroundColor: 'white', 
                        borderRadius: '8px', 
                        border: '1px solid #e2e8f0',
                        boxShadow: '0 6px 20px -12px rgba(15, 23, 42, 0.35)',
                        fontFamily: 'var(--mh-mono)',
                        fontSize: 12
                      }}
                    />
                    <Legend verticalAlign="bottom" height={36} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 13, color: '#475569' }} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center text-mh-muted">
                  <span className="mb-3 grid h-11 w-11 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><Package className="h-5 w-5" /></span>
                  <p>No order status data available</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Top Products / Categories */}
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
              <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">Top Revenue Sources</CardTitle>
              <CardDescription className="text-[13px] text-[#64748B]">Revenue by product category</CardDescription>
            </CardHeader>
            <CardContent className="h-[300px] p-4 pt-4 sm:p-5">
              {isLoading ? (
                <div className="h-full flex items-center justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-mh-teal" aria-hidden="true" />
                </div>
              ) : productData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    layout="vertical"
                    data={productData}
                    margin={{ top: 5, right: 30, left: 40, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" />
                    <XAxis type="number" hide />
                    <YAxis 
                      dataKey="name" 
                      type="category" 
                      width={100} 
                      tick={{ fill: '#334155', fontSize: 11, fontFamily: 'var(--mh-mono)' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'transparent' }}
                      contentStyle={{ 
                        backgroundColor: 'white', 
                        borderRadius: '8px', 
                        border: '1px solid #e2e8f0',
                        boxShadow: '0 6px 20px -12px rgba(15, 23, 42, 0.35)',
                        fontFamily: 'var(--mh-mono)',
                        fontSize: 12
                      }}
                      formatter={(value: number) => [formatCurrency(value), 'Revenue']}
                    />
                    <Bar dataKey="revenue" fill="#0369A1" radius={[0, 4, 4, 0]} barSize={20}>
                      {productData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={index % 2 === 0 ? '#0369A1' : '#94A3B8'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center text-mh-muted">
                  <span className="mb-3 grid h-11 w-11 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><ShoppingCart className="h-5 w-5" /></span>
                  <p>No product revenue data available yet.</p>
                  <p className="text-xs mt-1">Data will appear here once orders are linked to products.</p>
                </div>
              )}
            </CardContent>
          </Card>
          
        </div>

        <LostReasonsCard />
      </div>
    </PersistentDashboardLayout>
  );
};


// Helper Component for Metric Cards
const MetricCard = ({ title, value, trend, icon, loading, inverseTrend }: any) => {
  const isPositive = trend >= 0;
  const isGood = inverseTrend ? !isPositive : isPositive; // For things like churn, negative is good
  
  return (
    <Card className="rounded-[10px] border-mh-rule shadow-none">
      <CardContent className="p-4">
        <div className="flex justify-between items-start gap-3">
          <div className="min-w-0">
            <p className="text-[12.5px] font-bold uppercase tracking-[0.05em] text-mh-muted">{title}</p>
            {loading ? (
              <div className="mt-2.5 h-8 w-24 animate-pulse rounded-md bg-mh-desk" />
            ) : (
              <h3 className="mt-2.5 font-mono text-[22px] font-semibold leading-[1.1] tracking-[-0.02em] text-mh-graphite tabular-nums sm:text-[28px]">{value}</h3>
            )}
          </div>
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true">
            {icon}
          </div>
        </div>
        
        <div className="mt-3 flex items-center text-[12.5px]">
          {!loading && trend !== 0 && (
            <>
              <span className={`flex items-center rounded px-1.5 py-0.5 font-mono font-semibold ${isGood ? 'bg-[#ECFDF5] text-mh-ok' : 'bg-[#FEF2F2] text-mh-problem'}`}>
                {isPositive ? <TrendingUp className="h-3 w-3 mr-1" aria-hidden="true" /> : <TrendingDown className="h-3 w-3 mr-1" aria-hidden="true" />}
                {Math.abs(trend)}%
              </span>
              <span className="text-[#64748B] ml-2">vs last period</span>
            </>
          )}
          {!loading && trend === 0 && (
             <span className="text-[#64748B]">No trend data available</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
};

export default AnalyticsPage;
