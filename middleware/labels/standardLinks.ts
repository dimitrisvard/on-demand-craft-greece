// Standards a main page names, linked to their entry in the verified outbound link pool (SEO work order
// 2026-12-15, Phase 6.2: "Link the standards the page already names to the matching pool entry"; main pages may carry
// more than two outbound links). Each entry repeats id, title and address of its pool row (migration
// 0013_seo_pool_seed.sql); a test checks they still agree. Shared by the Worker renderer and React, so crawlers and
// visitors get the same list.
import type { Lang } from '../types';
import POOL_STANDARDS from '../data/poolStandards.json';

export interface StandardLink {
  id: string;
  /** Designation with edition, as the list prints it. */
  name: string;
  publisher: string;
  title: string;
  href: string;
  /** Language of the linked page when it differs from the page language. */
  hreflang?: string;
}

interface StandardEntry {
  id: string;
  re: RegExp;
  name: string;
  publisher: string;
  title: string;
  url: string;
  urlByLang?: Partial<Record<Lang, string>>;
}

export const STANDARD_ENTRIES: StandardEntry[] = [
  {
    id: 'iso-85741', re: /ISO\s?2768/u, name: 'ISO 2768:2026', publisher: 'ISO',
    title: 'Geometrical product specifications (GPS) — Dimensional tolerancing — Tolerance limits for general specification of linear and angular sizes',
    url: 'https://www.iso.org/standard/85741.html', urlByLang: { fr: 'https://www.iso.org/fr/standard/85741.html' },
  },
  {
    id: 'iso-45975', re: /ISO\s?286(?![\d])/u, name: 'ISO 286-1:2010', publisher: 'ISO',
    title: 'Geometrical product specifications (GPS) — ISO code system for tolerances on linear sizes — Part 1: Basis of tolerances, deviations and fits',
    url: 'https://www.iso.org/standard/45975.html', urlByLang: { fr: 'https://www.iso.org/fr/standard/45975.html' },
  },
  {
    id: 'iso-90304', re: /ISO\s?20457/u, name: 'ISO 20457:2026', publisher: 'ISO',
    title: 'Plastics moulded parts — Tolerances and acceptance conditions',
    url: 'https://www.iso.org/standard/90304.html',
  },
  {
    id: 'iso-70156', re: /ISO\s?7599/u, name: 'ISO 7599:2018', publisher: 'ISO',
    title: 'Anodizing of aluminium and its alloys — Method for specifying decorative and protective anodic oxidation coatings on aluminium',
    url: 'https://www.iso.org/standard/70156.html', urlByLang: { fr: 'https://www.iso.org/fr/standard/70156.html' },
  },
  {
    id: 'iso-74514', re: /ISO\/ASTM\s?52900/u, name: 'ISO/ASTM 52900:2021', publisher: 'ISO',
    title: 'Additive manufacturing — General principles — Fundamentals and vocabulary',
    url: 'https://www.iso.org/standard/74514.html', urlByLang: { fr: 'https://www.iso.org/fr/standard/74514.html' },
  },
  {
    id: 'astm-a967', re: /ASTM\s?A\s?967/u, name: 'ASTM A967/A967M-25', publisher: 'ASTM International',
    title: 'Standard Specification for Chemical Passivation Treatments for Stainless Steel Parts',
    url: 'https://store.astm.org/a0967_a0967m-25.html',
  },
  {
    // MIL-A-8625 was superseded by MIL-PRF-8625; the service texts still name the old designation.
    id: 'dla-mil-prf-8625', re: /MIL-(?:A|PRF)-8625/u, name: 'MIL-PRF-8625F', publisher: 'US DoD / DLA ASSIST',
    title: 'Anodic Coatings for Aluminum and Aluminum Alloy',
    url: 'https://quicksearch.dla.mil/qsDocDetails.aspx?ident_number=7074',
  },
  {
    id: 'ams-2700', re: /AMS\s?2700/u, name: 'AMS 2700', publisher: 'SAE International',
    title: 'Passivation of Corrosion Resistant Steels',
    url: 'https://www.sae.org/standards/ams2700-passivation-corrosion-resistant-steels/',
  },
];

/** The pool entries for the standards named in the given texts, in the order of the list above. */
export function standardsNamed(texts: Array<string | null | undefined>, lang: Lang): StandardLink[] {
  const all = texts.filter(Boolean).join('\n');
  return STANDARD_ENTRIES.filter((e) => e.re.test(all)).map((e) => {
    const local = e.urlByLang?.[lang];
    return {
      id: e.id, name: e.name, publisher: e.publisher, title: e.title,
      href: local ?? e.url,
      ...(local || lang === 'en' ? {} : { hreflang: 'en' }),
    };
  });
}

/** True when the texts name ISO 2768 (the list then says that the 2026 edition replaces ISO 2768-1:1989). */
export const namesIso2768 = (texts: Array<string | null | undefined>): boolean => /ISO\s?2768/u.test(texts.filter(Boolean).join('\n'));

export const STANDARDS_LABELS: Record<Lang, { title: string; iso2768: string }> = {
  en: { title: 'Standards named on this page', iso2768: 'ISO 2768-1:1989 has been withdrawn and replaced by ISO 2768:2026.' },
  de: { title: 'Auf dieser Seite genannte Normen', iso2768: 'ISO 2768-1:1989 wurde zurückgezogen und durch ISO 2768:2026 ersetzt.' },
  fr: { title: 'Normes citées sur cette page', iso2768: "L'ISO 2768-1:1989 a été annulée et remplacée par l'ISO 2768:2026." },
  es: { title: 'Normas citadas en esta página', iso2768: 'La ISO 2768-1:1989 ha sido anulada y sustituida por la ISO 2768:2026.' },
  it: { title: 'Norme citate in questa pagina', iso2768: 'La ISO 2768-1:1989 è stata ritirata e sostituita dalla ISO 2768:2026.' },
  nl: { title: 'Normen op deze pagina', iso2768: 'ISO 2768-1:1989 is ingetrokken en vervangen door ISO 2768:2026.' },
  pl: { title: 'Normy wymienione na tej stronie', iso2768: 'Norma ISO 2768-1:1989 została wycofana i zastąpiona przez ISO 2768:2026.' },
  pt: { title: 'Normas referidas nesta página', iso2768: 'A ISO 2768-1:1989 foi anulada e substituída pela ISO 2768:2026.' },
  sv: { title: 'Standarder som nämns på sidan', iso2768: 'ISO 2768-1:1989 har dragits tillbaka och ersatts av ISO 2768:2026.' },
  da: { title: 'Standarder nævnt på siden', iso2768: 'ISO 2768-1:1989 er trukket tilbage og erstattet af ISO 2768:2026.' },
  fi: { title: 'Sivulla mainitut standardit', iso2768: 'ISO 2768-1:1989 on kumottu, ja sen korvaa ISO 2768:2026.' },
  nb: { title: 'Standarder nevnt på siden', iso2768: 'ISO 2768-1:1989 er trukket tilbake og erstattet av ISO 2768:2026.' },
  hu: { title: 'Az oldalon említett szabványok', iso2768: 'Az ISO 2768-1:1989 szabványt visszavonták, helyébe az ISO 2768:2026 lépett.' },
  cs: { title: 'Normy uvedené na této stránce', iso2768: 'Norma ISO 2768-1:1989 byla zrušena a nahrazena normou ISO 2768:2026.' },
};

// ---------------------------------------------------------------------------------------------------------
// Standards and sources by pool id (service sub-pages list the ids their text relies on). The entries repeat their
// pool rows (middleware/data/poolStandards.json, written by scripts/seo-repair/service-subs.ts from the pool CSV
// and the admission migrations); a test checks they still agree.
// ---------------------------------------------------------------------------------------------------------

interface PoolStandard { name: string; publisher: string; title: string; url: string; urlByLang?: Partial<Record<Lang, string>> }

/** The pool entries for the given ids, in the given order; unknown ids are skipped. */
export function standardsById(ids: readonly string[], lang: Lang): StandardLink[] {
  const pool = POOL_STANDARDS as Record<string, PoolStandard>;
  return ids.flatMap((id) => {
    const e = pool[id];
    if (!e) return [];
    const local = e.urlByLang?.[lang];
    return [{
      id, name: e.name, publisher: e.publisher, title: e.title, href: local ?? e.url,
      ...(local || lang === 'en' ? {} : { hreflang: 'en' }),
    }];
  });
}
