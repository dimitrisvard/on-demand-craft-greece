// Industries page: each industry block links three matching articles and the material pages its text names (SEO work
// order 2026-12-15, Phase 6.2). The articles come from middleware/data/industryGuides.json (scripts/seo-repair/
// industry-guides.ts, the same translation groups in every language); the materials are found in the block's own
// text by their designations (6061, 316L, PEEK ...), which read the same in all 14 languages. Shared by the Worker
// renderer and React.
import INDUSTRY_GUIDES from '../data/industryGuides.json';
import { blogArticlePath } from '../blog';
import { MATERIAL_SLUGS, materialPath, type MaterialSlug } from '../data/materialSlugs';
import type { Lang } from '../types';
import { namedStandardIds } from '../data/namedStandards';
import { standardsById, type StandardLink } from './standardLinks';

export interface IndustryLinks {
  guides: Array<{ href: string; title: string }>;
  materials: Array<{ slug: MaterialSlug; href: string }>;
  /** Standards the block's text names, linked to their pool entries. */
  standards: StandardLink[];
}

const MATERIAL_RES: Record<MaterialSlug, RegExp> = {
  'aluminium-6061': /(?<!\d)6061(?!\d)/u,
  'aluminium-6082': /(?<!\d)6082(?!\d)/u,
  'aluminium-7075': /(?<!\d)7075(?!\d)/u,
  'stainless-steel-304': /(?<![\d.,])304L?(?![\d.,]\d|\d)/u,
  'stainless-steel-316l': /(?<!\d)316\s?L/u,
  'structural-steel-s235-s355': /(?<![\p{L}\d])S(?:235|355)(?!\d)/u,
  'steel-c45': /(?<![\p{L}\d])C45(?!\d)/u,
  'titanium-grade-5': /Grade\s?5(?!\d)|Ti-?6Al-?4V/iu,
  'brass-cuzn39pb3': /CuZn39Pb3|(?<![\p{L}\d])C36000?(?!\d)/u,
  'copper-cu-etp': /Cu-ETP|(?<![\p{L}\d])C110(?:00)?(?!\d)/u,
  'pom-acetal': /(?<![\p{L}])POM(?:-C|-H)?(?![\p{L}])|Delrin/u,
  peek: /(?<![\p{L}])PEEK(?![\p{L}])/u,
  'pa12-nylon': /(?<![\p{L}])PA\s?12(?!\d)/u,
};
const MAX_MATERIALS = 4;

type Guides = Record<string, Array<Record<string, { slug: string; title: string }>>>;

/** Articles and material pages for one industry block (anchor from INDUSTRY_ANCHORS), in the page's language. */
export function industryLinks(anchor: string, paragraphs: string[], lang: Lang): IndustryLinks {
  const groups = (INDUSTRY_GUIDES as Guides)[anchor] ?? [];
  const guides = groups.flatMap((g) => (g[lang] ? [{ href: blogArticlePath(lang, g[lang].slug), title: g[lang].title }] : []));
  const text = paragraphs.join('\n');
  const materials = MATERIAL_SLUGS.filter((slug) => MATERIAL_RES[slug].test(text)).slice(0, MAX_MATERIALS)
    .map((slug) => ({ slug, href: materialPath(slug, lang) }));
  return { guides, materials, standards: standardsById(namedStandardIds(paragraphs), lang) };
}

export const INDUSTRY_LINK_LABELS: Record<Lang, { guides: string; materials: string }> = {
  en: { guides: 'Guides for this sector', materials: 'Materials named above' },
  de: { guides: 'Fachartikel zu dieser Branche', materials: 'Oben genannte Werkstoffe' },
  fr: { guides: 'Guides pour ce secteur', materials: 'Matières citées ci-dessus' },
  es: { guides: 'Guías para este sector', materials: 'Materiales citados arriba' },
  it: { guides: 'Guide per questo settore', materials: 'Materiali citati sopra' },
  nl: { guides: 'Artikelen voor deze sector', materials: 'Hierboven genoemde materialen' },
  pl: { guides: 'Poradniki dla tej branży', materials: 'Materiały wymienione powyżej' },
  pt: { guides: 'Guias para este setor', materials: 'Materiais referidos acima' },
  sv: { guides: 'Guider för branschen', materials: 'Material som nämns ovan' },
  da: { guides: 'Guider til branchen', materials: 'Materialer nævnt ovenfor' },
  fi: { guides: 'Oppaat tälle toimialalle', materials: 'Yllä mainitut materiaalit' },
  nb: { guides: 'Guider for bransjen', materials: 'Materialer nevnt ovenfor' },
  hu: { guides: 'Útmutatók ehhez az iparághoz', materials: 'A fent említett anyagok' },
  cs: { guides: 'Průvodce pro toto odvětví', materials: 'Materiály uvedené výše' },
};
