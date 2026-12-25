// Source grants (roadmap WP 10.3): small companies and universities that take part in a new research project of the EU which
// builds something, from the open data of CORDIS (Horizon Europe, 2021 to 2027).
//
//   prepareGrants()   new projects that build hardware, from project.csv: a small list, the result of a step of its own
//   findGrants()      their small companies and universities, from organization.csv
//
// What was read on 25 Dec 2026
//   - Data: https://data.europa.eu/data/datasets/cordis-eu-research-projects-under-horizon-europe-2021-2027 ("CORDIS datasets
//     are produced monthly"). CSV in one ZIP of 39 MB: project.csv 57 MB with 24,628 projects, organization.csv 63 MB with
//     152,738 rows. The JSON has 149 MB and one file a project; the search service for data (SPARQL) and the extraction
//     service ask for an EU Login. So: the ZIP, two of its files by range, as a stream (zip-csv.ts).
//   - Reuse: https://cordis.europa.eu/about/legal. Content of the EU under CC BY 4.0 with credit and a note of changes; the
//     dataset itself under the Commission's reuse decision 2011/833/EU. Credit wanted (https://cordis.europa.eu/llms.txt):
//     "European Union, CORDIS - https://cordis.europa.eu - CC BY 4.0"; it stands under the list on the page.
//   - "Materials provided by beneficiaries, including the project objectives" are NOT free. Title and objective are read here
//     to look for words and are then forgotten: neither is stored, shown or quoted. Kept are facts: the short name and number
//     of the project, the day the grant was signed, who takes part and what the organisation gets.
//
// Rules
//   - Monthly without a second timetable: each weekly run asks for the date of the file and reads it only when it is a new
//     one or the countries changed (`seen`).
//   - New = signed in the last NEW_DAYS. The file comes monthly and a run can fail; the unique key keeps it at one row.
//   - Hardware is told by words in code: something that is built (robot, test rig, pilot line) and a word of building, or a
//     prototype or demonstrator next to a physical thing. Networks, training and basic research are left out by the type of
//     the grant. Such words make mistakes in both directions; the owner sees every company before a mail goes out.
//   - Companies: activity type PRC with SME = true, who are partners of the grant (no associated partner: no money from it)
//     and still take part. The size rule of the radar holds: SME is the organisation's own statement, the headcount must be known.
//   - Universities: activity type HES with a name of a university (HES are secondary schools too). No person's name to
//     expect. Their headcount says nothing, so it is not asked (store.ts), and the mail says one fixed sentence about the
//     project and nothing else about them (outreach/write.ts).
//   - Most small companies have no website there: 102 of the 119 rows in new projects of the four countries on that day
//     had none. It is taken from older rows of the same organisation or from the lead list; else the company is
//     shown on the page as "no website found".
//   - VAT number, street, post code, contact form and the order of partners are not read.

import { domainKind, registrableDomain } from '../../../shared/src/business/company-domain';
import { cleanText, companyKey, companyName, day, placeName } from './clean';
import { canBePerson, ownDomain } from './rules';
import type { Find, FoundBatch, SourceInput } from './sources';
import { fieldsOf, openZip, readCsv } from './zip-csv';

export const CORDIS_ZIP = 'https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip';
const NEW_DAYS = 120;
const PROJECTS_MAX = 1500;
const FINDS_MAX = 600;
const DAY_MS = 86_400_000;

/** What is built, in our words, with the words that show it. */
const HARDWARE: ReadonlyArray<readonly [string, RegExp]> = [
  ['test rig', /\btest[- ]?(?:rigs?|bench(?:es)?|stands?)\b/i],
  ['robot', /\b(?:robots?|cobots?|exoskeletons?|robotic (?:arms?|systems?|platforms?|grippers?|cells?))\b/i],
  ['drone', /\b(?:drones?|uavs?|unmanned aerial)\b/i],
  ['satellite', /\b(?:cubesats?|nanosatellites?|satellite (?:platforms?|payloads?|hardware)|launch vehicles?|spacecraft)\b/i],
  ['sensor housing', /\b(?:sensor (?:housings?|nodes?|units?)|housings?|enclosures?)\b/i],
  ['machine', /\b(?:machine tools?|(?:production|agricultural|construction) (?:machines?|machinery)|(?:manufacturing|process) equipment)\b/i],
  ['medical device', /\b(?:medical devices?|surgical (?:tools?|instruments?)|implantable devices?)\b/i],
  ['pilot line', /\bpilot[- ](?:lines?|plants?)\b/i],
  ['mechanical parts', /\b(?:heat exchangers?|gearbox(?:es)?|turbines?|electroly[sz]ers?|actuators?|battery packs?|test vehicles?)\b/i],
];
const BUILDS = /\b(?:prototypes?|prototyping|demonstrators?|built|(?:build|construct|manufactur|fabricat|assembl)\p{L}*|TRL ?[5-8])\b/iu;
const TRIAL = /\b(?:prototypes?|demonstrators?)\b/i;
const THING = /\b(?:hardware|mechanical|devices?|equipment|machines?|vehicles?|aircraft|vessels?|instruments?|sensors?|engines?|motors?)\b/i;
/** Networks and training (CSA, MSCA) and basic research (ERC; its proof of concept stays). */
const NO_HARDWARE = /MSCA|CSA|ERC(?!-POC)/;
const UNIVERSITY = /univers|yliopist|korkeakoul|h[oö]e?gskol|\bcollege\b|polytech|politec|\binstitut|[eé]cole\s+(?:nationale|centrale|sup|polytech|normale)|\b(?:insa|imt|ensam)\b/i;

/** What a project builds, or null. */
export function hardwareOf(text: string): string | null {
  const named = HARDWARE.find(([, words]) => words.test(text));
  if (named && BUILDS.test(text)) return named[0];
  return TRIAL.test(text) && THING.test(text) ? 'prototype' : null;
}

const columnsOf = (header: string, wanted: readonly string[]): number[] => {
  const names = fieldsOf(header.replace(/^\ufeff/, ''));
  const at = wanted.map((w) => names.indexOf(w));
  if (at.includes(-1)) throw new Error('cordis_columns');
  return at;
};

/** Number, short name, day of signing, what is built. */
type Project = readonly [string, string, string, string];
export interface PreparedGrants {
  /** The file and the countries it was read for; compared with the last run. */
  file: string;
  modified: string;
  read: number;
  more: boolean;
  /** null: nothing new since the last run. */
  projects: Project[] | null;
}

/** The short name of a project as it may stand in a mail: letters, digits and few signs. */
const shortName = (v: string): string | null => {
  const s = cleanText(v, 41);
  return s && s.length <= 40 && /^[\p{L}\p{N}][\p{L}\p{N}\p{M} .,+&:'’/_-]*$/u.test(s) ? s : null;
};

export async function prepareGrants(fetchImpl: typeof fetch, o: SourceInput): Promise<PreparedGrants> {
  const zip = await openZip(fetchImpl, CORDIS_ZIP);
  const file = `${zip.modified || zip.size} ${[...o.countries].sort().join(',')}`;
  const out: PreparedGrants = { file, modified: zip.modified, read: 0, more: false, projects: null };
  if (file === o.seen) return out;
  const projects: Project[] = [];
  const since = new Date(o.now.getTime() - NEW_DAYS * DAY_MS).toISOString().slice(0, 10);
  let at: number[] | null = null;
  await readCsv(fetchImpl, zip, 'project.csv', (row) => {
    if (!at) {
      at = columnsOf(row, ['id', 'acronym', 'status', 'title', 'ecSignatureDate', 'fundingScheme', 'objective']);
      return;
    }
    out.read++;
    const f = fieldsOf(row);
    const [id, acronym, status, title, signed, scheme, objective] = at.map((i) => f[i] ?? '');
    const on = day(signed);
    if (!on || on < since || !/^\d{6,12}$/.test(id) || status !== 'SIGNED' || NO_HARDWARE.test(scheme)) return;
    const what = hardwareOf(`${title} ${objective}`);
    const name = shortName(acronym);
    if (what && name) projects.push([id, name, on, what]);
  });
  // The newest first, should there ever be more than a step result holds.
  projects.sort((a, b) => (a[2] < b[2] ? 1 : a[2] > b[2] ? -1 : 0));
  return { ...out, more: projects.length > PROJECTS_MAX, projects: projects.slice(0, PROJECTS_MAX) };
}

function siteDomain(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const domain = registrableDomain(new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname);
    return domain && domainKind(domain) === 'company' ? domain : null;
  } catch {
    return null;
  }
}

const COUNTRY: Readonly<Record<string, string>> = { UK: 'GB', EL: 'GR' };

export async function findGrants(fetchImpl: typeof fetch, o: SourceInput): Promise<FoundBatch> {
  const p = o.prepared as PreparedGrants;
  const out: FoundBatch = { finds: [], entries: p.projects?.length ?? 0, without_company: 0, persons: 0, more: p.more, file: p.file };
  if (!p.projects) return { ...out, unchanged: true };
  if (p.projects.length === 0) return out;
  const projects = new Map(p.projects.map((x) => [x[0], x]));
  const zip = await openZip(fetchImpl, CORDIS_ZIP);
  if (zip.modified !== p.modified) throw new Error('cordis_changed');
  const used = new Set<string>();
  /** Website by number of the organisation. */
  const sites = new Map<string, string>();
  const found: Array<{ find: Find; organisation: string; short: string }> = [];
  const seen = new Set<string>();
  let at: number[] | null = null;
  await readCsv(fetchImpl, zip, 'organization.csv', (row) => {
    if (!at) {
      at = columnsOf(row, ['projectID', 'organisationID', 'name', 'shortName', 'SME', 'activityType', 'city', 'country', 'organizationURL', 'role', 'netEcContribution', 'endOfParticipation']);
      return;
    }
    const f = fieldsOf(row);
    const [projectId, organisation, rawName, short, sme, type, city, two, url, role, amount, ended] = at.map((i) => f[i] ?? '');
    const country = COUNTRY[two] ?? two;
    if (!o.countries.includes(country) || (type !== 'PRC' && type !== 'HES')) return;
    // Rows of new projects often have no website, older ones of the same organisation do.
    if (url && !sites.has(organisation)) sites.set(organisation, url);
    const project = projects.get(projectId);
    if (!project || !['participant', 'coordinator'].includes(role) || ended === 'true') return;
    const university = type === 'HES' && UNIVERSITY.test(`${rawName} ${short}`);
    if (!university && !(type === 'PRC' && sme === 'true')) return;
    const name = companyName(rawName);
    if (!name) return;
    used.add(projectId);
    if (!university && canBePerson(name, null)) {
      out.persons++;
      return;
    }
    const key = companyKey(name);
    if (seen.has(`${projectId} ${key}`)) return;
    seen.add(`${projectId} ${key}`);
    if (found.length >= FINDS_MAX) {
      out.more = true;
      return;
    }
    const value = Number(amount.replace(',', '.'));
    const find: Find = {
      source_ref: projectId, source_url: `https://cordis.europa.eu/project/id/${projectId}`, company_name: name, company_key: key, country, domain: null, website: null,
      what: { en: `Research project: ${project[3]}` }, title: null, place: placeName(city), event_on: project[2], published_on: null,
      value_amount: Number.isFinite(value) && value > 0 ? value : null, value_currency: Number.isFinite(value) && value > 0 ? 'EUR' : null,
      size: university ? null : 'sme', problem: null, kind: university ? 'university' : 'company', event_name: project[1],
    };
    found.push({ find, organisation, short });
  });
  out.finds = found.map(({ find, organisation, short }) => {
    const url = sites.get(organisation);
    // The website is the organisation's own entry. A company can name its group there, so its domain must go with the name.
    const domain = find.kind === 'university' ? siteDomain(url) : ownDomain(url, null, find.company_name) ?? (short ? ownDomain(url, null, short) : null);
    return { ...find, domain, website: domain ? `https://${domain}/` : null };
  });
  out.without_company = p.projects.length - used.size;
  return out;
}
