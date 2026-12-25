// Addresses of the calculators (roadmap WP 7.6): /{lang}/tools and /{lang}/tools/<slug>. The segment is the same in
// every language, the slug is in the language of the page; a slug of another language is not a document there.
// Kept apart from the registry (compute functions, tables) because the router, the header and the sitemap only need
// this file. No imports besides types.
//
// A page exists only while its tool is live: flag site.calculators on and the tool named in value.live, or for the tools
// of OWN_FLAGS their own flag on (wantedTools); and, for a tool of NEEDS_RATES, at least one usable row in
// public_estimate_rules (effectiveLive). Everything else answers 404 and
// stays out of sitemap, hreflang and menus.
import type { Lang } from '../types';

export const TOOLS_SEGMENT = 'tools';
export const TOOLS_FLAG = 'site.calculators' as const;

/** lastmod of the calculator pages in the sitemap (they have no database row): bump it when texts or values change. */
export const TOOL_PAGES_LASTMOD = '2026-12-25';

/** The calculators site.calculators lists in value.live, in the order they are shown. A new tool: its id here, its slugs
 *  below, its definition in defs/<id>.ts, one entry in registry.ts, its texts. */
export const CALCULATOR_IDS = [
  'bend-allowance', 'sheet-weight', 'laser-cutting-cost', 'fits-tolerances', 'thread-chart',
  'general-tolerances', 'press-brake-force', 'minimum-bend-radius', 'gauge-inch-converter',
  'surface-roughness', 'cutting-speed', 'hardness-conversion', 'screw-holes',
  'tightening-torque', 'thermal-expansion', 'bar-tube-weight', 'pipe-threads',
  'surface-area', 'din-iso-fasteners', 'price-break',
] as const;
/** Pages with a switch of their own (roadmap WP 10.4), after the calculators. */
export const TOOL_IDS = [...CALCULATOR_IDS, 'materials-table', 'price-range'] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export const OWN_FLAGS = { 'materials-table': 'site.materials', 'price-range': 'site.price_range' } as const;
/** Every switch of the tool pages; read them together (one KV read). */
export const TOOL_FLAGS = [TOOLS_FLAG, 'site.materials', 'site.price_range'] as const;
export type ToolFlag = (typeof TOOL_FLAGS)[number];

/** Tools that print money: not live without a row in public_estimate_rules, whatever the flag says. */
export const NEEDS_RATES: ReadonlySet<ToolId> = new Set<ToolId>(['laser-cutting-cost', 'price-range']);
/** Tools that print something from public_estimate_rules when there is a row; the materials table is complete without. */
export const USES_RATES: ReadonlySet<ToolId> = new Set<ToolId>([...NEEDS_RATES, 'materials-table']);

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
  'general-tolerances': {
    en: 'iso-2768-general-tolerances', de: 'iso-2768-allgemeintoleranzen', fr: 'tolerances-generales-iso-2768', es: 'tolerancias-generales-iso-2768',
    it: 'tolleranze-generali-iso-2768', nl: 'iso-2768-algemene-toleranties', pl: 'tolerancje-ogolne-iso-2768', pt: 'tolerancias-gerais-iso-2768',
    sv: 'iso-2768-generella-toleranser', da: 'iso-2768-generelle-tolerancer', fi: 'iso-2768-yleistoleranssit', nb: 'iso-2768-generelle-toleranser',
    hu: 'iso-2768-altalanos-turesek', cs: 'iso-2768-vseobecne-tolerance',
  },
  'press-brake-force': {
    en: 'press-brake-force-calculator', de: 'abkantkraft-berechnen', fr: 'calcul-force-de-pliage', es: 'calculo-fuerza-plegado',
    it: 'calcolo-forza-piegatura', nl: 'kantkracht-berekenen', pl: 'kalkulator-sily-giecia', pt: 'calculo-forca-quinagem',
    sv: 'berakna-bockningskraft', da: 'beregn-bukkekraft', fi: 'sarmaysvoiman-laskuri', nb: 'beregn-knekkekraft',
    hu: 'elhajlitasi-ero-kalkulator', cs: 'vypocet-ohybaci-sily',
  },
  'minimum-bend-radius': {
    en: 'minimum-bend-radius', de: 'mindestbiegeradius-blech', fr: 'rayon-minimal-de-pliage', es: 'radio-minimo-de-plegado',
    it: 'raggio-minimo-di-piega', nl: 'minimale-buigradius', pl: 'minimalny-promien-giecia', pt: 'raio-minimo-de-quinagem',
    sv: 'minsta-bockningsradie', da: 'mindste-bukkeradius', fi: 'pienin-taivutussade', nb: 'minste-bockeradius',
    hu: 'minimalis-hajlitasi-sugar', cs: 'minimalni-polomer-ohybu',
  },
  'gauge-inch-converter': {
    en: 'sheet-metal-gauge-inch-to-mm', de: 'blech-gauge-zoll-in-mm', fr: 'gauge-tole-pouces-en-mm', es: 'calibre-chapa-pulgadas-a-mm',
    it: 'gauge-lamiera-pollici-in-mm', nl: 'plaat-gauge-inch-naar-mm', pl: 'gauge-blachy-cale-na-mm', pt: 'gauge-chapa-polegadas-em-mm',
    sv: 'platgauge-tum-till-mm', da: 'pladegauge-tommer-til-mm', fi: 'levyn-gauge-tuuma-millimetri', nb: 'plategauge-tommer-til-mm',
    hu: 'lemez-gauge-huvelyk-mm', cs: 'gauge-plechu-palce-na-mm',
  },
  'surface-roughness': {
    en: 'surface-roughness-ra-rz-converter', de: 'oberflaechenrauheit-ra-rz-umrechnen', fr: 'conversion-rugosite-ra-rz', es: 'conversion-rugosidad-ra-rz',
    it: 'conversione-rugosita-ra-rz', nl: 'oppervlakteruwheid-ra-rz-omrekenen', pl: 'przelicznik-chropowatosci-ra-rz', pt: 'conversao-rugosidade-ra-rz',
    sv: 'omvandla-ytjamnhet-ra-rz', da: 'omregn-overfladeruhed-ra-rz', fi: 'pinnankarheus-ra-rz-muunnin', nb: 'omregn-overflateruhet-ra-rz',
    hu: 'feluleti-erdesseg-ra-rz-atvaltas', cs: 'prevod-drsnosti-povrchu-ra-rz',
  },
  'cutting-speed': {
    en: 'cutting-speed-and-feed-calculator', de: 'schnittgeschwindigkeit-drehzahl-vorschub', fr: 'calcul-vitesse-de-coupe-avance', es: 'calculo-velocidad-de-corte-avance',
    it: 'calcolo-velocita-di-taglio-avanzamento', nl: 'snijsnelheid-toerental-voeding', pl: 'kalkulator-predkosci-skrawania-posuwu', pt: 'calculo-velocidade-de-corte-avanco',
    sv: 'berakna-skarhastighet-matning', da: 'beregn-skaerehastighed-tilspaending', fi: 'lastuamisnopeus-ja-syotto-laskuri', nb: 'beregn-skjaerehastighet-mating',
    hu: 'forgacsolasi-sebesseg-elotolas-kalkulator', cs: 'vypocet-rezne-rychlosti-posuvu',
  },
  'hardness-conversion': {
    en: 'hardness-conversion-hv-hb-hrc', de: 'haerte-umrechnen-hv-hb-hrc', fr: 'conversion-durete-hv-hb-hrc', es: 'conversion-dureza-hv-hb-hrc',
    it: 'conversione-durezza-hv-hb-hrc', nl: 'hardheid-omrekenen-hv-hb-hrc', pl: 'przelicznik-twardosci-hv-hb-hrc', pt: 'conversao-dureza-hv-hb-hrc',
    sv: 'omvandla-hardhet-hv-hb-hrc', da: 'omregn-haardhed-hv-hb-hrc', fi: 'kovuusmuunnin-hv-hb-hrc', nb: 'omregn-hardhet-hv-hb-hrc',
    hu: 'kemenyseg-atvaltas-hv-hb-hrc', cs: 'prevod-tvrdosti-hv-hb-hrc',
  },
  'screw-holes': {
    en: 'clearance-hole-counterbore-countersink', de: 'durchgangsloch-senkung-tabelle', fr: 'trou-de-passage-lamage-fraisage', es: 'agujero-pasante-avellanado-tornillos',
    it: 'foro-passante-lamatura-svasatura', nl: 'doorgangsgat-verzinking-tabel', pl: 'otwory-przelotowe-poglebienia-srub', pt: 'furo-de-passagem-rebaixo-escareado',
    sv: 'frigaende-hal-forsankning-tabell', da: 'frihul-undersaenkning-tabel', fi: 'vapaareika-upotus-taulukko', nb: 'frihull-forsenkning-tabell',
    hu: 'atmeno-furat-sullyesztes-tablazat', cs: 'pruchozi-dira-zahloubeni-tabulka',
  },
  'tightening-torque': {
    en: 'bolt-tightening-torque-calculator', de: 'anziehdrehmoment-schrauben-berechnen', fr: 'calcul-couple-de-serrage', es: 'calculo-par-de-apriete',
    it: 'calcolo-coppia-di-serraggio', nl: 'aanhaalmoment-bouten-berekenen', pl: 'kalkulator-momentu-dokrecania', pt: 'calculo-torque-de-aperto',
    sv: 'berakna-atdragningsmoment', da: 'beregn-tilspaendingsmoment', fi: 'kiristysmomentti-laskuri', nb: 'beregn-tiltrekkingsmoment',
    hu: 'meghuzasi-nyomatek-kalkulator', cs: 'vypocet-utahovaciho-momentu',
  },
  'thermal-expansion': {
    en: 'thermal-expansion-calculator', de: 'waermeausdehnung-berechnen', fr: 'calcul-dilatation-thermique', es: 'calculo-dilatacion-termica',
    it: 'calcolo-dilatazione-termica', nl: 'thermische-uitzetting-berekenen', pl: 'kalkulator-rozszerzalnosci-cieplnej', pt: 'calculo-dilatacao-termica',
    sv: 'berakna-varmeutvidgning', da: 'beregn-varmeudvidelse', fi: 'lampolaajeneminen-laskuri', nb: 'beregn-termisk-utvidelse',
    hu: 'hotagulas-kalkulator', cs: 'vypocet-tepelne-roztaznosti',
  },
  'bar-tube-weight': {
    en: 'bar-and-tube-weight-calculator', de: 'rohrgewicht-stabgewicht-berechnen', fr: 'calcul-poids-barre-tube', es: 'calculadora-peso-barra-tubo',
    it: 'calcolo-peso-barra-tubo', nl: 'gewicht-staf-buis-berekenen', pl: 'kalkulator-wagi-preta-rury', pt: 'calculo-peso-barra-tubo',
    sv: 'berakna-vikt-stang-ror', da: 'beregn-vaegt-stang-roer', fi: 'tangon-ja-putken-painolaskuri', nb: 'beregn-vekt-stang-ror',
    hu: 'rud-es-cso-suly-kalkulator', cs: 'vypocet-hmotnosti-tyce-trubky',
  },
  'pipe-threads': {
    en: 'pipe-thread-chart-g-r', de: 'rohrgewinde-tabelle-g-r', fr: 'tableau-filetage-gaz-g-r', es: 'tabla-rosca-gas-g-r',
    it: 'tabella-filettatura-gas-g-r', nl: 'pijpdraad-tabel-g-r', pl: 'tabela-gwintow-rurowych-g-r', pt: 'tabela-rosca-gas-g-r',
    sv: 'rorgangor-tabell-g-r', da: 'roergevind-tabel-g-r', fi: 'putkikierteet-taulukko-g-r', nb: 'rorgjenger-tabell-g-r',
    hu: 'csomenet-tablazat-g-r', cs: 'tabulka-trubkovych-zavitu-g-r',
  },
  'surface-area': {
    en: 'surface-area-calculator-coating', de: 'oberflaeche-beschichtung-berechnen', fr: 'calcul-surface-revetement', es: 'calculo-superficie-recubrimiento',
    it: 'calcolo-superficie-rivestimento', nl: 'oppervlakte-coating-berekenen', pl: 'kalkulator-powierzchni-powloki', pt: 'calculo-superficie-revestimento',
    sv: 'berakna-yta-ytbehandling', da: 'beregn-overflade-belaegning', fi: 'pinta-ala-laskuri-pinnoitus', nb: 'beregn-overflate-belegg',
    hu: 'felulet-kalkulator-bevonat', cs: 'vypocet-plochy-povlaku',
  },
  'din-iso-fasteners': {
    en: 'din-to-iso-fastener-numbers', de: 'din-iso-schrauben-vergleich', fr: 'equivalence-din-iso-visserie', es: 'equivalencias-din-iso-tornilleria',
    it: 'corrispondenza-din-iso-viteria', nl: 'din-iso-bevestigingsmiddelen', pl: 'odpowiedniki-din-iso-sruby', pt: 'equivalencia-din-iso-parafusos',
    sv: 'din-iso-fastelement', da: 'din-iso-befaestelse', fi: 'din-iso-kiinnikkeet', nb: 'din-iso-festeelementer',
    hu: 'din-iso-kotoelemek', cs: 'din-iso-spojovaci-material',
  },
  'price-break': {
    en: 'price-break-by-quantity-calculator', de: 'stueckkosten-losgroesse-berechnen', fr: 'calcul-prix-par-quantite', es: 'calculo-precio-por-cantidad',
    it: 'calcolo-costo-per-lotto', nl: 'stukprijs-per-seriegrootte', pl: 'kalkulator-kosztu-serii', pt: 'calculo-preco-por-quantidade',
    sv: 'berakna-styckkostnad-serie', da: 'beregn-stykpris-serie', fi: 'kappalehinta-erakoko-laskuri', nb: 'beregn-stykkpris-serie',
    hu: 'darabar-tetelmeret-kalkulator', cs: 'vypocet-ceny-podle-mnozstvi',
  },
  'materials-table': {
    en: 'materials-table', de: 'werkstofftabelle', fr: 'tableau-des-materiaux', es: 'tabla-de-materiales',
    it: 'tabella-dei-materiali', nl: 'materialentabel', pl: 'tabela-materialow', pt: 'tabela-de-materiais',
    sv: 'materialtabell', da: 'materialetabel', fi: 'materiaalitaulukko', nb: 'materialoversikt',
    hu: 'anyagtablazat', cs: 'tabulka-materialu',
  },
  'price-range': {
    en: 'price-range', de: 'preisrahmen', fr: 'fourchette-de-prix', es: 'rango-de-precios',
    it: 'fascia-di-prezzo', nl: 'prijsindicatie', pl: 'przedzial-cenowy', pt: 'faixa-de-precos',
    sv: 'prisintervall', da: 'prisinterval', fi: 'hintahaarukka', nb: 'prisintervall',
    hu: 'arsav', cs: 'cenove-rozpeti',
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

/** The tools the switches ask for: value.live of site.calculators, and the tools whose own switch is on. */
export function wantedTools(flags: { on: (key: ToolFlag) => boolean; value: (key: ToolFlag) => Readonly<Record<string, unknown>> }): ToolId[] {
  const live = flags.on(TOOLS_FLAG) ? flags.value(TOOLS_FLAG).live : null;
  const named = new Set<unknown>(Array.isArray(live) ? live : []);
  return TOOL_IDS.filter((id) => (id in OWN_FLAGS ? flags.on(OWN_FLAGS[id as keyof typeof OWN_FLAGS]) : named.has(id)));
}

/** The tools that answer 200: the wanted ones, known ids only, in list order, minus those without rates. */
export function effectiveLive(wantedIds: unknown, hasRates: (id: ToolId) => boolean): ToolId[] {
  const wanted = new Set(Array.isArray(wantedIds) ? wantedIds.filter(isToolId) : []);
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
