import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Plus, Trash2, ChevronDown, ChevronUp, Clock, Wifi, WifiOff } from "lucide-react";
import type { MonitoredSubreddit } from "@/types/leads";
import { formatDistanceToNow } from "date-fns";

interface SubredditManagerProps {
  subreddits: MonitoredSubreddit[];
  onAdd: (subreddit: string, tier: number) => Promise<void>;
  onRemove: (id: number) => Promise<void>;
  onToggle: (id: number, isActive: boolean) => Promise<void>;
}

const TIER_LABELS: Record<number, { label: string; color: string; interval: string }> = {
  1: { label: "Tier 1", color: "bg-[#FEF2F2] text-[#991B1B]", interval: "15min" },
  2: { label: "Tier 2", color: "bg-[#FFFBEB] text-mh-warn", interval: "30min" },
  3: { label: "Tier 3", color: "bg-[#FFFBEB] text-[#92400E]", interval: "30min" },
  4: { label: "Tier 4", color: "bg-[#ECFDF5] text-mh-ok", interval: "60min" },
  5: { label: "Tier 5", color: "bg-mh-tint text-mh-teal", interval: "2hr" },
};

export default function SubredditManager({ subreddits, onAdd, onRemove, onToggle }: SubredditManagerProps) {
  const [collapsed, setCollapsed] = useState(true);
  const [newSubreddit, setNewSubreddit] = useState("");
  const [newTier, setNewTier] = useState(3);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const byTier: Record<number, MonitoredSubreddit[]> = {};
  for (const sub of subreddits) {
    if (!byTier[sub.tier]) byTier[sub.tier] = [];
    byTier[sub.tier].push(sub);
  }

  async function handleAdd() {
    if (!newSubreddit.trim()) return;
    setAdding(true);
    setAddError(null);
    try {
      await onAdd(newSubreddit.trim().replace(/^r\//, ""), newTier);
      setNewSubreddit("");
    } catch (e: any) {
      setAddError(e?.message || "Failed to add subreddit");
    }
    setAdding(false);
  }

  const activeCount = subreddits.filter((s) => s.is_active).length;

  return (
    <Card className="rounded-[10px] border-mh-rule shadow-none">
      <CardHeader className="px-4 py-3 sm:px-5">
        <div className="flex items-center justify-between">
          <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">
            Monitored Subreddits
            <Badge variant="outline" className="ml-2 rounded-full border-mh-rule font-mono text-xs font-medium text-mh-muted">
              {activeCount} active / {subreddits.length} total
            </Badge>
          </CardTitle>
          <Button variant="ghost" size="sm" onClick={() => setCollapsed(!collapsed)} className="h-10 w-10 rounded-lg p-0 text-mh-slate hover:bg-mh-desk">
            {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </Button>
        </div>
      </CardHeader>

      {!collapsed && (
        <CardContent className="space-y-4 border-t border-mh-rule px-4 pt-4 sm:px-5">
          {/* Add subreddit */}
          <div className="flex gap-2 flex-wrap">
            <Input
              placeholder="subreddit name (without r/)"
              value={newSubreddit}
              onChange={(e) => { setNewSubreddit(e.target.value); setAddError(null); }}
              onKeyDown={(e) => e.key === "Enter" && handleAdd()}
              className="h-10 min-w-0 flex-1 rounded-lg text-sm sm:min-w-48"
            />
            <Select value={String(newTier)} onValueChange={(v) => setNewTier(parseInt(v))}>
              <SelectTrigger className="w-32 h-10 rounded-lg text-sm">
                <SelectValue placeholder="Tier" />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(TIER_LABELS).map(([tier, { label, interval }]) => (
                  <SelectItem key={tier} value={tier}>
                    {label} ({interval})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button size="sm" onClick={handleAdd} disabled={adding || !newSubreddit.trim()} className="h-10 rounded-lg font-bold">
              <Plus className="h-3 w-3 mr-1" />
              {adding ? "Adding..." : "Add"}
            </Button>
          </div>
          {addError && (
            <p className="text-xs text-mh-problem mt-1">{addError}</p>
          )}

          {/* Subreddits by tier */}
          <div className="space-y-3 max-h-80 overflow-y-auto">
            {[1, 2, 3, 4, 5].map((tier) => {
              const tierSubs = byTier[tier] || [];
              if (tierSubs.length === 0) return null;
              const tierConfig = TIER_LABELS[tier];

              return (
                <div key={tier}>
                  <h4 className="text-[11.5px] font-bold text-mh-muted uppercase tracking-[0.05em] mb-1.5 flex items-center gap-1">
                    <Badge className={`rounded-full text-xs font-bold ${tierConfig.color}`}>
                      {tierConfig.label}
                    </Badge>
                    <span>— every {tierConfig.interval} — {tierSubs.length} subs</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                    {tierSubs.map((sub) => (
                      <div
                        key={sub.id}
                        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                          sub.is_active
                            ? "bg-white border-mh-rule"
                            : "bg-mh-paper border-mh-rule opacity-60"
                        }`}
                      >
                        <Switch
                          checked={sub.is_active}
                          onCheckedChange={(checked) => onToggle(sub.id, checked)}
                          className="h-3 w-6 scale-75"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="truncate font-semibold text-mh-graphite">r/{sub.subreddit}</div>
                          {sub.last_scanned_at && (
                            <div className="flex items-center gap-0.5 font-mono text-[11px] text-mh-muted">
                              <Clock className="h-2.5 w-2.5" />
                              {formatDistanceToNow(new Date(sub.last_scanned_at), { addSuffix: true })}
                            </div>
                          )}
                        </div>
                        {sub.is_active ? (
                          <Wifi className="h-3 w-3 text-mh-ok flex-shrink-0" />
                        ) : (
                          <WifiOff className="h-3 w-3 text-[#64748B] flex-shrink-0" />
                        )}
                        <button
                          onClick={() => onRemove(sub.id)}
                          className="text-[#64748B] hover:text-mh-problem flex-shrink-0"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      )}
    </Card>
  );
}
