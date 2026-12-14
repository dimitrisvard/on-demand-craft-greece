import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Plus, Trash2, ChevronDown, ChevronUp } from "lucide-react";
import type { LeadKeyword } from "@/types/leads";

interface KeywordManagerProps {
  keywords: LeadKeyword[];
  onAdd: (keyword: string, category: string, weight: number) => Promise<void>;
  onRemove: (id: number) => Promise<void>;
  onToggle: (id: number, isActive: boolean) => Promise<void>;
}

const CATEGORIES = [
  { value: "sourcing_intent", label: "Sourcing Intent" },
  { value: "competitor_mentions", label: "Competitor Mentions" },
  { value: "competitor_complaints", label: "Competitor Complaints" },
  { value: "material_specific", label: "Material Specific" },
  { value: "competition_teams", label: "Competition Teams" },
  { value: "geographic_europe", label: "Geographic (Europe)" },
];

const CATEGORY_COLORS: Record<string, string> = {
  sourcing_intent: "bg-mh-tint text-mh-teal",
  competitor_mentions: "bg-[#FFFBEB] text-mh-warn",
  competitor_complaints: "bg-[#FEF2F2] text-[#991B1B]",
  material_specific: "bg-[#F5F3FF] text-[#5B21B6]",
  competition_teams: "bg-[#ECFDF5] text-mh-ok",
  geographic_europe: "bg-mh-tint text-mh-teal",
};

export default function KeywordManager({ keywords, onAdd, onRemove, onToggle }: KeywordManagerProps) {
  const [collapsed, setCollapsed] = useState(true);
  const [newKeyword, setNewKeyword] = useState("");
  const [newCategory, setNewCategory] = useState("sourcing_intent");
  const [newWeight, setNewWeight] = useState(2);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const byCategory: Record<string, LeadKeyword[]> = {};
  for (const kw of keywords) {
    if (!byCategory[kw.category]) byCategory[kw.category] = [];
    byCategory[kw.category].push(kw);
  }

  async function handleAdd() {
    if (!newKeyword.trim()) return;
    setAdding(true);
    setAddError(null);
    try {
      await onAdd(newKeyword.trim(), newCategory, newWeight);
      setNewKeyword("");
    } catch (e: any) {
      setAddError(e?.message || "Failed to add keyword");
    }
    setAdding(false);
  }

  return (
    <Card className="rounded-[10px] border-mh-rule shadow-none">
      <CardHeader className="px-4 py-3 sm:px-5">
        <div className="flex items-center justify-between">
          <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">
            Keyword Management
            <Badge variant="outline" className="ml-2 rounded-full border-mh-rule font-mono text-xs font-medium text-mh-muted">
              {keywords.filter((k) => k.is_active).length} active / {keywords.length} total
            </Badge>
          </CardTitle>
          <Button variant="ghost" size="sm" onClick={() => setCollapsed(!collapsed)} className="h-10 w-10 rounded-lg p-0 text-mh-slate hover:bg-mh-desk">
            {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </Button>
        </div>
      </CardHeader>

      {!collapsed && (
        <CardContent className="space-y-4 border-t border-mh-rule px-4 pt-4 sm:px-5">
          {/* Add keyword form */}
          <div className="flex gap-2 flex-wrap">
            <Input
              placeholder="New keyword..."
              value={newKeyword}
              onChange={(e) => { setNewKeyword(e.target.value); setAddError(null); }}
              onKeyDown={(e) => e.key === "Enter" && handleAdd()}
              className="h-10 min-w-0 flex-1 rounded-lg text-sm sm:min-w-48"
            />
            <Select value={newCategory} onValueChange={setNewCategory}>
              <SelectTrigger className="w-44 h-10 rounded-lg text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((cat) => (
                  <SelectItem key={cat.value} value={cat.value}>
                    {cat.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={String(newWeight)} onValueChange={(v) => setNewWeight(parseInt(v))}>
              <SelectTrigger className="w-24 h-10 rounded-lg text-sm">
                <SelectValue placeholder="Weight" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">Weight 1</SelectItem>
                <SelectItem value="2">Weight 2</SelectItem>
                <SelectItem value="3">Weight 3</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" onClick={handleAdd} disabled={adding || !newKeyword.trim()} className="h-10 rounded-lg font-bold">
              <Plus className="h-3 w-3 mr-1" />
              {adding ? "Adding..." : "Add"}
            </Button>
          </div>
          {addError && (
            <p className="text-xs text-mh-problem mt-1">{addError}</p>
          )}

          {/* Keywords by category */}
          <div className="space-y-3 max-h-80 overflow-y-auto">
            {CATEGORIES.map(({ value: cat, label }) => {
              const catKeywords = byCategory[cat] || [];
              if (catKeywords.length === 0) return null;

              return (
                <div key={cat}>
                  <h4 className="text-[11.5px] font-bold text-mh-muted uppercase tracking-[0.05em] mb-1.5">
                    {label} ({catKeywords.length})
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {catKeywords.map((kw) => (
                      <div
                        key={kw.id}
                        className={`flex items-center gap-1 rounded-full border border-transparent px-2 py-0.5 text-xs font-semibold ${
                          kw.is_active ? CATEGORY_COLORS[cat] || "bg-mh-desk" : "bg-mh-paper text-[#64748B] border-mh-rule"
                        }`}
                      >
                        <Switch
                          checked={kw.is_active}
                          onCheckedChange={(checked) => onToggle(kw.id, checked)}
                          className="h-3 w-6 scale-75"
                        />
                        <span>{kw.keyword}</span>
                        <span className="font-mono opacity-70">w{kw.weight}</span>
                        {kw.match_count > 0 && (
                          <span className="font-mono opacity-70">·{kw.match_count}</span>
                        )}
                        <button
                          onClick={() => onRemove(kw.id)}
                          className="ml-0.5 text-current opacity-50 hover:opacity-100"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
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
