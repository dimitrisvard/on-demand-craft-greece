// H2 headings of the six service pages that carry the page's own term (SEO work order 2026-12-15, Phase 6.2).
// Before, all six pages shared one set ("Overview, Capabilities, Materials, Tolerances and specifications,
// Applications, Frequently asked questions"). Each language builds the heading from the term its page title
// already uses (07_main_pages.csv). Order: overview, processes, materials, tolerances, applications, questions.
// "Related services" stays the shared label (labels.relatedTitle). Used by serviceDetailView, so the React page
// and the Worker renderer print the same headings.
import type { Lang, ServiceId } from '../types';

export type ServiceHeadingSet = readonly [string, string, string, string, string, string];

export const SERVICE_HEADINGS: Record<Lang, Record<ServiceId, ServiceHeadingSet>> = {
  en: {
    'cnc-machining': ['What our CNC machining service covers', 'CNC milling and turning capabilities', 'Materials for CNC machining', 'CNC machining tolerances and surface finish', 'Typical CNC machined parts', 'CNC machining questions'],
    'sheet-metal': ['What our sheet metal service covers', 'Laser cutting, bending and welding capabilities', 'Sheet metal materials and thicknesses', 'Sheet metal tolerances', 'Typical sheet metal parts', 'Sheet metal questions'],
    '3d-printing': ['What our 3D printing service covers', 'FDM, SLA and SLS capabilities', '3D printing materials', '3D printing tolerances and wall thickness', 'Typical 3D printed parts', '3D printing questions'],
    'injection-molding': ['What our injection molding service covers', 'Tooling and molding capabilities', 'Injection molding materials', 'Injection molding tolerances', 'Typical molded parts', 'Injection molding questions'],
    'surface-finishes': ['What our finishing service covers', 'Anodizing, coating and plating capabilities', 'Which finish for which material', 'Coating thickness and tolerances', 'Typical finished parts', 'Surface finish questions'],
    'rapid-prototyping': ['What our prototyping service covers', 'Prototyping processes compared', 'Materials for prototypes', 'Tolerances by process', 'Typical prototypes', 'Rapid prototyping questions'],
  },
  de: {
    'cnc-machining': ['Was unsere CNC-Bearbeitung umfasst', 'Möglichkeiten beim CNC-Fräsen und -Drehen', 'Werkstoffe für die CNC-Bearbeitung', 'Toleranzen und Oberflächen bei der CNC-Bearbeitung', 'Typische CNC-gefertigte Teile', 'Fragen zur CNC-Bearbeitung'],
    'sheet-metal': ['Was unsere Blechbearbeitung umfasst', 'Laserschneiden, Kanten und Schweißen', 'Blechwerkstoffe und Blechdicken', 'Toleranzen in der Blechbearbeitung', 'Typische Blechteile', 'Fragen zur Blechbearbeitung'],
    '3d-printing': ['Was unser 3D-Druck umfasst', 'Möglichkeiten mit FDM, SLA und SLS', 'Werkstoffe für den 3D-Druck', 'Toleranzen und Wandstärken im 3D-Druck', 'Typische 3D-gedruckte Teile', 'Fragen zum 3D-Druck'],
    'injection-molding': ['Was unser Spritzguss umfasst', 'Werkzeugbau und Spritzgießen', 'Kunststoffe für den Spritzguss', 'Toleranzen im Spritzguss', 'Typische Spritzgussteile', 'Fragen zum Spritzguss'],
    'surface-finishes': ['Was unsere Oberflächenveredelung umfasst', 'Eloxieren, Beschichten und Galvanisieren', 'Welche Oberfläche für welchen Werkstoff', 'Schichtdicken und Toleranzen', 'Typische veredelte Teile', 'Fragen zur Oberflächenveredelung'],
    'rapid-prototyping': ['Was unser Rapid Prototyping umfasst', 'Prototyping-Verfahren im Vergleich', 'Werkstoffe für Prototypen', 'Toleranzen nach Verfahren', 'Typische Prototypen', 'Fragen zum Rapid Prototyping'],
  },
  fr: {
    'cnc-machining': ['Ce que comprend notre usinage CNC', 'Capacités en fraisage et tournage CNC', "Matériaux pour l'usinage CNC", "Tolérances et états de surface en usinage CNC", 'Pièces usinées CNC typiques', "Questions sur l'usinage CNC"],
    'sheet-metal': ['Ce que comprend notre tôlerie', 'Découpe laser, pliage et soudage', 'Matériaux et épaisseurs de tôle', 'Tolérances en tôlerie', 'Pièces de tôlerie typiques', 'Questions sur la tôlerie'],
    '3d-printing': ['Ce que comprend notre impression 3D', 'Capacités en FDM, SLA et SLS', "Matériaux d'impression 3D", "Tolérances et épaisseurs de paroi en impression 3D", 'Pièces imprimées en 3D typiques', "Questions sur l'impression 3D"],
    'injection-molding': ['Ce que comprend notre moulage par injection', 'Outillage et moulage', 'Matières pour le moulage par injection', 'Tolérances en moulage par injection', 'Pièces moulées typiques', 'Questions sur le moulage par injection'],
    'surface-finishes': ['Ce que comprennent nos traitements de surface', 'Anodisation, revêtements et dépôts métalliques', 'Quelle finition pour quel matériau', 'Épaisseurs de revêtement et tolérances', 'Pièces traitées typiques', 'Questions sur les traitements de surface'],
    'rapid-prototyping': ['Ce que comprend notre prototypage rapide', 'Procédés de prototypage comparés', 'Matériaux pour prototypes', 'Tolérances par procédé', 'Prototypes typiques', 'Questions sur le prototypage rapide'],
  },
  es: {
    'cnc-machining': ['Qué incluye nuestro mecanizado CNC', 'Capacidades de fresado y torneado CNC', 'Materiales para mecanizado CNC', 'Tolerancias y acabado superficial en mecanizado CNC', 'Piezas mecanizadas CNC típicas', 'Preguntas sobre mecanizado CNC'],
    'sheet-metal': ['Qué incluye nuestro servicio de chapa metálica', 'Corte láser, plegado y soldadura', 'Materiales y espesores de chapa', 'Tolerancias en chapa metálica', 'Piezas de chapa típicas', 'Preguntas sobre chapa metálica'],
    '3d-printing': ['Qué incluye nuestra impresión 3D', 'Capacidades en FDM, SLA y SLS', 'Materiales de impresión 3D', 'Tolerancias y espesor de pared en impresión 3D', 'Piezas impresas en 3D típicas', 'Preguntas sobre impresión 3D'],
    'injection-molding': ['Qué incluye nuestro moldeo por inyección', 'Moldes y moldeo', 'Materiales para moldeo por inyección', 'Tolerancias en moldeo por inyección', 'Piezas moldeadas típicas', 'Preguntas sobre moldeo por inyección'],
    'surface-finishes': ['Qué incluyen nuestros acabados superficiales', 'Anodizado, recubrimientos y galvanizados', 'Qué acabado para cada material', 'Espesores de recubrimiento y tolerancias', 'Piezas acabadas típicas', 'Preguntas sobre acabados superficiales'],
    'rapid-prototyping': ['Qué incluye nuestro prototipado rápido', 'Procesos de prototipado comparados', 'Materiales para prototipos', 'Tolerancias por proceso', 'Prototipos típicos', 'Preguntas sobre prototipado rápido'],
  },
  it: {
    'cnc-machining': ['Cosa comprende la nostra lavorazione CNC', 'Capacità di fresatura e tornitura CNC', 'Materiali per la lavorazione CNC', 'Tolleranze e finitura superficiale nella lavorazione CNC', 'Parti tipiche lavorate CNC', 'Domande sulla lavorazione CNC'],
    'sheet-metal': ['Cosa comprende la nostra lavorazione lamiera', 'Taglio laser, piegatura e saldatura', 'Materiali e spessori della lamiera', 'Tolleranze nella lavorazione lamiera', 'Parti tipiche in lamiera', 'Domande sulla lavorazione lamiera'],
    '3d-printing': ['Cosa comprende la nostra stampa 3D', 'Capacità FDM, SLA e SLS', 'Materiali per la stampa 3D', 'Tolleranze e spessori di parete nella stampa 3D', 'Parti tipiche stampate in 3D', 'Domande sulla stampa 3D'],
    'injection-molding': ['Cosa comprende il nostro stampaggio a iniezione', 'Stampi e stampaggio', 'Materiali per lo stampaggio a iniezione', 'Tolleranze nello stampaggio a iniezione', 'Parti stampate tipiche', 'Domande sullo stampaggio a iniezione'],
    'surface-finishes': ['Cosa comprendono le nostre finiture superficiali', 'Anodizzazione, verniciatura e trattamenti galvanici', 'Quale finitura per quale materiale', 'Spessori di rivestimento e tolleranze', 'Parti finite tipiche', 'Domande sulle finiture superficiali'],
    'rapid-prototyping': ['Cosa comprende la nostra prototipazione rapida', 'Processi di prototipazione a confronto', 'Materiali per prototipi', 'Tolleranze per processo', 'Prototipi tipici', 'Domande sulla prototipazione rapida'],
  },
  nl: {
    'cnc-machining': ['Wat onze CNC-bewerking omvat', 'Mogelijkheden voor CNC-frezen en -draaien', 'Materialen voor CNC-bewerking', 'Toleranties en oppervlakteafwerking bij CNC-bewerking', 'Typische CNC-bewerkte onderdelen', 'Vragen over CNC-bewerking'],
    'sheet-metal': ['Wat onze plaatbewerking omvat', 'Lasersnijden, zetten en lassen', 'Plaatmaterialen en plaatdiktes', 'Toleranties bij plaatbewerking', 'Typische plaatwerkonderdelen', 'Vragen over plaatbewerking'],
    '3d-printing': ['Wat ons 3D-printen omvat', 'Mogelijkheden met FDM, SLA en SLS', 'Materialen voor 3D-printen', 'Toleranties en wanddiktes bij 3D-printen', 'Typische 3D-geprinte onderdelen', 'Vragen over 3D-printen'],
    'injection-molding': ['Wat ons spuitgieten omvat', 'Matrijzen en spuitgieten', 'Materialen voor spuitgieten', 'Toleranties bij spuitgieten', 'Typische spuitgietonderdelen', 'Vragen over spuitgieten'],
    'surface-finishes': ['Wat onze oppervlaktebehandeling omvat', 'Anodiseren, coaten en galvaniseren', 'Welke afwerking voor welk materiaal', 'Laagdiktes en toleranties', 'Typische afgewerkte onderdelen', 'Vragen over oppervlaktebehandeling'],
    'rapid-prototyping': ['Wat onze rapid prototyping omvat', 'Prototypingprocessen vergeleken', 'Materialen voor prototypes', 'Toleranties per proces', 'Typische prototypes', 'Vragen over rapid prototyping'],
  },
  pl: {
    'cnc-machining': ['Co obejmuje nasza obróbka CNC', 'Możliwości frezowania i toczenia CNC', 'Materiały do obróbki CNC', 'Tolerancje i chropowatość w obróbce CNC', 'Typowe części z obróbki CNC', 'Pytania o obróbkę CNC'],
    'sheet-metal': ['Co obejmuje nasza obróbka blach', 'Cięcie laserowe, gięcie i spawanie', 'Materiały i grubości blach', 'Tolerancje w obróbce blach', 'Typowe części z blachy', 'Pytania o obróbkę blach'],
    '3d-printing': ['Co obejmuje nasz druk 3D', 'Możliwości FDM, SLA i SLS', 'Materiały do druku 3D', 'Tolerancje i grubość ścianek w druku 3D', 'Typowe części drukowane 3D', 'Pytania o druk 3D'],
    'injection-molding': ['Co obejmuje nasze formowanie wtryskowe', 'Formy i wtryskiwanie', 'Tworzywa do formowania wtryskowego', 'Tolerancje w formowaniu wtryskowym', 'Typowe wypraski', 'Pytania o formowanie wtryskowe'],
    'surface-finishes': ['Co obejmuje nasza obróbka powierzchni', 'Anodowanie, powlekanie i galwanizacja', 'Które wykończenie do którego materiału', 'Grubości powłok i tolerancje', 'Typowe części po obróbce powierzchni', 'Pytania o obróbkę powierzchni'],
    'rapid-prototyping': ['Co obejmuje nasze szybkie prototypowanie', 'Porównanie metod prototypowania', 'Materiały na prototypy', 'Tolerancje według metody', 'Typowe prototypy', 'Pytania o szybkie prototypowanie'],
  },
  pt: {
    'cnc-machining': ['O que inclui a nossa maquinação CNC', 'Capacidades de fresagem e torneamento CNC', 'Materiais para maquinação CNC', 'Tolerâncias e acabamento superficial na maquinação CNC', 'Peças maquinadas CNC típicas', 'Perguntas sobre maquinação CNC'],
    'sheet-metal': ['O que inclui o nosso serviço de chapa metálica', 'Corte a laser, quinagem e soldadura', 'Materiais e espessuras de chapa', 'Tolerâncias em chapa metálica', 'Peças de chapa típicas', 'Perguntas sobre chapa metálica'],
    '3d-printing': ['O que inclui a nossa impressão 3D', 'Capacidades FDM, SLA e SLS', 'Materiais de impressão 3D', 'Tolerâncias e espessura de parede na impressão 3D', 'Peças impressas em 3D típicas', 'Perguntas sobre impressão 3D'],
    'injection-molding': ['O que inclui a nossa moldagem por injeção', 'Moldes e moldagem', 'Materiais para moldagem por injeção', 'Tolerâncias na moldagem por injeção', 'Peças moldadas típicas', 'Perguntas sobre moldagem por injeção'],
    'surface-finishes': ['O que inclui o nosso acabamento de superfície', 'Anodização, revestimentos e galvanização', 'Que acabamento para cada material', 'Espessuras de revestimento e tolerâncias', 'Peças acabadas típicas', 'Perguntas sobre acabamento de superfície'],
    'rapid-prototyping': ['O que inclui a nossa prototipagem rápida', 'Processos de prototipagem comparados', 'Materiais para protótipos', 'Tolerâncias por processo', 'Protótipos típicos', 'Perguntas sobre prototipagem rápida'],
  },
  sv: {
    'cnc-machining': ['Vad vår CNC-bearbetning omfattar', 'Möjligheter inom CNC-fräsning och svarvning', 'Material för CNC-bearbetning', 'Toleranser och ytfinhet vid CNC-bearbetning', 'Typiska CNC-bearbetade detaljer', 'Frågor om CNC-bearbetning'],
    'sheet-metal': ['Vad vår plåtbearbetning omfattar', 'Laserskärning, bockning och svetsning', 'Plåtmaterial och tjocklekar', 'Toleranser vid plåtbearbetning', 'Typiska plåtdetaljer', 'Frågor om plåtbearbetning'],
    '3d-printing': ['Vad vår 3D-utskrift omfattar', 'Möjligheter med FDM, SLA och SLS', 'Material för 3D-utskrift', 'Toleranser och väggtjocklek vid 3D-utskrift', 'Typiska 3D-utskrivna detaljer', 'Frågor om 3D-utskrift'],
    'injection-molding': ['Vad vår formsprutning omfattar', 'Verktyg och formsprutning', 'Material för formsprutning', 'Toleranser vid formsprutning', 'Typiska formsprutade detaljer', 'Frågor om formsprutning'],
    'surface-finishes': ['Vad vår ytbehandling omfattar', 'Anodisering, beläggning och plätering', 'Vilken ytbehandling för vilket material', 'Skikttjocklek och toleranser', 'Typiska ytbehandlade detaljer', 'Frågor om ytbehandling'],
    'rapid-prototyping': ['Vad vår snabba prototyptillverkning omfattar', 'Prototypmetoder jämförda', 'Material för prototyper', 'Toleranser per metod', 'Typiska prototyper', 'Frågor om snabb prototyptillverkning'],
  },
  da: {
    'cnc-machining': ['Hvad vores CNC-bearbejdning omfatter', 'Muligheder inden for CNC-fræsning og -drejning', 'Materialer til CNC-bearbejdning', 'Tolerancer og overfladefinish ved CNC-bearbejdning', 'Typiske CNC-bearbejdede dele', 'Spørgsmål om CNC-bearbejdning'],
    'sheet-metal': ['Hvad vores pladearbejde omfatter', 'Laserskæring, bukning og svejsning', 'Pladematerialer og tykkelser', 'Tolerancer i pladearbejde', 'Typiske pladedele', 'Spørgsmål om pladearbejde'],
    '3d-printing': ['Hvad vores 3D-print omfatter', 'Muligheder med FDM, SLA og SLS', 'Materialer til 3D-print', 'Tolerancer og vægtykkelse ved 3D-print', 'Typiske 3D-printede dele', 'Spørgsmål om 3D-print'],
    'injection-molding': ['Hvad vores sprøjtestøbning omfatter', 'Værktøjer og sprøjtestøbning', 'Materialer til sprøjtestøbning', 'Tolerancer ved sprøjtestøbning', 'Typiske sprøjtestøbte dele', 'Spørgsmål om sprøjtestøbning'],
    'surface-finishes': ['Hvad vores overfladebehandling omfatter', 'Anodisering, belægning og galvanisering', 'Hvilken overflade til hvilket materiale', 'Lagtykkelser og tolerancer', 'Typiske overfladebehandlede dele', 'Spørgsmål om overfladebehandling'],
    'rapid-prototyping': ['Hvad vores hurtige prototypefremstilling omfatter', 'Prototypemetoder sammenlignet', 'Materialer til prototyper', 'Tolerancer pr. metode', 'Typiske prototyper', 'Spørgsmål om hurtig prototypefremstilling'],
  },
  fi: {
    'cnc-machining': ['Mitä CNC-koneistuspalvelumme kattaa', 'CNC-jyrsinnän ja -sorvauksen mahdollisuudet', 'Materiaalit CNC-koneistukseen', 'CNC-koneistuksen toleranssit ja pinnanlaatu', 'Tyypillisiä CNC-koneistettuja osia', 'Kysymyksiä CNC-koneistuksesta'],
    'sheet-metal': ['Mitä levytyöpalvelumme kattaa', 'Laserleikkaus, särmäys ja hitsaus', 'Levymateriaalit ja -paksuudet', 'Levytyön toleranssit', 'Tyypillisiä levyosia', 'Kysymyksiä levytyöstä'],
    '3d-printing': ['Mitä 3D-tulostuspalvelumme kattaa', 'FDM-, SLA- ja SLS-tulostuksen mahdollisuudet', 'Materiaalit 3D-tulostukseen', '3D-tulostuksen toleranssit ja seinämänpaksuus', 'Tyypillisiä 3D-tulostettuja osia', 'Kysymyksiä 3D-tulostuksesta'],
    'injection-molding': ['Mitä ruiskuvalupalvelumme kattaa', 'Muotit ja ruiskuvalu', 'Materiaalit ruiskuvaluun', 'Ruiskuvalun toleranssit', 'Tyypillisiä ruiskuvalettuja osia', 'Kysymyksiä ruiskuvalusta'],
    'surface-finishes': ['Mitä pintakäsittelypalvelumme kattaa', 'Anodisointi, pinnoitus ja galvanointi', 'Mikä pintakäsittely mihinkin materiaaliin', 'Pinnoitepaksuudet ja toleranssit', 'Tyypillisiä pintakäsiteltyjä osia', 'Kysymyksiä pintakäsittelystä'],
    'rapid-prototyping': ['Mitä nopea prototyyppivalmistuksemme kattaa', 'Prototyyppimenetelmät vertailussa', 'Materiaalit prototyyppeihin', 'Toleranssit menetelmittäin', 'Tyypillisiä prototyyppejä', 'Kysymyksiä nopeasta prototyyppivalmistuksesta'],
  },
  nb: {
    'cnc-machining': ['Hva vår CNC-maskinering omfatter', 'Muligheter innen CNC-fresing og -dreiing', 'Materialer for CNC-maskinering', 'Toleranser og overflatefinish ved CNC-maskinering', 'Typiske CNC-maskinerte deler', 'Spørsmål om CNC-maskinering'],
    'sheet-metal': ['Hva vårt platearbeid omfatter', 'Laserskjæring, bøying og sveising', 'Platematerialer og tykkelser', 'Toleranser i platearbeid', 'Typiske platedeler', 'Spørsmål om platearbeid'],
    '3d-printing': ['Hva vår 3D-printing omfatter', 'Muligheter med FDM, SLA og SLS', 'Materialer for 3D-printing', 'Toleranser og veggtykkelse ved 3D-printing', 'Typiske 3D-printede deler', 'Spørsmål om 3D-printing'],
    'injection-molding': ['Hva vår sprøytestøping omfatter', 'Verktøy og sprøytestøping', 'Materialer for sprøytestøping', 'Toleranser ved sprøytestøping', 'Typiske sprøytestøpte deler', 'Spørsmål om sprøytestøping'],
    'surface-finishes': ['Hva vår overflatebehandling omfatter', 'Anodisering, belegg og galvanisering', 'Hvilken overflate for hvilket materiale', 'Lagtykkelser og toleranser', 'Typiske overflatebehandlede deler', 'Spørsmål om overflatebehandling'],
    'rapid-prototyping': ['Hva vår raske prototyping omfatter', 'Prototypemetoder sammenlignet', 'Materialer for prototyper', 'Toleranser per metode', 'Typiske prototyper', 'Spørsmål om rask prototyping'],
  },
  hu: {
    'cnc-machining': ['Mit tartalmaz CNC megmunkálási szolgáltatásunk', 'CNC marási és esztergálási lehetőségek', 'Anyagok CNC megmunkáláshoz', 'Tűrések és felületi minőség CNC megmunkálásnál', 'Jellemző CNC megmunkált alkatrészek', 'Kérdések a CNC megmunkálásról'],
    'sheet-metal': ['Mit tartalmaz lemezmegmunkálási szolgáltatásunk', 'Lézervágás, élhajlítás és hegesztés', 'Lemezanyagok és vastagságok', 'Tűrések a lemezmegmunkálásban', 'Jellemző lemezalkatrészek', 'Kérdések a lemezmegmunkálásról'],
    '3d-printing': ['Mit tartalmaz 3D nyomtatási szolgáltatásunk', 'FDM, SLA és SLS lehetőségek', 'Anyagok 3D nyomtatáshoz', 'Tűrések és falvastagság 3D nyomtatásnál', 'Jellemző 3D nyomtatott alkatrészek', 'Kérdések a 3D nyomtatásról'],
    'injection-molding': ['Mit tartalmaz fröccsöntési szolgáltatásunk', 'Szerszámkészítés és fröccsöntés', 'Anyagok fröccsöntéshez', 'Tűrések a fröccsöntésben', 'Jellemző fröccsöntött alkatrészek', 'Kérdések a fröccsöntésről'],
    'surface-finishes': ['Mit tartalmaz felületkezelési szolgáltatásunk', 'Anodizálás, bevonatolás és galvanizálás', 'Melyik felületkezelés melyik anyaghoz', 'Bevonatvastagságok és tűrések', 'Jellemző felületkezelt alkatrészek', 'Kérdések a felületkezelésről'],
    'rapid-prototyping': ['Mit tartalmaz gyors prototípusgyártásunk', 'Prototípusgyártási eljárások összehasonlítva', 'Anyagok prototípusokhoz', 'Tűrések eljárásonként', 'Jellemző prototípusok', 'Kérdések a gyors prototípusgyártásról'],
  },
  cs: {
    'cnc-machining': ['Co zahrnuje naše CNC obrábění', 'Možnosti CNC frézování a soustružení', 'Materiály pro CNC obrábění', 'Tolerance a jakost povrchu při CNC obrábění', 'Typické CNC obráběné díly', 'Otázky k CNC obrábění'],
    'sheet-metal': ['Co zahrnuje naše zpracování plechu', 'Laserové řezání, ohýbání a svařování', 'Materiály a tloušťky plechu', 'Tolerance při zpracování plechu', 'Typické plechové díly', 'Otázky ke zpracování plechu'],
    '3d-printing': ['Co zahrnuje náš 3D tisk', 'Možnosti FDM, SLA a SLS', 'Materiály pro 3D tisk', 'Tolerance a tloušťka stěn při 3D tisku', 'Typické 3D tištěné díly', 'Otázky k 3D tisku'],
    'injection-molding': ['Co zahrnuje naše vstřikování plastů', 'Formy a vstřikování', 'Materiály pro vstřikování plastů', 'Tolerance při vstřikování plastů', 'Typické vstřikované díly', 'Otázky ke vstřikování plastů'],
    'surface-finishes': ['Co zahrnují naše povrchové úpravy', 'Eloxování, povlakování a galvanické pokovení', 'Která úprava pro který materiál', 'Tloušťky povlaků a tolerance', 'Typické povrchově upravené díly', 'Otázky k povrchovým úpravám'],
    'rapid-prototyping': ['Co zahrnuje naše rychlé prototypování', 'Porovnání metod prototypování', 'Materiály pro prototypy', 'Tolerance podle metody', 'Typické prototypy', 'Otázky k rychlému prototypování'],
  },
};

/** The term-carrying headings of a service page, or null for an unknown service. */
export function serviceHeadings(lang: Lang, serviceId: string): ServiceHeadingSet | null {
  return (SERVICE_HEADINGS[lang] ?? SERVICE_HEADINGS.en)[serviceId as ServiceId] ?? null;
}
