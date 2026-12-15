// Topic pages (SEO audit Phase 5.6): document titles of the shape "<topic>: articles and guides" that fit in 60
// characters with " | Microns Hub", and the descriptions that replace the ones under 130 characters (the other
// topics keep the first sentences of their introduction, already 130 to 155 characters). Shared by the Worker and
// React (middleware/labels/blogLabels.ts blogCategoryTitle, middleware/renderers/blogCategory.ts).
import type { Lang } from '../types';
import type { BlogCategory } from '../blog';
import type { MaterialSlug } from '../data/materialSlugs';
import { localizedPath } from '../slugs';

export const BLOG_TOPIC_TITLES: Record<Lang, Record<BlogCategory, string>> = {
  en: { 'cnc-machining': "CNC machining articles and guides", 'casting': "Die casting articles and guides", 'sheet-metal': "Sheet metal articles and guides", 'injection-molding': "Injection molding articles and guides", 'materials-and-surfaces': "Materials and surfaces articles and guides" },
  de: { 'cnc-machining': "CNC-Bearbeitung: Fachartikel und Ratgeber", 'casting': "Druckguss: Fachartikel und Ratgeber", 'sheet-metal': "Blechbearbeitung: Fachartikel und Ratgeber", 'injection-molding': "Spritzguss: Fachartikel und Ratgeber", 'materials-and-surfaces': "Werkstoffe und Oberflächen: Fachartikel" },
  fr: { 'cnc-machining': "Usinage CNC : articles et guides", 'casting': "Fonderie sous pression : articles et guides", 'sheet-metal': "Tôlerie : articles et guides", 'injection-molding': "Moulage par injection : articles et guides", 'materials-and-surfaces': "Matériaux et surfaces : articles et guides" },
  es: { 'cnc-machining': "Mecanizado CNC: artículos y guías", 'casting': "Fundición inyectada: artículos y guías", 'sheet-metal': "Chapa metálica: artículos y guías", 'injection-molding': "Moldeo por inyección: artículos y guías", 'materials-and-surfaces': "Materiales y superficies: artículos y guías" },
  it: { 'cnc-machining': "Lavorazione CNC: articoli e guide", 'casting': "Pressofusione: articoli e guide", 'sheet-metal': "Lavorazione lamiera: articoli e guide", 'injection-molding': "Stampaggio a iniezione: articoli e guide", 'materials-and-surfaces': "Materiali e superfici: articoli e guide" },
  nl: { 'cnc-machining': "CNC-bewerking: artikelen en gidsen", 'casting': "Gieten van metaal: artikelen en gidsen", 'sheet-metal': "Plaatwerk: artikelen en gidsen", 'injection-molding': "Spuitgieten: artikelen en gidsen", 'materials-and-surfaces': "Materiaal en oppervlak: artikelen en gidsen" },
  pl: { 'cnc-machining': "Obróbka CNC: artykuły i poradniki", 'casting': "Odlewanie ciśnieniowe: artykuły i poradniki", 'sheet-metal': "Obróbka blach: artykuły i poradniki", 'injection-molding': "Formowanie wtryskowe: artykuły i poradniki", 'materials-and-surfaces': "Materiały i powierzchnie: artykuły i poradniki" },
  pt: { 'cnc-machining': "Maquinação CNC: artigos e guias", 'casting': "Fundição injetada: artigos e guias", 'sheet-metal': "Chapa metálica: artigos e guias", 'injection-molding': "Moldação por injeção: artigos e guias", 'materials-and-surfaces': "Materiais e superfícies: artigos e guias" },
  sv: { 'cnc-machining': "CNC-bearbetning: artiklar och guider", 'casting': "Pressgjutning: artiklar och guider", 'sheet-metal': "Plåtbearbetning: artiklar och guider", 'injection-molding': "Formsprutning: artiklar och guider", 'materials-and-surfaces': "Material och ytor: artiklar och guider" },
  da: { 'cnc-machining': "CNC-bearbejdning: artikler og guider", 'casting': "Trykstøbning: artikler og guider", 'sheet-metal': "Pladearbejde: artikler og guider", 'injection-molding': "Sprøjtestøbning: artikler og guider", 'materials-and-surfaces': "Materialer og overflader: artikler og guider" },
  fi: { 'cnc-machining': "CNC-koneistus: artikkelit ja oppaat", 'casting': "Painevalu: artikkelit ja oppaat", 'sheet-metal': "Ohutlevytyö: artikkelit ja oppaat", 'injection-molding': "Ruiskuvalu: artikkelit ja oppaat", 'materials-and-surfaces': "Materiaalit ja pinnat: artikkelit ja oppaat" },
  nb: { 'cnc-machining': "CNC-maskinering: artikler og veiledninger", 'casting': "Trykkstøping: artikler og veiledninger", 'sheet-metal': "Platearbeid: artikler og veiledninger", 'injection-molding': "Sprøytestøping: artikler og veiledninger", 'materials-and-surfaces': "Materialer og overflater: veiledninger" },
  hu: { 'cnc-machining': "CNC megmunkálás: cikkek és útmutatók", 'casting': "Nyomásos öntés: cikkek és útmutatók", 'sheet-metal': "Lemezmegmunkálás: cikkek és útmutatók", 'injection-molding': "Fröccsöntés: cikkek és útmutatók", 'materials-and-surfaces': "Anyagok és felületek: cikkek és útmutatók" },
  cs: { 'cnc-machining': "CNC obrábění: články a průvodce", 'casting': "Tlakové lití: články a průvodce", 'sheet-metal': "Zpracování plechu: články a průvodce", 'injection-molding': "Vstřikování plastů: články a průvodce", 'materials-and-surfaces': "Materiály a povrchy: články a průvodce" },
};

export const BLOG_TOPIC_DESCRIPTIONS: Partial<Record<Lang, Partial<Record<BlogCategory, string>>>> = {
  en: {
    'casting': "Guides to die casting and metal casting: alloy choice, draft angles, porosity control and machining allowances for cast aluminium and zinc parts.",
    'sheet-metal': "Guides to sheet metal fabrication: laser cutting, bending radii, K-factor, welding and inserts for steel, stainless steel and aluminium sheet parts.",
  },
  de: {
    'casting': "Ratgeber zu Druckguss und Metallguss: Legierungswahl, Entformungsschrägen, Porosität und Bearbeitungszugaben für Aluminium- und Zinkgussteile.",
  },
  fr: {
    'casting': "Guides de fonderie sous pression et de fonderie des métaux : choix de l’alliage, dépouilles, porosité et surépaisseurs d’usinage des pièces moulées.",
    'sheet-metal': "Guides de tôlerie : découpe laser, rayons de pliage, facteur K, soudage et inserts pour les pièces en tôle d’acier, d’inox et d’aluminium.",
  },
  es: {
    'casting': "Guías de fundición inyectada y de metales: elección de la aleación, ángulos de desmoldeo, porosidad y sobreespesores de mecanizado en piezas fundidas.",
  },
  it: {
    'casting': "Guide alla pressofusione e alla fonderia dei metalli: scelta della lega, angoli di sformo, porosità e sovrametalli di lavorazione dei getti.",
  },
  pl: {
    'casting': "Poradniki o odlewaniu ciśnieniowym i odlewnictwie metali: dobór stopu, pochylenia odlewnicze, porowatość i naddatki na obróbkę odlewów.",
  },
  pt: {
    'casting': "Guias de fundição injetada e de metais: escolha da liga, ângulos de saída, porosidade e sobre-espessuras de maquinação em peças fundidas.",
  },
  sv: {
    'casting': "Guider om pressgjutning och metallgjutning: legeringsval, släppvinklar, porositet och bearbetningsmån för gjutna detaljer i aluminium och zink.",
    'sheet-metal': "Guider om plåtbearbetning: laserskärning, bockningsradier, K-faktor, svetsning och insatser för plåtdetaljer i stål, rostfritt och aluminium.",
  },
  da: {
    'casting': "Guider om trykstøbning og metalstøbning: legeringsvalg, slipvinkler, porøsitet og bearbejdningstillæg for støbte emner i aluminium og zink.",
  },
  fi: {
    'casting': "Oppaita painevalusta ja metallivalusta: seoksen valinta, päästökulmat, huokoisuus ja koneistusvarat alumiinista ja sinkistä valetuille osille.",
  },
  nb: {
    'casting': "Veiledninger om trykkstøping og metallstøping: legeringsvalg, slippvinkler, porøsitet og maskineringstillegg for støpte deler i aluminium og sink.",
  },
  hu: {
    'casting': "Útmutatók a nyomásos öntésről és a fémöntésről: ötvözetválasztás, formázási ferdeségek, porozitás és megmunkálási ráhagyás öntvényekhez.",
  },
  cs: {
    'casting': "Průvodce tlakovým litím a odléváním kovů: volba slitiny, úkosy, pórovitost a přídavky na obrábění u tlakově litých dílů z hliníku a zinku.",
  },
};

/** Material pages each topic page links to (the materials hub is linked from every topic page). */
export const BLOG_TOPIC_MATERIALS: Record<BlogCategory, MaterialSlug[]> = {
  'cnc-machining': ['aluminium-6061', 'aluminium-7075', 'stainless-steel-304', 'steel-c45', 'titanium-grade-5', 'brass-cuzn39pb3', 'pom-acetal', 'peek'],
  casting: ['aluminium-6082', 'brass-cuzn39pb3', 'copper-cu-etp'],
  'sheet-metal': ['aluminium-6082', 'stainless-steel-304', 'stainless-steel-316l', 'structural-steel-s235-s355', 'copper-cu-etp'],
  'injection-molding': ['pom-acetal', 'pa12-nylon', 'peek'],
  'materials-and-surfaces': ['aluminium-6061', 'aluminium-7075', 'stainless-steel-316l', 'titanium-grade-5', 'peek'],
};

/** Links of a topic page to the materials hub and its material pages (Worker and React); `name` gives a material's
 *  display name in this language (Worker: the material text file; React: the lazily loaded one). */
export function topicMaterialLinks(
  lang: Lang, category: BlogCategory, hubLabel: string, name: (slug: MaterialSlug) => string,
): { hub: { label: string; href: string }; items: Array<{ label: string; href: string }> } {
  return {
    hub: { label: hubLabel, href: localizedPath(lang, 'materials-index') },
    items: BLOG_TOPIC_MATERIALS[category].map((slug) => ({ label: name(slug), href: localizedPath(lang, 'material-detail', slug) })),
  };
}
