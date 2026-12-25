// Addresses of the calculators (roadmap WP 7.6): /{lang}/tools and /{lang}/tools/<slug>. The segment is the same in
// every language, the slug is in the language of the page; a slug of another language is not a document there.
// Kept apart from the registry (compute functions, tables) because the router, the header and the sitemap only need
// this file. No imports besides types.
//
// A page exists only while its tool is live: flag site.calculators on, the tool named in value.live and, for a tool
// of NEEDS_RATES, at least one usable row in public_estimate_rules (effectiveLive). Everything else answers 404 and
// stays out of sitemap, hreflang and menus.
import type { Lang } from '../types';

export const TOOLS_SEGMENT = 'tools';
export const TOOLS_FLAG = 'site.calculators' as const;

/** lastmod of the calculator pages in the sitemap (they have no database row): bump it when texts or values change. */
export const TOOL_PAGES_LASTMOD = '2026-12-24';

/** In the order they are listed. A new tool: its id here, its slugs below, one entry in registry.ts, its texts. */
export const TOOL_IDS = ['bend-allowance', 'sheet-weight', 'laser-cutting-cost', 'fits-tolerances', 'thread-chart'] as const;
export type ToolId = (typeof TOOL_IDS)[number];

/** Tools that print money: not live without a row in public_estimate_rules, whatever the flag says. */
export const NEEDS_RATES: ReadonlySet<ToolId> = new Set<ToolId>(['laser-cutting-cost']);

export const TOOL_SLUGS: Readonly<Record<ToolId, Readonly<Record<Lang, string>>>> = {
  'bend-allowance': {
    en: 'bend-allowance-calculator', de: 'abwicklung-biegeteil-berechnen', fr: 'calcul-perte-au-pli', es: 'calculo-desarrollo-chapa',
    it: 'calcolo-sviluppo-lamiera', nl: 'uitslag-zetwerk-berekenen', pl: 'kalkulator-rozwiniecia-blachy', pt: 'calculo-planificacao-chapa',
    sv: 'berakna-utbredd-langd-plat', da: 'beregn-udfoldet-laengde-plade', fi: 'levyn-oikaistu-pituus-laskuri', nb: 'beregn-utbrettet-lengde-plate',
    hu: 'lemez-teritekhossz-kalkulator', cs: 'vypocet-rozvinute-delky-plechu',
  },
  'sheet-weight': {
    en: 'sheet-metal-weight-calculator', de: 'blechgewicht-berechnen', fr: 'calcul-poids-tole', es: 'calculadora-peso-chapa',
    it: 'calcolo-peso-lamiera', nl: 'plaatgewicht-berekenen', pl: 'kalkulator-wagi-blachy', pt: 'calculo-peso-chapa',
    sv: 'berakna-platvikt', da: 'beregn-pladevaegt', fi: 'levyn-painolaskuri', nb: 'beregn-platevekt',
    hu: 'lemezsuly-kalkulator', cs: 'vypocet-hmotnosti-plechu',
  },
  'laser-cutting-cost': {
    en: 'laser-cutting-cost-estimate', de: 'laserschneiden-kosten-schaetzen', fr: 'estimation-cout-decoupe-laser', es: 'estimacion-coste-corte-laser',
    it: 'stima-costo-taglio-laser', nl: 'kosten-lasersnijden-schatten', pl: 'szacunkowy-koszt-ciecia-laserowego', pt: 'estimativa-custo-corte-laser',
    sv: 'uppskatta-kostnad-laserskarning', da: 'prisoverslag-laserskaering', fi: 'laserleikkauksen-hinta-arvio', nb: 'prisanslag-laserskjaering',
    hu: 'lezervagas-arbecsles', cs: 'odhad-ceny-laseroveho-rezani',
  },
  'fits-tolerances': {
    en: 'iso-286-fits-and-tolerances', de: 'iso-286-passungen-toleranzen', fr: 'ajustements-tolerances-iso-286', es: 'ajustes-tolerancias-iso-286',
    it: 'accoppiamenti-tolleranze-iso-286', nl: 'iso-286-passingen-toleranties', pl: 'pasowania-tolerancje-iso-286', pt: 'ajustes-tolerancias-iso-286',
    sv: 'iso-286-passningar-toleranser', da: 'iso-286-pasninger-tolerancer', fi: 'iso-286-sovitteet-toleranssit', nb: 'iso-286-pasninger-toleranser',
    hu: 'iso-286-illesztesek-turesek', cs: 'iso-286-ulozeni-tolerance',
  },
  'thread-chart': {
    en: 'metric-thread-chart', de: 'metrische-gewinde-tabelle', fr: 'tableau-filetages-metriques', es: 'tabla-roscas-metricas',
    it: 'tabella-filettature-metriche', nl: 'metrische-schroefdraad-tabel', pl: 'tabela-gwintow-metrycznych', pt: 'tabela-roscas-metricas',
    sv: 'metriska-gangor-tabell', da: 'metrisk-gevind-tabel', fi: 'metriset-kierteet-taulukko', nb: 'metriske-gjenger-tabell',
    hu: 'metrikus-menet-tablazat', cs: 'tabulka-metrickych-zavitu',
  },
};

export function isToolId(x: unknown): x is ToolId {
  return typeof x === 'string' && (TOOL_IDS as readonly string[]).includes(x);
}

export function toolBySlug(lang: Lang, slug: string): ToolId | null {
  return TOOL_IDS.find((id) => TOOL_SLUGS[id][lang] === slug) ?? null;
}

export const toolsIndexPath = (lang: Lang): string => `/${lang}/${TOOLS_SEGMENT}`;
export const toolPath = (lang: Lang, id: ToolId): string => `/${lang}/${TOOLS_SEGMENT}/${TOOL_SLUGS[id][lang]}`;

/** The tools that answer 200: value.live of the flag, known ids only, in list order, minus those without rates. */
export function effectiveLive(flagLive: unknown, hasRates: (id: ToolId) => boolean): ToolId[] {
  const wanted = new Set(Array.isArray(flagLive) ? flagLive.filter(isToolId) : []);
  return TOOL_IDS.filter((id) => wanted.has(id) && (!NEEDS_RATES.has(id) || hasRates(id)));
}

/** The same page in another language, for the language switcher; null when the path is not a tool page. */
export function translateToolPath(pathname: string, to: Lang): string | null {
  const m = /^\/([a-z]{2})\/tools(?:\/([^/]+))?\/?$/.exec(pathname);
  if (!m) return null;
  if (!m[2]) return toolsIndexPath(to);
  const id = toolBySlug(m[1] as Lang, m[2]);
  return id ? toolPath(to, id) : null;
}
