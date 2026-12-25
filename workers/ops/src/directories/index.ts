// Directories and backlinks (roadmap WP 6.3): job 'directories' of cron/schedule.ts, Mondays 05:50 UTC, flag
// agent.directories (seeded off). It takes the next directories of the curated list (directories.json) for the countries
// of the setting and puts a hand-over card for each: "Open the directory", the description, the address of our website,
// what it costs and what the owner fills in himself.
//
// Rules
//   - Hand-over only. Nothing here opens a directory, makes an account, fills in a form or answers a captcha; the owner
//     does, and says so on the card (submitted, declined) and on the lead page (listed, with the address of the entry).
//   - Without a country in the setting nothing is proposed (decision D-8). Paid entries only with their own setting.
//   - A model writes the description only, from the facts of text.ts. Two refused answers: the card gets the "direct
//     manufacturer" sentence of the website instead and says so. A provider that is not available: next week again.
//   - One row and one card per directory, for ever. A row whose card did not get out is finished by the next run, with
//     the full time to answer: by then the draft of the first attempt may have expired without anybody seeing it.
//   - One run per text (agent 'directories', key directories:<id>:<date>) carries its AI cost; monthly cap of the flag.
//   - Runs and log lines hold ids, codes and numbers.

import { DIRECT_MANUFACTURER_TEXT } from '../../../../middleware/labels/directManufacturer';
import { formatLogLine } from '../../../shared/src/http/log';
import { DEFAULT_TENANT_ID, readFlag, type AgentFlag } from '../agents/flags';
import { monthlyCapReached } from '../agents/monthly-cap';
import { loadPrompt, registerPromptSource, selectPrompt } from '../agents/prompts/registry';
import listingPrompt from '../agents/prompts/directories/listing.v1.md';
import listingSchema from '../agents/prompts/directories/listing.v1.schema.json';
import { addUsage, closeRun, EMPTY_USAGE, openRun } from '../agents/runs';
import { createDraft, neverShown, reopenDraft, type NewDraft } from '../drafts/index';
import { getDraft } from '../drafts/store';
import { LOG_PREFIX, type OpsEnv } from '../env';
import type { JsonSchemaObject, LlmContent, Ports } from '../ports/index';
import type { ScraperDeps } from '../scrapers/context';
import { checkLinks } from './link-check';
import { countryOf, DIRECTORIES, nextDirectories, siteAddress, type Directory } from './list';
import { settleListings, TABLE, type ListingRow } from './store';
import { cleanListing, FACTS, FILL_IN, lengthFor, listingProblems, refusalReasons, type ListingProblem } from './text';

registerPromptSource('directories.listing@v1', listingPrompt, listingSchema as Record<string, unknown>);

export const DIRECTORIES_AGENT = 'directories' as const;
export const DIRECTORIES_FLAG = 'agent.directories' as const;
/** Cards a week without a setting, and at most (registry.ts has the same limits). */
export const PER_WEEK = 3;
export const PER_WEEK_MAX = 5;

/** There were directories to propose and no card could be made: the run is 'failed'. */
class DirectoriesNotShown extends Error {
  constructor() {
    super('no card could be made');
    this.name = 'DirectoriesNotShown';
  }
}

export interface DirectorySettings {
  countries: string[];
  perWeek: number;
  paid: boolean;
  checkLinks: boolean;
}

/** Pure: the settings of the flag; anything odd counts as not set. */
export function directorySettings(flag: Pick<AgentFlag, 'value'>): DirectorySettings {
  const { countries, per_week, paid, check_links } = flag.value;
  const n = typeof per_week === 'number' && Number.isInteger(per_week) && per_week >= 0 ? per_week : PER_WEEK;
  return {
    countries: Array.isArray(countries) ? [...new Set(countries.filter((c): c is string => typeof c === 'string' && /^[A-Z]{2}$/.test(c)))] : [],
    perWeek: Math.min(n, PER_WEEK_MAX),
    paid: paid === true,
    checkLinks: check_links === true,
  };
}

/** Pure: the user turn. Everything in it is our own text, but for the refused words of the model's first answer. */
export function listingContent(d: Directory, reasons: readonly string[] = []): LlmContent[] {
  return [{
    type: 'text',
    text: JSON.stringify({
      directory: { name: d.name, covers: d.covers }, language: d.language, length: lengthFor(d), facts: FACTS.map((f) => f.text),
      ...(reasons.length > 0 ? { refused: reasons } : {}),
    }),
  }];
}

interface Listing {
  text: string;
  /** For the person who checks it; null for an English text. */
  english: string | null;
  own: boolean;
}

/** The description, or null when it has to wait for next week. */
async function writeListing(env: OpsEnv, ports: Ports, d: Directory, flag: AgentFlag, tenant: string, parentRunId: string): Promise<Listing | null> {
  const prompt = selectPrompt('directories.listing', flag);
  const day = ports.clock.now().toISOString().slice(0, 10);
  const run = await openRun(ports.db, { agent: DIRECTORIES_AGENT, trigger: 'cron', idempotency_key: `${DIRECTORIES_AGENT}:${d.id}:${day}`, parent_run_id: parentRunId, prompt_version: prompt, tenant_id: tenant });
  if (!run.created) return null;
  let usage = { ...EMPTY_USAGE, by_step: {} };
  let refused: ListingProblem[] = [];
  let reasons: string[] = [];
  try {
    const loaded = await loadPrompt(prompt);
    for (const step of ['listing', 'listing-2']) {
      const r = await ports.llm.call<{ listing: string; english: string }>({
        prompt, route: loaded.entry.route, system: loaded.system, user: listingContent(d, reasons), schema: loaded.schema as unknown as JsonSchemaObject, maxTokens: loaded.entry.max_tokens,
        meta: { agent: DIRECTORIES_AGENT, run_id: run.run_id, tenant_id: tenant, step },
      });
      if (r.usage) usage = addUsage(usage, r.usage, step);
      if (!r.ok) {
        if (r.retryable || r.code === 'budget' || r.code === 'provider_4xx') {
          await closeRun(ports.db, run.run_id, { status: 'failed', error: `llm_${r.code}` }, usage);
          return null;
        }
        break;
      }
      const text = cleanListing(r.value.listing);
      refused = listingProblems(text, lengthFor(d), d.language);
      if (refused.length > 0) {
        reasons = refusalReasons(text, refused, d.language);
        continue;
      }
      const english = d.language === 'en' ? null : cleanListing(r.value.english) || null;
      await closeRun(ports.db, run.run_id, { status: 'succeeded', output: { directory: d.id, characters: text.length } }, usage);
      return { text, english, own: false };
    }
    await closeRun(ports.db, run.run_id, { status: 'skipped', error: 'no_usable_text', output: { directory: d.id, problems: refused } }, usage);
    return { text: DIRECT_MANUFACTURER_TEXT[d.language], english: d.language === 'en' ? null : DIRECT_MANUFACTURER_TEXT.en, own: true };
  } catch (error) {
    await closeRun(ports.db, run.run_id, { status: 'failed', error: 'listing_failed' }, usage).catch(() => undefined);
    throw error;
  }
}

const COST: Readonly<Record<Directory['cost'], string>> = { free: 'Free', free_basic: 'Free basic entry', ask: 'Not stated', paid: 'PAID' };

/** Pure: the card. Everything the owner needs next to the form; the description is the text to copy. */
export function listingDraft(d: Directory, row: Pick<ListingRow, 'id' | 'listing_text' | 'site_url'>, o: { english: string | null; own: boolean; parent_run_id: string; tenant_id: string }): NewDraft {
  const min = lengthFor(d).min;
  const parameters = d.parameters === 'forbidden' ? 'The directory allows no parameters, so requests cannot be told apart by link'
    : d.parameters === 'unknown' ? 'The pages say nothing about parameters. If the form refuses the address, leave out everything from the "?"' : null;
  return {
    channel: 'directory_listing',
    source: 'directories',
    dedupe_key: d.id,
    title: d.name,
    body: row.listing_text,
    target: `${countryOf(d)}: ${d.covers}`,
    target_url: d.register_url,
    language: d.language,
    details: [
      ...(o.own ? [{ label: 'Text', value: 'No written text passed the check. This is the standard sentence of our website; add to it by hand' }] : []),
      ...(d.min_chars && row.listing_text.length < min ? [{ label: 'Too short', value: `The form asks for at least ${d.min_chars} characters` }] : []),
      { label: 'Before you start', value: 'Search the directory for Microns Hub first. An entry that exists is changed, never made twice' },
      { label: 'Company name', value: 'Microns Hub' },
      { label: 'Website', value: row.site_url },
      ...(d.website === 'not_in_free' ? [{ label: 'Link', value: 'The free entry shows no link to our website' }] : []),
      ...(parameters ? [{ label: 'If refused', value: parameters }] : []),
      { label: 'Cost', value: `${COST[d.cost]}. ${d.cost_note}` },
      { label: 'Greek companies', value: `${d.foreign === 'yes' ? 'Accepted' : 'Unclear'}. ${d.foreign_note}` },
      { label: 'Rules', value: d.rules_note },
      { label: 'Fill in yourself', value: FILL_IN },
      { label: 'Read on', value: `${d.checked.date}${d.register_page_read ? '' : '; the registration page itself did not open for our reader'}` },
      ...(o.english ? [{ label: 'In English', value: o.english, of_text: true as const }] : []),
    ],
    meta: { listing_id: row.id },
    subject_type: 'directory_listing',
    subject_id: row.id,
    parent_run_id: o.parent_run_id,
    trigger: 'cron',
    tenant_id: o.tenant_id,
  };
}

export async function runDirectories(env: OpsEnv, ports: Ports, runId: string, o: { scraper?: Partial<ScraperDeps> } = {}): Promise<Record<string, number>> {
  const { db } = ports;
  const now = ports.clock.now();
  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  const flag = await readFlag(env, DIRECTORIES_FLAG, tenant);
  const settings = directorySettings(flag);
  const rows = await settleListings(db, now);
  const counts = { proposed: 0, waiting: 0, failed: 0, checked: 0, lost: 0 };

  const show = async (d: Directory, row: ListingRow, english: string | null, own: boolean): Promise<void> => {
    const draft = await createDraft(env, ports, listingDraft(d, row, { english, own, parent_run_id: runId, tenant_id: tenant }));
    const stored = await getDraft(db, draft.draft_id);
    if (stored && (await neverShown(ports, stored))) {
      await reopenDraft(env, ports, stored, { subject: stored.subject, body: stored.body, meta: stored.meta, by: DIRECTORIES_AGENT, note: 'The first card did not get out' }, { tenant_id: tenant });
    }
    await db.update(TABLE, { draft_id: draft.draft_id }, { filters: [['id', 'eq', row.id]] });
    counts.proposed++;
  };
  const guarded = async (d: Directory, work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch {
      counts.failed++;
      console.error(formatLogLine(LOG_PREFIX, 'directory proposal failed', { directory: d.id }));
    }
  };

  // Rows an interrupted run left without a card. Their English version is not stored.
  for (const row of rows.filter((r) => r.status === 'proposed' && !r.draft_id)) {
    const d = DIRECTORIES.find((x) => x.id === row.directory);
    if (d) await guarded(d, () => show(d, row, null, row.listing_text === DIRECT_MANUFACTURER_TEXT[d.language]));
  }

  const next = nextDirectories({ countries: settings.countries, known: new Set(rows.map((r) => r.directory)), limit: Math.max(0, settings.perWeek - counts.proposed), paid: settings.paid });
  for (const d of next) {
    if (await monthlyCapReached(env, ports, DIRECTORIES_FLAG, flag)) {
      counts.waiting += next.length - next.indexOf(d);
      break;
    }
    await guarded(d, async () => {
      const listing = await writeListing(env, ports, d, flag, tenant, runId);
      if (!listing) {
        counts.waiting++;
        return;
      }
      const [row] = await db.insert<ListingRow & Record<string, unknown>>(TABLE, {
        tenant_id: tenant, directory: d.id, country: countryOf(d), language: d.language, url: d.register_url, site_url: siteAddress(env.SITE_ORIGIN, d), status: 'proposed', listing_text: listing.text,
      }, { onConflict: ['directory'], ignoreDuplicates: true, returning: '*' });
      if (row) await show(d, row, listing.english, listing.own);
    });
  }

  if (settings.checkLinks) Object.assign(counts, await checkLinks(env, db, rows, now, o.scraper));
  if (counts.failed > 0 && counts.proposed === 0) throw new DirectoriesNotShown();
  return counts;
}
