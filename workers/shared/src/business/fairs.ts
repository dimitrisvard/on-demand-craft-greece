// Trade fairs of the radar (roadmap WP 10.3): what the page Radar and microns-ops share. Pure.
//
//   parseExhibitors(text)   a pasted or uploaded list to entries, in the browser: text with one company a line, or CSV
//   exhibitorName, withoutContact   what of a name or a category may be kept: used here and once more by the server
//   batches(entries)        the entries in requests the server takes
//   isFairsBody, isFairsAnswer   the contract of POST /api/agent/radar-fairs
//
// Rules
//   - The list comes from the owner. Nothing here or on the server reads the website of a fair.
//   - Four columns are used: name, country, website, category. Everything else stays in the browser: an address, a telephone
//     number or a contact person of the list is never sent. An e-mail address inside a used column is taken out here.
//   - A value never begins with a sign that a spreadsheet reads as a formula (= + - @), and has no line break. The server
//     cleans every value again (ops/src/radar/fairs.ts): it does not trust this file.
//   - A comma separates columns only when the first line names the columns. In every other line the name ends at the first
//     comma, unless a legal form comes behind it ("Rossi, S.p.A."), and before a street, a telephone number or a contact person.
//   - The column of the company is the one that says so (company, azienda, Firma). "Name" counts only without such a column
//     and without one for surnames or first names: that is a list of persons, and nothing of it is sent.

import { LEGAL_FORMS } from './legal-forms';

export const FAIR_LIMITS = { file: 1_000_000, entries: 3000, batch: 150, batch_bytes: 45_000, name: 120, place: 60, value: 160, days_ahead: 400, days_long: 21 } as const;

/** Countries a first mail may go to: those of ops/src/outreach/countries.ts (a test compares them). */
export const DRAFT_COUNTRIES = ['FI', 'FR', 'GB', 'SE'] as const;
export const UNKNOWN_COUNTRY = 'ZZ';

/** Drafts for exhibitors are proposed from eight to four weeks before the fair. */
export const FAIR_WINDOW = { from_days: 56, to_days: 28 } as const;

export interface FairInput {
  name: string;
  place: string;
  country: string;
  starts_on: string;
  ends_on: string;
}

/** Filled into the form on a click, never stored by itself. Dates read on https://mecspe.com/en/ on 25 Dec 2026 ("03 - 05 March 2027 | BolognaFiere"). */
export const FAIR_SUGGESTIONS: ReadonlyArray<FairInput & { source: string }> = [
  { name: 'MECSPE', place: 'Bologna', country: 'IT', starts_on: '2027-03-03', ends_on: '2027-03-05', source: 'https://mecspe.com/en/' },
];

export interface ExhibitorEntry {
  name: string;
  /** As the list writes it; the server knows the names. */
  country?: string;
  website?: string;
  category?: string;
  /** The owner confirmed that this name is a company's, not a person's. */
  company?: true;
}

export type FairsBody = ({ v: 1; op: 'create' } & FairInput) | { v: 1; op: 'import'; fair_id: string; country: string; entries: ExhibitorEntry[] };

export interface FairsAnswer {
  v: 1;
  ok: true;
  fair_id: string;
  added: number;
  /** Imported before, and this list added what was missing: website, country or category. */
  completed: number;
  /** Twice in the list, or imported before. */
  duplicates: number;
  /** Names that can be a person's: not stored. Their places in `entries`, for the question on the page. */
  persons: number[];
  /** Not usable as a name of a company. */
  unusable: number;
  /** Of the added ones: do our own trade. */
  competitors: number;
}

type Column = 'name' | 'country' | 'website' | 'category';
const COMPANY_HEADER = /^(?:(?:company|exhibitor|organi[sz]ation|business)(?: name)?|companies|exhibitors|firma|firmenname|name der firma|aussteller|unternehmen|azienda|nome (?:azienda|espositore|ditta)|ragione sociale|espositor[ei]|ditta|soci[eé]t[eé]|raison sociale|nom (?:de l['\u2019]entreprise|de la soci[eé]t[eé]|exposant)|entreprise|exposants?|empresa|raz[oó]n social|expositor(?:es)?|bedrijf(?:snaam)?|yritys|företag|utställare)$/i;
/** The name of whom? A company's only when nothing else in the line speaks of persons or companies. */
const NAME_HEADER = /^(?:name|nome|nom|nombre|naam|namn|nimi)$/i;
const PERSON_HEADER = /^(?:cognome|(?:sur|last ?|family ?|first ?|given ?)name|nachname|familienname|vorname|pr[eé]nom|nom de famille|apellidos?|achternaam|voornaam|efternamn|förnamn|sukunimi|etunimi)$/i;
const HEADERS: ReadonlyArray<readonly [Column, RegExp]> = [
  ['country', /^(?:country|land|paese|nazione|stato|pays|pa[ií]s|maa)$/i],
  ['website', /^(?:web ?site|web|url|homepage|sito(?: web| internet)?|site(?: web| internet)?|internet|p[aá]gina web)$/i],
  ['category', /^(?:categor(?:y|ies|ia|ie|ía)|sectors?|settor[ei]|products?|prodotti|produits?|produkte|kategorie|branche|secteur|activit(?:y|é)|description|descrizione|beschreibung)$/i],
];

/** One line without control characters, addresses and the first sign of a formula. */
export function plainValue(v: string, max: number = FAIR_LIMITS.value): string {
  return v
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]+/g, ' ')
    .replace(/[^\s@<>,;]{1,64}@[^\s@<>,;]{1,190}/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s=+\-@'"]+/, '')
    .trim()
    .slice(0, max)
    .trim();
}

const LEGAL_START = new RegExp(`^\\s*(?:${LEGAL_FORMS})(?![\\p{L}\\d])`, 'iu');
const LEGAL_INSIDE = new RegExp(`(?:^|[^\\p{L}\\d])(?:${LEGAL_FORMS})(?![\\p{L}\\d])`, 'iu');
const CONTACT = 'tel|telephone|phone|telefono?|t[e\u00e9]l[e\u00e9]phone|puhelin|fax|contacts?|contact person|contatt[oi]|referente|responsabile|ansprechpartner(?:in)?|kontakt|yhteyshenkil\u00f6|attn|c\\/o';
/** Where something else than the company begins. */
const NOT_COMPANY: readonly RegExp[] = [
  // "Tel. 051 ...", "Contact: Anna"; not "Phoenix Contact GmbH".
  new RegExp(`(?:^|[^\\p{L}\\d])(?:${CONTACT}|mob|mobile?|cell|cellulare|handy|e-?mail)\\s*(?:[.:]|\\(?\\+?\\d[\\d\\s./()-]{4})`, 'iu'),
  new RegExp(`(?:\\s[-\\u2013|/]|[(,;:|])\\s*(?:${CONTACT})(?![\\p{L}\\d])`, 'iu'),
  // Seven digits and more with the signs of a telephone number between them.
  /(?:\+|\()?\d(?:[\s()./-]{0,3}\d){6,}/u,
  // A street with a number: "Via Roma 12", "10 rue de Lyon", "Hauptstr. 5".
  /\s(?:via|viale|v\.le|piazza|p\.zza|corso|strada|calle|avenida|rue|avenue|boulevard|route de|chemin)\s(?:[^\d]{1,60})\d/iu,
  /\s\d+\s*(?:bis|ter)?,?\s+(?:rue|avenue|boulevard|route|chemin|all[eé]e)\s/iu,
  /\s[\p{L}.-]*(?:str\.|stra(?:ss|\u00df)e|gatan|v[aä]gen|straat|katu)\s*\d/iu,
];

/** The value up to a contact person, a telephone number or a street. */
export function withoutContact(v: string): string {
  const at = NOT_COMPANY.map((r) => v.search(r)).filter((i) => i >= 0);
  return (at.length > 0 ? v.slice(0, Math.min(...at)) : v).replace(/[\s,;:|/(\u2013-]+$/u, '').trim();
}

/** The name of the company alone, '' when nothing of the value is one. */
export function exhibitorName(v: string): string {
  const parts = withoutContact(v).split(',');
  const last = parts[parts.length - 1];
  // "Smith, Jones & Co. Ltd" is one name.
  if (parts.length > 1 && !LEGAL_INSIDE.test(parts[0]) && /[&+]|\s(?:and|und|et|e|och|ja|y)\s/i.test(last) && LEGAL_INSIDE.test(last)) return parts.join(',').trim();
  let end = 1;
  while (end < parts.length && LEGAL_START.test(parts[end])) end++;
  return parts.slice(0, end).join(',').trim();
}

/** Rows of a CSV text with quotes; stops after `max` rows. */
function csvRows(text: string, separator: string, max: number): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  while (at < text.length && rows.length < max) {
    let value: string;
    if (text[at] === '"') {
      let end = at + 1;
      while (end < text.length && !(text[end] === '"' && text[end + 1] !== '"')) end += text[end] === '"' ? 2 : 1;
      value = text.slice(at + 1, end).replace(/""/g, '"');
      at = end + 1;
      while (at < text.length && text[at] !== separator && text[at] !== '\n') at++;
    } else {
      let end = at;
      while (end < text.length && text[end] !== separator && text[end] !== '\n') end++;
      value = text.slice(at, end);
      at = end;
    }
    row.push(value);
    if (text[at] !== separator) {
      rows.push(row);
      row = [];
    }
    at++;
  }
  if (row.length > 0) rows.push(row);
  return rows;
}

export type ParsedList = { ok: true; entries: ExhibitorEntry[]; /** Lines without a name. */ empty: number; more: boolean } | { ok: false; error: 'too_large' | 'not_text' | 'empty' | 'no_company' };

const looksLikeSite = (v: string): boolean => /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,24}(?:[/?#]\S*)?$/i.test(v.trim());

export function parseExhibitors(raw: string): ParsedList {
  if (raw.length > FAIR_LIMITS.file) return { ok: false, error: 'too_large' };
  // A workbook or PDF read as text.
  if (raw.startsWith('PK\u0003\u0004') || raw.startsWith('%PDF') || raw.includes('\u0000')) return { ok: false, error: 'not_text' };
  const text = raw.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').trim();
  if (!text) return { ok: false, error: 'empty' };
  const first = text.split('\n', 1)[0];
  const headings = (separator: string): string[] => (csvRows(first, separator, 1)[0] ?? []).map((h) => plainValue(h));
  const ofPersons = (separator: string): boolean => headings(separator).some((h) => PERSON_HEADER.test(h));
  const roles = (separator: string): Array<Column | null> => {
    const all = headings(separator);
    const company = all.findIndex((h) => COMPANY_HEADER.test(h));
    const name = company >= 0 || ofPersons(separator) ? company : all.findIndex((h) => NAME_HEADER.test(h));
    return all.map((h, i) => (i === name ? 'name' : HEADERS.find(([, words]) => words.test(h))?.[0] ?? null));
  };
  const separators = ['\t', ';', ','];
  const headed = separators.find((s) => first.includes(s) && roles(s).includes('name'));
  if (!headed && separators.some((s) => first.includes(s) && ofPersons(s))) return { ok: false, error: 'no_company' };
  const separator = headed ?? separators.slice(0, 2).find((s) => first.includes(s));
  const max = FAIR_LIMITS.entries + 2;
  const rows = separator ? csvRows(text, separator, max) : text.split('\n').slice(0, max).map((line) => [line]);
  let columns: Array<Column | null> | null = headed ? roles(headed) : null;
  if (columns) rows.shift();
  else if (!separator && roles('\n')[0] === 'name') {
    rows.shift();
    columns = ['name'];
  }
  const entries: ExhibitorEntry[] = [];
  let empty = 0;
  for (const row of rows) {
    const e: ExhibitorEntry = { name: '' };
    row.forEach((cell, i) => {
      const role = columns ? columns[i] : i === 0 ? 'name' : looksLikeSite(cell) ? 'website' : /^\s*[A-Z]{2}\s*$/.test(cell) ? 'country' : null;
      if (!role || e[role]) return;
      // "1. Company", "- Company", "Company | Hall 14 Stand B32".
      const v = role === 'name' && !columns ? cell.slice(0, 500).replace(/^\s*(?:[-*\u2022\u00b7]|\d{1,4}[.)])\s+/, '').replace(/[\s|,;\u2013-]+(?:hall|pad(?:iglione)?|stand|booth|halle)\b\.?\s*[A-Z]{0,2}[ .-]?\d.*$/i, '') : cell.slice(0, 500);
      const value = role === 'name' ? exhibitorName(plainValue(v, 500)).slice(0, FAIR_LIMITS.value) : plainValue(role === 'category' ? withoutContact(v) : v);
      if (value) e[role] = value;
    });
    if (e.name.length > 1) entries.push(e);
    else empty++;
  }
  if (entries.length === 0) return { ok: false, error: 'empty' };
  return { ok: true, entries: entries.slice(0, FAIR_LIMITS.entries), empty, more: entries.length > FAIR_LIMITS.entries || rows.length >= max - 1 };
}

export function batches(entries: readonly ExhibitorEntry[]): ExhibitorEntry[][] {
  const out: ExhibitorEntry[][] = [];
  let bytes = Infinity;
  for (const e of entries) {
    const size = new TextEncoder().encode(JSON.stringify(e)).length + 1;
    if (bytes + size > FAIR_LIMITS.batch_bytes || out[out.length - 1].length >= FAIR_LIMITS.batch) {
      out.push([]);
      bytes = 0;
    }
    out[out.length - 1].push(e);
    bytes += size;
  }
  return out;
}

// ----- contract -----

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const only = (x: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(x).every((k) => keys.includes(k));
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isCountry = (v: unknown): v is string => typeof v === 'string' && /^[A-Z]{2}$/.test(v);
export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);

/** What is wrong with a fair, one sentence for the form, or null. */
export function fairProblem(f: FairInput, today: string): string | null {
  if (!text(f.name, FAIR_LIMITS.name) || plainValue(f.name).length < 2) return 'Enter the name of the fair.';
  if (!text(f.place, FAIR_LIMITS.place) || plainValue(f.place).length < 2) return 'Enter the town.';
  if (!isCountry(f.country)) return 'Choose the country.';
  if (!isDay(f.starts_on) || !isDay(f.ends_on)) return 'Enter the first and the last day.';
  const days = (Date.parse(f.ends_on) - Date.parse(f.starts_on)) / 86_400_000;
  if (days < 0) return 'The last day is before the first day.';
  if (days > FAIR_LIMITS.days_long) return 'A fair lasts at most three weeks. Check the dates.';
  if (f.ends_on < today) return 'This fair is over.';
  return (Date.parse(f.starts_on) - Date.parse(today)) / 86_400_000 > FAIR_LIMITS.days_ahead ? 'Enter a fair of the next 13 months.' : null;
}

const isEntry = (x: unknown): x is ExhibitorEntry =>
  isObj(x) && only(x, ['name', 'country', 'website', 'category', 'company']) && (x.company === undefined || x.company === true) && text(x.name, FAIR_LIMITS.value) && ['country', 'website', 'category'].every((k) => x[k] === undefined || text(x[k], FAIR_LIMITS.value));

export function isFairsBody(x: unknown): x is FairsBody {
  if (!isObj(x) || x.v !== 1) return false;
  if (x.op === 'create') return only(x, ['v', 'op', 'name', 'place', 'country', 'starts_on', 'ends_on']) && text(x.name, FAIR_LIMITS.name) && text(x.place, FAIR_LIMITS.place) && isCountry(x.country) && isDay(x.starts_on) && isDay(x.ends_on);
  return x.op === 'import' && only(x, ['v', 'op', 'fair_id', 'country', 'entries']) && typeof x.fair_id === 'string' && UUID.test(x.fair_id) && isCountry(x.country)
    && Array.isArray(x.entries) && x.entries.length > 0 && x.entries.length <= FAIR_LIMITS.batch && x.entries.every(isEntry);
}

const COUNTS = ['added', 'completed', 'duplicates', 'unusable', 'competitors'] as const;
export const isFairsAnswer = (x: unknown): x is FairsAnswer =>
  isObj(x) && x.v === 1 && x.ok === true && typeof x.fair_id === 'string' && [...COUNTS.map((k) => x[k]), ...(Array.isArray(x.persons) ? x.persons : [null])].every((n) => Number.isInteger(n) && Number(n) >= 0);
