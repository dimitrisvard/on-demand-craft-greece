import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar, PieChart, Pie, Cell } from 'recharts';
import { ArrowUpRight, ArrowDownRight, Users, Mail, MousePointer2, AlertCircle, UserMinus } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { format, subDays, eachDayOfInterval } from 'date-fns';

const AnalyticsDashboard = () => {
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('all');

  // 1. Fetch All Campaigns for Dropdown
  const { data: campaigns } = useQuery({
    queryKey: ['campaigns-list'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('marketing_campaigns')
        .select('id, name, created_at')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  // 2. Fetch Metrics based on selection
  const { data: metrics } = useQuery({
    queryKey: ['analytics-metrics', selectedCampaignId],
    queryFn: async () => {
      let query = supabase.from('marketing_campaigns').select(`
        sent_count,
        marketing_analytics (
          opens,
          clicks,
          bounces
        )
      `);

      if (selectedCampaignId !== 'all') {
        query = query.eq('id', selectedCampaignId);
      }

      const { data, error } = await query;
      if (error) throw error;

      // Aggregate data
      const totals = data.reduce(
        (acc, curr) => {
          const analytics = curr.marketing_analytics?.[0] || { opens: 0, clicks: 0, bounces: 0 };
          return {
            sent: acc.sent + (curr.sent_count || 0),
            opens: acc.opens + (analytics.opens || 0),
            clicks: acc.clicks + (analytics.clicks || 0),
            bounces: acc.bounces + (analytics.bounces || 0),
          };
        },
        { sent: 0, opens: 0, clicks: 0, bounces: 0 }
      );

      // Fetch unsubscribe count from events
      let unsubQuery = supabase
        .from('marketing_events')
        .select('id', { count: 'exact', head: true })
        .eq('event_type', 'unsubscribed');

      if (selectedCampaignId !== 'all') {
        unsubQuery = unsubQuery.eq('campaign_id', selectedCampaignId);
      }

      const { count: unsubCount } = await unsubQuery;

      return { ...totals, unsubscribes: unsubCount || 0 };
    },
  });

  // 3. Fetch Time Series Data (Mocked for 'all', Specific for single)
  // Since we don't have a time-series table for aggregated opens yet, 
  // we will construct it from marketing_events if a campaign is selected,
  // or use a mock/aggregate if 'all' (heavy query otherwise).
  const { data: chartData } = useQuery({
    queryKey: ['analytics-chart', selectedCampaignId],
    queryFn: async () => {
      const days = eachDayOfInterval({
        start: subDays(new Date(), 6),
        end: new Date(),
      });

      // Fetch real events for all campaigns or specific campaign
      let eventsQuery = supabase
        .from('marketing_events')
        .select('event_type, created_at')
        .in('event_type', ['opened', 'clicked'])
        .gte('created_at', subDays(new Date(), 7).toISOString());

      if (selectedCampaignId !== 'all') {
        eventsQuery = eventsQuery.eq('campaign_id', selectedCampaignId);
      }

      const { data: events } = await eventsQuery;

      const dayMap = new Map();
      days.forEach(day => {
          dayMap.set(format(day, 'MMM dd'), { name: format(day, 'MMM dd'), opens: 0, clicks: 0 });
      });

      events?.forEach(event => {
          const dayKey = format(new Date(event.created_at), 'MMM dd');
          if (dayMap.has(dayKey)) {
              const entry = dayMap.get(dayKey);
              if (event.event_type === 'opened') entry.opens++;
              if (event.event_type === 'clicked') entry.clicks++;
          }
      });

      return Array.from(dayMap.values());
    }
  });

  const totalSent = metrics?.sent || 0;
  const totalOpens = metrics?.opens || 0;
  const totalClicks = metrics?.clicks || 0;
  const totalBounces = metrics?.bounces || 0;
  const totalUnsubscribes = (metrics as any)?.unsubscribes || 0;

  const openRate = totalSent > 0 ? ((totalOpens / totalSent) * 100).toFixed(1) : '0.0';
  const clickRate = totalSent > 0 ? ((totalClicks / totalSent) * 100).toFixed(1) : '0.0';
  const bounceRate = totalSent > 0 ? ((totalBounces / totalSent) * 100).toFixed(1) : '0.0';
  const unsubRate = totalSent > 0 ? ((totalUnsubscribes / totalSent) * 100).toFixed(1) : '0.0';

  const engagementData = [
    { name: 'Opened', value: totalOpens, color: '#0369A1' },
    { name: 'Clicked', value: totalClicks, color: '#5B21B6' },
    { name: 'Bounced', value: totalBounces, color: '#B91C1C' },
    { name: 'Unopened', value: Math.max(0, totalSent - totalOpens - totalBounces), color: '#94A3B8' },
  ].filter(item => item.value > 0);

  // Fallback if no data
  const pieData = engagementData.length > 0 ? engagementData : [
      { name: 'No Data', value: 1, color: '#E2E8F0' }
  ];

  return (
    <div className="space-y-4 animate-in fade-in duration-500">
        <div className="flex flex-wrap justify-between items-center gap-2">
             <h3 className="text-[17px] font-bold text-mh-graphite">Dashboard Overview</h3>
             <div className="w-full sm:w-[250px]">
                <Select value={selectedCampaignId} onValueChange={setSelectedCampaignId}>
                    <SelectTrigger className="h-10 rounded-lg bg-white">
                        <SelectValue placeholder="Select Campaign" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All Campaigns</SelectItem>
                        {campaigns?.map((campaign) => (
                            <SelectItem key={campaign.id} value={campaign.id}>
                                {campaign.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
             </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <Card className="rounded-[10px] border-mh-rule shadow-none">
                <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-4 pb-2">
                    <CardTitle className="text-[12px] font-bold uppercase leading-tight tracking-[0.05em] text-mh-muted">Total Sent</CardTitle>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true"><Mail className="h-4 w-4" /></span>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                    <div className="font-mono text-[24px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-mh-graphite">{totalSent.toLocaleString()}</div>
                    <p className="mt-1.5 text-xs text-[#64748B]">Emails delivered</p>
                </CardContent>
            </Card>
            <Card className="rounded-[10px] border-mh-rule shadow-none">
                <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-4 pb-2">
                    <CardTitle className="text-[12px] font-bold uppercase leading-tight tracking-[0.05em] text-mh-muted">Open Rate</CardTitle>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true"><Users className="h-4 w-4" /></span>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                    <div className="font-mono text-[24px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-mh-graphite">{openRate}%</div>
                    <p className="mt-1.5 font-mono text-xs text-mh-ok">
                        {totalOpens.toLocaleString()} opens
                    </p>
                </CardContent>
            </Card>
            <Card className="rounded-[10px] border-mh-rule shadow-none">
                <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-4 pb-2">
                    <CardTitle className="text-[12px] font-bold uppercase leading-tight tracking-[0.05em] text-mh-muted">Click Rate (CTR)</CardTitle>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true"><MousePointer2 className="h-4 w-4" /></span>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                    <div className="font-mono text-[24px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-mh-graphite">{clickRate}%</div>
                     <p className="mt-1.5 font-mono text-xs text-mh-teal">
                        {totalClicks.toLocaleString()} clicks
                    </p>
                </CardContent>
            </Card>
            <Card className="rounded-[10px] border-mh-rule shadow-none">
                <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-4 pb-2">
                    <CardTitle className="text-[12px] font-bold uppercase leading-tight tracking-[0.05em] text-mh-muted">Bounce Rate</CardTitle>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true"><AlertCircle className="h-4 w-4" /></span>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                    <div className="font-mono text-[24px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-mh-graphite">{bounceRate}%</div>
                    <p className="mt-1.5 font-mono text-xs text-mh-problem">
                        {totalBounces.toLocaleString()} bounces
                    </p>
                </CardContent>
            </Card>
            <Card className="rounded-[10px] border-mh-rule shadow-none">
                <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-4 pb-2">
                    <CardTitle className="text-[12px] font-bold uppercase leading-tight tracking-[0.05em] text-mh-muted">Unsubscribe Rate</CardTitle>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true"><UserMinus className="h-4 w-4" /></span>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                    <div className="font-mono text-[24px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-mh-graphite">{unsubRate}%</div>
                    <p className="mt-1.5 font-mono text-xs text-mh-warn">
                        {totalUnsubscribes.toLocaleString()} unsubscribes
                    </p>
                </CardContent>
            </Card>
        </div>

        {/* Charts Row */}
        <div className="grid gap-4 lg:grid-cols-7">
            {/* Main Chart */}
            <Card className="rounded-[10px] border-mh-rule shadow-none lg:col-span-4">
                <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
                    <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">Performance Trends</CardTitle>
                    <CardDescription className="text-[13px] text-[#64748B]">Opens vs. Clicks (Last 7 Days)</CardDescription>
                </CardHeader>
                <CardContent className="p-4 pl-2">
                    <ResponsiveContainer width="100%" height={300}>
                        <AreaChart data={chartData}>
                            <defs>
                                <linearGradient id="colorOpens" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="#0369A1" stopOpacity={0.18}/>
                                    <stop offset="95%" stopColor="#0369A1" stopOpacity={0}/>
                                </linearGradient>
                                <linearGradient id="colorClicks" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="#5B21B6" stopOpacity={0.12}/>
                                    <stop offset="95%" stopColor="#5B21B6" stopOpacity={0}/>
                                </linearGradient>
                            </defs>
                            <XAxis dataKey="name" stroke="#475569" tick={{ fontSize: 11, fill: "#475569", fontFamily: "var(--mh-mono)" }} tickLine={false} axisLine={false} />
                            <YAxis stroke="#475569" tick={{ fontSize: 11, fill: "#475569", fontFamily: "var(--mh-mono)" }} tickLine={false} axisLine={false} tickFormatter={(value) => `${value}`} />
                            <CartesianGrid vertical={false} stroke="#E2E8F0" />
                            <Tooltip 
                                contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E2E8F0', color: '#0F172A', borderRadius: 8, fontSize: 12, boxShadow: '0 6px 20px -12px rgba(15,23,42,.35)' }} 
                                itemStyle={{ color: '#334155' }}
                            />
                            <Area type="monotone" dataKey="opens" stroke="#0369A1" strokeWidth={2.5} fillOpacity={1} fill="url(#colorOpens)" />
                            <Area type="monotone" dataKey="clicks" stroke="#5B21B6" strokeWidth={2} fillOpacity={1} fill="url(#colorClicks)" />
                        </AreaChart>
                    </ResponsiveContainer>
                </CardContent>
            </Card>

            {/* Engagement Pie Chart */}
             <Card className="rounded-[10px] border-mh-rule shadow-none lg:col-span-3">
                <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
                    <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">Engagement Breakdown</CardTitle>
                    <CardDescription className="text-[13px] text-[#64748B]">Distribution of user actions</CardDescription>
                </CardHeader>
                <CardContent className="p-4 sm:p-5">
                    <ResponsiveContainer width="100%" height={300}>
                         <PieChart>
                            <Pie
                                data={pieData}
                                cx="50%"
                                cy="50%"
                                innerRadius={60}
                                outerRadius={80}
                                paddingAngle={2}
                                stroke="#FFFFFF"
                                dataKey="value"
                            >
                                {pieData.map((entry, index) => (
                                    <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                            </Pie>
                            <Tooltip 
                                 contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E2E8F0', color: '#0F172A', borderRadius: 8, fontSize: 12, boxShadow: '0 6px 20px -12px rgba(15,23,42,.35)' }} 
                                 itemStyle={{ color: '#334155' }}
                            />
                         </PieChart>
                    </ResponsiveContainer>
                    <div className="flex flex-wrap justify-center gap-4 text-xs text-mh-slate">
                        {engagementData.length > 0 ? engagementData.map((entry, index) => (
                            <div key={index} className="flex items-center gap-1">
                                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
                                <span>{entry.name} <span className="font-mono">({entry.value})</span></span>
                            </div>
                        )) : (
                            <span className="text-mh-muted">No engagement data available</span>
                        )}
                    </div>
                </CardContent>
            </Card>
        </div>

        {/* Heatmap Section (Mock) */}
        <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
                <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">Click Heatmap</CardTitle>
                <CardDescription className="text-[13px] text-[#64748B]">Visual representation of user clicks (Mockup for now).</CardDescription>
            </CardHeader>
            <CardContent className="p-4 sm:p-5">
                <div className="relative w-full h-[300px] border border-dashed border-mh-rule-strong rounded-lg bg-mh-paper dark:bg-slate-900 overflow-hidden flex items-center justify-center">
                    <div className="text-center p-8 opacity-50">
                        <div className="mb-4 font-mono text-2xl font-semibold text-mh-slate">EMAIL PREVIEW</div>
                        <p>Select a specific campaign to view heatmap data.</p>
                    </div>
                    {/* Placeholder for future implementation */}
                </div>
            </CardContent>
        </Card>
    </div>
  );
};

export default AnalyticsDashboard;
