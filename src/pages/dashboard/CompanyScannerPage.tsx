import React, { useState, useCallback, useEffect } from "react";
import PersistentDashboardLayout from "@/components/dashboard/PersistentDashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import {
  Globe,
  Phone,
  Mail,
  Loader2,
  Search,
  Download,
  RefreshCw,
  Building2,
  MapPin,
  ExternalLink,
  AlertCircle,
  CheckCircle,
  Clock,
  Bookmark,
  Scan,
  Users,
  Trash2,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { fetchWithAuth } from "@/utils/apiAuth";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────
interface CompanyLead {
  id: string;
  source: string;
  source_url: string;
  search_url?: string;
  search_query?: string;
  search_country?: string;
  company_name: string;
  description?: string;
  country?: string;
  city?: string;
  full_address?: string;
  website_url?: string;
  phone?: string;
  email?: string;
  scraped_emails?: string[];
  email_scrape_status: string;
  employee_count?: string;
  year_established?: string;
  industry_tags?: string[];
  products_services?: string[];
  certifications?: string[];
  outreach_status: string;
  outreach_notes?: string;
  created_at: string;
}

interface SavedSearch {
  id: number;
  name: string;
  source: string;
  search_url: string;
  keyword?: string;
  country?: string;
  max_pages: number;
  is_active: boolean;
  last_run_at?: string;
  last_run_count?: number;
  created_at: string;
}

interface ScanState {
  running: boolean;
  currentPage: number;
  totalPages: number;
  companiesFound: number;
  companiesNew: number;
  errors: string[];
  phase: "idle" | "scanning" | "enriching" | "done";
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────
function detectSource(url: string): "europages" | "wlw" | "unknown" {
  const lower = url.toLowerCase();
  if (lower.includes("europages.")) return "europages";
  if (lower.includes("wlw.com") || lower.includes("wlw.de") || lower.includes("wlw.at")) return "wlw";
  return "unknown";
}

function extractMeta(url: string, source: string) {
  let keyword = "";
  let country = "";
  if (source === "europages") {
    const m = url.match(/\/companies\/(?:([^/]+?)\/)?([^/]+?)(?:\.html|\/p-\d+|$)/i);
    if (m) {
      if (m[2]) keyword = decodeURIComponent(m[2]).replace(/-/g, " ");
      if (m[1] && !m[1].startsWith("p-")) country = m[1];
    }
  } else if (source === "wlw") {
    const kwM = url.match(/\/(?:en|de)\/(?:search|suche)\/([^/?#]+)/i);
    const cM = url.match(/\/country\/([^/?#]+)/i);
    if (kwM) keyword = decodeURIComponent(kwM[1]).replace(/-/g, " ");
    if (cM) country = cM[1];
  }
  return { keyword: keyword.trim(), country: country.trim() };
}

function buildPageUrl(baseUrl: string, page: number, source: string): string {
  if (page === 1) return baseUrl;

  if (source === "europages") {
    // Strip any existing page token: /p-N.html, /p-N, or ?page=N
    let cleaned = baseUrl
      .replace(/\/p-\d+\.html/i, "")
      .replace(/\/p-\d+/i, "")
      .replace(/[?&]page=\d+/i, "");
    // Remove trailing .html so we can append /p-N.html cleanly
    cleaned = cleaned.replace(/\.html$/i, "");
    // Remove trailing slash
    cleaned = cleaned.replace(/\/+$/, "");
    return `${cleaned}/p-${page}.html`;
  }

  if (source === "wlw") {
    let cleaned = baseUrl.replace(/\/page\/\d+/, "").replace(/\/+$/, "");
    return `${cleaned}/page/${page}`;
  }

  return baseUrl;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// Redesign: underline tabs as in the dashboard shell.
const TABS_LIST = "h-auto max-w-full justify-start overflow-x-auto rounded-none border-b border-mh-rule bg-transparent p-0";
const TAB_CLASS = "min-h-[44px] rounded-none border-b-2 border-transparent bg-transparent px-3.5 font-semibold text-mh-muted shadow-none data-[state=active]:border-mh-teal data-[state=active]:bg-transparent data-[state=active]:text-mh-graphite data-[state=active]:shadow-none";

const STATUS_COLORS: Record<string, string> = {
  new: "bg-mh-desk text-mh-slate",
  email_found: "bg-mh-tint text-mh-teal",
  contacted: "bg-[#FFFBEB] text-[#92400E]",
  responded: "bg-[#FFFBEB] text-mh-warn",
  converted: "bg-[#ECFDF5] text-mh-ok",
  not_relevant: "bg-[#FEF2F2] text-mh-problem",
};

const EMAIL_STATUS_COLORS: Record<string, string> = {
  pending: "bg-mh-desk text-mh-muted",
  scraped: "bg-[#ECFDF5] text-mh-ok",
  no_emails: "bg-[#FFFBEB] text-[#92400E]",
  failed: "bg-[#FEF2F2] text-mh-problem",
};

// ─────────────────────────────────────────────
// Main Page Component
// ─────────────────────────────────────────────
export default function CompanyScannerPage() {
  const [scanUrl, setScanUrl] = useState("");
  const [maxPages, setMaxPages] = useState(3);
  const [enrichProfiles, setEnrichProfiles] = useState(true);
  const [scan, setScan] = useState<ScanState>({
    running: false,
    currentPage: 0,
    totalPages: 0,
    companiesFound: 0,
    companiesNew: 0,
    errors: [],
    phase: "idle",
  });

  const [companies, setCompanies] = useState<CompanyLead[]>([]);
  const [totalCompanies, setTotalCompanies] = useState(0);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({
    source: "all",
    country: "",
    outreachStatus: "all",
    emailStatus: "all",
    search: "",
  });

  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [saveName, setSaveName] = useState("");
  const [savingSearch, setSavingSearch] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [enrichingIds, setEnrichingIds] = useState<Set<string>>(new Set());
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteMode, setDeleteMode] = useState<"selected" | "all">("selected");
  const [deleting, setDeleting] = useState(false);

  // Detect source from URL
  const detectedSource = detectSource(scanUrl);
  const { keyword, country } = scanUrl ? extractMeta(scanUrl, detectedSource) : { keyword: "", country: "" };

  // ─── Fetch companies from Supabase ───
  const fetchCompanies = useCallback(async (resetPage = false) => {
    setLoading(true);
    const currentPage = resetPage ? 0 : page;
    if (resetPage) setPage(0);

    let query = supabase
      .from("company_leads")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(currentPage * pageSize, (currentPage + 1) * pageSize - 1);

    if (filters.source !== "all") query = query.eq("source", filters.source);
    if (filters.outreachStatus !== "all") query = query.eq("outreach_status", filters.outreachStatus);
    if (filters.emailStatus !== "all") query = query.eq("email_scrape_status", filters.emailStatus);
    if (filters.country) query = query.ilike("country", `%${filters.country}%`);
    if (filters.search) query = query.ilike("company_name", `%${filters.search}%`);

    const { data, count, error } = await query;
    if (!error) {
      setCompanies((data as CompanyLead[]) || []);
      setTotalCompanies(count || 0);
    }
    setLoading(false);
  }, [page, pageSize, filters]);

  useEffect(() => {
    fetchCompanies();
  }, [fetchCompanies]);

  // ─── Fetch saved searches ───
  const fetchSavedSearches = useCallback(async () => {
    const { data } = await supabase
      .from("saved_searches")
      .select("*")
      .order("created_at", { ascending: false });
    setSavedSearches((data as SavedSearch[]) || []);
  }, []);

  useEffect(() => {
    fetchSavedSearches();
  }, [fetchSavedSearches]);

  // ─── Stats ───
  const [stats, setStats] = useState({ total: 0, withEmail: 0, pendingEnrich: 0, contacted: 0 });
  useEffect(() => {
    (async () => {
      const [total, withEmail, pendingEnrich, contacted] = await Promise.all([
        supabase.from("company_leads").select("id", { count: "exact", head: true }),
        supabase.from("company_leads").select("id", { count: "exact", head: true }).not("website_url", "is", null).eq("email_scrape_status", "scraped"),
        supabase.from("company_leads").select("id", { count: "exact", head: true }).eq("email_scrape_status", "pending").not("website_url", "is", null),
        supabase.from("company_leads").select("id", { count: "exact", head: true }).in("outreach_status", ["contacted", "responded", "converted"]),
      ]);
      setStats({
        total: total.count || 0,
        withEmail: withEmail.count || 0,
        pendingEnrich: pendingEnrich.count || 0,
        contacted: contacted.count || 0,
      });
    })();
  }, [companies]);

  // ─── Main Scan ───
  const handleScan = async () => {
    if (!scanUrl || detectedSource === "unknown") return;

    setScan({ running: true, currentPage: 0, totalPages: maxPages, companiesFound: 0, companiesNew: 0, errors: [], phase: "scanning" });
    setSelectedIds(new Set());

    let totalFound = 0;
    let totalNew = 0;
    const allErrors: string[] = [];

    for (let pg = 1; pg <= maxPages; pg++) {
      const pageUrl = buildPageUrl(scanUrl, pg, detectedSource);
      setScan(s => ({ ...s, currentPage: pg }));

      try {
        const resp = await fetchWithAuth("/api/scan-directory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: pageUrl, source: detectedSource }),
        });

        if (!resp.ok) {
          const err = await resp.json().catch(() => ({ error: `HTTP ${resp.status}` }));
          allErrors.push(`Page ${pg}: ${err.error || "unknown error"}`);
          if (resp.status === 429 || resp.status === 403) break;
          continue;
        }

        const data = await resp.json();
        const pageCompanies = data.companies || [];

        if (pageCompanies.length === 0) break;

        totalFound += pageCompanies.length;

        // Store in Supabase (upsert by source + source_url to dedup)
        const { data: upserted, error: upsertErr } = await supabase
          .from("company_leads")
          .upsert(pageCompanies, { onConflict: "source,source_url", ignoreDuplicates: false })
          .select("id");

        if (upsertErr) {
          allErrors.push(`Page ${pg} DB: ${upsertErr.message}`);
        } else {
          totalNew += upserted?.length || 0;
        }

        setScan(s => ({ ...s, companiesFound: totalFound, companiesNew: totalNew }));

        // Check if there's a next page
        if (!data.hasNextPage) break;

        // Rate limit between pages
        const delayMs = detectedSource === "wlw" ? 4000 : 2500;
        await sleep(delayMs);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        allErrors.push(`Page ${pg}: ${message}`);
      }
    }

    // Profile enrichment phase (website URL)
    if (enrichProfiles && totalNew > 0) {
      setScan(s => ({ ...s, phase: "enriching" }));

      // Get companies without website_url from this scan
      const { data: toEnrich } = await supabase
        .from("company_leads")
        .select("id, source_url, source")
        .eq("source", detectedSource)
        .is("website_url", null)
        .order("created_at", { ascending: false })
        .limit(Math.min(totalNew, 20)); // Limit to avoid timeout

      if (toEnrich && toEnrich.length > 0) {
        for (const c of toEnrich) {
          try {
            const resp = await fetchWithAuth("/api/scrape-company-profile", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ url: c.source_url, source: c.source }),
            });

            if (resp.ok) {
              const details = await resp.json();
              const updates: Record<string, unknown> = {};
              if (details.website_url) updates.website_url = details.website_url;
              if (details.phone) updates.phone = details.phone;
              if (details.email) updates.email = details.email;
              if (details.description) updates.description = details.description;
              if (details.employee_count) updates.employee_count = details.employee_count;
              if (details.country) updates.country = details.country;
              if (details.city) updates.city = details.city;
              if (details.full_address) updates.full_address = details.full_address;
              if (details.industry_tags?.length) updates.industry_tags = details.industry_tags;
              if (details.certifications?.length) updates.certifications = details.certifications;
              if (details.contact_persons?.length) updates.contact_persons = details.contact_persons;
              if (details.company_name && details.company_name !== "Unknown") updates.company_name = details.company_name;

              if (Object.keys(updates).length > 0) {
                await supabase.from("company_leads").update(updates).eq("id", c.id);
              }
            }
          } catch (_) { /* skip single profile errors */ }

          await sleep(detectedSource === "wlw" ? 3500 : 2000);
        }
      }
    }

    setScan(s => ({ ...s, running: false, phase: "done", errors: allErrors }));
    fetchCompanies(true);
  };

  // ─── Enrich single company emails ───
  const handleEnrichEmails = async (company: CompanyLead) => {
    if (!company.website_url) return;
    setEnrichingIds(prev => new Set(prev).add(company.id));

    try {
      const resp = await fetchWithAuth("/api/scrape-website", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls: [company.website_url] }),
      });

      if (resp.ok) {
        const data = await resp.json();
        const result = data.results?.[0];
        const emails = result?.emails || [];

        await supabase.from("company_leads").update({
          scraped_emails: emails,
          email_scrape_status: emails.length > 0 ? "scraped" : "no_emails",
          email_scraped_at: new Date().toISOString(),
          outreach_status: emails.length > 0 ? "email_found" : company.outreach_status,
        }).eq("id", company.id);

        fetchCompanies();
      }
    } catch (_) { /* ignore */ } finally {
      setEnrichingIds(prev => {
        const next = new Set(prev);
        next.delete(company.id);
        return next;
      });
    }
  };

  // ─── Bulk enrich selected ───
  const handleBulkEnrich = async () => {
    const toEnrich = companies.filter(c => selectedIds.has(c.id) && c.website_url);
    for (const c of toEnrich) {
      await handleEnrichEmails(c);
      await sleep(1500);
    }
  };

  // ─── Update outreach status ───
  const handleStatusChange = async (id: string, status: string) => {
    await supabase.from("company_leads").update({ outreach_status: status }).eq("id", id);
    fetchCompanies();
  };

  // ─── Save search ───
  const handleSaveSearch = async () => {
    if (!scanUrl || !saveName || detectedSource === "unknown") return;
    setSavingSearch(true);
    await supabase.from("saved_searches").insert({
      name: saveName,
      source: detectedSource,
      search_url: scanUrl,
      keyword,
      country,
      max_pages: maxPages,
    });
    setSaveName("");
    setSavingSearch(false);
    fetchSavedSearches();
  };

  // ─── Excel Export ───
  const handleExport = () => {
    const rows = companies.filter(c => selectedIds.size === 0 || selectedIds.has(c.id));
    const data = rows.map(c => ({
      "Company Name": c.company_name || "",
      "Website URL": c.website_url || "",
      "Email": c.email || (c.scraped_emails?.[0] || ""),
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    // Auto-width columns
    ws["!cols"] = [{ wch: 40 }, { wch: 50 }, { wch: 40 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Companies");
    XLSX.writeFile(wb, `company-leads-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // ─── Delete ───
  const handleDelete = async () => {
    setDeleting(true);
    try {
      if (deleteMode === "selected" && selectedIds.size > 0) {
        const { error } = await supabase
          .from("company_leads")
          .delete()
          .in("id", [...selectedIds]);
        if (!error) setSelectedIds(new Set());
      } else if (deleteMode === "all") {
        let query = supabase.from("company_leads").delete();
        if (filters.source !== "all") query = query.eq("source", filters.source);
        if (filters.outreachStatus !== "all") query = query.eq("outreach_status", filters.outreachStatus);
        if (filters.emailStatus !== "all") query = query.eq("email_scrape_status", filters.emailStatus);
        if (filters.country) query = query.ilike("country", `%${filters.country}%`);
        if (filters.search) query = query.ilike("company_name", `%${filters.search}%`);
        // Supabase delete requires at least one filter or .neq for safety
        if (filters.source === "all" && filters.outreachStatus === "all" && filters.emailStatus === "all" && !filters.country && !filters.search) {
          query = query.neq("id", "00000000-0000-0000-0000-000000000000");
        }
        await query;
        setSelectedIds(new Set());
      }
      fetchCompanies(true);
    } catch (err) {
      console.error("Delete failed:", err);
    }
    setDeleting(false);
    setDeleteDialogOpen(false);
  };

  // ─── Toggle select ───
  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === companies.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(companies.map(c => c.id)));
    }
  };

  const scanProgress = scan.totalPages > 0 ? (scan.currentPage / scan.totalPages) * 100 : 0;

  return (
    <PersistentDashboardLayout>
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-end justify-between">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-extrabold tracking-[-0.02em] text-mh-graphite">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><Scan className="h-5 w-5" /></span>
              Company Scanner
            </h1>
            <p className="mt-1 text-mh-muted">
              Scan Europages & wlw for potential customers. Paste a search results URL to begin.
            </p>
          </div>
        </div>

        {/* Scan Input */}
        <Card className="rounded-[10px] border-mh-rule shadow-none">
          <CardContent className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={scanUrl}
                onChange={e => setScanUrl(e.target.value)}
                placeholder="Paste Europages or wlw search URL... e.g. https://www.europages.co.uk/companies/germany/robotics.html"
                className="h-11 flex-1 rounded-lg font-mono text-sm"
                disabled={scan.running}
              />
              <Button onClick={handleScan} disabled={scan.running || !scanUrl || detectedSource === "unknown"} className="h-11 shrink-0 gap-2 rounded-lg bg-mh-teal px-5 font-bold text-white hover:bg-[#075985]">
                {scan.running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scan className="h-4 w-4" />}
                {scan.running ? "Scanning..." : "Scan"}
              </Button>
            </div>

            {/* Source detection & options */}
            <div className="flex flex-wrap items-center gap-4 text-sm">
              {scanUrl && (
                <div className="flex items-center gap-2">
                  <span className="text-mh-muted">Detected:</span>
                  {detectedSource === "unknown" ? (
                    <Badge variant="destructive">Unknown source</Badge>
                  ) : (
                    <Badge className="rounded-full bg-[#ECFDF5] text-mh-ok hover:bg-[#ECFDF5]">
                      {detectedSource === "europages" ? "Europages" : "wlw"}{keyword ? ` · "${keyword}"` : ""}{country ? ` · ${country}` : ""}
                    </Badge>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2">
                <span className="text-mh-muted">Max pages:</span>
                <Select value={String(maxPages)} onValueChange={v => setMaxPages(Number(v))} disabled={scan.running}>
                  <SelectTrigger className="h-10 w-20 rounded-lg font-mono">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[1, 2, 3, 5, 10].map(n => (
                      <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <Checkbox
                  checked={enrichProfiles}
                  onCheckedChange={v => setEnrichProfiles(!!v)}
                  disabled={scan.running}
                />
                <span className="text-mh-muted">Enrich profiles (get website URL)</span>
              </label>
            </div>

            {/* Save search */}
            <div className="flex flex-wrap gap-2 items-center">
              <Input
                value={saveName}
                onChange={e => setSaveName(e.target.value)}
                placeholder="Save search as... e.g. German Machine Builders"
                className="h-10 max-w-xs rounded-lg text-sm"
                disabled={!scanUrl || detectedSource === "unknown"}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={handleSaveSearch}
                disabled={!saveName || !scanUrl || detectedSource === "unknown" || savingSearch}
                className="h-10 gap-1 rounded-lg font-bold"
              >
                <Bookmark className="h-3.5 w-3.5" />
                Save Search
              </Button>
            </div>

            {/* Scan progress */}
            {scan.running && (
              <div className="space-y-2">
                <div className="flex justify-between font-mono text-xs text-mh-muted">
                  <span>
                    {scan.phase === "scanning" ? `Scanning page ${scan.currentPage} of ${scan.totalPages}...` : "Enriching company profiles..."}
                  </span>
                  <span>{scan.companiesFound} found · {scan.companiesNew} new</span>
                </div>
                <Progress value={scanProgress} className="h-2" />
              </div>
            )}

            {/* Scan complete */}
            {scan.phase === "done" && !scan.running && (
              <div className="flex items-center gap-2 text-sm">
                <CheckCircle className="h-4 w-4 text-mh-ok" />
                <span className="text-mh-ok">
                  Scan complete — {scan.companiesFound} companies found, {scan.companiesNew} new
                </span>
                {scan.errors.length > 0 && (
                  <span className="text-mh-warn ml-2">({scan.errors.length} errors)</span>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Stats Bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "Total Companies", value: stats.total, icon: <Building2 className="h-5 w-5 text-mh-teal" />, color: "text-mh-teal" },
            { label: "Emails Found", value: stats.withEmail, icon: <Mail className="h-5 w-5 text-mh-ok" />, color: "text-mh-ok" },
            { label: "Pending Enrichment", value: stats.pendingEnrich, icon: <Clock className="h-5 w-5 text-mh-warn" />, color: "text-mh-warn" },
            { label: "Contacted", value: stats.contacted, icon: <Users className="h-5 w-5 text-[#5B21B6]" />, color: "text-[#5B21B6]" },
          ].map(s => (
            <Card key={s.label} className="rounded-[10px] border-mh-rule shadow-none">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-mh-paper" aria-hidden="true">{s.icon}</span>
                  <div className="flex min-w-0 flex-col-reverse gap-1">
                    <p className={`font-mono text-[24px] font-semibold leading-[1.1] tracking-[-0.02em] tabular-nums ${s.color}`}>{s.value.toLocaleString()}</p>
                    <p className="text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">{s.label}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Tabs defaultValue="companies">
          <TabsList className={TABS_LIST}>
            <TabsTrigger value="companies" className={TAB_CLASS}>Companies ({totalCompanies})</TabsTrigger>
            <TabsTrigger value="saved" className={TAB_CLASS}>Saved Searches ({savedSearches.length})</TabsTrigger>
          </TabsList>

          {/* ─── Companies Tab ─── */}
          <TabsContent value="companies" className="space-y-4">
            {/* Filters */}
            <div className="flex flex-wrap gap-2 items-center rounded-[10px] border border-mh-rule bg-white p-3">
              <Select value={filters.source} onValueChange={v => setFilters(f => ({ ...f, source: v }))}>
                <SelectTrigger className="h-10 w-36 rounded-lg">
                  <SelectValue placeholder="Source" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Sources</SelectItem>
                  <SelectItem value="europages">Europages</SelectItem>
                  <SelectItem value="wlw">wlw</SelectItem>
                </SelectContent>
              </Select>

              <Select value={filters.outreachStatus} onValueChange={v => setFilters(f => ({ ...f, outreachStatus: v }))}>
                <SelectTrigger className="h-10 w-36 rounded-lg">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="new">New</SelectItem>
                  <SelectItem value="email_found">Email Found</SelectItem>
                  <SelectItem value="contacted">Contacted</SelectItem>
                  <SelectItem value="responded">Responded</SelectItem>
                  <SelectItem value="converted">Converted</SelectItem>
                  <SelectItem value="not_relevant">Not Relevant</SelectItem>
                </SelectContent>
              </Select>

              <Select value={filters.emailStatus} onValueChange={v => setFilters(f => ({ ...f, emailStatus: v }))}>
                <SelectTrigger className="h-10 w-40 rounded-lg">
                  <SelectValue placeholder="Email Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Email Statuses</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="scraped">Scraped</SelectItem>
                  <SelectItem value="no_emails">No Emails</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                </SelectContent>
              </Select>

              <Input
                value={filters.country}
                onChange={e => setFilters(f => ({ ...f, country: e.target.value }))}
                placeholder="Country..."
                className="h-10 w-32 rounded-lg text-sm"
              />

              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mh-muted" aria-hidden="true" />
                <Input
                  value={filters.search}
                  onChange={e => setFilters(f => ({ ...f, search: e.target.value }))}
                  placeholder="Search companies..."
                  className="h-10 w-44 rounded-lg pl-9 text-sm"
                />
              </div>

              <Button variant="ghost" size="sm" onClick={() => fetchCompanies(true)} className="h-10 w-10 rounded-lg p-0 text-mh-slate hover:bg-mh-desk">
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>

            {/* Bulk actions */}
            {companies.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 border-b border-mh-rule py-2 text-sm">
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={selectedIds.size === companies.length && companies.length > 0}
                    onCheckedChange={toggleSelectAll}
                  />
                  <span className="text-mh-muted">
                    {selectedIds.size > 0 ? `${selectedIds.size} selected` : "Select all"}
                  </span>
                </label>

                {selectedIds.size > 0 && (
                  <>
                    <Button variant="outline" size="sm" onClick={handleBulkEnrich} className="h-9 gap-1 rounded-lg font-semibold">
                      <Mail className="h-3.5 w-3.5" />
                      Enrich Emails
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleExport} className="h-9 gap-1 rounded-lg font-semibold">
                      <Download className="h-3.5 w-3.5" />
                      Export Excel
                    </Button>
                    <Button variant="destructive" size="sm" onClick={() => { setDeleteMode("selected"); setDeleteDialogOpen(true); }} className="h-9 gap-1 rounded-lg font-semibold">
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Selected
                    </Button>
                  </>
                )}

                {selectedIds.size === 0 && (
                  <>
                    <Button variant="outline" size="sm" onClick={handleExport} className="h-9 gap-1 rounded-lg font-semibold">
                      <Download className="h-3.5 w-3.5" />
                      Export All Excel
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => { setDeleteMode("all"); setDeleteDialogOpen(true); }} className="h-9 gap-1 rounded-lg font-semibold border-[#FECACA] text-mh-problem hover:bg-[#FEF2F2] hover:text-mh-problem">
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete All
                    </Button>
                  </>
                )}
              </div>
            )}

            {/* Company list */}
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-mh-teal" aria-hidden="true" />
              </div>
            ) : companies.length === 0 ? (
              <div className="rounded-[10px] border border-mh-rule bg-white py-12 text-center text-mh-muted">
                <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><Building2 className="h-6 w-6" /></span>
                <p className="font-bold text-mh-graphite">No companies yet</p>
                <p className="text-sm mt-1">Paste a search URL above and click Scan to start</p>
              </div>
            ) : (
              <div className="space-y-2">
                {companies.map(company => (
                  <CompanyCard
                    key={company.id}
                    company={company}
                    selected={selectedIds.has(company.id)}
                    onSelect={() => toggleSelect(company.id)}
                    onStatusChange={handleStatusChange}
                    onEnrichEmails={handleEnrichEmails}
                    enriching={enrichingIds.has(company.id)}
                  />
                ))}
              </div>
            )}

            {/* Pagination */}
            {totalCompanies > 0 && (
              <div className="flex items-center justify-between pt-2 flex-wrap gap-2">
                <p className="font-mono text-sm text-mh-muted">
                  Showing {page * pageSize + 1}–{Math.min((page + 1) * pageSize, totalCompanies)} of {totalCompanies}
                </p>
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 text-sm text-mh-muted">
                    <span>Show</span>
                    <Select value={String(pageSize)} onValueChange={v => { setPageSize(Number(v)); setPage(0); }}>
                      <SelectTrigger className="h-10 w-20 rounded-lg font-mono">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="25">25</SelectItem>
                        <SelectItem value="50">50</SelectItem>
                        <SelectItem value="100">100</SelectItem>
                      </SelectContent>
                    </Select>
                    <span>entries</span>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}>
                      Previous
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setPage(p => p + 1)} disabled={(page + 1) * pageSize >= totalCompanies}>
                      Next
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </TabsContent>

          {/* ─── Saved Searches Tab ─── */}
          <TabsContent value="saved" className="space-y-3">
            {savedSearches.length === 0 ? (
              <div className="rounded-[10px] border border-mh-rule bg-white py-12 text-center text-mh-muted">
                <span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-[10px] bg-mh-tint text-mh-teal" aria-hidden="true"><Bookmark className="h-6 w-6" /></span>
                <p className="font-bold text-mh-graphite">No saved searches</p>
                <p className="text-sm mt-1">Save a search URL to run it again later</p>
              </div>
            ) : (
              savedSearches.map(ss => (
                <Card key={ss.id} className="rounded-[10px] border-mh-rule shadow-none transition-[border-color,box-shadow] duration-200 hover:border-mh-teal hover:shadow-[0_10px_30px_-14px_rgba(3,105,161,0.35)]">
                  <CardContent className="py-3 px-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div>
                          <p className="text-sm font-bold text-mh-graphite">{ss.name}</p>
                          <div className="flex items-center gap-2 text-xs text-mh-muted mt-0.5">
                            <Badge className="h-5 rounded-full border-mh-rule py-0 text-xs" variant="outline">{ss.source}</Badge>
                            {ss.keyword && <span>"{ss.keyword}"</span>}
                            {ss.country && <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{ss.country}</span>}
                            <span className="font-mono">max {ss.max_pages} pages</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-mh-muted">
                        {ss.last_run_at ? (
                          <span className="font-mono">Last: {new Date(ss.last_run_at).toLocaleDateString()}{ss.last_run_count ? ` (${ss.last_run_count})` : ""}</span>
                        ) : (
                          <span className="text-mh-warn">Never run</span>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 rounded-lg font-semibold"
                          onClick={() => { setScanUrl(ss.search_url); setMaxPages(ss.max_pages); }}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Load & Scan
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </TabsContent>
        </Tabs>
        {/* Delete Confirmation Dialog */}
        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {deleteMode === "selected"
                  ? `Delete ${selectedIds.size} selected companies?`
                  : `Delete all ${totalCompanies} companies?`}
              </AlertDialogTitle>
              <AlertDialogDescription>
                This action cannot be undone. {deleteMode === "all"
                  ? "All companies matching your current filters will be permanently deleted."
                  : "The selected companies will be permanently deleted."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDelete}
                disabled={deleting}
                className="bg-mh-problem text-white hover:bg-[#991B1B]"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </PersistentDashboardLayout>
  );
}

// ─────────────────────────────────────────────
// Company Card Component
// ─────────────────────────────────────────────
interface CompanyCardProps {
  company: CompanyLead;
  selected: boolean;
  onSelect: () => void;
  onStatusChange: (id: string, status: string) => void;
  onEnrichEmails: (company: CompanyLead) => void;
  enriching: boolean;
}

function CompanyCard({ company, selected, onSelect, onStatusChange, onEnrichEmails, enriching }: CompanyCardProps) {
  const allEmails = [
    ...(company.scraped_emails || []),
    ...(company.email ? [company.email] : []),
  ].filter((e, i, arr) => arr.indexOf(e) === i);

  return (
    <Card className={`rounded-[10px] shadow-none transition-[border-color,box-shadow] duration-200 hover:border-mh-teal hover:shadow-[0_10px_30px_-14px_rgba(3,105,161,0.35)] ${selected ? "border-mh-teal ring-1 ring-mh-teal/20" : "border-mh-rule"}`}>
      <CardContent className="py-3 px-4">
        <div className="flex items-start gap-3">
          <Checkbox checked={selected} onCheckedChange={onSelect} className="mt-0.5 shrink-0" />

          <div className="flex-1 min-w-0 space-y-1.5">
            {/* Header row */}
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[15px] font-bold text-mh-graphite">{company.company_name}</span>
                <Badge variant="outline" className="h-5 rounded-full border-mh-rule py-0 text-xs">{company.source}</Badge>
                {company.country && (
                  <span className="text-xs text-mh-muted flex items-center gap-0.5">
                    <MapPin className="h-3 w-3" />
                    {[company.city, company.country].filter(Boolean).join(", ")}
                  </span>
                )}
                {company.employee_count && (
                  <span className="text-xs text-mh-muted flex items-center gap-0.5">
                    <Users className="h-3 w-3" />
                    {company.employee_count}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Badge className={`h-6 gap-1.5 rounded-full py-0 text-xs font-bold before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-[''] ${EMAIL_STATUS_COLORS[company.email_scrape_status] || ""}`}>
                  {company.email_scrape_status}
                </Badge>
                <Select value={company.outreach_status} onValueChange={v => onStatusChange(company.id, v)}>
                  <SelectTrigger className={`h-8 w-36 rounded-full border-transparent text-xs font-bold ${STATUS_COLORS[company.outreach_status] || ""}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["new", "email_found", "contacted", "responded", "converted", "not_relevant"].map(s => (
                      <SelectItem key={s} value={s} className="text-xs">{s.replace("_", " ")}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Description */}
            {company.description && (
              <p className="text-[13px] text-mh-slate line-clamp-2">{company.description}</p>
            )}

            {/* Industry tags */}
            {company.industry_tags && company.industry_tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {company.industry_tags.slice(0, 5).map(tag => (
                  <Badge key={tag} variant="secondary" className="h-5 rounded-full bg-mh-desk py-0 text-xs font-semibold text-mh-slate hover:bg-mh-desk">{tag}</Badge>
                ))}
              </div>
            )}

            {/* Contact info row */}
            <div className="flex items-center gap-4 flex-wrap text-xs">
              {company.website_url ? (
                <a href={company.website_url} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1 text-mh-teal hover:underline">
                  <Globe className="h-3 w-3" />
                  {new URL(company.website_url).hostname.replace("www.", "")}
                  <ExternalLink className="h-3 w-3 opacity-60" />
                </a>
              ) : (
                <span className="text-mh-muted flex items-center gap-1">
                  <Globe className="h-3 w-3 opacity-40" />
                  No website
                </span>
              )}

              {company.phone && (
                <span className="flex items-center gap-1 font-mono text-mh-muted">
                  <Phone className="h-3 w-3" aria-hidden="true" />
                  {company.phone}
                </span>
              )}

              {allEmails.length > 0 ? (
                <span className="flex items-center gap-1 font-mono text-mh-ok">
                  <Mail className="h-3 w-3" aria-hidden="true" />
                  {allEmails.slice(0, 2).join(", ")}
                  {allEmails.length > 2 && <span className="text-mh-muted">+{allEmails.length - 2}</span>}
                </span>
              ) : (
                <span className="text-mh-muted flex items-center gap-1">
                  <Mail className="h-3 w-3 opacity-40" />
                  No emails
                </span>
              )}
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2 pt-0.5">
              {company.website_url && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1 rounded-lg text-xs font-semibold"
                  onClick={() => onEnrichEmails(company)}
                  disabled={enriching || company.email_scrape_status === "scraped"}
                >
                  {enriching ? <Loader2 className="h-3 w-3 animate-spin" /> : <Mail className="h-3 w-3" />}
                  {company.email_scrape_status === "scraped" ? "Emails found" : "Find Emails"}
                </Button>
              )}

              <a
                href={company.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1 text-xs font-semibold text-mh-teal hover:underline"
              >
                <ExternalLink className="h-3 w-3" />
                View Profile
              </a>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
