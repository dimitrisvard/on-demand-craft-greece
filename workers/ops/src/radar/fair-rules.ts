// Fixed rules for exhibitors of a fair (roadmap WP 10.3). No model. Pure.
//
//   fairWindow()        drafts are proposed from eight to four weeks before the first day
//   isCompetitor()      does our own trade
//   isBuilder()         machine and equipment builders are kept; asked before a company is picked
//   builderSign()       the same with "nobody knows", for the list of the owner
//   exhibitorCountry()
//
// Rules
//   - Our own trade (parts for others: machining, sheet metal, laser cutting) is a competitor: kept on the list, marked, never
//     proposed. A machine as the thing made means a builder ("laser cutting machines"). What the parts are for does not
//     ("turned parts for pumps", "CNC milling, medical"). Words make mistakes in both directions.
//   - Country: what the list says, else the ending of the website, else the choice on the page. A country nobody knows is
//     'ZZ' and gets no draft, and neither does one that asks for consent (outreach/countries.ts), Italy among them.

import { FAIR_WINDOW, plainValue, UNKNOWN_COUNTRY } from '../../../shared/src/business/fairs';
import { countryKey } from '../../../shared/src/business/fit-score';
import type { RadarRow } from './store';

const DAY_MS = 86_400_000;

export function fairWindow(r: Pick<RadarRow, 'event_on'>, now: Date): 'early' | 'open' | 'late' {
  const days = (Date.parse(r.event_on ?? '') - Date.parse(now.toISOString().slice(0, 10))) / DAY_MS;
  return days > FAIR_WINDOW.from_days ? 'early' : days >= FAIR_WINDOW.to_days ? 'open' : 'late';
}

/** Work for others, in so many words. */
const FOR_OTHERS = /sub-?contract|contract manufactur|subfornitur|sub-?fornitor|conto\s*terzi|c\/terzi|lohn(?:fertig|arbeit)|zulieferer|sous[-\s]?trait|subcontrat|alihankin|legotillverk|toelever|podwykonaw/i;
/** Our own trade: sheet metal and machining, and the parts made that way. */
const OUR_TRADE = /sheet[- ]?metal|metal fabricat|laser[- ]?cut|water-?jet cut|\bmachining\b|\bmachined parts?|precision (?:parts?|engineering)|turned parts?|milled parts?|\bcnc\b|lavorazion[ei]|tornitur|\btorneri|fresatur|carpenteri[ae]|minuteri[ae]|lamier|taglio laser|officina meccanica|\bdreh(?:erei|teile)|fr[aä]s(?:erei|teile)|blech(?:bearbeit|teile|technik)|zerspan|laserschneid|t[oô]lerie|\businage|\btournage|\bfraisage|d[eé]colletage|chaudronnerie|d[eé]coupe laser|mecanizad|calderer[ií]a|corte (?:por )?l[aá]ser|plaatwerk|verspan|pl[aå]tdetalj|pl[aå]tbearbet|sk[aä]rande bearbet|legoarbet|ohutlevy|koneistus|obr[oó]bk/i;
/** A machine as the thing made: beats a word of our trade wherever it stands. */
const MACHINE = /\bmachine(?:s|ry)?\b(?! (?:shop|parts?|components?|elements?|frames?|spares?))|macchin|maschinen(?!(?:bau)?(?:teil|komponent|element))|\bmaskin(?!del)|\bkone(?:et|ita|rakenn|paja)|m[aá]quin|robot|press brakes?|\b(?:presses|lathes|torni|tornos)\b|machining cent(?:er|re)|centr[ei] di lavoro|centros? de mecanizado|centres? d.usinage|bearbeitungszentr/i;
/** Weaker words for a thing made: they beat our trade only in the same part of the entry ("laser cutting systems"). */
const PLANT = /equipment|attrezzatur|impiant|anlagen|[eé]quipement|systems?\b|sistemi|systeme|syst[eè]mes/i;
/** Goods for those who do our trade: "tools for machining". */
const GOODS = /\btools?\b|utensil|werkzeuge?\b|\boutils?\b|outillage|herramienta|verktyg|software|\boils?\b|lubrific|coolant|abrasiv/i;
/** Other things that a builder makes. Names of sectors too, so they say nothing beside a word of our trade. */
const PRODUCT = /automation|automazion|automatis|apparecch|pumps?\b|pompe|valves?\b|valvol|compressor|convey|medical|medical[ei]|vehicle|veicol|instrument|strument|motori|motors?\b|engine(?:s|ering)\b/i;
/** Industry names of the data provider that build machines and equipment. Metals, mining, plastics, energy: not a sign. */
const BUILDER_INDUSTRY = /\b(machinery|mechanical|industrial (?:engineering|automation)|automation|robotics|medical devices?|aviation|aerospace|defen[cs]e|space|automotive|electrical|electronics?|semiconductors?|rail\w*|ship\w*|appliances|instruments?)\b/i;

/** Whom or what something is for, and on which machine it is made, up to the next comma: "parts for pumps" names no pump of theirs. */
const FOR_WHOM = /\s(?:for|to|on|with|per|pour|für|fuer|para|voor|för|till|til|dla|su|con|sur|avec|auf|mit)\s[^,;.()]*/giu;
const ownWords = (text: string): string => text.replace(FOR_WHOM, ' ');

/** `text`: name and category with a comma between them. */
export function isCompetitor(text: string): boolean {
  if (FOR_OTHERS.test(text)) return true;
  if (!OUR_TRADE.test(text)) return false;
  const own = ownWords(text);
  const sells = (part: string): boolean => PLANT.test(part) || GOODS.test(part);
  return !MACHINE.test(own) && !(OUR_TRADE.test(own) ? own.split(/[,;.()]/).some((part) => OUR_TRADE.test(part) && sells(part)) : sells(own));
}

export const exhibitorText = (name: string, category: string | null): string => (category ? `${name}, ${category}` : name);

/** By the words of the entry: a sign that it builds machines or equipment. */
function namesProduct(text: string): boolean {
  const own = ownWords(text);
  return !isCompetitor(text) && [MACHINE, PLANT, PRODUCT].some((words) => words.test(own));
}

/** true by its words or its industry, false when the industry says something else, null when nobody knows. */
export const builderSign = (r: Pick<RadarRow, 'company_name' | 'title'>, industry: string | null): boolean | null =>
  (industry !== null && BUILDER_INDUSTRY.test(industry)) || namesProduct(exhibitorText(r.company_name, r.title)) ? true : industry === null ? null : false;
export const isBuilder = (r: Pick<RadarRow, 'company_name' | 'title'>, industry: string | null): boolean => builderSign(r, industry) === true;

/** The name of a country behind the name of a group: "Fanuc Italia". */
export const COUNTRY_AT_END = /\S\s(?:italia|italiana|italy|deutschland|germany|france|schweiz|suisse|svizzera|austria|[oö]sterreich|espa[nñ]a|ib[eé]rica|benelux|nederland|polska|danmark|norge|t[uü]rkiye|usa|japan|china|korea|taiwan)\s*$/iu;

/** Country names of the languages fairs near us are held in; the rest is countryKey's. */
const COUNTRY_NAMES: Readonly<Record<string, string>> = {
  italia: 'IT', italien: 'IT', italie: 'IT', germania: 'DE', allemagne: 'DE', alemania: 'DE', francia: 'FR', frankreich: 'FR', spagna: 'ES', spanien: 'ES', espagne: 'ES', 'españa': 'ES',
  svizzera: 'CH', schweiz: 'CH', suisse: 'CH', austria: 'AT', 'österreich': 'AT', autriche: 'AT', svezia: 'SE', schweden: 'SE', 'suède': 'SE', sverige: 'SE', finlandia: 'FI', finnland: 'FI', finlande: 'FI', suomi: 'FI',
  'regno unito': 'GB', 'great britain': 'GB', england: 'GB', 'großbritannien': 'GB', 'royaume-uni': 'GB', 'gran bretagna': 'GB', 'reino unido': 'GB', olanda: 'NL', 'paesi bassi': 'NL', niederlande: 'NL', 'pays-bas': 'NL', holland: 'NL',
  polonia: 'PL', polen: 'PL', pologne: 'PL', danimarca: 'DK', 'dänemark': 'DK', danemark: 'DK', belgio: 'BE', belgien: 'BE', belgique: 'BE', 'repubblica ceca': 'CZ', tschechien: 'CZ', portogallo: 'PT', slovenia: 'SI', turchia: 'TR', turkey: 'TR', 'türkei': 'TR', 'türkiye': 'TR',
  cina: 'CN', china: 'CN', usa: 'US', 'united states': 'US', 'stati uniti': 'US', taiwan: 'TW', giappone: 'JP', japan: 'JP', 'san marino': 'SM', israel: 'IL', israele: 'IL', india: 'IN', 'south korea': 'KR',
};
/** Endings of a country only; .eu, .com and the ones sold as words (.io, .ai, .co, .me, .tv) say nothing. */
const NO_COUNTRY = new Set(['eu', 'io', 'ai', 'co', 'me', 'tv', 'cc', 'ws', 'fm', 'to', 'ly', 'gg', 'sh', 'ac']);

export function exhibitorCountry(listed: string | undefined, domain: string | null, fallback: string): string {
  const name = plainValue(listed ?? '', 60).toLowerCase();
  if (name) {
    const code = COUNTRY_NAMES[name] ?? countryKey(name);
    // The list names a country we do not know: nobody guesses another one.
    return /^[A-Z]{2}$/.test(code) ? (code === 'UK' ? 'GB' : code === 'EL' ? 'GR' : code) : UNKNOWN_COUNTRY;
  }
  const ending = domain?.split('.').at(-1) ?? '';
  return ending.length === 2 && !NO_COUNTRY.has(ending) ? (ending === 'uk' ? 'GB' : ending.toUpperCase()) : fallback;
}
