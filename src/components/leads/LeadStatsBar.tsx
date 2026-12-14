import React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { TrendingUp, AlertCircle, Wifi, Clock, BarChart2, Target } from "lucide-react";
import type { LeadStats } from "@/types/leads";

interface LeadStatsBarProps {
  stats: LeadStats | null;
  loading?: boolean;
}

interface StatCardProps {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  color?: string;
  sublabel?: string;
}

// Icon tile background for each icon colour (redesign: tinted 40px tiles).
const TILE_BG: Record<string, string> = {
  "text-mh-teal": "bg-mh-tint",
  "text-mh-problem": "bg-[#FEF2F2]",
  "text-mh-ok": "bg-[#ECFDF5]",
  "text-[#5B21B6]": "bg-[#F5F3FF]",
};

function StatCard({ label, value, icon, color = "text-mh-teal", sublabel }: StatCardProps) {
  return (
    <Card className="min-w-0 rounded-[10px] border-mh-rule shadow-none">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <span className="text-[12px] font-bold uppercase leading-tight tracking-[0.05em] text-mh-muted">{label}</span>
          <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${TILE_BG[color] ?? "bg-mh-tint"} ${color}`} aria-hidden="true">{icon}</div>
        </div>
        <div className="mt-1 font-mono text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] text-mh-graphite tabular-nums">{value}</div>
        {sublabel && <div className="mt-1.5 text-[12.5px] text-[#64748B]">{sublabel}</div>}
      </CardContent>
    </Card>
  );
}

export default function LeadStatsBar({ stats, loading }: LeadStatsBarProps) {
  if (loading || !stats) {
    return (
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Card key={i} className="rounded-[10px] border-mh-rule shadow-none">
            <CardContent className="p-4">
              <div className="h-4 w-20 bg-mh-desk animate-pulse rounded-md mb-2" />
              <div className="h-7 w-12 bg-mh-desk animate-pulse rounded-md" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  const highCount = stats.by_score?.["high"] || 0;
  const sourcesActive = Object.keys(stats.by_source || {}).length;
  const weekTotal = stats.period_total || 0;
  const converted = stats.by_status?.["converted"] || 0;

  // Calculate trend (compare today vs yesterday approximately)
  const dailyEntries = Object.entries(stats.daily_volume || {}).sort();
  const todayCount = stats.today || 0;
  const yesterdayCount = dailyEntries.length >= 2 ? dailyEntries[dailyEntries.length - 2]?.[1] || 0 : 0;
  const trend = yesterdayCount > 0 ? Math.round(((todayCount - yesterdayCount) / yesterdayCount) * 100) : 0;

  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
      <StatCard
        label="Leads Today"
        value={todayCount}
        icon={<TrendingUp className="h-4 w-4" />}
        sublabel={trend !== 0 ? `${trend > 0 ? "+" : ""}${trend}% vs yesterday` : "Same as yesterday"}
      />
      <StatCard
        label="High Intent"
        value={highCount}
        icon={<AlertCircle className="h-4 w-4" />}
        color="text-mh-problem"
        sublabel="Needs attention"
      />
      <StatCard
        label="Sources Active"
        value={sourcesActive}
        icon={<Wifi className="h-4 w-4" />}
        color="text-mh-ok"
        sublabel="Scanning now"
      />
      <StatCard
        label="This Period"
        value={weekTotal}
        icon={<BarChart2 className="h-4 w-4" />}
        sublabel={`Last ${stats.period_days} days`}
      />
      <StatCard
        label="Converted"
        value={converted}
        icon={<Target className="h-4 w-4" />}
        color="text-mh-ok"
        sublabel={`${stats.conversion_rate}% rate`}
      />
      <StatCard
        label="Total (All Time)"
        value={(stats.total_all_time || 0).toLocaleString()}
        icon={<Clock className="h-4 w-4" />}
        color="text-[#5B21B6]"
        sublabel="All leads ever"
      />
    </div>
  );
}
