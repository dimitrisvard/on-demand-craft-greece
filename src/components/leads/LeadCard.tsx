import React, { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import {
  ExternalLink,
  MessageSquare,
  ThumbsUp,
  Clock,
  ChevronDown,
  ChevronUp,
  Bookmark,
  CheckCircle,
  XCircle,
  Eye,
  Send,
  StickyNote,
} from "lucide-react";
import type { Lead } from "@/types/leads";
import { User } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface LeadCardProps {
  lead: Lead;
  onUpdate: (id: string, updates: Partial<Lead>) => Promise<void>;
}

const SOURCE_LABELS: Record<string, string> = {
  reddit: "Reddit",
  hackernews: "HN",
  twitter: "Twitter",
  forum: "Forum",
};

const SOURCE_COLORS: Record<string, string> = {
  reddit: "bg-[#FFFBEB] text-mh-warn border-[#FDE68A]",
  hackernews: "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]",
  twitter: "bg-mh-tint text-mh-teal border-[#BAE6FD]",
  forum: "bg-[#F5F3FF] text-[#5B21B6] border-[#DDD6FE]",
};

const SCORE_CONFIG: Record<string, { label: string; color: string; dot: string }> = {
  high: { label: "High", color: "bg-[#FEF2F2] text-mh-problem border-[#FECACA]", dot: "bg-mh-problem" },
  medium: { label: "Medium", color: "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]", dot: "bg-mh-warn" },
  low: { label: "Low", color: "bg-[#ECFDF5] text-mh-ok border-[#A7F3D0]", dot: "bg-mh-ok" },
  unscored: { label: "Unscored", color: "bg-mh-desk text-mh-slate border-mh-rule", dot: "bg-[#94A3B8]" },
  noise: { label: "Noise", color: "bg-mh-desk text-mh-muted border-mh-rule", dot: "bg-mh-rule-strong" },
};

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  new: { label: "New", color: "bg-mh-tint text-mh-teal" },
  reviewed: { label: "Reviewed", color: "bg-[#F5F3FF] text-[#5B21B6]" },
  contacted: { label: "Contacted", color: "bg-[#ECFDF5] text-mh-ok" },
  saved: { label: "Saved", color: "bg-[#FFFBEB] text-[#92400E]" },
  dismissed: { label: "Dismissed", color: "bg-mh-desk text-mh-muted" },
  converted: { label: "Converted", color: "bg-[#ECFDF5] text-mh-ok" },
};

function highlightKeywords(text: string, keywords: string[]): React.ReactNode {
  if (!keywords || keywords.length === 0) return text;
  const regex = new RegExp(`(${keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  const parts = text.split(regex);
  return parts.map((part, i) =>
    regex.test(part) ? (
      <mark key={i} className="bg-[#FEF3C7] text-[#92400E] rounded px-0.5">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

export default function LeadCard({ lead, onUpdate }: LeadCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [showResponse, setShowResponse] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [responseText, setResponseText] = useState(lead.suggested_response || "");
  const [notesText, setNotesText] = useState(lead.notes || "");
  const [saving, setSaving] = useState(false);

  const effectiveScore = lead.manual_score || lead.auto_score;
  const scoreConfig = SCORE_CONFIG[effectiveScore] || SCORE_CONFIG.unscored;
  const statusConfig = STATUS_CONFIG[lead.status] || STATUS_CONFIG.new;
  const sourceConfig = SOURCE_COLORS[lead.source] || "bg-mh-desk text-mh-slate";

  const timeAgo = lead.post_created_at
    ? formatDistanceToNow(new Date(lead.post_created_at), { addSuffix: true })
    : formatDistanceToNow(new Date(lead.discovered_at), { addSuffix: true });

  const excerpt = lead.body ? lead.body.slice(0, 200) : null;

  async function handleStatusChange(status: Lead["status"]) {
    setSaving(true);
    await onUpdate(lead.id, { status });
    setSaving(false);
  }

  async function handleScoreChange(score: "high" | "medium" | "low") {
    setSaving(true);
    await onUpdate(lead.id, { manual_score: score });
    setSaving(false);
  }

  async function saveResponse() {
    setSaving(true);
    await onUpdate(lead.id, { suggested_response: responseText });
    setSaving(false);
  }

  async function saveNotes() {
    setSaving(true);
    await onUpdate(lead.id, { notes: notesText });
    setSaving(false);
  }

  const resolvedUrl = lead.source_url
    || (lead.source === "reddit" && lead.source_id ? `https://reddit.com/comments/${lead.source_id}` : null)
    || (lead.source === "hackernews" && lead.source_id ? `https://news.ycombinator.com/item?id=${lead.source_id}` : null);

  const isDismissed = lead.status === "dismissed";

  return (
    <Card className={`rounded-[10px] border border-mh-rule bg-white shadow-none transition-[border-color,box-shadow,opacity] duration-200 ${isDismissed ? "opacity-50" : "hover:border-mh-teal hover:shadow-[0_10px_30px_-14px_rgba(3,105,161,0.35)]"}`}>
      <CardContent className="p-4">
        {/* Header row */}
        <div className="flex items-start gap-3">
          {/* Score dot */}
          <div className="mt-1.5 flex-shrink-0">
            <div className={`w-2.5 h-2.5 rounded-full ring-4 ring-mh-paper ${scoreConfig.dot}`} aria-hidden="true" />
          </div>

          <div className="flex-1 min-w-0">
            {/* Badges row */}
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              <Badge variant="outline" className={`rounded-full text-xs font-bold ${sourceConfig}`}>
                {SOURCE_LABELS[lead.source] || lead.source}
              </Badge>
              {lead.subreddit && (
                <Badge variant="outline" className="rounded-full border-mh-rule font-mono text-xs font-medium text-mh-muted">
                  {lead.subreddit}
                </Badge>
              )}
              <Badge variant="outline" className={`gap-1.5 rounded-full text-xs font-bold ${scoreConfig.color}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${scoreConfig.dot}`} aria-hidden="true" />
                {scoreConfig.label} Intent
              </Badge>
              {lead.manual_score && (
                <Badge variant="outline" className="rounded-full text-xs font-bold bg-mh-tint text-mh-teal border-[#BAE6FD]">
                  Manual Override
                </Badge>
              )}
              <Badge variant="outline" className={`gap-1.5 rounded-full border-transparent text-xs font-bold ${statusConfig.color}`}>
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                {statusConfig.label}
              </Badge>
            </div>

            {/* Title */}
            <h3 className="mb-1.5 text-[15px] font-bold leading-snug text-mh-graphite">
              {resolvedUrl ? (
                <a
                  href={resolvedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="transition-colors hover:text-mh-teal hover:underline underline-offset-2"
                >
                  {highlightKeywords(lead.title, lead.matched_keywords || [])}
                </a>
              ) : (
                <span>{highlightKeywords(lead.title, lead.matched_keywords || [])}</span>
              )}
            </h3>

            {/* Excerpt */}
            {excerpt && (
              <p className="mb-2 text-[13px] leading-relaxed text-mh-slate">
                {expanded
                  ? highlightKeywords(lead.body || "", lead.matched_keywords || [])
                  : highlightKeywords(excerpt + (lead.body && lead.body.length > 200 ? "..." : ""), lead.matched_keywords || [])}
              </p>
            )}

            {/* Metadata row */}
            <div className="mb-2 flex flex-wrap items-center gap-3 font-mono text-xs text-mh-muted">
              {lead.author && (
                <span className="inline-flex items-center gap-1">
                  <User aria-hidden="true" className="h-3.5 w-3.5" />
                  {lead.author_url ? (
                    <a href={lead.author_url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                      {lead.author}
                    </a>
                  ) : (
                    lead.author
                  )}
                </span>
              )}
              <span className="flex items-center gap-1">
                <ThumbsUp className="h-3 w-3" />
                {lead.upvotes}
              </span>
              <span className="flex items-center gap-1">
                <MessageSquare className="h-3 w-3" />
                {lead.comments_count}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {timeAgo}
              </span>
            </div>

            {/* Keywords chips */}
            {lead.matched_keywords && lead.matched_keywords.length > 0 && (
              <div className="flex flex-wrap gap-1 mb-2">
                {lead.matched_keywords.slice(0, 6).map((kw) => (
                  <span
                    key={kw}
                    className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-1.5 py-0.5 text-xs font-semibold text-[#92400E]"
                  >
                    {kw}
                  </span>
                ))}
                {lead.matched_keywords.length > 6 && (
                  <span className="text-xs text-mh-muted">+{lead.matched_keywords.length - 6} more</span>
                )}
              </div>
            )}

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {/* Score buttons */}
              <div className="flex items-center overflow-hidden rounded-lg border border-mh-rule-strong">
                {(["high", "medium", "low"] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => handleScoreChange(s)}
                    disabled={saving}
                    className={`h-8 px-2.5 text-xs font-semibold transition-colors ${
                      effectiveScore === s
                        ? "bg-mh-teal text-white"
                        : "hover:bg-mh-desk text-mh-muted"
                    }`}
                  >
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </button>
                ))}
              </div>

              {/* Status buttons */}
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-lg text-xs font-semibold px-2.5"
                onClick={() => handleStatusChange(lead.status === "reviewed" ? "new" : "reviewed")}
                disabled={saving}
              >
                <Eye className="h-3 w-3 mr-1" />
                Review
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-lg text-xs font-semibold px-2.5 text-mh-ok border-[#A7F3D0] hover:bg-[#ECFDF5]"
                onClick={() => handleStatusChange("contacted")}
                disabled={saving}
              >
                <CheckCircle className="h-3 w-3 mr-1" />
                Contacted
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-lg text-xs font-semibold px-2.5 text-[#92400E] border-[#FDE68A] hover:bg-[#FFFBEB]"
                onClick={() => handleStatusChange("saved")}
                disabled={saving}
              >
                <Bookmark className="h-3 w-3 mr-1" />
                Save
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-lg text-xs font-semibold px-2.5 text-mh-muted hover:bg-mh-desk"
                onClick={() => handleStatusChange("dismissed")}
                disabled={saving}
              >
                <XCircle className="h-3 w-3 mr-1" />
                Dismiss
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 rounded-lg text-xs font-semibold px-2.5 text-mh-teal border-[#BAE6FD] hover:bg-mh-tint"
                onClick={() => setShowResponse(!showResponse)}
              >
                <Send className="h-3 w-3 mr-1" />
                Response
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 rounded-lg text-xs font-semibold px-2.5"
                onClick={() => setShowNotes(!showNotes)}
              >
                <StickyNote className="h-3 w-3 mr-1" />
                Notes
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 rounded-lg text-xs font-semibold px-2.5"
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </Button>
              {resolvedUrl ? (
                <a
                  href={resolvedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-mh-teal hover:bg-mh-tint"
                >
                  <ExternalLink className="h-3 w-3" />
                  Open
                </a>
              ) : (
                <span className="inline-flex h-8 items-center gap-1 px-2 text-xs text-mh-muted cursor-not-allowed opacity-50">
                  <ExternalLink className="h-3 w-3" />
                  Open
                </span>
              )}
            </div>

            {/* Response textarea */}
            {showResponse && (
              <div className="mt-3 space-y-2">
                <label className="text-xs font-bold text-mh-slate">Suggested Response</label>
                <Textarea
                  value={responseText}
                  onChange={(e) => setResponseText(e.target.value)}
                  placeholder="Draft a helpful response for this post..."
                  rows={4}
                  className="resize-none rounded-lg text-sm"
                />
                <Button size="sm" onClick={saveResponse} disabled={saving} className="h-8 rounded-lg text-xs font-bold">
                  Save Response
                </Button>
              </div>
            )}

            {/* Notes textarea */}
            {showNotes && (
              <div className="mt-3 space-y-2">
                <label className="text-xs font-bold text-mh-slate">Notes</label>
                <Textarea
                  value={notesText}
                  onChange={(e) => setNotesText(e.target.value)}
                  placeholder="Add internal notes..."
                  rows={3}
                  className="resize-none rounded-lg text-sm"
                />
                <Button size="sm" onClick={saveNotes} disabled={saving} className="h-8 rounded-lg text-xs font-bold">
                  Save Notes
                </Button>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
