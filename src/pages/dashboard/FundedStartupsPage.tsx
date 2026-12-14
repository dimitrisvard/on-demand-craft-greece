import React, { useState, useEffect, useCallback } from "react";
import PersistentDashboardLayout from "@/components/dashboard/PersistentDashboardLayout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  RefreshCw,
  Download,
  ExternalLink,
  Globe,
  AlertCircle,
  Loader2,
  Search,
  ChevronDown,
  ChevronUp,
  Rocket,
  TrendingUp,
  Building2,
  Mail,
  Radio,
  CheckCircle,
  XCircle,
  Clock,
  Target,
} from "lucide-react";
import type { FundedStartup, FundedStartupFilters, FundedStartupStats, FundingFeed } from "@/types/funded-startups";
import { fetchWithAuth, downloadWithAuth } from "@/utils/apiAuth";

// ─── Constants ─────────────────────────────────────────────────

const COUNTRY_FLAGS: Record<string, string> = {
  DE: "🇩🇪", FR: "🇫🇷", NL: "🇳🇱", SE: "🇸🇪", FI: "🇫🇮", DK: "🇩🇰",
  NO: "🇳🇴", ES: "🇪🇸", IT: "🇮🇹", BE: "🇧🇪", AT: "🇦🇹", CH: "🇨🇭",
  IE: "🇮🇪", PT: "🇵🇹", PL: "🇵🇱", CZ: "🇨🇿", EE: "🇪🇪", LT: "🇱🇹",
  LV: "🇱🇻", GR: "🇬🇷", UK: "🇬🇧", RO: "🇷🇴", HU: "🇭🇺", HR: "🇭🇷",
  BG: "🇧🇬", SI: "🇸🇮", SK: "🇸🇰", LU: "🇱🇺", CY: "🇨🇾", MT: "🇲🇹",
  IL: "🇮🇱", EU: "🇪🇺",
};

const STAGE_COLORS: Record<string, string> = {
  "pre-seed": "bg-[#F5F3FF] text-[#5B21B6]",
  "seed": "bg-mh-tint text-mh-teal",
  "series-a": "bg-[#ECFDF5] text-mh-ok",
  "series-b": "bg-[#FFFBEB] text-[#92400E]",
  "series-c": "bg-[#FFFBEB] text-mh-warn",
  "grant": "bg-mh-tint text-mh-teal",
  "bridge": "bg-mh-desk text-mh-slate",
  "ipo": "bg-[#FEF2F2] text-[#991B1B]",
  "unknown": "bg-mh-desk text-mh-muted",
};

const OUTREACH_COLORS: Record<string, string> = {
  new: "bg-mh-tint text-mh-teal",
  researched: "bg-[#F5F3FF] text-[#5B21B6]",
  contacted: "bg-[#FFFBEB] text-[#92400E]",
  responded: "bg-[#ECFDF5] text-mh-ok",
  not_relevant: "bg-mh-desk text-mh-muted",
};

const INDUSTRIES = [
  { value: "all", label: "All industries" },
  { value: "robotics", label: "Robotics" },
  { value: "medtech", label: "MedTech" },
  { value: "automotive", label: "Automotive / EV" },
  { value: "aerospace", label: "Aerospace & Space" },
  { value: "drones", label: "Drones / UAV" },
  { value: "cleantech", label: "CleanTech" },
  { value: "energy-storage", label: "Energy Storage" },
  { value: "renewable-energy", label: "Renewable Energy" },
  { value: "consumer-electronics", label: "Consumer Electronics" },
  { value: "iot", label: "IoT" },
  { value: "defense", label: "Defense" },
  { value: "agritech", label: "AgriTech" },
  { value: "biotech", label: "BioTech" },
  { value: "industrial", label: "Industrial" },
  { value: "semiconductor", label: "Semiconductor" },
  { value: "deeptech", label: "DeepTech" },
  { value: "marine", label: "Marine" },
];

const STAGES = [
  { value: "all", label: "All stages" },
  { value: "pre-seed", label: "Pre-Seed" },
  { value: "seed", label: "Seed" },
  { value: "series-a", label: "Series A" },
  { value: "series-b", label: "Series B" },
  { value: "series-c", label: "Series C+" },
  { value: "grant", label: "Grant / EIC" },
];

const COUNTRIES = [
  { code: "all", name: "All countries" },
  { code: "DE", name: "Germany" }, { code: "FR", name: "France" },
  { code: "NL", name: "Netherlands" }, { code: "SE", name: "Sweden" },
  { code: "FI", name: "Finland" }, { code: "DK", name: "Denmark" },
  { code: "NO", name: "Norway" }, { code: "ES", name: "Spain" },
  { code: "IT", name: "Italy" }, { code: "BE", name: "Belgium" },
  { code: "AT", name: "Austria" }, { code: "CH", name: "Switzerland" },
  { code: "IE", name: "Ireland" }, { code: "PT", name: "Portugal" },
  { code: "PL", name: "Poland" }, { code: "CZ", name: "Czechia" },
  { code: "UK", name: "United Kingdom" }, { code: "GR", name: "Greece" },
];

const PAGE_SIZE = 30;

// ─── Confidence badge ──────────────────────────────────────────
function ConfidenceBadge({ score }: { score: number }) {
  const color =
    score >= 70 ? "bg-[#ECFDF5] text-mh-ok" :
    score >= 40 ? "bg-[#FFFBEB] text-[#92400E]" :
    "bg-[#FFFBEB] text-mh-warn";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ${color}`}>
      {score}/100
    </span>
  );
}

// ─── Startup card ──────────────────────────────────────────────
function StartupCard({
  startup,
  onUpdateStatus,
  onUpdateNotes,
}: {
  startup: FundedStartup;
  onUpdateStatus: (id: string, status: string) => void;
  onUpdateNotes: (id: string, notes: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [notes, setNotes] = useState(startup.notes || "");
  const [saving, setSaving] = useState(false);

  const flag = COUNTRY_FLAGS[startup.country_code || "EU"] || "🌍";
  const amount = startup.funding_amount_millions
    ? `${startup.funding_currency}${startup.funding_amount_millions}M`
    : "undisclosed";
  const stageClass = STAGE_COLORS[startup.funding_stage || "unknown"] || STAGE_COLORS.unknown;
  const outreachClass = OUTREACH_COLORS[startup.outreach_status] || OUTREACH_COLORS.new;
  const discoveredDate = new Date(startup.discovered_at).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric",
  });

  const handleSaveNotes = async () => {
    setSaving(true);
    await onUpdateNotes(startup.id, notes);
    setSaving(false);
  };

  return (
    <Card className="rounded-[10px] border border-mh-rule shadow-none transition-[border-color,box-shadow] duration-200 hover:border-mh-teal hover:shadow-[0_10px_30px_-14px_rgba(3,105,161,0.35)]">
      <CardContent className="p-4">
        {/* Header row */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className="text-lg">{flag}</span>
              <h3 className="truncate text-[15px] font-bold text-mh-graphite">
                {startup.company_name || <span className="text-mh-muted italic">Unknown company</span>}
              </h3>
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${stageClass}`}>
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                {startup.funding_stage || "unknown"}
              </span>
              <span className="font-mono text-sm font-semibold text-mh-ok">
                {amount}
              </span>
            </div>
            <p className="line-clamp-2 text-sm text-mh-slate">{startup.article_title}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ConfidenceBadge score={startup.hardware_confidence} />
            <button
              onClick={() => setExpanded(!expanded)}
              className="grid h-8 w-8 place-items-center rounded-lg text-mh-muted hover:bg-mh-desk hover:text-mh-graphite"
            >
              {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Industry tags + meta */}
        <div className="flex items-center gap-2 flex-wrap mt-2">
          {(startup.industry_tags || []).slice(0, 4).map(tag => (
            <Badge key={tag} variant="secondary" className="rounded-full bg-mh-desk text-xs font-semibold text-mh-slate hover:bg-mh-desk">{tag}</Badge>
          ))}
          <span className="ml-auto font-mono text-xs text-mh-muted">{startup.source_name} · {discoveredDate}</span>
        </div>

        {/* Outreach status selector */}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Select
            value={startup.outreach_status}
            onValueChange={(val) => onUpdateStatus(startup.id, val)}
          >
            <SelectTrigger className="h-9 w-40 rounded-lg text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="new">🆕 New</SelectItem>
              <SelectItem value="researched"><Search aria-hidden="true" className="mr-2 inline h-3.5 w-3.5 align-[-2px]" />Researched</SelectItem>
              <SelectItem value="contacted"><Mail aria-hidden="true" className="mr-2 inline h-3.5 w-3.5 align-[-2px]" />Contacted</SelectItem>
              <SelectItem value="responded"><CheckCircle aria-hidden="true" className="mr-2 inline h-3.5 w-3.5 align-[-2px]" />Responded</SelectItem>
              <SelectItem value="not_relevant"><XCircle aria-hidden="true" className="mr-2 inline h-3.5 w-3.5 align-[-2px]" />Not relevant</SelectItem>
            </SelectContent>
          </Select>

          {startup.company_website && (
            <a
              href={startup.company_website}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-xs font-semibold text-mh-teal hover:underline"
            >
              <Globe className="h-3 w-3" />
              Website
            </a>
          )}

          <a
            href={startup.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-xs font-semibold text-mh-muted hover:text-mh-graphite"
          >
            <ExternalLink className="h-3 w-3" />
            Article
          </a>

          {(startup.scraped_emails || []).length > 0 && (
            <span className="flex items-center gap-1 text-xs text-mh-ok">
              <Mail className="h-3 w-3" />
              {startup.scraped_emails.length} email{startup.scraped_emails.length > 1 ? "s" : ""}
            </span>
          )}
        </div>

        {/* Expanded details */}
        {expanded && (
          <div className="mt-4 space-y-3 border-t border-mh-rule pt-3">
            {startup.article_excerpt && (
              <p className="text-sm text-mh-slate">{startup.article_excerpt}</p>
            )}

            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-mh-slate">
              <div><span className="font-semibold text-mh-muted">Country:</span> {COUNTRY_FLAGS[startup.country_code || "EU"]} {startup.country_code}</div>
              <div><span className="font-semibold text-mh-muted">Stage:</span> {startup.funding_stage}</div>
              {startup.company_website && (
                <div className="col-span-2">
                  <span className="font-semibold text-mh-muted">Website:</span>{" "}
                  <a href={startup.company_website} target="_blank" rel="noopener noreferrer" className="text-mh-teal hover:underline">
                    {startup.company_website}
                  </a>
                </div>
              )}
              {(startup.scraped_emails || []).length > 0 && (
                <div className="col-span-2">
                  <span className="font-semibold text-mh-muted">Emails:</span>{" "}
                  {startup.scraped_emails.join(", ")}
                </div>
              )}
            </div>

            {(startup.matched_keywords || []).length > 0 && (
              <div className="text-xs text-mh-muted">
                <span className="font-medium">Matched: </span>
                {startup.matched_keywords.slice(0, 10).join(", ")}
              </div>
            )}

            {/* Notes */}
            <div className="space-y-1">
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add notes…"
                className="h-16 w-full resize-none rounded-lg border border-mh-control bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mh-teal"
              />
              <Button size="sm" variant="outline" onClick={handleSaveNotes} disabled={saving}>
                {saving ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                Save notes
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Stats bar ────────────────────────────────────────────────
function StatsBar({ stats }: { stats: FundedStartupStats | null }) {
  if (!stats) return null;
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <Card className="rounded-[10px] border-mh-rule shadow-none">
        <CardContent className="flex flex-col-reverse gap-2 p-4">
          <div className="font-mono text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-mh-graphite">{stats.total_all_time}</div>
          <div className="text-[12.5px] font-bold uppercase tracking-[0.05em] text-mh-muted">Total found</div>
        </CardContent>
      </Card>
      <Card className="rounded-[10px] border-mh-rule shadow-none">
        <CardContent className="flex flex-col-reverse gap-2 p-4">
          <div className="font-mono text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-mh-teal">{stats.period_total}</div>
          <div className="text-[12.5px] font-bold uppercase tracking-[0.05em] text-mh-muted">This period</div>
        </CardContent>
      </Card>
      <Card className="rounded-[10px] border-mh-rule shadow-none">
        <CardContent className="flex flex-col-reverse gap-2 p-4">
          <div className="font-mono text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-mh-ok">{stats.period_hardware}</div>
          <div className="text-[12.5px] font-bold uppercase tracking-[0.05em] text-mh-muted">Hardware companies</div>
        </CardContent>
      </Card>
      <Card className="rounded-[10px] border-mh-rule shadow-none">
        <CardContent className="flex flex-col-reverse gap-2 p-4">
          <div className="font-mono text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums text-mh-warn">
            {stats.by_outreach?.contacted || 0}
          </div>
          <div className="text-[12.5px] font-bold uppercase tracking-[0.05em] text-mh-muted">Contacted</div>
        </CardContent>
      </Card>
    </div>
  );
}

// ─── Feed health panel ────────────────────────────────────────
function FeedHealthPanel({ feeds }: { feeds: FundingFeed[] }) {
  return (
    <div className="space-y-2">
      {feeds.map(feed => {
        const hasError = feed.error_count > 0;
        const fetchedAgo = feed.last_fetched_at
          ? Math.round((Date.now() - new Date(feed.last_fetched_at).getTime()) / 60000)
          : null;
        return (
          <div key={feed.id} className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-1 border-b border-mh-rule py-1.5 text-sm last:border-0">
            <span className={hasError ? "text-mh-problem" : "text-mh-ok"}>
              {hasError ? <XCircle className="h-4 w-4" /> : <CheckCircle className="h-4 w-4" />}
            </span>
            <span className="w-36 truncate font-semibold text-mh-graphite">{feed.name}</span>
            <span className="font-mono text-mh-muted text-xs">
              {fetchedAgo !== null ? `${fetchedAgo}m ago` : "never"}
            </span>
            <span className="font-mono text-xs text-mh-muted">{feed.last_item_count || 0} items</span>
            {hasError && (
              <span className="text-xs text-mh-problem truncate max-w-xs" title={feed.last_error || ""}>
                {feed.last_error?.substring(0, 60)}
              </span>
            )}
            <span className={`ml-auto rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${feed.language === 'en' ? 'bg-mh-tint text-mh-teal' : 'bg-mh-desk text-mh-slate'}`}>
              {feed.language}
            </span>
            <span className={`rounded-full bg-mh-desk px-2 py-0.5 font-mono text-xs font-semibold text-mh-slate`}>P{feed.priority}</span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────
export default function FundedStartupsPage() {
  const [startups, setStartups] = useState<FundedStartup[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [page, setPage] = useState(0);
  const [stats, setStats] = useState<FundedStartupStats | null>(null);
  const [feeds, setFeeds] = useState<FundingFeed[]>([]);
  const [showFeeds, setShowFeeds] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<{ ok: boolean; text: string } | null>(null);

  const [filters, setFilters] = useState<FundedStartupFilters>({
    industry: "all",
    country: "all",
    stage: "all",
    outreach_status: "all",
    min_confidence: 0,
    min_amount: "",
    is_hardware: null,
    days_back: 30,
    search: "",
    source: "all",
  });

  // ── Fetch list ──
  const fetchStartups = useCallback(async (resetPage = false) => {
    setLoading(true);
    setError(null);
    const currentPage = resetPage ? 0 : page;
    if (resetPage) setPage(0);

    const params = new URLSearchParams({
      page: String(currentPage),
      days_back: String(filters.days_back),
      min_confidence: String(filters.min_confidence),
    });

    if (filters.industry && filters.industry !== "all") params.set("industry", filters.industry);
    if (filters.country && filters.country !== "all") params.set("country", filters.country);
    if (filters.stage && filters.stage !== "all") params.set("stage", filters.stage);
    if (filters.outreach_status && filters.outreach_status !== "all") params.set("outreach_status", filters.outreach_status);
    if (filters.is_hardware === true) params.set("is_hardware", "true");
    if (filters.min_amount) params.set("min_amount", filters.min_amount);
    if (filters.search) params.set("search", filters.search);
    if (filters.source && filters.source !== "all") params.set("source", filters.source);

    try {
      const res = await fetchWithAuth(`/api/funded-startups?${params}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load startups");
      setStartups(json.data || []);
      setTotal(json.count || 0);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  // ── Fetch stats ──
  const fetchStats = useCallback(async () => {
    try {
      const res = await fetchWithAuth(`/api/funded-startups?action=stats&days_back=${filters.days_back}`);
      const json = await res.json();
      if (res.ok) setStats(json);
    } catch { /* silent */ }
  }, [filters.days_back]);

  // ── Fetch feeds ──
  const fetchFeeds = useCallback(async () => {
    try {
      const res = await fetchWithAuth(`/api/funded-startups?action=feeds`);
      const json = await res.json();
      if (res.ok) setFeeds(json);
    } catch { /* silent */ }
  }, []);

  useEffect(() => {
    fetchStartups(true);
    fetchStats();
    fetchFeeds();
  }, [filters]);

  useEffect(() => {
    if (page > 0) fetchStartups(false);
  }, [page]);

  // ── Trigger scan ──
  const triggerScan = async (priority: number) => {
    setScanning(true);
    setScanResult(null);
    try {
      const res = await fetchWithAuth(`/api/funded-startups`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priority }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Scan failed");
      setScanResult({ ok: true, text: `Scanned ${json.feeds_scanned} feeds · ${json.articles_found} articles · ${json.startups_new} new startups found (${json.startups_hardware} hardware)` });
      fetchStartups(true);
      fetchStats();
      fetchFeeds();
    } catch (err: any) {
      setScanResult({ ok: false, text: err.message });
    } finally {
      setScanning(false);
    }
  };

  // ── Update outreach status ──
  const updateStatus = async (id: string, status: string) => {
    await fetchWithAuth(`/api/funded-startups`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, outreach_status: status }),
    });
    setStartups(prev => prev.map(s => s.id === id ? { ...s, outreach_status: status as FundedStartup["outreach_status"] } : s));
  };

  // ── Update notes ──
  const updateNotes = async (id: string, notes: string) => {
    await fetchWithAuth(`/api/funded-startups`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, notes }),
    });
    setStartups(prev => prev.map(s => s.id === id ? { ...s, notes } : s));
  };

  // ── Export ──
  const handleExport = () => {
    const params = new URLSearchParams({
      action: "export",
      days_back: String(filters.days_back),
    });
    if (filters.is_hardware === true) params.set("is_hardware", "true");
    const fallbackName = `funded-startups-${new Date().toISOString().slice(0, 10)}.csv`;
    downloadWithAuth(`/api/funded-startups?${params}`, fallbackName).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Export failed");
    });
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <PersistentDashboardLayout>
      <div className="max-w-6xl mx-auto space-y-4">

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-extrabold tracking-[-0.02em] text-mh-graphite">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><Rocket className="h-5 w-5" /></span>
              Funded Startup Scanner
            </h1>
            <p className="mt-1 text-mh-muted">
              European hardware startups that just raised funding — potential manufacturing leads
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-10 rounded-lg font-bold"
              onClick={() => { fetchStartups(true); fetchStats(); fetchFeeds(); }}
              disabled={loading}
            >
              <RefreshCw className={`h-4 w-4 mr-1 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button variant="outline" size="sm" className="h-10 rounded-lg font-bold" onClick={() => triggerScan(1)} disabled={scanning}>
              {scanning ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Radio className="h-4 w-4 mr-1" />}
              Scan P1
            </Button>
            <Button variant="outline" size="sm" className="h-10 rounded-lg font-bold" onClick={() => triggerScan(2)} disabled={scanning}>
              {scanning ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Radio className="h-4 w-4 mr-1" />}
              Scan P1+2
            </Button>
            <Button variant="outline" size="sm" className="h-10 rounded-lg font-bold" onClick={handleExport}>
              <Download className="h-4 w-4 mr-1" />
              Export CSV
            </Button>
          </div>
        </div>

        {/* Scan result banner */}
        {scanResult && (
          <div role="status" className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold ${scanResult.ok ? "bg-[#ECFDF5] text-mh-ok" : "bg-[#FEF2F2] text-[#991B1B]"}`}>
            {scanResult.ok ? <CheckCircle aria-hidden="true" className="h-4 w-4 shrink-0" /> : <XCircle aria-hidden="true" className="h-4 w-4 shrink-0" />}
            {scanResult.text}
          </div>
        )}

        {/* Stats */}
        <StatsBar stats={stats} />

        {/* Feed health toggle */}
        <div>
          <button
            onClick={() => setShowFeeds(!showFeeds)}
            className="flex min-h-[40px] items-center gap-1 text-sm font-semibold text-mh-muted hover:text-mh-graphite"
          >
            {showFeeds ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            Feed health ({feeds.length} feeds)
          </button>
          {showFeeds && (
            <Card className="mt-2 rounded-[10px] border-mh-rule shadow-none">
              <CardContent className="p-4">
                <FeedHealthPanel feeds={feeds} />
              </CardContent>
            </Card>
          )}
        </div>

        {/* Filters */}
        <Card className="rounded-[10px] border-mh-rule shadow-none">
          <CardContent className="p-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mh-muted" aria-hidden="true" />
                <Input
                  placeholder="Search company / title…"
                  value={filters.search}
                  onChange={e => setFilters(f => ({ ...f, search: e.target.value }))}
                  className="h-10 rounded-lg pl-9 text-sm"
                />
              </div>

              <Select value={filters.industry} onValueChange={v => setFilters(f => ({ ...f, industry: v }))}>
                <SelectTrigger className="h-10 rounded-lg text-sm"><SelectValue placeholder="Industry" /></SelectTrigger>
                <SelectContent>
                  {INDUSTRIES.map(i => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}
                </SelectContent>
              </Select>

              <Select value={filters.country} onValueChange={v => setFilters(f => ({ ...f, country: v }))}>
                <SelectTrigger className="h-10 rounded-lg text-sm"><SelectValue placeholder="Country" /></SelectTrigger>
                <SelectContent>
                  {COUNTRIES.map(c => <SelectItem key={c.code} value={c.code}>{COUNTRY_FLAGS[c.code] || ""} {c.name}</SelectItem>)}
                </SelectContent>
              </Select>

              <Select value={filters.stage} onValueChange={v => setFilters(f => ({ ...f, stage: v }))}>
                <SelectTrigger className="h-10 rounded-lg text-sm"><SelectValue placeholder="Stage" /></SelectTrigger>
                <SelectContent>
                  {STAGES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>

              <Select value={filters.outreach_status} onValueChange={v => setFilters(f => ({ ...f, outreach_status: v }))}>
                <SelectTrigger className="h-10 rounded-lg text-sm"><SelectValue placeholder="Outreach status" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="new">🆕 New</SelectItem>
                  <SelectItem value="researched"><Search aria-hidden="true" className="mr-2 inline h-3.5 w-3.5 align-[-2px]" />Researched</SelectItem>
              <SelectItem value="contacted"><Mail aria-hidden="true" className="mr-2 inline h-3.5 w-3.5 align-[-2px]" />Contacted</SelectItem>
              <SelectItem value="responded"><CheckCircle aria-hidden="true" className="mr-2 inline h-3.5 w-3.5 align-[-2px]" />Responded</SelectItem>
              <SelectItem value="not_relevant"><XCircle aria-hidden="true" className="mr-2 inline h-3.5 w-3.5 align-[-2px]" />Not relevant</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={String(filters.min_confidence)}
                onValueChange={v => setFilters(f => ({ ...f, min_confidence: parseInt(v, 10) }))}
              >
                <SelectTrigger className="h-10 rounded-lg text-sm"><SelectValue placeholder="Min confidence" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Any confidence</SelectItem>
                  <SelectItem value="30">30+ (hardware likely)</SelectItem>
                  <SelectItem value="50">50+ (strong signal)</SelectItem>
                  <SelectItem value="70">70+ (very confident)</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={String(filters.days_back)}
                onValueChange={v => setFilters(f => ({ ...f, days_back: parseInt(v, 10) }))}
              >
                <SelectTrigger className="h-10 rounded-lg text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">Last 7 days</SelectItem>
                  <SelectItem value="14">Last 14 days</SelectItem>
                  <SelectItem value="30">Last 30 days</SelectItem>
                  <SelectItem value="90">Last 90 days</SelectItem>
                </SelectContent>
              </Select>

              <label className="flex min-h-[40px] items-center gap-2 text-sm font-semibold text-mh-slate cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.is_hardware === true}
                  onChange={e => setFilters(f => ({ ...f, is_hardware: e.target.checked ? true : null }))}
                  className="h-4 w-4 rounded accent-mh-teal"
                />
                Hardware only
              </label>
            </div>
          </CardContent>
        </Card>

        {/* Results count */}
        <div className="flex items-center justify-between font-mono text-sm text-mh-muted">
          <span>{total.toLocaleString()} startups found</span>
          {totalPages > 1 && <span>Page {page + 1} of {totalPages}</span>}
        </div>

        {/* Error */}
        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-mh-problem">
            <AlertCircle className="h-4 w-4" />
            {error}
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-mh-teal" />
          </div>
        )}

        {/* Startup cards */}
        {!loading && startups.length === 0 && (
          <div className="rounded-[10px] border border-mh-rule bg-white py-12 text-center text-mh-muted">
            <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><Rocket className="h-6 w-6" /></span>
            <p>No funded startups found matching your filters.</p>
            <p className="text-sm mt-1">Try running a scan or adjusting the filters.</p>
          </div>
        )}

        {!loading && startups.length > 0 && (
          <div className="space-y-3">
            {startups.map(startup => (
              <StartupCard
                key={startup.id}
                startup={startup}
                onUpdateStatus={updateStatus}
                onUpdateNotes={updateNotes}
              />
            ))}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-3 pt-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 0 || loading}
              onClick={() => setPage(p => p - 1)}
            >
              Previous
            </Button>
            <span className="font-mono text-sm text-mh-muted">
              {page + 1} / {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages - 1 || loading}
              onClick={() => setPage(p => p + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </div>
    </PersistentDashboardLayout>
  );
}
