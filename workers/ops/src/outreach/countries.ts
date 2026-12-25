// Countries a first mail to a company may go to (roadmap WP 6.2, D-8). Pure.
//
// The owner's list (flag value `countries`) says where he wants to sell; this table says where a first mail to a company
// without its consent is not generally forbidden. A draft needs both. An empty list means no drafts at all.
//
// Rules
//   - `consent`: advertising by e-mail generally needs consent beforehand, from companies too. Excluded, whatever the
//     owner's list says. A country that is missing here was not checked and is excluded as well.
//   - `opt_out`: allowed as long as the mail says who writes and how to object. Only general addresses (info@) are used
//     (page.ts), because in these countries an address with a person's name can count as a private person.
//   - To change a country, change its entry here together with the source. It is no setting on purpose: it is a legal
//     question, not a preference. This is a summary for our own rules, not legal advice
//     (docs/roadmap/drafts/outreach.md).
//   - Read on 25 Dec 2026. `primary: false`: the law itself could not be opened or its text was only read in a summary.

import { countryKey } from '../../../shared/src/business/fit-score';

export interface CountryRule {
  rule: 'consent' | 'opt_out';
  law: string;
  source: string;
  primary: boolean;
}

export const COUNTRY_RULES: Readonly<Record<string, CountryRule>> = Object.freeze({
  DE: { rule: 'consent', law: 'UWG section 7 (2) no. 2: express consent beforehand, for companies too', source: 'https://dejure.org/gesetze/UWG/7.html', primary: true },
  ES: { rule: 'consent', law: 'LSSI (Ley 34/2002) art. 21', source: 'https://www.boe.es/buscar/act.php?id=BOE-A-2002-13758', primary: true },
  DK: { rule: 'consent', law: 'Markedsfoeringsloven section 10, companies and info@ addresses included', source: 'https://forbrugerombudsmanden.dk/alle-emner/uanmodede-henvendelser/uanmodede-elektroniske-henvendelser-spam', primary: true },
  AT: { rule: 'consent', law: 'TKG 2021 section 174 (3)', source: 'https://www.ris.bka.gv.at/ (TKG 2021)', primary: false },
  IT: { rule: 'consent', law: 'Codice privacy art. 130, legal persons included', source: 'https://www.garanteprivacy.it/web/guest/home/docweb/-/docweb-display/print/2542348', primary: false },
  NL: { rule: 'consent', law: 'Telecommunicatiewet art. 11.7, legal persons included', source: 'https://www.acm.nl/nl/onderwerpen/telecommunicatie/internet/regels-voor-verzenders-van-e-mailberichten/', primary: false },
  PL: { rule: 'consent', law: 'Prawo komunikacji elektronicznej art. 398, no exception for companies', source: 'https://lexlege.pl/komunik-elektr/art-398/', primary: false },
  CZ: { rule: 'consent', law: 'Act 480/2004 section 7, legal persons included', source: 'https://www.epravo.cz/top/clanky/zakon-4802004-sb-v-oblasti-direct-marketingu-28510.html', primary: false },
  FR: { rule: 'opt_out', law: 'CNIL: allowed to professionals when it fits their work, with sender and an easy way to object', source: 'https://www.cnil.fr/fr/la-prospection-commerciale-par-courrier-electronique', primary: true },
  FI: { rule: 'opt_out', law: 'Data Protection Ombudsman: no consent for a general company address, an easy way to object', source: 'https://www.tietosuoja.fi/en/information-and-instructions/direct-marketing/', primary: true },
  SE: { rule: 'opt_out', law: 'Marknadsfoeringslagen sections 19 and 20: consent for natural persons only; a valid address to object, for legal persons too', source: 'https://lagen.nu/2008:486', primary: true },
  GB: { rule: 'opt_out', law: 'PECR 2003 regulation 22: consent for individual subscribers only', source: 'https://www.legislation.gov.uk/uksi/2003/2426/regulation/22', primary: true },
});

/** The two-letter codes of the owner's list that may be used, and the ones the table takes out. */
export function allowedCountries(value: unknown): { allowed: string[]; excluded: string[] } {
  const keys = [...new Set((Array.isArray(value) ? value : []).filter((c): c is string => typeof c === 'string' && c.trim() !== '').map(countryKey))];
  const ok = (c: string) => Object.hasOwn(COUNTRY_RULES, c) && COUNTRY_RULES[c].rule === 'opt_out';
  return { allowed: keys.filter(ok), excluded: keys.filter((c) => !ok(c)) };
}
