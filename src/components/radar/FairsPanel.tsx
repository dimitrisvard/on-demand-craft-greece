// Trade fairs on the page Radar (roadmap WP 10.3): enter a fair, paste or upload its list of exhibitors, see what was
// imported, delete it again. The website of a fair is never read by us.
//
// Rules
//   - The list is read here (workers/shared/src/business/fairs.ts): only name, country, website and category are sent, in
//     parts, and cleaned once more by microns-ops. Everything else of the file stays in this browser.
//   - A name that can be a person's is not stored. It stands here in the browser until the owner ticks it as a company or leaves.
//   - The suggested fair only fills the form. Nothing is stored before "Save fair".
//   - Italy asks for consent before an advertising e-mail, also from companies (ops/src/outreach/countries.ts): the panel
//     says so for every fair in a country without drafts.

import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { AgentApiRequestError, describeAgentError, useAgentApi, type AgentApiClient } from '@/utils/agentApi';
import { batches, DRAFT_COUNTRIES, FAIR_LIMITS, FAIR_SUGGESTIONS, fairProblem, parseExhibitors, UNKNOWN_COUNTRY, type ExhibitorEntry, type FairInput } from '../../../workers/shared/src/business/fairs';

export interface Fair extends FairInput {
  id: string;
}

const db = supabase as unknown as SupabaseClient;
export const COUNTRIES = ['AT', 'BE', 'CH', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GB', 'GR', 'HU', 'IE', 'IT', 'LT', 'LV', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'TR'];
const names = new Intl.DisplayNames('en', { type: 'region' });
const countryName = (code: string): string => (code === UNKNOWN_COUNTRY ? 'Not known' : names.of(code) ?? code);
const SORTED = [...COUNTRIES].sort((a, b) => countryName(a).localeCompare(countryName(b)));
const date = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const EMPTY: FairInput = { name: '', place: '', country: '', starts_on: '', ends_on: '' };

const CARD = 'rounded-[10px] border border-mh-rule bg-white p-4';
const FIELD = 'min-h-[44px] w-full rounded-md border border-mh-rule bg-white px-3 text-base text-mh-graphite';
const LABEL = 'mb-1 block text-sm font-semibold text-mh-graphite';
const LINK = 'inline-flex min-h-[44px] items-center font-semibold text-mh-teal underline disabled:opacity-60';
const BUTTON = 'inline-flex min-h-[44px] items-center rounded-md bg-mh-teal px-4 font-semibold text-white disabled:opacity-60';

const failed = (e: unknown): string => (e instanceof AgentApiRequestError ? describeAgentError(e).title : 'That did not work. Try again.');

function CountrySelect({ id, value, onChange, unknown }: { id: string; value: string; onChange: (v: string) => void; unknown?: boolean }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={FIELD}>
      {!unknown && <option value="">Choose</option>}
      {SORTED.map((c) => <option key={c} value={c}>{countryName(c)}</option>)}
      {unknown && <option value={UNKNOWN_COUNTRY}>Not known</option>}
    </select>
  );
}

function FairForm({ api, onSaved, today }: { api: AgentApiClient; onSaved: () => void; today: string }) {
  const id = useId();
  const [fair, setFair] = useState<FairInput>(EMPTY);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof FairInput) => (v: string) => setFair((f) => ({ ...f, [k]: v }));
  const save = async () => {
    const wrong = fairProblem(fair, today);
    setProblem(wrong ?? '');
    if (wrong) return;
    setBusy(true);
    try {
      await api.saveFair(fair);
      setFair(EMPTY);
      onSaved();
    } catch (e) {
      setProblem(failed(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
      {FAIR_SUGGESTIONS.filter((s) => s.ends_on >= today).map(({ source, ...s }) => (
        <p key={s.name} className="text-sm text-mh-slate">
          Suggestion: {s.name}, {s.place}, {date(s.starts_on)} to {date(s.ends_on)} (<a className="text-mh-teal underline" href={source} target="_blank" rel="noopener noreferrer">dates on its website</a>).{' '}
          <button type="button" className={LINK} onClick={() => setFair(s)}>Fill in {s.name}</button>
        </p>
      ))}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor={`${id}n`} className={LABEL}>Name of the fair</label><input id={`${id}n`} value={fair.name} maxLength={FAIR_LIMITS.name} onChange={(e) => set('name')(e.target.value)} className={FIELD} /></div>
        <div><label htmlFor={`${id}p`} className={LABEL}>Town</label><input id={`${id}p`} value={fair.place} maxLength={FAIR_LIMITS.place} onChange={(e) => set('place')(e.target.value)} className={FIELD} /></div>
        <div><label htmlFor={`${id}c`} className={LABEL}>Country</label><CountrySelect id={`${id}c`} value={fair.country} onChange={set('country')} /></div>
        <div className="min-w-0"><label htmlFor={`${id}s`} className={LABEL}>First day</label><input id={`${id}s`} type="date" value={fair.starts_on} onChange={(e) => set('starts_on')(e.target.value)} className={FIELD} /></div>
        <div className="min-w-0"><label htmlFor={`${id}e`} className={LABEL}>Last day</label><input id={`${id}e`} type="date" value={fair.ends_on} onChange={(e) => set('ends_on')(e.target.value)} className={FIELD} /></div>
      </div>
      {problem && <p role="alert" className="text-sm font-semibold text-mh-problem">{problem}</p>}
      <button type="submit" disabled={busy} className={BUTTON}>Save fair</button>
    </form>
  );
}

/** Text of a file: UTF-8, else the Windows encoding that spreadsheets write. */
export async function fileText(file: Blob): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const LIST_PROBLEMS = {
  too_large: 'This list is larger than 1 MB. Import it in parts.',
  not_text: 'This is not a text file. Save the table as CSV first, or paste the names.',
  empty: 'No company was found in this list.',
  no_company: 'This looks like a list of persons: no column is named Company. Nothing was sent. Write Company above the column with the companies.',
} as const;

const plural = (n: number, one: string, many: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

function ListImport({ api, fair, onImported }: { api: AgentApiClient; fair: Fair; onImported: () => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [country, setCountry] = useState(fair.country);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [result, setResult] = useState<string[]>([]);
  /** Names that can be a person's: not stored, and only here until the owner says which are companies. */
  const [asked, setAsked] = useState<ExhibitorEntry[]>([]);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());

  const run = async (raw: string) => {
    setProblem('');
    setResult([]);
    setAsked([]);
    const list = parseExhibitors(raw);
    if (list.ok === false) {
      setProblem(LIST_PROBLEMS[list.error]);
      return;
    }
    if (await send(list.entries, list.empty, list.more)) setText('');
  };
  const confirm = async () => {
    setProblem('');
    const rest = asked.filter((_, i) => !ticked.has(i));
    const chosen = asked.filter((_, i) => ticked.has(i)).map((e) => ({ ...e, company: true as const }));
    // The rest stays in question.
    if (await send(chosen, 0, false)) setAsked(rest);
  };
  const send = async (all: ExhibitorEntry[], empty: number, more: boolean): Promise<boolean> => {
    setBusy(true);
    const sum = { added: 0, completed: 0, duplicates: 0, unusable: empty, competitors: 0 };
    const persons: ExhibitorEntry[] = [];
    let done = 0;
    try {
      for (const entries of batches(all)) {
        const a = await api.importExhibitors(fair.id, country, entries);
        for (const k of Object.keys(sum) as Array<keyof typeof sum>) sum[k] += a[k];
        persons.push(...a.persons.flatMap((at) => entries[at] ?? []));
        done += entries.length;
      }
      setAsked(persons);
      setTicked(new Set());
      return true;
    } catch (e) {
      setProblem(`${failed(e)} ${done > 0 ? `The first ${done} lines are imported. ` : ''}You can import the same list again: nothing is added twice.`);
      return false;
    } finally {
      setBusy(false);
      setResult([
        `${plural(sum.added, 'company', 'companies')} added.`,
        ...(sum.completed ? [`${plural(sum.completed, 'company', 'companies')} on the list already, now with more details.`] : []),
        `${plural(sum.duplicates, 'duplicate', 'duplicates')} left out.`,
        ...(sum.competitors ? [`${plural(sum.competitors, 'of them is', 'of them are')} marked as competitor and never proposed.`] : []),
        ...(persons.length ? [`${plural(persons.length, 'name', 'names')} not stored yet: possibly a person.`] : []),
        ...(sum.unusable ? [`${plural(sum.unusable, 'line', 'lines')} without a usable name.`] : []),
        ...(more ? [`Only the first ${FAIR_LIMITS.entries.toLocaleString('en-US')} lines were read. Import the rest as a second list.`] : []),
      ]);
      onImported();
    }
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > FAIR_LIMITS.file) {
      setResult([]);
      setProblem(LIST_PROBLEMS.too_large);
      return;
    }
    await run(await fileText(file));
  };

  return (
    <div className="mt-3 space-y-3 border-t border-mh-rule pt-3">
      <div>
        <label htmlFor={`${id}t`} className={LABEL}>Exhibitors, one company a line, or a table with a first line such as Company; Country; Website; Category</label>
        <textarea id={`${id}t`} rows={6} value={text} onChange={(e) => setText(e.target.value)} className={`${FIELD} py-2`} />
      </div>
      <div className="max-w-xs">
        <label htmlFor={`${id}c`} className={LABEL}>Country when the list names none</label>
        <CountrySelect id={`${id}c`} value={country} onChange={setCountry} unknown />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <button type="button" disabled={busy || !text.trim()} onClick={() => void run(text)} className={BUTTON}>Import list</button>
        <div className="min-w-0">
          <label htmlFor={`${id}f`} className={LABEL}>Or choose a CSV or text file (up to 1 MB); it is imported at once</label>
          <input id={`${id}f`} type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" disabled={busy} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} className="block min-h-[44px] w-full py-2 text-sm text-mh-slate" />
        </div>
      </div>
      <p className="text-sm text-mh-muted">Only name, country, website and category are used. Contact persons, addresses and telephone numbers are not sent.</p>
      <div role="status" className="text-sm text-mh-graphite">
        {busy && <p>Importing</p>}
        {result.length > 0 && <ul className="list-disc pl-5" data-testid="fair-result">{result.map((r) => <li key={r}>{r}</li>)}</ul>}
      </div>
      {asked.length > 0 && (
        <fieldset className="space-y-1" data-testid="fair-asked">
          <legend className={LABEL}>Which of these are companies?</legend>
          <p className="text-sm text-mh-slate">They have no legal form and no website that goes with the name, so they could be persons. Only what you tick is stored.</p>
          <button type="button" className={LINK} onClick={() => setTicked(ticked.size === asked.length ? new Set() : new Set(asked.keys()))}>{ticked.size === asked.length ? 'Untick all' : 'Tick all'}</button>
          <ul className="max-h-80 overflow-y-auto">
            {asked.map((e, i) => (
              <li key={i}>
                <label className="flex min-h-[44px] items-center gap-3 text-base text-mh-graphite">
                  <input type="checkbox" className="h-5 w-5 shrink-0" checked={ticked.has(i)} onChange={() => setTicked((old) => { const next = new Set(old); if (!next.delete(i)) next.add(i); return next; })} />
                  <span className="min-w-0 break-words">{e.name}</span>
                </label>
              </li>
            ))}
          </ul>
          <button type="button" className={BUTTON} disabled={busy || ticked.size === 0} onClick={() => void confirm()}>Add the ticked companies</button>
        </fieldset>
      )}
      {problem && <p role="alert" className="text-sm font-semibold text-mh-problem">{problem}</p>}
    </div>
  );
}

function FairCard({ api, fair, shown, onShow, onChanged }: { api: AgentApiClient | null; fair: Fair; shown: boolean; onShow: (f: Fair | null) => void; onChanged: () => void }) {
  const [importing, setImporting] = useState(false);
  const [sure, setSure] = useState(false);
  const [problem, setProblem] = useState('');
  const noDrafts = !(DRAFT_COUNTRIES as readonly string[]).includes(fair.country);
  const remove = async () => {
    const { error } = await db.from('radar_fairs').delete().eq('id', fair.id);
    if (error) {
      setProblem('The fair could not be deleted. Try again.');
      return;
    }
    if (shown) onShow(null);
    onChanged();
  };
  return (
    <li className={CARD} data-testid="radar-fair">
      <h3 className="break-words text-base font-bold text-mh-graphite">{fair.name}</h3>
      <p className="text-sm text-mh-slate">{fair.place}, {countryName(fair.country)}, {date(fair.starts_on)}{fair.ends_on !== fair.starts_on && ` to ${date(fair.ends_on)}`}</p>
      {noDrafts && (
        <p className="mt-2 text-sm text-mh-graphite">
          <strong>For your own visits.</strong> Companies from {countryName(fair.country)} get no draft: {fair.country === 'IT' ? 'Italian law asks for consent before an advertising e-mail, also from companies' : 'no cold mail goes to this country'}. This stays so unless a lawyer clears it.
          Exhibitors from {DRAFT_COUNTRIES.map(countryName).join(', ')} can still be proposed when you chose these countries.
        </p>
      )}
      <div className="mt-1 flex flex-wrap gap-x-5">
        <button type="button" className={LINK} aria-expanded={importing} disabled={!api} onClick={() => setImporting(!importing)}>Import exhibitors</button>
        <button type="button" className={LINK} aria-pressed={shown} onClick={() => onShow(shown ? null : fair)}>{shown ? 'Show the whole radar' : 'Show its list'}</button>
        <button type="button" className={LINK} onClick={() => (sure ? void remove() : setSure(true))}>{sure ? 'Yes, delete the fair and its list' : 'Delete'}</button>
        {sure && <button type="button" className={LINK} onClick={() => setSure(false)}>Keep it</button>}
      </div>
      {problem && <p role="alert" className="text-sm font-semibold text-mh-problem">{problem}</p>}
      {importing && api && <ListImport api={api} fair={fair} onImported={onChanged} />}
    </li>
  );
}

export function FairsPanel({ shown, onShow, today = new Date().toISOString().slice(0, 10) }: { shown: Fair | null; onShow: (f: Fair | null) => void; today?: string }) {
  const probe = useAgentApi();
  const api = probe.data?.available ? probe.data.client : null;
  const queries = useQueryClient();
  const [adding, setAdding] = useState(false);
  const fairs = useQuery({
    queryKey: ['radar-fairs'],
    queryFn: async (): Promise<Fair[]> => {
      const { data, error } = await db.from('radar_fairs').select('id,name,place,country,starts_on,ends_on').order('starts_on', { ascending: true }).limit(50);
      if (error) throw new Error('fairs');
      return (data ?? []) as Fair[];
    },
  });
  const changed = () => {
    void queries.invalidateQueries({ queryKey: ['radar-fairs'] });
    void queries.invalidateQueries({ queryKey: ['radar-companies'] });
  };
  return (
    <section aria-labelledby="radar-fairs" className="mb-6 space-y-3">
      <h2 id="radar-fairs" className="text-lg font-bold text-mh-graphite">Trade fairs</h2>
      <p className="text-sm text-mh-slate">
        Enter a fair and import its list of exhibitors. While the source &quot;fairs&quot; is on in &quot;Radar for new companies&quot;, builders of machines and equipment are proposed from eight to four weeks before the fair.
        A fair and its list are deleted 30 days after its last day.
      </p>
      {fairs.error && <p role="alert" className="text-sm font-semibold text-mh-problem">The fairs could not be read. Reload the page to try again.</p>}
      {fairs.data && fairs.data.length > 0 && (
        <ul className="space-y-3">{fairs.data.map((f) => <FairCard key={f.id} api={api} fair={f} shown={shown?.id === f.id} onShow={onShow} onChanged={changed} />)}</ul>
      )}
      {probe.data && !api && <p className="text-sm text-mh-muted">Fairs cannot be entered right now. Reload the page to try again.</p>}
      {api && (adding
        ? <div className={CARD}><FairForm api={api} today={today} onSaved={() => { setAdding(false); changed(); }} /></div>
        : <button type="button" className={LINK} onClick={() => setAdding(true)}>Add a fair</button>)}
    </section>
  );
}
