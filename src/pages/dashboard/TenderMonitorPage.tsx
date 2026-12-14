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
  MapPin,
  Clock,
  DollarSign,
  Tag,
  CheckCircle,
  Circle,
  Building,
  AlertTriangle,
  XCircle,
  Hourglass,
  Star,
  PencilLine,
  Eye,
  X,
} from "lucide-react";
import type { Tender, TenderFilters, TenderStats, TenderConnector } from "@/types/tenders";
import { fetchWithAuth, downloadWithAuth } from "@/utils/apiAuth";
import { dataBaseUrl } from "@/integrations/supabase/data-url";

// ─── Constants ────────────────────────────────────────────────

const COUNTRY_FLAGS: Record<string, string> = {
  NL: "🇳🇱", IE: "🇮🇪", FR: "🇫🇷", DE: "🇩🇪", IT: "🇮🇹",
  ES: "🇪🇸", PL: "🇵🇱", BE: "🇧🇪", SE: "🇸🇪", AT: "🇦🇹",
  DK: "🇩🇰", FI: "🇫🇮", PT: "🇵🇹", RO: "🇷🇴", EE: "🇪🇪",
  NO: "🇳🇴", CZ: "🇨🇿", HU: "🇭🇺", HR: "🇭🇷", SK: "🇸🇰",
  SI: "🇸🇮", BG: "🇧🇬", LT: "🇱🇹", LV: "🇱🇻", CY: "🇨🇾",
  LU: "🇱🇺", MT: "🇲🇹",
};

const CPV_CATEGORIES = [
  { value: "all", label: "All CPV codes" },
  { value: "42", label: "42 — Industrial Machinery" },
  { value: "44", label: "44 — Metal Products" },
  { value: "38", label: "38 — Precision Equipment" },
  { value: "34", label: "34 — Transport Components" },
  { value: "35", label: "35 — Defense Equipment" },
  { value: "14", label: "14 — Base Metals" },
  { value: "50", label: "50 — Repair & Maintenance" },
  { value: "19", label: "19 — Plastics & Rubber" },
  { value: "33", label: "33 — Medical Equipment" },
];

const COUNTRIES = [
  { code: "all", name: "All Countries" },
  { code: "DE", name: "Germany" }, { code: "FR", name: "France" },
  { code: "IT", name: "Italy" }, { code: "ES", name: "Spain" },
  { code: "NL", name: "Netherlands" }, { code: "PL", name: "Poland" },
  { code: "BE", name: "Belgium" }, { code: "SE", name: "Sweden" },
  { code: "AT", name: "Austria" }, { code: "DK", name: "Denmark" },
  { code: "FI", name: "Finland" }, { code: "PT", name: "Portugal" },
  { code: "IE", name: "Ireland" }, { code: "CZ", name: "Czechia" },
  { code: "RO", name: "Romania" }, { code: "HU", name: "Hungary" },
  { code: "HR", name: "Croatia" }, { code: "SK", name: "Slovakia" },
  { code: "SI", name: "Slovenia" }, { code: "BG", name: "Bulgaria" },
  { code: "LT", name: "Lithuania" }, { code: "LV", name: "Latvia" },
  { code: "EE", name: "Estonia" }, { code: "CY", name: "Cyprus" },
  { code: "LU", name: "Luxembourg" }, { code: "MT", name: "Malta" },
  { code: "NO", name: "Norway" },
];

const PAGE_SIZE = 30;

// European map coordinates for each country (for SVG map dots)
const COUNTRY_POSITIONS: Record<string, [number, number]> = {
  // [x%, y%] in a simple Europe SVG viewport
  IE: [12, 28], GB: [18, 25], FR: [22, 40], ES: [16, 52], PT: [10, 52],
  DE: [36, 32], NL: [30, 27], BE: [30, 33], LU: [33, 36],
  AT: [42, 38], CH: [34, 40], IT: [40, 50], MT: [42, 62],
  DK: [37, 21], SE: [42, 14], FI: [52, 12], NO: [36, 12],
  PL: [50, 30], CZ: [44, 33], SK: [48, 35], HU: [50, 39],
  HR: [45, 44], SI: [42, 42], RO: [58, 40], BG: [57, 47],
  GR: [52, 56], CY: [62, 60], LT: [56, 23], LV: [58, 20],
  EE: [58, 16],
};

// ─── Main Page Component ──────────────────────────────────────

export default function TenderMonitorPage() {
  const [tenders, setTenders] = useState<Tender[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [stats, setStats] = useState<TenderStats | null>(null);
  const [connectors, setConnectors] = useState<TenderConnector[]>([]);
  const [selectedMapCountry, setSelectedMapCountry] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [filters, setFilters] = useState<TenderFilters>({
    country: "all",
    cpvPrefix: "all",
    valueRange: "all",
    deadline: "all",
    status: "all",
    score: "all",
    search: "",
    relevantOnly: false,
  });

  const supabaseUrl = dataBaseUrl();
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  // ─── API helpers ────────────────────────────────────────────

  const apiGet = useCallback(async (path: string, params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params).toString();
    const resp = await fetchWithAuth(`/api${path}${qs ? "?" + qs : ""}`);
    if (!resp.ok) throw new Error(`API error: ${resp.status}`);
    return resp.json();
  }, []);

  const apiPost = useCallback(async (path: string, body: any) => {
    const resp = await fetchWithAuth(`/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!resp.ok) throw new Error(`API error: ${resp.status}`);
    return resp.json();
  }, []);

  // ─── Fetch data ─────────────────────────────────────────────

  const buildQueryParams = useCallback(() => {
    const params: Record<string, string> = {
      limit: String(PAGE_SIZE),
      offset: String(page * PAGE_SIZE),
    };

    if (filters.country !== "all") params.country = filters.country;
    if (filters.cpvPrefix !== "all") params.cpv_prefix = filters.cpvPrefix;
    if (filters.status !== "all") params.status = filters.status;
    if (filters.relevantOnly) params.relevant_only = "true";
    if (filters.search) params.search = filters.search;

    if (filters.score !== "all") {
      const scoreMap: Record<string, [string, string]> = {
        "80+": ["80", "100"],
        "50-79": ["50", "79"],
        "20-49": ["20", "49"],
        "<20": ["0", "19"],
      };
      if (scoreMap[filters.score]) {
        params.min_score = scoreMap[filters.score][0];
      }
    }

    if (filters.valueRange !== "all") {
      const valueMap: Record<string, [string?, string?]> = {
        "<10k": [undefined, "10000"],
        "10-50k": ["10000", "50000"],
        "50-200k": ["50000", "200000"],
        ">200k": ["200000", undefined],
      };
      const [min, max] = valueMap[filters.valueRange] || [];
      if (min) params.min_value = min;
      if (max) params.max_value = max;
    }

    if (filters.deadline !== "all") {
      const dayMap: Record<string, string> = {
        "7days": "7", "30days": "30", "active": "365",
      };
      if (dayMap[filters.deadline]) params.deadline_within_days = dayMap[filters.deadline];
    }

    if (selectedMapCountry) params.country = selectedMapCountry;

    return params;
  }, [filters, page, selectedMapCountry]);

  const fetchTenders = useCallback(async (resetPage = false) => {
    setLoading(true);
    setError(null);
    if (resetPage) setPage(0);

    try {
      const params = buildQueryParams();
      if (resetPage) params.offset = "0";

      const data = await apiGet("/tenders", params);
      setTenders(data.tenders || []);
      setTotal(data.total || 0);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams, apiGet]);

  const fetchStats = useCallback(async () => {
    try {
      const data = await apiGet("/tenders", { stats_only: "true" });
      setStats(data);
    } catch { /* silent */ }
  }, [apiGet]);

  const fetchConnectors = useCallback(async () => {
    try {
      const data = await apiGet("/connector-status");
      setConnectors(data.connectors || []);
    } catch { /* silent */ }
  }, [apiGet]);

  useEffect(() => {
    fetchTenders(true);
    fetchStats();
    fetchConnectors();
  }, []);

  useEffect(() => {
    fetchTenders(true);
  }, [filters, selectedMapCountry]);

  useEffect(() => {
    if (page > 0) fetchTenders();
  }, [page]);

  // ─── Actions ────────────────────────────────────────────────

  const triggerScan = async (countryCode: string) => {
    setScanning(countryCode);
    try {
      const result = await apiPost("/tender-scan", { country_code: countryCode });
      const scanErrors = result.errors || [];
      let message = `Scan complete: ${result.tenders_found || 0} found, ${result.tenders_new || 0} new, ${result.tenders_relevant || 0} relevant.`;
      if (scanErrors.length > 0) {
        message += `\n\nWarnings (${scanErrors.length}):\n` + scanErrors.slice(0, 5).map((e: string) => `- ${e}`).join('\n');
        if (scanErrors.length > 5) {
          message += `\n...and ${scanErrors.length - 5} more`;
        }
      }
      alert(message);
      fetchTenders(true);
      fetchStats();
      fetchConnectors();
    } catch (err: any) {
      alert(`Scan failed: ${err.message}`);
    } finally {
      setScanning(null);
    }
  };

  const updateTenderStatus = async (id: string, status: string) => {
    try {
      await fetchWithAuth("/api/tenders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      setTenders(prev => prev.map(t => t.id === id ? { ...t, status: status as any } : t));
    } catch { /* silent */ }
  };

  const exportCsv = () => {
    const params = buildQueryParams();
    delete (params as any).limit;
    delete (params as any).offset;
    const qs = new URLSearchParams(params).toString();
    const fallbackName = `micronshub-tenders-${new Date().toISOString().slice(0, 10)}.csv`;
    downloadWithAuth(`/api/tenders?export=csv${qs ? "&" + qs : ""}`, fallbackName).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Export failed");
    });
  };

  const handleFilterChange = (key: keyof TenderFilters, value: string | boolean) => {
    setFilters(prev => ({ ...prev, [key]: value }));
  };

  // ─── Score badge ─────────────────────────────────────────────

  const getScoreBadge = (score: number) => {
    if (score >= 70) return <Badge className="rounded-full bg-mh-ok font-mono text-xs text-white hover:bg-mh-ok">{score}</Badge>;
    if (score >= 40) return <Badge className="rounded-full bg-mh-warn font-mono text-xs text-white hover:bg-mh-warn">{score}</Badge>;
    return <Badge variant="secondary" className="rounded-full bg-mh-desk font-mono text-xs text-mh-slate">{score}</Badge>;
  };

  const getHealthColor = (health: string) => {
    switch (health) {
      case "healthy": return "text-mh-ok";
      case "warning": return "text-mh-warn";
      case "error": case "stale": return "text-mh-problem";
      default: return "text-[#64748B]";
    }
  };

  const getHealthIcon = (health: string) => {
    const cls = "h-4 w-4";
    switch (health) {
      case "healthy": return <CheckCircle className={cls} aria-label="Healthy" />;
      case "warning": return <AlertTriangle className={cls} aria-label="Warning" />;
      case "error": return <XCircle className={cls} aria-label="Error" />;
      case "stale": return <Clock className={cls} aria-label="Stale" />;
      case "never_scanned": return <Hourglass className={cls} aria-label="Never scanned" />;
      default: return <Circle className={cls} aria-label="Unknown" />;
    }
  };

  // ─── Render ──────────────────────────────────────────────────

  return (
    <PersistentDashboardLayout>
      <div className="space-y-4">

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-extrabold tracking-[-0.02em] text-mh-graphite">
              <span className="grid h-10 w-10 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><Globe className="h-5 w-5" /></span>
              Tender Monitor
            </h1>
            <p className="mt-1 text-mh-muted">
              National procurement portals across 26 EU/EEA countries
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="h-10 rounded-lg font-bold" onClick={() => { fetchTenders(true); fetchStats(); fetchConnectors(); }}>
              <RefreshCw className="h-4 w-4 mr-1" />
              Refresh
            </Button>
            <Button variant="outline" size="sm" className="h-10 rounded-lg font-bold" onClick={exportCsv}>
              <Download className="h-4 w-4 mr-1" />
              Export CSV
            </Button>
          </div>
        </div>

        {/* Stats Bar */}
        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            {[
              { label: "Total", value: stats.total, color: "text-mh-graphite" },
              { label: "Relevant", value: stats.relevant, color: "text-mh-ok" },
              { label: "This Week", value: stats.thisWeek, color: "text-mh-teal" },
              { label: "Active", value: stats.active, color: "text-mh-warn" },
              { label: "New Today", value: stats.newToday, color: "text-[#5B21B6]" },
            ].map(({ label, value, color }) => (
              <Card key={label} className="rounded-[10px] border-mh-rule shadow-none">
                <CardContent className="flex flex-col-reverse gap-2 p-4">
                  <div className={`font-mono text-[26px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums ${color}`}>{value.toLocaleString()}</div>
                  <div className="text-[12.5px] font-bold uppercase tracking-[0.05em] text-mh-muted">{label}</div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Europe Map */}
        <Card className="rounded-[10px] border-mh-rule shadow-none">
          <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
            <CardTitle className="flex items-center gap-2 text-[15px] font-bold tracking-normal text-mh-graphite">
              <MapPin className="h-4 w-4 text-mh-teal" aria-hidden="true" />
              European Tender Map
              {selectedMapCountry && (
                <Button variant="ghost" size="sm" className="h-5 text-xs ml-auto"
                  onClick={() => setSelectedMapCountry(null)}>
                  Clear filter <X aria-hidden="true" className="ml-1 h-3 w-3" />
                </Button>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 sm:p-5">
            <div className="relative overflow-hidden rounded-lg border border-mh-rule bg-mh-paper" style={{ paddingTop: "50%" }}>
              <svg
                className="absolute inset-0 w-full h-full"
                viewBox="0 0 100 70"
                preserveAspectRatio="xMidYMid meet"
              >
                {/* Background */}
                <rect width="100" height="70" fill="#F8FAFC" rx="4" />

                {/* Country dots */}
                {Object.entries(COUNTRY_POSITIONS).map(([code, [x, y]]) => {
                  const count = stats?.byCountry[code] || 0;
                  const isSelected = selectedMapCountry === code;
                  const r = count > 10 ? 2.5 : count > 5 ? 2 : count > 0 ? 1.5 : 1;
                  const fill = count > 0
                    ? (count > 10 ? "#047857" : "#B45309")
                    : "#94A3B8";

                  return (
                    <g
                      key={code}
                      onClick={() => setSelectedMapCountry(isSelected ? null : code)}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={x} cy={y} r={r + 1}
                        fill={isSelected ? "white" : "transparent"}
                        opacity={0.5}
                      />
                      <circle
                        cx={x} cy={y} r={r}
                        fill={fill}
                        stroke={isSelected ? "white" : "transparent"}
                        strokeWidth={0.4}
                        opacity={code === selectedMapCountry ? 1 : 0.8}
                      />
                      {count > 0 && (
                        <title>{COUNTRY_FLAGS[code] || code} {code}: {count} relevant tenders</title>
                      )}
                      <text
                        x={x} y={y + 3.5}
                        textAnchor="middle"
                        fontSize="1.8"
                        fill="#334155"
                        fontFamily="var(--mh-mono)"
                        opacity={0.7}
                      >
                        {code}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
            <p className="text-xs text-mh-muted mt-2 text-center">
              <span aria-hidden="true" className="mr-1 inline-block h-2 w-2 rounded-full bg-[#047857] align-middle" />&gt;10 relevant
              <span aria-hidden="true" className="ml-3 mr-1 inline-block h-2 w-2 rounded-full bg-[#B45309] align-middle" />1-10 relevant
              <span aria-hidden="true" className="ml-3 mr-1 inline-block h-2 w-2 rounded-full bg-[#94A3B8] align-middle" />none — Click a country to filter
            </p>
          </CardContent>
        </Card>

        {/* Filters */}
        <Card className="rounded-[10px] border-mh-rule shadow-none">
          <CardContent className="p-3 sm:p-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-3">
              <Select value={filters.country} onValueChange={v => handleFilterChange("country", v)}>
                <SelectTrigger className="h-10 rounded-lg text-xs">
                  <SelectValue placeholder="Country" />
                </SelectTrigger>
                <SelectContent>
                  {COUNTRIES.map(c => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.code !== "all" ? COUNTRY_FLAGS[c.code] : ""} {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={filters.cpvPrefix} onValueChange={v => handleFilterChange("cpvPrefix", v)}>
                <SelectTrigger className="h-10 rounded-lg text-xs">
                  <SelectValue placeholder="CPV" />
                </SelectTrigger>
                <SelectContent>
                  {CPV_CATEGORIES.map(c => (
                    <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={filters.valueRange} onValueChange={v => handleFilterChange("valueRange", v)}>
                <SelectTrigger className="h-10 rounded-lg text-xs">
                  <SelectValue placeholder="Value" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any value</SelectItem>
                  <SelectItem value="<10k">&lt;€10K</SelectItem>
                  <SelectItem value="10-50k">€10K–50K</SelectItem>
                  <SelectItem value="50-200k">€50K–200K (sweet spot)</SelectItem>
                  <SelectItem value=">200k">&gt;€200K</SelectItem>
                </SelectContent>
              </Select>

              <Select value={filters.deadline} onValueChange={v => handleFilterChange("deadline", v)}>
                <SelectTrigger className="h-10 rounded-lg text-xs">
                  <SelectValue placeholder="Deadline" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any deadline</SelectItem>
                  <SelectItem value="7days">Next 7 days</SelectItem>
                  <SelectItem value="30days">Next 30 days</SelectItem>
                  <SelectItem value="active">Active only</SelectItem>
                </SelectContent>
              </Select>

              <Select value={filters.status} onValueChange={v => handleFilterChange("status", v)}>
                <SelectTrigger className="h-10 rounded-lg text-xs">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="new">New</SelectItem>
                  <SelectItem value="reviewed">Reviewed</SelectItem>
                  <SelectItem value="interested">Interested</SelectItem>
                  <SelectItem value="bidding">Bidding</SelectItem>
                  <SelectItem value="won">Won</SelectItem>
                  <SelectItem value="lost">Lost</SelectItem>
                  <SelectItem value="not_relevant">Not Relevant</SelectItem>
                </SelectContent>
              </Select>

              <Select value={filters.score} onValueChange={v => handleFilterChange("score", v)}>
                <SelectTrigger className="h-10 rounded-lg text-xs">
                  <SelectValue placeholder="Score" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any score</SelectItem>
                  <SelectItem value="80+">High (80+)</SelectItem>
                  <SelectItem value="50-79">Medium (50-79)</SelectItem>
                  <SelectItem value="20-49">Low (20-49)</SelectItem>
                  <SelectItem value="<20">Unscored (&lt;20)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-wrap gap-2">
              <div className="relative min-w-0 flex-1 basis-60">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mh-muted" aria-hidden="true" />
                <Input
                  placeholder="Search titles, buyers, descriptions..."
                  value={filters.search}
                  onChange={e => handleFilterChange("search", e.target.value)}
                  className="h-10 rounded-lg pl-9 text-sm"
                />
              </div>
              <Button
                variant={filters.relevantOnly ? "default" : "outline"}
                size="sm"
                className="h-10 rounded-lg text-xs font-bold"
                onClick={() => handleFilterChange("relevantOnly", !filters.relevantOnly)}
              >
                {filters.relevantOnly ? <CheckCircle className="h-3 w-3 mr-1" /> : <Circle className="h-3 w-3 mr-1" />}
                Relevant only
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Tender Table */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono text-sm text-mh-muted">
              {loading ? "Loading..." : `${total.toLocaleString()} tenders`}
              {selectedMapCountry && ` in ${COUNTRY_FLAGS[selectedMapCountry]} ${selectedMapCountry}`}
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline" size="sm" className="h-8 rounded-lg text-xs font-semibold"
                disabled={page === 0}
                onClick={() => setPage(p => Math.max(0, p - 1))}
              >
                ← Prev
              </Button>
              <span className="font-mono text-xs text-mh-muted">Page {page + 1}</span>
              <Button
                variant="outline" size="sm" className="h-8 rounded-lg text-xs font-semibold"
                disabled={tenders.length < PAGE_SIZE}
                onClick={() => setPage(p => p + 1)}
              >
                Next →
              </Button>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 text-mh-problem text-sm p-3 bg-[#FEF2F2] rounded-md">
              <AlertCircle className="h-4 w-4" />
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-mh-teal" aria-hidden="true" />
            </div>
          ) : tenders.length === 0 ? (
            <Card className="rounded-[10px] border-mh-rule shadow-none">
              <CardContent className="py-12 text-center text-mh-muted">
                <span className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><Globe className="h-6 w-6" /></span>
                <p>No tenders found.</p>
                <p className="text-sm mt-1">Try adjusting your filters or trigger a scan below.</p>
              </CardContent>
            </Card>
          ) : (
            tenders.map(tender => (
              <TenderRow
                key={tender.id}
                tender={tender}
                expanded={expandedId === tender.id}
                onToggle={() => setExpandedId(expandedId === tender.id ? null : tender.id)}
                onStatusChange={updateTenderStatus}
                getScoreBadge={getScoreBadge}
              />
            ))
          )}
        </div>

        {/* Connector Status */}
        <Card className="rounded-[10px] border-mh-rule shadow-none">
          <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
            <CardTitle className="flex items-center gap-2 text-[15px] font-bold tracking-normal text-mh-graphite">
              <Globe className="h-4 w-4 text-mh-teal" aria-hidden="true" />
              Country Connector Status
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 sm:p-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {connectors.map(c => {
                const health = (c as any).health || "unknown";
                const lastScan = c.last_scan_at
                  ? `${Math.round((Date.now() - new Date(c.last_scan_at).getTime()) / 3600000)}h ago`
                  : "Never";

                return (
                  <div key={c.country_code} className="flex items-center justify-between rounded-lg border border-mh-rule bg-mh-paper p-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-base">{COUNTRY_FLAGS[c.country_code] || "🌐"}</span>
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-mh-graphite">{c.portal_name}</div>
                        <div className="font-mono text-mh-muted">{lastScan} · {c.last_scan_count || 0} found</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={`inline-flex ${getHealthColor(health)}`}>{getHealthIcon(health)}</span>
                      <Button
                        variant="ghost" size="sm"
                        className="h-8 rounded-lg px-2.5 text-xs font-bold text-mh-teal hover:bg-mh-tint"
                        disabled={scanning === c.country_code}
                        onClick={() => triggerScan(c.country_code)}
                      >
                        {scanning === c.country_code
                          ? <Loader2 className="h-3 w-3 animate-spin" />
                          : "Scan"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

      </div>
    </PersistentDashboardLayout>
  );
}

// ─── Tender Row Component ─────────────────────────────────────

interface TenderRowProps {
  tender: Tender;
  expanded: boolean;
  onToggle: () => void;
  onStatusChange: (id: string, status: string) => void;
  getScoreBadge: (score: number) => React.ReactNode;
}

function TenderRow({ tender, expanded, onToggle, onStatusChange, getScoreBadge }: TenderRowProps) {
  const flag = COUNTRY_FLAGS[tender.country_code] || "🌐";
  const deadline = tender.submission_deadline
    ? new Date(tender.submission_deadline).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    : null;
  const isExpired = tender.submission_deadline && new Date(tender.submission_deadline) < new Date();
  const value = tender.estimated_value_eur
    ? `€${Math.round(tender.estimated_value_eur).toLocaleString()}`
    : null;

  const statusColors: Record<string, string> = {
    new: "bg-mh-tint text-mh-teal",
    reviewed: "bg-mh-desk text-mh-slate",
    interested: "bg-[#ECFDF5] text-mh-ok",
    bidding: "bg-[#F5F3FF] text-[#5B21B6]",
    won: "bg-[#ECFDF5] text-mh-ok",
    lost: "bg-[#FEF2F2] text-mh-problem",
    not_relevant: "bg-mh-paper text-[#64748B]",
    expired: "bg-[#FFFBEB] text-mh-warn",
  };

  return (
    <Card className={`rounded-[10px] shadow-none transition-[border-color,box-shadow] duration-200 hover:border-mh-teal hover:shadow-[0_10px_30px_-14px_rgba(3,105,161,0.35)] ${tender.relevance_score >= 70 ? "border-[#A7F3D0]" : "border-mh-rule"}`}>
      <CardContent className="p-4">
        {/* Row summary */}
        <div
          className="flex items-start gap-3 cursor-pointer"
          onClick={onToggle}
        >
          <div className="text-xl shrink-0 mt-0.5">{flag}</div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start gap-2 flex-wrap">
              {getScoreBadge(tender.relevance_score)}
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${statusColors[tender.status] || "bg-mh-desk"}`}>
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                {tender.status}
              </span>
              {tender.is_relevant && (
                <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-bold text-mh-ok">relevant</span>
              )}
            </div>
            <p className="mt-1.5 line-clamp-2 text-[15px] font-bold leading-snug text-mh-graphite">{tender.title}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-mh-muted">
              {tender.buyer_name && (
                <span className="flex items-center gap-1">
                  <Building className="h-3 w-3" />
                  {tender.buyer_name.substring(0, 50)}
                </span>
              )}
              {value && (
                <span className="flex items-center gap-1 font-mono text-mh-slate">
                  <DollarSign className="h-3 w-3" aria-hidden="true" />
                  {value}
                </span>
              )}
              {deadline && (
                <span className={`flex items-center gap-1 font-mono ${isExpired ? "text-mh-problem" : ""}`}>
                  <Clock className="h-3 w-3" />
                  {deadline}
                  {isExpired && " (expired)"}
                </span>
              )}
              {(tender.cpv_codes || []).length > 0 && (
                <span className="flex items-center gap-1 font-mono">
                  <Tag className="h-3 w-3" aria-hidden="true" />
                  {tender.cpv_codes!.slice(0, 2).join(", ")}
                </span>
              )}
            </div>
          </div>
          <div className="shrink-0 text-mh-muted">
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </div>
        </div>

        {/* Expanded detail */}
        {expanded && (
          <div className="mt-3 space-y-3 border-t border-mh-rule pt-3">
            {tender.description && (
              <p className="text-sm text-mh-slate">{tender.description.substring(0, 500)}</p>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-mh-slate">
              {tender.portal_name && (
                <div><span className="font-bold text-mh-graphite">Portal:</span> {tender.portal_name}</div>
              )}
              {tender.procedure_type && (
                <div><span className="font-bold text-mh-graphite">Procedure:</span> {tender.procedure_type}</div>
              )}
              {tender.nature_of_contract && (
                <div><span className="font-bold text-mh-graphite">Nature:</span> {tender.nature_of_contract}</div>
              )}
              {tender.place_of_performance && (
                <div><span className="font-bold text-mh-graphite">Place:</span> {tender.place_of_performance}</div>
              )}
              {tender.nuts_code && (
                <div><span className="font-bold text-mh-graphite">NUTS:</span> {tender.nuts_code}</div>
              )}
              {tender.publication_date && (
                <div><span className="font-bold text-mh-graphite">Published:</span> {new Date(tender.publication_date).toLocaleDateString("en-GB")}</div>
              )}
            </div>

            {(tender.matched_keywords || []).length > 0 && (
              <div className="flex flex-wrap gap-1">
                <span className="text-xs font-bold text-mh-muted">Keywords:</span>
                {tender.matched_keywords!.slice(0, 8).map(kw => (
                  <span key={kw} className="rounded-full bg-mh-tint px-2 py-0.5 text-xs font-semibold text-mh-teal">{kw}</span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {tender.portal_url && (
                <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs font-semibold" asChild>
                  <a href={tender.portal_url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-3 w-3 mr-1" />
                    View on Portal
                  </a>
                </Button>
              )}
              {tender.status !== "interested" && (
                <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs font-semibold text-mh-ok border-[#A7F3D0]"
                  onClick={() => onStatusChange(tender.id, "interested")}>
                  <Star aria-hidden="true" className="mr-1 h-3 w-3" />Interested
                </Button>
              )}
              {tender.status !== "bidding" && (
                <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs font-semibold text-[#5B21B6] border-[#DDD6FE]"
                  onClick={() => onStatusChange(tender.id, "bidding")}>
                  <PencilLine aria-hidden="true" className="mr-1 h-3 w-3" />Bidding
                </Button>
              )}
              {tender.status !== "reviewed" && (
                <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs font-semibold"
                  onClick={() => onStatusChange(tender.id, "reviewed")}>
                  <Eye aria-hidden="true" className="mr-1 h-3 w-3" />Reviewed
                </Button>
              )}
              {tender.status !== "not_relevant" && (
                <Button variant="ghost" size="sm" className="h-8 rounded-lg text-xs font-semibold text-mh-muted"
                  onClick={() => onStatusChange(tender.id, "not_relevant")}>
                  Dismiss
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
