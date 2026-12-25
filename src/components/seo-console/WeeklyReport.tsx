// The weekly Search Console report in the SEO Console (roadmap WP 7.2), read from gsc_weekly_reports. Searches are text of
// strangers: shown as text only, never as a link.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { PROPOSAL_NOTES, reportStateText, type SearchSummary } from '../../../workers/shared/src/business/search-report';

export interface ReportRow {
  iso_week: string;
  state: string;
  period_start: string | null;
  period_end: string | null;
  summary: Partial<SearchSummary>;
}

const n = (v: number): string => v.toLocaleString('en-US');
const CARD = 'overflow-hidden rounded-[10px] border border-mh-rule bg-white';
const HEAD = 'border-b border-mh-rule px-4 py-3 text-base font-bold text-mh-graphite';

function Figure({ label, value, before }: { label: string; value: number; before?: number }) {
  return (
    <div className={`${CARD} p-4`}>
      <p className="text-sm text-mh-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold text-mh-graphite">{n(value)}</p>
      {before !== undefined && <p className="text-sm text-mh-muted">before: {n(before)}</p>}
    </div>
  );
}

export function ReportView({ row }: { row: ReportRow }) {
  const s = row.summary as SearchSummary;
  if (row.state !== 'ok' || !s.index) {
    return (
      <div className={`${CARD} p-4`} role="status">
        <p className="font-semibold text-mh-graphite">{reportStateText(row.state)}</p>
        {row.state !== 'rate_limited' && row.state !== 'unavailable' && <Link to="/dashboard/settings?tab=integrations" className="inline-flex min-h-[44px] items-center font-semibold text-mh-teal underline">Open Settings</Link>}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-mh-muted">{row.period_start} to {row.period_end}, compared with the 4 weeks before.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label="Times shown" value={s.impressions} before={s.impressions_before} />
        <Figure label="Clicks" value={s.clicks} before={s.clicks_before} />
        <Figure label="Pages in Google" value={s.index.indexed} />
        <Figure label="Pages not in Google" value={s.index.not_indexed} />
      </div>
      <section className={CARD}>
        <h2 className={HEAD}>Close to page one</h2>
        {s.near.length === 0 && <p className="p-4 text-sm text-mh-muted">No page on positions 8 to 20 was shown often enough.</p>}
        <ul className="divide-y divide-mh-rule">
          {s.near.map((p) => (
            <li key={p.page} className="px-4 py-3 text-sm text-mh-slate">
              <p className="break-all font-semibold text-mh-graphite">{p.page}</p>
              <p>Position {p.position}, shown {n(p.impressions)} times, {n(p.clicks)} clicks</p>
              {p.query && <p className="break-words">Search: {p.query}</p>}
              <p className="text-mh-muted">{p.outcome === 'proposed' ? <Link to="/dashboard/approvals" className="inline-flex min-h-[44px] items-center font-semibold text-mh-teal underline">{PROPOSAL_NOTES.proposed}</Link> : PROPOSAL_NOTES[p.outcome] ?? p.outcome.replace(/_/g, ' ')}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className={CARD}>
        <h2 className={HEAD}>Searches that rise</h2>
        {s.rising.length === 0 && <p className="p-4 text-sm text-mh-muted">No search was shown clearly more often than before.</p>}
        <ul className="divide-y divide-mh-rule">
          {s.rising.map((q) => (
            <li key={q.query} className="px-4 py-3 text-sm text-mh-slate">
              <p className="break-words font-semibold text-mh-graphite">{q.query}</p>
              <p>Shown {n(q.impressions)} times (before: {n(q.impressions_before)}), position {q.position}</p>
              <p className="break-all text-mh-muted">{q.page}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className={CARD}>
        <h2 className={HEAD}>Not in Google</h2>
        <div className="space-y-3 p-4 text-sm text-mh-slate">
          <p>Of {n(s.index.known)} pages, {n(s.index.not_checked)} were not checked yet; {n(s.index.checked_now)} were checked this week. Reasons in Google's words:</p>
          <ul className="space-y-1">{s.index.reasons.map((r) => <li key={r.reason}>{r.reason}: {n(r.pages)}</li>)}</ul>
          {s.index.examples.length > 0 && <ul className="space-y-1 text-mh-muted">{s.index.examples.map((e) => <li key={e.page} className="break-all">{e.page}</li>)}</ul>}
        </div>
      </section>
    </div>
  );
}

export default function WeeklyReport() {
  const [week, setWeek] = useState('');
  // The generated types leave out internal tables.
  const { data, isLoading, error } = useQuery({
    queryKey: ['gsc_weekly_reports'],
    queryFn: async () => {
      const answer = await (supabase as unknown as SupabaseClient).from('gsc_weekly_reports').select('iso_week, state, period_start, period_end, summary').order('iso_week', { ascending: false }).limit(26);
      if (answer.error) throw answer.error;
      return (answer.data ?? []) as unknown as ReportRow[];
    },
  });
  if (isLoading) return <p className="text-sm text-mh-muted">Loading</p>;
  if (error) return <p role="alert" className="text-sm text-mh-slate">The report could not be read.</p>;
  if (!data?.length) return <p className="text-sm text-mh-slate">No report yet. Turn on "Weekly Google search report" on the Agents page; it runs on Monday mornings.</p>;
  const row = data.find((r) => r.iso_week === week) ?? data[0];
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm font-semibold text-mh-graphite">
        Week
        <select value={row.iso_week} onChange={(e) => setWeek(e.target.value)} className="h-11 rounded-lg border border-mh-rule bg-white px-3 font-normal">
          {data.map((r) => <option key={r.iso_week} value={r.iso_week}>{r.iso_week}</option>)}
        </select>
      </label>
      <ReportView row={row} />
    </div>
  );
}
