// "Radar" (roadmap WP 10.2 and 10.3): companies with a public reason to write to them now, read from radar_companies (staff only, by
// the rule of the table). The list is read only: drafts are made by "Drafts to new companies". Fairs: FairsPanel. Titles are text of strangers: shown as
// text, never as a link. Every filter is part of the query, because only the newest rows are read. A list of exhibitors can have thousands: in the
// general list they stand only when they were proposed, or when "Trade fairs" is chosen.

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import PersistentDashboardLayout from '@/components/dashboard/PersistentDashboardLayout';
import { supabase } from '@/integrations/supabase/client';
import { COUNTRIES, FairsPanel, type Fair } from '@/components/radar/FairsPanel';
import { RADAR_SOURCES, RADAR_SOURCE_KEYS, RADAR_STATUS, builderText, isRadarSource, radarReasonText, type RadarStatus } from '../../../workers/shared/src/business/radar';

export interface RadarCompany {
  id: string;
  source: string;
  source_url: string | null;
  company_name: string;
  country: string;
  website: string | null;
  what: { en?: string } | null;
  title: string | null;
  event_name?: string | null;
  place: string | null;
  event_on: string | null;
  published_on: string | null;
  value_amount: number | string | null;
  value_currency: string | null;
  status: string;
  status_reason: string | null;
  is_builder?: boolean | null;
}

const COLUMNS = 'id,source,source_url,company_name,country,website,what,title,event_name,place,event_on,published_on,value_amount,value_currency,status,status_reason,is_builder';
const LIMIT = 300;
const CARD = 'rounded-[10px] border border-mh-rule bg-white p-4';
const LINK = 'inline-flex min-h-[44px] items-center font-semibold text-mh-teal underline';

const names = new Intl.DisplayNames('en', { type: 'region' });
const countryName = (code: string): string => (code === 'ZZ' ? 'Country not known' : /^[A-Z]{2}$/.test(code) ? names.of(code) ?? code : code);
const date = (d: string): string => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const https = (url: string | null): string | null => (url && /^https:\/\/[^\s"'<>]+$/.test(url) ? url : null);

export function RadarCard({ row }: { row: RadarCompany }) {
  const notice = https(row.source_url);
  const site = https(row.website);
  const status = RADAR_STATUS[row.status as RadarStatus] ?? row.status;
  const why = radarReasonText(row.status_reason);
  return (
    <li className={CARD} data-testid="radar-company">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <h3 className="min-w-0 break-words text-base font-bold text-mh-graphite">{row.company_name}</h3>
        <p className="text-sm text-mh-slate">{status}{why && `: ${why}`}</p>
      </div>
      <p className="text-sm text-mh-muted">{[countryName(row.country), isRadarSource(row.source) ? RADAR_SOURCES[row.source].label : row.source].join(' · ')}</p>
      <p className="mt-2 break-words text-sm text-mh-graphite">
        {[row.what?.en, row.event_name, row.place, row.event_on ? date(row.event_on) : row.published_on ? `published ${date(row.published_on)}` : null].filter(Boolean).join(', ')}
      </p>
      {row.source === 'fairs' && row.status_reason !== 'competitor' && row.status_reason !== 'not_builder' && <p className="mt-1 text-sm text-mh-slate">{builderText(row.is_builder)}</p>}
      {row.title && <p className="mt-1 break-words text-sm text-mh-slate">{row.title}</p>}
      {row.value_amount !== null && row.value_currency && <p className="mt-1 text-sm text-mh-slate">Value: {Number(row.value_amount).toLocaleString('en-US', { maximumFractionDigits: 0 })} {row.value_currency}</p>}
      <div className="mt-1 flex flex-wrap gap-x-5">
        {notice && <a className={LINK} href={notice} target="_blank" rel="noopener noreferrer">{isRadarSource(row.source) ? RADAR_SOURCES[row.source].link : 'Open the source'}</a>}
        {site && <a className={LINK} href={site} target="_blank" rel="noopener noreferrer">Website</a>}
      </div>
    </li>
  );
}

function Filter({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (v: string) => void; options: ReadonlyArray<readonly [string, string]> }) {
  return (
    <div className="min-w-0 flex-1 basis-40">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-mh-graphite">{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="min-h-[44px] w-full rounded-md border border-mh-rule bg-white px-3 text-base text-mh-graphite">
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </div>
  );
}

/** With a fair: its whole list by name, also what is never proposed. */
export function RadarList({ fair = null }: { fair?: Fair | null }) {
  const [source, setSource] = useState('');
  const [country, setCountry] = useState('');
  const [show, setShow] = useState('usable');
  const [builders, setBuilders] = useState('');
  const [pages, setPages] = useState(1);
  const limit = fair ? LIMIT * pages : LIMIT;
  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['radar-companies', show, source, country, builders, fair?.id ?? null, limit],
    queryFn: async (): Promise<RadarCompany[]> => {
      let q = (supabase as unknown as SupabaseClient).from('radar_companies').select(COLUMNS);
      if (fair) q = q.eq('source', 'fairs').eq('source_ref', fair.id);
      else {
        if (show === 'usable') q = q.in('status', ['new', 'shortlisted', 'drafted']);
        q = source ? q.eq('source', source) : q.or('source.neq.fairs,status.in.(shortlisted,drafted,dropped)');
      }
      if (country) q = q.eq('country', country);
      if (fair && builders) q = q.eq('is_builder', true);
      const { data: rows, error: failed } = await (fair ? q.order('company_name', { ascending: true }) : q.order('created_at', { ascending: false })).limit(limit);
      if (failed) throw new Error('radar');
      return (rows ?? []) as RadarCompany[];
    },
  });
  const rows = data ?? [];
  const filtered = Boolean(country || (fair ? builders : source));
  const countries = [...new Set([...COUNTRIES, 'ZZ', ...rows.map((r) => r.country), ...(country ? [country] : [])])].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const credits = [...new Set(rows.map((r) => r.source).filter(isRadarSource))].map((s) => RADAR_SOURCES[s].credit);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        {!fair && <Filter id="radar-source" label="Source" value={source} onChange={setSource} options={[['', 'All sources'], ...RADAR_SOURCE_KEYS.map((k) => [k, RADAR_SOURCES[k].label] as const)]} />}
        <Filter id="radar-country" label="Country" value={country} onChange={setCountry} options={[['', 'All countries'], ...countries.map((c) => [c, countryName(c)] as const)]} />
        {fair && <Filter id="radar-builders" label="Show" value={builders} onChange={setBuilders} options={[['', 'All exhibitors'], ['yes', 'Builders of machines or equipment']]} />}
        {!fair && <Filter id="radar-show" label="Show" value={show} onChange={setShow} options={[['usable', 'Usable companies'], ['all', 'All, also left out']]} />}
      </div>
      {isPending && <p role="status" className="text-sm text-mh-muted">Loading</p>}
      {error && (
        <div role="alert" className={CARD}>
          <p className="text-sm text-mh-graphite">The list could not be read.</p>
          <button type="button" onClick={() => void refetch()} className={LINK}>Try again</button>
        </div>
      )}
      {data && rows.length === 0 && (
        <p className={`${CARD} text-sm text-mh-slate`}>
          {fair ? filtered ? 'No exhibitor with this choice.' : 'No exhibitor yet. Import the list of the fair above.' : filtered ? 'No company with this source and country.' : 'No company yet. The list is filled on Mondays while "Radar for new companies" is on and "Drafts to new companies" names at least one country.'}
        </p>
      )}
      <ul className="space-y-3">{rows.map((r) => <RadarCard key={r.id} row={r} />)}</ul>
      {fair && rows.length === limit && <button type="button" className={LINK} onClick={() => setPages(pages + 1)}>Show more</button>}
      {!fair && rows.length === LIMIT && <p className="text-sm text-mh-muted">Only the newest {LIMIT} are shown. Choose a source or a country to see others.</p>}
      {!fair && !source && <p className="text-sm text-mh-muted">Exhibitors of trade fairs are here only when they were proposed. The rest is under the source &quot;Trade fairs&quot; and in the list of the fair.</p>}
      {credits.map((c) => <p key={c} className="text-sm text-mh-muted">{c}</p>)}
    </div>
  );
}

export function RadarContent() {
  const [fair, setFair] = useState<Fair | null>(null);
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
      <h1 className="text-2xl font-bold text-mh-graphite">Radar</h1>
      <p className="mb-5 mt-1 text-sm text-mh-slate">Companies with a reason to need parts now. The best five a week go to the list for drafts. Nothing is written to anybody from here.</p>
      <FairsPanel shown={fair} onShow={setFair} />
      <h2 className="mb-3 break-words text-lg font-bold text-mh-graphite">{fair ? `Exhibitors of ${fair.name}` : 'Companies'}</h2>
      <RadarList key={fair?.id ?? 'all'} fair={fair} />
    </div>
  );
}

export default function RadarPage() {
  return (
    <PersistentDashboardLayout>
      <RadarContent />
    </PersistentDashboardLayout>
  );
}
