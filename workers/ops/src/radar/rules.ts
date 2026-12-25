// Fixed rules of the radar (roadmap WP 10.2): who is a person, who only sells or services, and which domain is the
// company's own. No model. Pure.
//
// Rules
//   - A name that can be a person's is dropped before anything is stored: a sole trader is a person. Only a legal form, a
//     word of business or a size of 50 and more makes a two- or three-word name a company.
//   - Traders and services are told by the words of their name, in the languages of the countries we may write to and the
//     large ones around them. A miss is caught later by the look-up of the industry (WP 6.4) or by the owner.
//   - An address in a notice is often the buyer's. A domain counts only when it goes with the name of the company.

import { companyDomain, domainKind, registrableDomain } from '../../../shared/src/business/company-domain';

const LEGAL = /(?<![\p{L}\d])(?:gmbh|mbh|kg|kgaa|ohg|ag|se|ug|ltd|limited|llp|plc|inc|llc|corp|corporation|sarl|s\.?a\.?r\.?l|sas|s\.?a\.?s|sasu|sa|s\.a|eurl|snc|scop|gie|oy|oyj|ky|ab|aktiebolag|hb|handelsbolag|kb|kommanditbolag|as|a\/s|asa|aps|bv|b\.v|nv|n\.v|srl|s\.r\.l|spa|s\.p\.a|sl|s\.l|slu|lda|kft|zrt|sro|s\.r\.o|sia|uab|ou|filial|soc|societe|société|sté|ets|etablissements?|établissements?)(?![\p{L}\d])/iu;
/** Forms of one person trading alone. */
const SOLE = /(?<![\p{L}\d])(?:e\.?\s?k\.?|e\.\s?kfm|ei|e\.i\.|eirl|auto-?entrepreneur|enskild\s+(?:firma|näringsidkare)|enskild|t:?mi|toiminimi|sole\s+trader|t\/a|trading\s+as|m\.|mr|mrs|ms|mme|mlle|monsieur|madame|herr|frau|dr)(?![\p{L}\d])/iu;
const BUSINESS = /group|groupe|industri|system|technolog|teknik|technik|tekniikka|engineering|ing[eé]nier|medical|m[eé]dic|maskin|machine|kone|mecan|mécan|m[eé]tal|metall|equip|équip|solution|international|europe|scandinavia|nordic|france|finland|sweden|sverige|suomi|\buk\b|\bgb\b|service|laborato|instrument|electr|électr|elektro|scientific|products?|produkt|produit|manufact|fabri|atelier|works|verkst|konepaja|carrosser|vehic|véhic|trucks?|poids lourds|environnement|environment|sciences?|diagnostic|automation|robot|\bet fils\b|\b(?:and|&) sons?\b|&/iu;

export type Size = 'micro' | 'small' | 'medium' | 'sme' | 'large';
export const sizeOf = (v: unknown): Size | null => (v === 'micro' || v === 'small' || v === 'medium' || v === 'sme' || v === 'large' ? v : null);

/** The name can be the name of a person. */
export function canBePerson(name: string, size: Size | null): boolean {
  if (SOLE.test(name) && !LEGAL.test(name.replace(SOLE, ' '))) return true;
  if (LEGAL.test(name) || BUSINESS.test(name) || size === 'medium' || size === 'large') return false;
  const words = name.split(/[\s,]+/).filter(Boolean);
  // "BTP", "SCM": letters without a vowel are an abbreviation.
  if (words.some((w) => /^[B-DF-HJ-NP-TV-XZ]{3,}$/.test(w))) return false;
  return words.length >= 2 && words.length <= 4 && words.every((w) => /^[\p{L}\p{M}'’.-]+$/u.test(w));
}

const TRADER = /leas(?:e|ing)|locati(?:on|que)|\bloca\b|\brent(?:al|als)?\b|vuokra|uthyrning|hyr(?:es)?\b|financ|\bbanque\b|\bbank\b|cr[eé]dit|assuranc|insurance|försäkring|vakuutus|\btrading\b|\btrade\b|handel(?!sbolag)|vertrieb|n[eé]goce|distribut|quincaill|wholesale|grossist|tukku|\bretail\b|\bshop\b|kauppa|\bpneus?\b|tyres?|\bdäck\b|\brengas|automobiles?\b|autos?\b|\bgarages?\b|poids lourds|consult|conseil|logisti|transports?\b|maintenance|huolto|\bservices?\b|nettoyage|cleaning|pharma(?:cie|cy)|reklam|\bpi[eè]ces\b/iu;
const BRANCH = /\bfiliala?\b|sivuliike|\bbranch\b|(?:france|sweden|sverige|finland|suomi|nordic|scandinavia|uk|great britain|europe)\s*$/iu;
const FORM_AT_END = /[\s,-]+(?:gmbh|ltd|limited|plc|inc|sarl|s\.?a\.?r\.?l\.?|sas|s\.?a\.?s\.?|sasu|sa|s\.a\.?|oy|oyj|ab|aktiebolag|as|a\/s|bv|b\.v\.?)\.?\s*$/iu;

/** Why the name alone rules a company out, or null. */
export function nameProblem(name: string): 'trader' | 'branch' | null {
  if (TRADER.test(name)) return 'trader';
  return BRANCH.test(name.replace(FORM_AT_END, '')) ? 'branch' : null;
}

const plain = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** The domain goes with the name: a word of the name is in it, or it is in the name, or it is made of the initials. */
export function domainFits(domain: string, name: string): boolean {
  const label = domain.split('.')[0].replace(/[^a-z0-9]/g, '');
  const words = plain(name.replace(new RegExp(LEGAL.source, 'giu'), ' ')).split(/[^a-z0-9]+/).filter(Boolean);
  if (label.length < 2 || words.length === 0) return false;
  if (words.some((w) => w.length >= 4 && label.includes(w)) || (label.length >= 3 && words.join('').includes(label)) || words.join('') === label) return true;
  return words.length >= 3 && words.map((w) => w[0]).join('') === label;
}

/** The company's own domain: from its website, else from its address. Nothing else of the address is used. */
export function ownDomain(website: unknown, email: unknown, name: string): string | null {
  let host: string | null = null;
  const site = typeof website === 'string' ? website.trim().slice(0, 300) : '';
  try {
    host = site ? registrableDomain(new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).hostname) : null;
  } catch {
    // Not an address.
  }
  for (const d of [host, companyDomain(email)]) if (d && domainKind(d) === 'company' && domainFits(d, name)) return d;
  return null;
}
