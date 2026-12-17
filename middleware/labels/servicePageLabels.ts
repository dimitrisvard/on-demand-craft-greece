import { Lang } from '../types.js';
import { serviceHeadings } from './serviceHeadings';
import { cleanFaq, cleanTitle, dropClaimItems, stripUnconfirmed } from './claimFilter.js';

/**
 * Section headings, table column headers, and short string literals surfaced
 * in the SSR body of service detail, services index, and content pages.
 *
 * Root cause for Issue 2 in the 2026-04-24 audit: service_pages has no
 * `sections` jsonb, so the renderer places an H2 above each fixed column
 * (capabilities, materials, tolerances, …). Those H2 strings plus the table
 * column headers and "Step N:" prefixes were English literals in the
 * renderer, meaning every non-EN service page emitted English section
 * headings above otherwise-localized body text.
 *
 * Translations mirror the terminology used in the DB-seeded body copy for
 * each language (Werkstoffe / Toleranzen / Ablauf for DE, Matériaux /
 * Tolérances / Déroulement for FR, etc.). English terms that stay the same
 * cross-language — CNC, STEP, ISO — are preserved in the DB body and not
 * touched here.
 */
/** The six process pages, in menu order. Name and one-line summary are i18n keys already used by the header. */
export const SERVICE_LINES = [
  { slug: 'cnc-machining', key: 'mh_svc_cnc', label: 'CNC machining', descKey: 'mh_svc_cnc_desc', desc: 'Milled and turned parts in metals and plastics, from a single prototype to series.' },
  { slug: 'sheet-metal', key: 'mh_svc_sheet', label: 'Sheet metal', descKey: 'mh_svc_sheet_desc', desc: 'Laser cutting, bending and welding for brackets, enclosures and frames.' },
  { slug: '3d-printing', key: 'mh_svc_3dp', label: '3D printing', descKey: 'mh_svc_3dp_desc', desc: 'Functional prototypes and small batches in engineering plastics and metal.' },
  { slug: 'injection-molding', key: 'mh_svc_im', label: 'Injection molding', descKey: 'mh_svc_im_desc', desc: 'Tooling and molded plastic parts, from bridge tooling to production runs.' },
  { slug: 'surface-finishes', key: 'mh_svc_sf', label: 'Surface finishes', descKey: 'mh_svc_sf_desc', desc: 'Anodizing, powder coating, plating and polishing, applied before delivery.' },
  { slug: 'rapid-prototyping', key: 'mh_svc_rp', label: 'Rapid prototyping', descKey: 'mh_svc_rp_desc', desc: 'The fastest route from a first design to a part you can test.' },
] as const;

export type ServiceSlug = typeof SERVICE_LINES[number]['slug'];

export function serviceLine(slug: string) {
  return SERVICE_LINES.find((s) => s.slug === slug);
}

export interface ServicePageLabels {
  capabilities: string;
  materials: string;
  materialHeader: string;
  gradeHeader: string;
  propertiesHeader: string;
  commonUsesHeader: string;
  tolerances: string;
  specHeader: string;
  valueHeader: string;
  notesHeader: string;
  howItWorks: string;
  step: string;
  leadTimes: string;
  tierHeader: string;
  quantityHeader: string;
  workingDaysHeader: string;
  applications: string;
  whyMicronsHub: string;
  faq: string;
  relatedServices: string;
  /** Sentence-case FAQ heading for the redesigned service templates (faq above stays for content pages). */
  faqTitle: string;
  /** Sentence-case related-services heading for the redesigned service templates. */
  relatedTitle: string;
  overview: string;
  specProcesses: string;
  industriesLink: string;
  indexH1: string;
  indexIntro: string;
  indexProcesses: string;
  selectionTitle: string;
  selectionIntro: string;
  selectionProcess: string;
  selectionBestFor: string;
  selectionMaterials: string;
  chooseTitle: string;
  chooseText: string;
  onThisPage: string;
  allServices: string;
  /** Phase 6: lead-in of the article list, material page list, materials hub link and topic page link. */
  guidesTitle: string;
  materialPagesTitle: string;
  allMaterials: string;
  topicLink: string;
  industriesTitle: string;
  /** Selection table rows (Services index), keyed by service slug: engineering guidance, no quantities or lead times. */
  selection: Record<ServiceSlug, { bestFor: string; materials: string }>;
}

const EN: ServicePageLabels = {
  capabilities: 'Capabilities',
  materials: 'Materials',
  materialHeader: 'Material',
  gradeHeader: 'Grade',
  propertiesHeader: 'Properties',
  commonUsesHeader: 'Common uses',
  tolerances: 'Tolerances and specifications',
  specHeader: 'Spec',
  valueHeader: 'Value',
  notesHeader: 'Notes',
  howItWorks: 'How it works',
  step: 'Step',
  leadTimes: 'Lead times',
  tierHeader: 'Tier',
  quantityHeader: 'Quantity',
  workingDaysHeader: 'Working days',
  applications: 'Applications',
  whyMicronsHub: 'Why Microns Hub',
  faq: 'Frequently Asked Questions',
  relatedServices: 'Related Services',
  faqTitle: 'Frequently asked questions',
  relatedTitle: 'Related services',
  overview: "Overview",
  specProcesses: "Processes",
  industriesLink: "Industries we serve",
  indexH1: "Manufacturing services",
  indexIntro: "Six processes and one way to order. Compare them here, or send a file and an engineer recommends the best route for your part.",
  indexProcesses: "Our manufacturing processes",
  selectionTitle: "Which process fits your part?",
  selectionIntro: "A first guide. Many parts can be made in more than one way.",
  selectionProcess: "Process",
  selectionBestFor: "Best for",
  selectionMaterials: "Typical materials",
  chooseTitle: "How we choose the process with you",
  chooseText: "As a direct manufacturer, we review your file ourselves, with no middlemen between you and production. Tell us the quantity, the material and what the part has to do, and an engineer recommends the process that fits, or compares more than one in the quote.",
  onThisPage: "On this page",
  allServices: "All services",
  guidesTitle: "Guides on this process",
  materialPagesTitle: "Material pages",
  allMaterials: "All materials",
  topicLink: "All articles on this topic",
  industriesTitle: "Industries we make parts for",
  selection: {
    'cnc-machining': { bestFor: "Precise parts in metal and plastic, tight fits and bores", materials: "Aluminium, steel, stainless steel, brass, POM, PEEK" },
    'sheet-metal': { bestFor: "Enclosures, brackets, panels and frames", materials: "Steel, stainless steel, aluminium" },
    '3d-printing': { bestFor: "Complex shapes and quick prototypes without tooling", materials: "PA12, resins, metals" },
    'injection-molding': { bestFor: "Plastic parts in larger quantities", materials: "ABS, PP, PA, PC" },
    'surface-finishes': { bestFor: "Protection and appearance of finished parts", materials: "Anodizing, powder coating, plating, polishing" },
    'rapid-prototyping': { bestFor: "First parts and design checks", materials: "Depends on the process" },
  },
};

export const SERVICE_PAGE_LABELS: Record<Lang, ServicePageLabels> = {
  en: EN,
  de: {
    capabilities: 'Leistungsumfang',
    materials: 'Werkstoffe',
    materialHeader: 'Werkstoff',
    gradeHeader: 'Güte',
    propertiesHeader: 'Eigenschaften',
    commonUsesHeader: 'Typische Anwendungen',
    tolerances: 'Toleranzen & Spezifikationen',
    specHeader: 'Merkmal',
    valueHeader: 'Wert',
    notesHeader: 'Hinweise',
    howItWorks: 'Ablauf',
    step: 'Schritt',
    leadTimes: 'Lieferzeiten',
    tierHeader: 'Stufe',
    quantityHeader: 'Stückzahl',
    workingDaysHeader: 'Arbeitstage',
    applications: 'Anwendungen',
    whyMicronsHub: 'Warum Microns Hub',
    faq: 'Häufig gestellte Fragen',
    relatedServices: 'Verwandte Leistungen',
    faqTitle: 'Häufig gestellte Fragen',
    relatedTitle: 'Verwandte Leistungen',
    overview: "Überblick",
    specProcesses: "Verfahren",
    industriesLink: "Branchen, für die wir fertigen",
    indexH1: "Fertigungsleistungen",
    indexIntro: "Sechs Verfahren, ein Bestellweg. Vergleichen Sie sie hier, oder senden Sie eine Datei, und ein Ingenieur empfiehlt den besten Weg für Ihr Teil.",
    indexProcesses: "Unsere Fertigungsverfahren",
    selectionTitle: "Welches Verfahren passt zu Ihrem Teil?",
    selectionIntro: "Eine erste Orientierung. Viele Teile lassen sich auf mehr als eine Weise fertigen.",
    selectionProcess: "Verfahren",
    selectionBestFor: "Geeignet für",
    selectionMaterials: "Typische Werkstoffe",
    chooseTitle: "Wie wir das Verfahren gemeinsam mit Ihnen wählen",
    chooseText: "Als direkter Hersteller prüfen wir Ihre Datei selbst, ohne Zwischenhändler zwischen Ihnen und der Fertigung. Nennen Sie uns Stückzahl, Werkstoff und die Funktion des Teils, und ein Ingenieur empfiehlt das passende Verfahren oder vergleicht im Angebot mehrere Möglichkeiten.",
    onThisPage: "Auf dieser Seite",
    allServices: "Alle Leistungen",
    guidesTitle: "Fachartikel zu diesem Verfahren",
    materialPagesTitle: "Werkstoffseiten",
    allMaterials: "Alle Werkstoffe",
    topicLink: "Alle Artikel zu diesem Thema",
    industriesTitle: "Branchen, für die wir Teile fertigen",
    selection: {
      'cnc-machining': { bestFor: "Präzise Teile aus Metall und Kunststoff, enge Passungen und Bohrungen", materials: "Aluminium, Stahl, Edelstahl, Messing, POM, PEEK" },
      'sheet-metal': { bestFor: "Gehäuse, Halterungen, Paneele und Rahmen", materials: "Stahl, Edelstahl, Aluminium" },
      '3d-printing': { bestFor: "Komplexe Formen und schnelle Prototypen ohne Werkzeug", materials: "PA12, Harze, Metalle" },
      'injection-molding': { bestFor: "Kunststoffteile in größeren Stückzahlen", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Schutz und Optik fertiger Teile", materials: "Eloxieren, Pulverbeschichten, Galvanisieren, Polieren" },
      'rapid-prototyping': { bestFor: "Erste Teile und Konstruktionsprüfungen", materials: "Je nach Verfahren" },
    },
  },
  fr: {
    capabilities: 'Capacités',
    materials: 'Matériaux',
    materialHeader: 'Matériau',
    gradeHeader: 'Nuance',
    propertiesHeader: 'Propriétés',
    commonUsesHeader: 'Usages courants',
    tolerances: 'Tolérances et spécifications',
    specHeader: 'Paramètre',
    valueHeader: 'Valeur',
    notesHeader: 'Remarques',
    howItWorks: 'Déroulement',
    step: 'Étape',
    leadTimes: 'Délais de livraison',
    tierHeader: 'Niveau',
    quantityHeader: 'Quantité',
    workingDaysHeader: 'Jours ouvrés',
    applications: 'Applications',
    whyMicronsHub: 'Pourquoi Microns Hub',
    faq: 'Questions fréquentes',
    relatedServices: 'Services associés',
    faqTitle: 'Questions fréquentes',
    relatedTitle: 'Services associés',
    overview: "Aperçu",
    specProcesses: "Procédés",
    industriesLink: "Secteurs que nous servons",
    indexH1: "Services de fabrication",
    indexIntro: "Six procédés, une seule façon de commander. Comparez-les ici, ou envoyez un fichier et un ingénieur vous recommande la meilleure solution pour votre pièce.",
    indexProcesses: "Nos procédés de fabrication",
    selectionTitle: "Quel procédé pour votre pièce ?",
    selectionIntro: "Un premier repère. Beaucoup de pièces peuvent être fabriquées de plusieurs façons.",
    selectionProcess: "Procédé",
    selectionBestFor: "Idéal pour",
    selectionMaterials: "Matériaux courants",
    chooseTitle: "Comment nous choisissons le procédé avec vous",
    chooseText: "En tant que fabricant direct, nous examinons votre fichier nous-mêmes, sans intermédiaire entre vous et la production. Indiquez-nous la quantité, le matériau et la fonction de la pièce : un ingénieur recommande le procédé adapté, ou en compare plusieurs dans le devis.",
    onThisPage: "Sur cette page",
    allServices: "Tous les services",
    guidesTitle: "Guides sur ce procédé",
    materialPagesTitle: "Fiches matériaux",
    allMaterials: "Tous les matériaux",
    topicLink: "Tous les articles sur ce sujet",
    industriesTitle: "Secteurs pour lesquels nous fabriquons",
    selection: {
      'cnc-machining': { bestFor: "Pièces précises en métal et en plastique, ajustements serrés et alésages", materials: "Aluminium, acier, acier inoxydable, laiton, POM, PEEK" },
      'sheet-metal': { bestFor: "Boîtiers, supports, panneaux et châssis", materials: "Acier, acier inoxydable, aluminium" },
      '3d-printing': { bestFor: "Formes complexes et prototypes rapides sans outillage", materials: "PA12, résines, métaux" },
      'injection-molding': { bestFor: "Pièces plastiques en grandes quantités", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Protection et aspect des pièces finies", materials: "Anodisation, thermolaquage, traitements galvaniques, polissage" },
      'rapid-prototyping': { bestFor: "Premières pièces et validation de conception", materials: "Selon le procédé" },
    },
  },
  es: {
    capabilities: 'Capacidades',
    materials: 'Materiales',
    materialHeader: 'Material',
    gradeHeader: 'Grado',
    propertiesHeader: 'Propiedades',
    commonUsesHeader: 'Usos comunes',
    tolerances: 'Tolerancias y especificaciones',
    specHeader: 'Especificación',
    valueHeader: 'Valor',
    notesHeader: 'Notas',
    howItWorks: 'Cómo funciona',
    step: 'Paso',
    leadTimes: 'Plazos de entrega',
    tierHeader: 'Nivel',
    quantityHeader: 'Cantidad',
    workingDaysHeader: 'Días laborables',
    applications: 'Aplicaciones',
    whyMicronsHub: 'Por qué Microns Hub',
    faq: 'Preguntas frecuentes',
    relatedServices: 'Servicios relacionados',
    faqTitle: 'Preguntas frecuentes',
    relatedTitle: 'Servicios relacionados',
    overview: "Resumen",
    specProcesses: "Procesos",
    industriesLink: "Sectores a los que servimos",
    indexH1: "Servicios de fabricación",
    indexIntro: "Seis procesos y una sola forma de pedir. Compárelos aquí, o envíe un archivo y un ingeniero le recomienda la mejor opción para su pieza.",
    indexProcesses: "Nuestros procesos de fabricación",
    selectionTitle: "¿Qué proceso se adapta a su pieza?",
    selectionIntro: "Una primera orientación. Muchas piezas pueden fabricarse de más de una forma.",
    selectionProcess: "Proceso",
    selectionBestFor: "Ideal para",
    selectionMaterials: "Materiales habituales",
    chooseTitle: "Cómo elegimos el proceso con usted",
    chooseText: "Como fabricante directo, revisamos su archivo nosotros mismos, sin intermediarios entre usted y la producción. Indíquenos la cantidad, el material y la función de la pieza, y un ingeniero le recomienda el proceso adecuado o compara varios en la oferta.",
    onThisPage: "En esta página",
    allServices: "Todos los servicios",
    guidesTitle: "Guías sobre este proceso",
    materialPagesTitle: "Fichas de materiales",
    allMaterials: "Todos los materiales",
    topicLink: "Todos los artículos sobre este tema",
    industriesTitle: "Sectores para los que fabricamos",
    selection: {
      'cnc-machining': { bestFor: "Piezas precisas en metal y plástico, ajustes y taladros exactos", materials: "Aluminio, acero, acero inoxidable, latón, POM, PEEK" },
      'sheet-metal': { bestFor: "Carcasas, soportes, paneles y bastidores", materials: "Acero, acero inoxidable, aluminio" },
      '3d-printing': { bestFor: "Formas complejas y prototipos rápidos sin utillaje", materials: "PA12, resinas, metales" },
      'injection-molding': { bestFor: "Piezas de plástico en grandes cantidades", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Protección y aspecto de las piezas terminadas", materials: "Anodizado, pintura en polvo, recubrimientos galvánicos, pulido" },
      'rapid-prototyping': { bestFor: "Primeras piezas y verificación del diseño", materials: "Según el proceso" },
    },
  },
  it: {
    capabilities: 'Capacità',
    materials: 'Materiali',
    materialHeader: 'Materiale',
    gradeHeader: 'Grado',
    propertiesHeader: 'Proprietà',
    commonUsesHeader: 'Usi comuni',
    tolerances: 'Tolleranze e specifiche',
    specHeader: 'Specifica',
    valueHeader: 'Valore',
    notesHeader: 'Note',
    howItWorks: 'Come funziona',
    step: 'Fase',
    leadTimes: 'Tempi di consegna',
    tierHeader: 'Livello',
    quantityHeader: 'Quantità',
    workingDaysHeader: 'Giorni lavorativi',
    applications: 'Applicazioni',
    whyMicronsHub: 'Perché Microns Hub',
    faq: 'Domande frequenti',
    relatedServices: 'Servizi correlati',
    faqTitle: 'Domande frequenti',
    relatedTitle: 'Servizi correlati',
    overview: "Panoramica",
    specProcesses: "Processi",
    industriesLink: "Settori che serviamo",
    indexH1: "Servizi di produzione",
    indexIntro: "Sei processi e un unico modo di ordinare. Confrontali qui, oppure invia un file e un ingegnere ti consiglia la soluzione migliore per il tuo pezzo.",
    indexProcesses: "I nostri processi produttivi",
    selectionTitle: "Quale processo per il tuo pezzo?",
    selectionIntro: "Una prima indicazione. Molti pezzi si possono realizzare in più di un modo.",
    selectionProcess: "Processo",
    selectionBestFor: "Ideale per",
    selectionMaterials: "Materiali tipici",
    chooseTitle: "Come scegliamo il processo insieme a te",
    chooseText: "Come produttore diretto, esaminiamo noi stessi il tuo file, senza intermediari tra te e la produzione. Indicaci quantità, materiale e funzione del pezzo: un ingegnere ti consiglia il processo adatto o ne confronta più di uno nel preventivo.",
    onThisPage: "In questa pagina",
    allServices: "Tutti i servizi",
    guidesTitle: "Guide su questo processo",
    materialPagesTitle: "Schede dei materiali",
    allMaterials: "Tutti i materiali",
    topicLink: "Tutti gli articoli su questo tema",
    industriesTitle: "Settori per cui produciamo",
    selection: {
      'cnc-machining': { bestFor: "Pezzi precisi in metallo e plastica, accoppiamenti e fori di precisione", materials: "Alluminio, acciaio, acciaio inox, ottone, POM, PEEK" },
      'sheet-metal': { bestFor: "Involucri, staffe, pannelli e telai", materials: "Acciaio, acciaio inox, alluminio" },
      '3d-printing': { bestFor: "Forme complesse e prototipi rapidi senza stampi", materials: "PA12, resine, metalli" },
      'injection-molding': { bestFor: "Pezzi in plastica in grandi quantità", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Protezione ed estetica dei pezzi finiti", materials: "Anodizzazione, verniciatura a polvere, galvanica, lucidatura" },
      'rapid-prototyping': { bestFor: "Primi pezzi e verifiche di progetto", materials: "Dipende dal processo" },
    },
  },
  nl: {
    capabilities: 'Mogelijkheden',
    materials: 'Materialen',
    materialHeader: 'Materiaal',
    gradeHeader: 'Kwaliteit',
    propertiesHeader: 'Eigenschappen',
    commonUsesHeader: 'Veelvoorkomende toepassingen',
    tolerances: 'Toleranties en specificaties',
    specHeader: 'Specificatie',
    valueHeader: 'Waarde',
    notesHeader: 'Opmerkingen',
    howItWorks: 'Hoe het werkt',
    step: 'Stap',
    leadTimes: 'Levertijden',
    tierHeader: 'Niveau',
    quantityHeader: 'Aantal',
    workingDaysHeader: 'Werkdagen',
    applications: 'Toepassingen',
    whyMicronsHub: 'Waarom Microns Hub',
    faq: 'Veelgestelde vragen',
    relatedServices: 'Gerelateerde diensten',
    faqTitle: 'Veelgestelde vragen',
    relatedTitle: 'Gerelateerde diensten',
    overview: "Overzicht",
    specProcesses: "Processen",
    industriesLink: "Sectoren waarvoor we produceren",
    indexH1: "Productiediensten",
    indexIntro: "Zes processen en één manier van bestellen. Vergelijk ze hier, of stuur een bestand en een engineer adviseert de beste route voor uw onderdeel.",
    indexProcesses: "Onze productieprocessen",
    selectionTitle: "Welk proces past bij uw onderdeel?",
    selectionIntro: "Een eerste richtlijn. Veel onderdelen kunnen op meer dan één manier worden gemaakt.",
    selectionProcess: "Proces",
    selectionBestFor: "Geschikt voor",
    selectionMaterials: "Gangbare materialen",
    chooseTitle: "Hoe we samen met u het proces kiezen",
    chooseText: "Als directe fabrikant beoordelen we uw bestand zelf, zonder tussenpersonen tussen u en de productie. Vertel ons de aantallen, het materiaal en wat het onderdeel moet doen, en een engineer adviseert het passende proces of vergelijkt er meerdere in de offerte.",
    onThisPage: "Op deze pagina",
    allServices: "Alle diensten",
    guidesTitle: "Artikelen over dit proces",
    materialPagesTitle: "Materiaalpagina's",
    allMaterials: "Alle materialen",
    topicLink: "Alle artikelen over dit onderwerp",
    industriesTitle: "Sectoren waarvoor we onderdelen maken",
    selection: {
      'cnc-machining': { bestFor: "Nauwkeurige onderdelen in metaal en kunststof, nauwe passingen en boringen", materials: "Aluminium, staal, roestvast staal, messing, POM, PEEK" },
      'sheet-metal': { bestFor: "Behuizingen, beugels, panelen en frames", materials: "Staal, roestvast staal, aluminium" },
      '3d-printing': { bestFor: "Complexe vormen en snelle prototypes zonder matrijs", materials: "PA12, harsen, metalen" },
      'injection-molding': { bestFor: "Kunststof onderdelen in grotere aantallen", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Bescherming en uiterlijk van afgewerkte onderdelen", materials: "Anodiseren, poedercoaten, galvaniseren, polijsten" },
      'rapid-prototyping': { bestFor: "Eerste onderdelen en ontwerpcontroles", materials: "Afhankelijk van het proces" },
    },
  },
  pl: {
    capabilities: 'Możliwości',
    materials: 'Materiały',
    materialHeader: 'Materiał',
    gradeHeader: 'Gatunek',
    propertiesHeader: 'Właściwości',
    commonUsesHeader: 'Typowe zastosowania',
    tolerances: 'Tolerancje i specyfikacje',
    specHeader: 'Parametr',
    valueHeader: 'Wartość',
    notesHeader: 'Uwagi',
    howItWorks: 'Jak to działa',
    step: 'Krok',
    leadTimes: 'Czasy realizacji',
    tierHeader: 'Poziom',
    quantityHeader: 'Ilość',
    workingDaysHeader: 'Dni robocze',
    applications: 'Zastosowania',
    whyMicronsHub: 'Dlaczego Microns Hub',
    faq: 'Najczęściej zadawane pytania',
    relatedServices: 'Powiązane usługi',
    faqTitle: 'Najczęściej zadawane pytania',
    relatedTitle: 'Powiązane usługi',
    overview: "Przegląd",
    specProcesses: "Procesy",
    industriesLink: "Branże, dla których produkujemy",
    indexH1: "Usługi produkcyjne",
    indexIntro: "Sześć procesów i jeden sposób zamawiania. Porównaj je tutaj albo wyślij plik, a inżynier zaproponuje najlepszą metodę dla Twojej części.",
    indexProcesses: "Nasze procesy produkcyjne",
    selectionTitle: "Który proces pasuje do Twojej części?",
    selectionIntro: "Pierwsza wskazówka. Wiele części można wykonać na więcej niż jeden sposób.",
    selectionProcess: "Proces",
    selectionBestFor: "Najlepszy do",
    selectionMaterials: "Typowe materiały",
    chooseTitle: "Jak wspólnie z Tobą wybieramy proces",
    chooseText: "Jako bezpośredni producent sami sprawdzamy Twój plik, bez pośredników między Tobą a produkcją. Podaj ilość, materiał i funkcję części, a inżynier zaproponuje odpowiedni proces lub porówna kilka w ofercie.",
    onThisPage: "Na tej stronie",
    allServices: "Wszystkie usługi",
    guidesTitle: "Poradniki o tym procesie",
    materialPagesTitle: "Karty materiałów",
    allMaterials: "Wszystkie materiały",
    topicLink: "Wszystkie artykuły na ten temat",
    industriesTitle: "Branże, dla których wykonujemy części",
    selection: {
      'cnc-machining': { bestFor: "Precyzyjne części z metalu i tworzyw, ciasne pasowania i otwory", materials: "Aluminium, stal, stal nierdzewna, mosiądz, POM, PEEK" },
      'sheet-metal': { bestFor: "Obudowy, wsporniki, panele i ramy", materials: "Stal, stal nierdzewna, aluminium" },
      '3d-printing': { bestFor: "Złożone kształty i szybkie prototypy bez oprzyrządowania", materials: "PA12, żywice, metale" },
      'injection-molding': { bestFor: "Części z tworzyw w większych ilościach", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Ochrona i wygląd gotowych części", materials: "Anodowanie, malowanie proszkowe, powłoki galwaniczne, polerowanie" },
      'rapid-prototyping': { bestFor: "Pierwsze części i weryfikacja projektu", materials: "Zależnie od procesu" },
    },
  },
  pt: {
    capabilities: 'Capacidades',
    materials: 'Materiais',
    materialHeader: 'Material',
    gradeHeader: 'Grau',
    propertiesHeader: 'Propriedades',
    commonUsesHeader: 'Usos comuns',
    tolerances: 'Tolerâncias e especificações',
    specHeader: 'Especificação',
    valueHeader: 'Valor',
    notesHeader: 'Notas',
    howItWorks: 'Como funciona',
    step: 'Etapa',
    leadTimes: 'Prazos de entrega',
    tierHeader: 'Nível',
    quantityHeader: 'Quantidade',
    workingDaysHeader: 'Dias úteis',
    applications: 'Aplicações',
    whyMicronsHub: 'Por que Microns Hub',
    faq: 'Perguntas frequentes',
    relatedServices: 'Serviços relacionados',
    faqTitle: 'Perguntas frequentes',
    relatedTitle: 'Serviços relacionados',
    overview: "Visão geral",
    specProcesses: "Processos",
    industriesLink: "Setores que servimos",
    indexH1: "Serviços de fabrico",
    indexIntro: "Seis processos e uma única forma de encomendar. Compare-os aqui, ou envie um ficheiro e um engenheiro recomenda o melhor caminho para a sua peça.",
    indexProcesses: "Os nossos processos de fabrico",
    selectionTitle: "Que processo se adequa à sua peça?",
    selectionIntro: "Uma primeira orientação. Muitas peças podem ser feitas de mais do que uma forma.",
    selectionProcess: "Processo",
    selectionBestFor: "Ideal para",
    selectionMaterials: "Materiais habituais",
    chooseTitle: "Como escolhemos o processo consigo",
    chooseText: "Como fabricante direto, analisamos o seu ficheiro nós próprios, sem intermediários entre si e a produção. Indique-nos a quantidade, o material e a função da peça, e um engenheiro recomenda o processo adequado ou compara vários no orçamento.",
    onThisPage: "Nesta página",
    allServices: "Todos os serviços",
    guidesTitle: "Guias sobre este processo",
    materialPagesTitle: "Fichas de materiais",
    allMaterials: "Todos os materiais",
    topicLink: "Todos os artigos sobre este tema",
    industriesTitle: "Setores para os quais fabricamos",
    selection: {
      'cnc-machining': { bestFor: "Peças precisas em metal e plástico, ajustes e furos exatos", materials: "Alumínio, aço, aço inoxidável, latão, POM, PEEK" },
      'sheet-metal': { bestFor: "Caixas, suportes, painéis e estruturas", materials: "Aço, aço inoxidável, alumínio" },
      '3d-printing': { bestFor: "Formas complexas e protótipos rápidos sem ferramentas", materials: "PA12, resinas, metais" },
      'injection-molding': { bestFor: "Peças de plástico em maiores quantidades", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Proteção e aspeto das peças acabadas", materials: "Anodização, pintura a pó, revestimentos galvânicos, polimento" },
      'rapid-prototyping': { bestFor: "Primeiras peças e verificação do projeto", materials: "Depende do processo" },
    },
  },
  sv: {
    capabilities: 'Kapacitet',
    materials: 'Material',
    materialHeader: 'Material',
    gradeHeader: 'Kvalitet',
    propertiesHeader: 'Egenskaper',
    commonUsesHeader: 'Vanliga användningsområden',
    tolerances: 'Toleranser och specifikationer',
    specHeader: 'Specifikation',
    valueHeader: 'Värde',
    notesHeader: 'Anmärkningar',
    howItWorks: 'Så fungerar det',
    step: 'Steg',
    leadTimes: 'Leveranstider',
    tierHeader: 'Nivå',
    quantityHeader: 'Antal',
    workingDaysHeader: 'Arbetsdagar',
    applications: 'Tillämpningar',
    whyMicronsHub: 'Varför Microns Hub',
    faq: 'Vanliga frågor',
    relatedServices: 'Relaterade tjänster',
    faqTitle: 'Vanliga frågor',
    relatedTitle: 'Relaterade tjänster',
    overview: "Översikt",
    specProcesses: "Processer",
    industriesLink: "Branscher vi tillverkar för",
    indexH1: "Tillverkningstjänster",
    indexIntro: "Sex processer och ett sätt att beställa. Jämför dem här, eller skicka en fil så rekommenderar en ingenjör den bästa vägen för din detalj.",
    indexProcesses: "Våra tillverkningsprocesser",
    selectionTitle: "Vilken process passar din detalj?",
    selectionIntro: "En första vägledning. Många detaljer kan tillverkas på mer än ett sätt.",
    selectionProcess: "Process",
    selectionBestFor: "Passar för",
    selectionMaterials: "Vanliga material",
    chooseTitle: "Så väljer vi process tillsammans med dig",
    chooseText: "Som direkt tillverkare granskar vi din fil själva, utan mellanhänder mellan dig och produktionen. Berätta antal, material och vad detaljen ska göra, så rekommenderar en ingenjör rätt process eller jämför flera i offerten.",
    onThisPage: "På den här sidan",
    allServices: "Alla tjänster",
    guidesTitle: "Guider om den här processen",
    materialPagesTitle: "Materialsidor",
    allMaterials: "Alla material",
    topicLink: "Alla artiklar om ämnet",
    industriesTitle: "Branscher vi tillverkar detaljer för",
    selection: {
      'cnc-machining': { bestFor: "Precisa detaljer i metall och plast, snäva passningar och hål", materials: "Aluminium, stål, rostfritt stål, mässing, POM, PEEK" },
      'sheet-metal': { bestFor: "Kapslingar, fästen, paneler och ramar", materials: "Stål, rostfritt stål, aluminium" },
      '3d-printing': { bestFor: "Komplexa former och snabba prototyper utan verktyg", materials: "PA12, hartser, metaller" },
      'injection-molding': { bestFor: "Plastdetaljer i större volymer", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Skydd och utseende för färdiga detaljer", materials: "Anodisering, pulverlackering, plätering, polering" },
      'rapid-prototyping': { bestFor: "Första detaljer och designkontroller", materials: "Beror på processen" },
    },
  },
  da: {
    capabilities: 'Kapacitet',
    materials: 'Materialer',
    materialHeader: 'Materiale',
    gradeHeader: 'Kvalitet',
    propertiesHeader: 'Egenskaber',
    commonUsesHeader: 'Almindelige anvendelser',
    tolerances: 'Tolerancer og specifikationer',
    specHeader: 'Specifikation',
    valueHeader: 'Værdi',
    notesHeader: 'Bemærkninger',
    howItWorks: 'Sådan fungerer det',
    step: 'Trin',
    leadTimes: 'Leveringstider',
    tierHeader: 'Niveau',
    quantityHeader: 'Antal',
    workingDaysHeader: 'Arbejdsdage',
    applications: 'Anvendelser',
    whyMicronsHub: 'Hvorfor Microns Hub',
    faq: 'Ofte stillede spørgsmål',
    relatedServices: 'Relaterede tjenester',
    faqTitle: 'Ofte stillede spørgsmål',
    relatedTitle: 'Relaterede tjenester',
    overview: "Overblik",
    specProcesses: "Processer",
    industriesLink: "Brancher, vi producerer til",
    indexH1: "Produktionsydelser",
    indexIntro: "Seks processer og én måde at bestille på. Sammenlign dem her, eller send en fil, så anbefaler en ingeniør den bedste løsning til dit emne.",
    indexProcesses: "Vores produktionsprocesser",
    selectionTitle: "Hvilken proces passer til dit emne?",
    selectionIntro: "En første vejledning. Mange emner kan fremstilles på mere end én måde.",
    selectionProcess: "Proces",
    selectionBestFor: "Velegnet til",
    selectionMaterials: "Typiske materialer",
    chooseTitle: "Sådan vælger vi processen sammen med dig",
    chooseText: "Som direkte producent gennemgår vi selv din fil, uden mellemled mellem dig og produktionen. Fortæl os antal, materiale og hvad emnet skal kunne, så anbefaler en ingeniør den rette proces eller sammenligner flere i tilbuddet.",
    onThisPage: "På denne side",
    allServices: "Alle ydelser",
    guidesTitle: "Guides om denne proces",
    materialPagesTitle: "Materialesider",
    allMaterials: "Alle materialer",
    topicLink: "Alle artikler om emnet",
    industriesTitle: "Brancher, vi laver emner til",
    selection: {
      'cnc-machining': { bestFor: "Præcise emner i metal og plast, snævre pasninger og boringer", materials: "Aluminium, stål, rustfrit stål, messing, POM, PEEK" },
      'sheet-metal': { bestFor: "Kabinetter, beslag, paneler og rammer", materials: "Stål, rustfrit stål, aluminium" },
      '3d-printing': { bestFor: "Komplekse former og hurtige prototyper uden værktøj", materials: "PA12, harpikser, metaller" },
      'injection-molding': { bestFor: "Plastemner i større antal", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Beskyttelse og udseende af færdige emner", materials: "Anodisering, pulverlakering, galvanisering, polering" },
      'rapid-prototyping': { bestFor: "Første emner og designkontrol", materials: "Afhænger af processen" },
    },
  },
  fi: {
    capabilities: 'Valmiudet',
    materials: 'Materiaalit',
    materialHeader: 'Materiaali',
    gradeHeader: 'Laatu',
    propertiesHeader: 'Ominaisuudet',
    commonUsesHeader: 'Tyypilliset käyttökohteet',
    tolerances: 'Toleranssit ja spesifikaatiot',
    specHeader: 'Erittely',
    valueHeader: 'Arvo',
    notesHeader: 'Huomautukset',
    howItWorks: 'Näin se toimii',
    step: 'Vaihe',
    leadTimes: 'Toimitusajat',
    tierHeader: 'Taso',
    quantityHeader: 'Määrä',
    workingDaysHeader: 'Työpäivää',
    applications: 'Sovellukset',
    whyMicronsHub: 'Miksi Microns Hub',
    faq: 'Usein kysytyt kysymykset',
    relatedServices: 'Liittyvät palvelut',
    faqTitle: 'Usein kysytyt kysymykset',
    relatedTitle: 'Liittyvät palvelut',
    overview: "Yleiskatsaus",
    specProcesses: "Menetelmät",
    industriesLink: "Toimialat, joille valmistamme",
    indexH1: "Valmistuspalvelut",
    indexIntro: "Kuusi valmistusmenetelmää ja yksi tapa tilata. Vertaile niitä täällä, tai lähetä tiedosto, niin insinööri suosittelee osallesi parhaan reitin.",
    indexProcesses: "Valmistusmenetelmämme",
    selectionTitle: "Mikä menetelmä sopii osallesi?",
    selectionIntro: "Ensimmäinen suuntaa antava opas. Monet osat voidaan valmistaa useammalla kuin yhdellä tavalla.",
    selectionProcess: "Menetelmä",
    selectionBestFor: "Sopii parhaiten",
    selectionMaterials: "Tyypilliset materiaalit",
    chooseTitle: "Näin valitsemme menetelmän yhdessä kanssasi",
    chooseText: "Suorana valmistajana tarkistamme tiedostosi itse, ilman välikäsiä sinun ja tuotannon välillä. Kerro meille määrä, materiaali ja osan tehtävä, niin insinööri suosittelee sopivaa menetelmää tai vertailee tarjouksessa useampaa vaihtoehtoa.",
    onThisPage: "Tällä sivulla",
    allServices: "Kaikki palvelut",
    guidesTitle: "Oppaita tästä menetelmästä",
    materialPagesTitle: "Materiaalisivut",
    allMaterials: "Kaikki materiaalit",
    topicLink: "Kaikki aiheen artikkelit",
    industriesTitle: "Toimialat, joille valmistamme osia",
    selection: {
      'cnc-machining': { bestFor: "Tarkat osat metallista ja muovista, tiukat sovitteet ja reiät", materials: "Alumiini, teräs, ruostumaton teräs, messinki, POM, PEEK" },
      'sheet-metal': { bestFor: "Kotelot, kiinnikkeet, paneelit ja rungot", materials: "Teräs, ruostumaton teräs, alumiini" },
      '3d-printing': { bestFor: "Monimutkaiset muodot ja nopeat prototyypit ilman työkaluja", materials: "PA12, hartsit, metallit" },
      'injection-molding': { bestFor: "Muoviosat suurina määrinä", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Valmiiden osien suojaus ja ulkonäkö", materials: "Anodisointi, jauhemaalaus, pinnoitus, kiillotus" },
      'rapid-prototyping': { bestFor: "Ensimmäiset osat ja suunnittelun tarkistus", materials: "Riippuu menetelmästä" },
    },
  },
  nb: {
    capabilities: 'Kapasitet',
    materials: 'Materialer',
    materialHeader: 'Materiale',
    gradeHeader: 'Kvalitet',
    propertiesHeader: 'Egenskaper',
    commonUsesHeader: 'Vanlige bruksområder',
    tolerances: 'Toleranser og spesifikasjoner',
    specHeader: 'Spesifikasjon',
    valueHeader: 'Verdi',
    notesHeader: 'Merknader',
    howItWorks: 'Slik fungerer det',
    step: 'Trinn',
    leadTimes: 'Leveringstider',
    tierHeader: 'Nivå',
    quantityHeader: 'Antall',
    workingDaysHeader: 'Virkedager',
    applications: 'Bruksområder',
    whyMicronsHub: 'Hvorfor Microns Hub',
    faq: 'Ofte stilte spørsmål',
    relatedServices: 'Relaterte tjenester',
    faqTitle: 'Ofte stilte spørsmål',
    relatedTitle: 'Relaterte tjenester',
    overview: "Oversikt",
    specProcesses: "Prosesser",
    industriesLink: "Bransjer vi produserer for",
    indexH1: "Produksjonstjenester",
    indexIntro: "Seks prosesser og én måte å bestille på. Sammenlign dem her, eller send en fil, så anbefaler en ingeniør den beste løsningen for delen din.",
    indexProcesses: "Våre produksjonsprosesser",
    selectionTitle: "Hvilken prosess passer delen din?",
    selectionIntro: "En første veiledning. Mange deler kan lages på mer enn én måte.",
    selectionProcess: "Prosess",
    selectionBestFor: "Egnet for",
    selectionMaterials: "Vanlige materialer",
    chooseTitle: "Slik velger vi prosess sammen med deg",
    chooseText: "Som direkte produsent går vi gjennom filen din selv, uten mellomledd mellom deg og produksjonen. Fortell oss antall, materiale og hva delen skal gjøre, så anbefaler en ingeniør riktig prosess eller sammenligner flere i tilbudet.",
    onThisPage: "På denne siden",
    allServices: "Alle tjenester",
    guidesTitle: "Veiledninger om denne prosessen",
    materialPagesTitle: "Materialsider",
    allMaterials: "Alle materialer",
    topicLink: "Alle artikler om emnet",
    industriesTitle: "Bransjer vi lager deler for",
    selection: {
      'cnc-machining': { bestFor: "Presise deler i metall og plast, trange pasninger og boringer", materials: "Aluminium, stål, rustfritt stål, messing, POM, PEEK" },
      'sheet-metal': { bestFor: "Kabinetter, braketter, paneler og rammer", materials: "Stål, rustfritt stål, aluminium" },
      '3d-printing': { bestFor: "Komplekse former og raske prototyper uten verktøy", materials: "PA12, harpikser, metaller" },
      'injection-molding': { bestFor: "Plastdeler i større antall", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Beskyttelse og utseende på ferdige deler", materials: "Anodisering, pulverlakkering, plettering, polering" },
      'rapid-prototyping': { bestFor: "Første deler og designkontroll", materials: "Avhenger av prosessen" },
    },
  },
  hu: {
    capabilities: 'Képességek',
    materials: 'Anyagok',
    materialHeader: 'Anyag',
    gradeHeader: 'Minőség',
    propertiesHeader: 'Tulajdonságok',
    commonUsesHeader: 'Tipikus felhasználás',
    tolerances: 'Tűrések és specifikációk',
    specHeader: 'Jellemző',
    valueHeader: 'Érték',
    notesHeader: 'Megjegyzések',
    howItWorks: 'Hogyan működik',
    step: 'Lépés',
    leadTimes: 'Átfutási idők',
    tierHeader: 'Szint',
    quantityHeader: 'Mennyiség',
    workingDaysHeader: 'Munkanap',
    applications: 'Alkalmazások',
    whyMicronsHub: 'Miért Microns Hub',
    faq: 'Gyakran ismételt kérdések',
    relatedServices: 'Kapcsolódó szolgáltatások',
    faqTitle: 'Gyakran ismételt kérdések',
    relatedTitle: 'Kapcsolódó szolgáltatások',
    overview: "Áttekintés",
    specProcesses: "Eljárások",
    industriesLink: "Iparágak, amelyeknek gyártunk",
    indexH1: "Gyártási szolgáltatások",
    indexIntro: "Hat eljárás, egyetlen rendelési mód. Hasonlítsa össze őket itt, vagy küldjön egy fájlt, és egy mérnök javasolja a legjobb megoldást az alkatrészéhez.",
    indexProcesses: "Gyártási eljárásaink",
    selectionTitle: "Melyik eljárás illik az alkatrészéhez?",
    selectionIntro: "Első tájékoztató. Sok alkatrész többféleképpen is elkészíthető.",
    selectionProcess: "Eljárás",
    selectionBestFor: "Mire ideális",
    selectionMaterials: "Jellemző anyagok",
    chooseTitle: "Hogyan választjuk ki Önnel együtt az eljárást",
    chooseText: "Közvetlen gyártóként mi magunk ellenőrizzük a fájlját, közvetítők nélkül Ön és a gyártás között. Adja meg a darabszámot, az anyagot és az alkatrész feladatát, és egy mérnök javasolja a megfelelő eljárást, vagy az ajánlatban több lehetőséget is összevet.",
    onThisPage: "Ezen az oldalon",
    allServices: "Összes szolgáltatás",
    guidesTitle: "Útmutatók erről az eljárásról",
    materialPagesTitle: "Anyagoldalak",
    allMaterials: "Összes anyag",
    topicLink: "Minden cikk a témában",
    industriesTitle: "Iparágak, amelyeknek alkatrészeket gyártunk",
    selection: {
      'cnc-machining': { bestFor: "Pontos fém- és műanyag alkatrészek, szoros illesztések és furatok", materials: "Alumínium, acél, rozsdamentes acél, sárgaréz, POM, PEEK" },
      'sheet-metal': { bestFor: "Házak, konzolok, panelek és keretek", materials: "Acél, rozsdamentes acél, alumínium" },
      '3d-printing': { bestFor: "Összetett formák és gyors prototípusok szerszám nélkül", materials: "PA12, gyanták, fémek" },
      'injection-molding': { bestFor: "Műanyag alkatrészek nagyobb darabszámban", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Kész alkatrészek védelme és megjelenése", materials: "Eloxálás, porfestés, galvanizálás, polírozás" },
      'rapid-prototyping': { bestFor: "Első darabok és tervellenőrzés", materials: "Az eljárástól függ" },
    },
  },
  cs: {
    capabilities: 'Schopnosti',
    materials: 'Materiály',
    materialHeader: 'Materiál',
    gradeHeader: 'Jakost',
    propertiesHeader: 'Vlastnosti',
    commonUsesHeader: 'Typická použití',
    tolerances: 'Tolerance a specifikace',
    specHeader: 'Parametr',
    valueHeader: 'Hodnota',
    notesHeader: 'Poznámky',
    howItWorks: 'Jak to funguje',
    step: 'Krok',
    leadTimes: 'Dodací lhůty',
    tierHeader: 'Úroveň',
    quantityHeader: 'Množství',
    workingDaysHeader: 'Pracovní dny',
    applications: 'Aplikace',
    whyMicronsHub: 'Proč Microns Hub',
    faq: 'Často kladené otázky',
    relatedServices: 'Související služby',
    faqTitle: 'Často kladené otázky',
    relatedTitle: 'Související služby',
    overview: "Přehled",
    specProcesses: "Technologie",
    industriesLink: "Odvětví, pro která vyrábíme",
    indexH1: "Výrobní služby",
    indexIntro: "Šest technologií a jeden způsob objednávky. Porovnejte je zde, nebo pošlete soubor a inženýr doporučí nejlepší postup pro váš díl.",
    indexProcesses: "Naše výrobní technologie",
    selectionTitle: "Která technologie se hodí pro váš díl?",
    selectionIntro: "První orientace. Mnoho dílů lze vyrobit více než jedním způsobem.",
    selectionProcess: "Technologie",
    selectionBestFor: "Vhodné pro",
    selectionMaterials: "Typické materiály",
    chooseTitle: "Jak s vámi vybíráme technologii",
    chooseText: "Jako přímý výrobce kontrolujeme váš soubor sami, bez prostředníků mezi vámi a výrobou. Sdělte nám množství, materiál a funkci dílu a inženýr doporučí vhodnou technologii, nebo v nabídce porovná několik možností.",
    onThisPage: "Na této stránce",
    allServices: "Všechny služby",
    guidesTitle: "Návody k tomuto procesu",
    materialPagesTitle: "Stránky materiálů",
    allMaterials: "Všechny materiály",
    topicLink: "Všechny články k tématu",
    industriesTitle: "Odvětví, pro která vyrábíme díly",
    selection: {
      'cnc-machining': { bestFor: "Přesné díly z kovu a plastu, těsná uložení a otvory", materials: "Hliník, ocel, nerezová ocel, mosaz, POM, PEEK" },
      'sheet-metal': { bestFor: "Kryty, držáky, panely a rámy", materials: "Ocel, nerezová ocel, hliník" },
      '3d-printing': { bestFor: "Složité tvary a rychlé prototypy bez nástrojů", materials: "PA12, pryskyřice, kovy" },
      'injection-molding': { bestFor: "Plastové díly ve větších sériích", materials: "ABS, PP, PA, PC" },
      'surface-finishes': { bestFor: "Ochrana a vzhled hotových dílů", materials: "Eloxování, práškové lakování, galvanické pokovení, leštění" },
      'rapid-prototyping': { bestFor: "První díly a kontrola návrhu", materials: "Podle technologie" },
    },
  },
};

export function labelsFor(lang: Lang): ServicePageLabels {
  return SERVICE_PAGE_LABELS[lang] || EN;
}

/** The language of a label set from labelsFor (English for anything else). */
function langOfLabels(labels: ServicePageLabels): Lang {
  return (Object.keys(SERVICE_PAGE_LABELS) as Lang[]).find((l) => SERVICE_PAGE_LABELS[l] === labels) ?? 'en';
}

// ---------------------------------------------------------------------------------------------------------
// Shared view model. The React pages (src/pages/Services.tsx, src/pages/ServicePage.tsx) and the Worker
// renderers (middleware/renderers/servicesIndex.ts, serviceDetail.ts) both build their body from these
// functions, so the H1, the ordered H2s and the section contents match in all 14 languages (work order 2.3).
// Row text passes through claimFilter (rule 8). Lead times, process steps and "why us" differentiators of the
// row are not shown: they carry unconfirmed claims (FACTS F-05, M-09) and network positioning (F-03).
// ---------------------------------------------------------------------------------------------------------

type Translate = (key: string, fallback: string) => string;

export interface ServiceDetailRowLike {
  h1: string;
  lead_paragraph?: string | null;
  capabilities?: Array<{ label: string; detail: string }> | null;
  materials?: Array<{ material: string; grade: string; properties: string; uses: string }> | null;
  tolerances?: Array<{ spec: string; value: string; notes?: string }> | null;
  applications?: Array<{ name: string; description: string }> | null;
  faq?: Array<{ question: string; answer: string }> | null;
  cross_links?: Array<{ slug: string; label: string; description: string }> | null;
}

export type ServiceSectionId = 'overview' | 'processes' | 'materials' | 'tolerances' | 'applications' | 'questions' | 'related';

export interface ServiceDetailView {
  h1: string;
  /** One neutral sentence under the H1 (the header's process summary; the row tagline carries lead times). */
  heroText: string;
  spec: { label: string; value: string }[];
  overview: string;
  capabilities: { label: string; detail: string }[];
  /** sourceIndex: position of the row in the stored table (rows with a claim are left out of the view), so a row
   *  of another language is still matched to the English row at the same position (material links). */
  materials: { material: string; grade: string; properties: string; uses: string; sourceIndex: number }[];
  /** Row count of the stored materials table. */
  materialsSourceCount: number;
  tolerances: { spec: string; value: string; notes: string }[];
  applications: { name: string; description: string }[];
  faq: { question: string; answer: string }[];
  related: { slug: ServiceSlug; label: string; description: string }[];
  /** Ordered H2 sections that have content (the in-page navigation and the crawler HTML use the same list). */
  sections: { id: ServiceSectionId; title: string }[];
  cta: { title: string; text: string; quote: string; engineer: string };
}

const joinList = (items: string[], max: number) => items.filter(Boolean).slice(0, max).join(', ');

/** Every row text the service page prints, for the list of standards it names (standardLinks.ts). */
export function serviceViewTexts(view: Pick<ServiceDetailView, 'overview' | 'capabilities' | 'materials' | 'tolerances' | 'applications' | 'faq'>): string[] {
  return [
    view.overview,
    ...view.capabilities.flatMap((c) => [c.label, c.detail]),
    ...view.materials.flatMap((m) => [m.grade, m.properties, m.uses]),
    ...view.tolerances.flatMap((x) => [x.spec, x.value, x.notes]),
    ...view.applications.map((a) => a.description),
    ...view.faq.flatMap((f) => [f.question, f.answer]),
  ];
}

export function serviceDetailView(slug: string, row: ServiceDetailRowLike | null, labels: ServicePageLabels, t: Translate): ServiceDetailView {
  const line = serviceLine(slug);
  const name = line ? t(line.key, line.label) : slug;
  const heroText = line ? t(line.descKey, line.desc) : '';
  const overview = stripUnconfirmed(row?.lead_paragraph);
  const capabilities = dropClaimItems(row?.capabilities, ['label', 'detail']);
  const sourceMaterials = row?.materials ?? [];
  const materials = dropClaimItems(sourceMaterials.map((m, sourceIndex) => ({ ...m, sourceIndex })), ['material', 'grade'], { composition: true })
    .map((m) => ({ material: m.material, grade: m.grade ?? '', properties: stripUnconfirmed(m.properties), uses: stripUnconfirmed(m.uses), sourceIndex: m.sourceIndex }));
  const tolerances = dropClaimItems(row?.tolerances, ['spec', 'value'])
    .map((x) => ({ spec: x.spec, value: x.value, notes: stripUnconfirmed(x.notes) }));
  const applications = dropClaimItems(row?.applications, ['name', 'description']);
  const faq = cleanFaq(row?.faq);
  const related = (row?.cross_links ?? [])
    .map((l) => ({ line: serviceLine(l?.slug), l }))
    .filter((x): x is { line: NonNullable<ReturnType<typeof serviceLine>>; l: { slug: string; label: string; description: string } } => !!x.line && x.line.slug !== slug)
    .map(({ line: rl, l }) => ({ slug: rl.slug, label: t(rl.key, rl.label), description: stripUnconfirmed(l.description) }));
  if (!row) {
    // No row (REST failure or unpublished): the other processes, so the page still links onward.
    for (const s of SERVICE_LINES) if (s.slug !== slug) related.push({ slug: s.slug, label: t(s.key, s.label), description: t(s.descKey, s.desc) });
  }

  const spec: { label: string; value: string }[] = [];
  const procs = joinList(capabilities.map((c) => c.label), 4);
  if (procs) spec.push({ label: labels.specProcesses, value: procs });
  const mats = joinList([...new Set(materials.map((m) => m.material))], 5);
  if (mats) spec.push({ label: labels.materials, value: mats });
  for (const tol of tolerances.slice(0, 2)) if (tol.spec && tol.value) spec.push({ label: tol.spec, value: tol.value });

  // Headings that carry the page's own term (SEO work order Phase 6.2); the generic labels for an unknown slug.
  const hs = serviceHeadings(langOfLabels(labels), slug);
  const sections: { id: ServiceSectionId; title: string }[] = [];
  if (overview) sections.push({ id: 'overview', title: hs?.[0] ?? labels.overview });
  if (capabilities.length) sections.push({ id: 'processes', title: hs?.[1] ?? labels.capabilities });
  if (materials.length) sections.push({ id: 'materials', title: hs?.[2] ?? labels.materials });
  if (tolerances.length) sections.push({ id: 'tolerances', title: hs?.[3] ?? labels.tolerances });
  if (applications.length) sections.push({ id: 'applications', title: hs?.[4] ?? labels.applications });
  if (faq.length) sections.push({ id: 'questions', title: hs?.[5] ?? labels.faqTitle });
  if (related.length) sections.push({ id: 'related', title: labels.relatedTitle });

  return {
    h1: row?.h1 || name,
    heroText,
    spec,
    overview,
    capabilities,
    materials,
    materialsSourceCount: sourceMaterials.length,
    tolerances,
    applications,
    faq,
    related,
    sections,
    cta: ctaCopy(t),
  };
}

/** Closing band, shared with the home page keys. */
export function ctaCopy(t: Translate): ServiceDetailView['cta'] {
  return {
    title: t('mh_cta_title', 'Have a drawing ready?'),
    text: t('mh_cta_text', 'Send it in. An engineer checks it and comes back with a price and a delivery date. No account needed.'),
    quote: t('mh_get_quote', 'Get a quote'),
    engineer: t('mh_cta_engineer', 'Talk to an engineer'),
  };
}

export interface ServicesIndexRowLike {
  h1: string;
  faq?: Array<{ question: string; answer: string }> | null;
}

export type ServicesIndexSectionId = 'processes' | 'selection' | 'choose' | 'questions';

export interface ServicesIndexView {
  h1: string;
  intro: string;
  processes: { slug: ServiceSlug; name: string; summary: string; bestFor: string; materials: string }[];
  faq: { question: string; answer: string }[];
  sections: { id: ServicesIndexSectionId; title: string }[];
  cta: ServiceDetailView['cta'];
}

export function servicesIndexView(row: ServicesIndexRowLike | null, labels: ServicePageLabels, t: Translate): ServicesIndexView {
  const processes = SERVICE_LINES.map((s) => ({
    slug: s.slug,
    name: t(s.key, s.label),
    summary: t(s.descKey, s.desc),
    bestFor: labels.selection[s.slug].bestFor,
    materials: labels.selection[s.slug].materials,
  }));
  const faq = cleanFaq(row?.faq);
  const sections: { id: ServicesIndexSectionId; title: string }[] = [
    { id: 'processes', title: labels.indexProcesses },
    { id: 'selection', title: labels.selectionTitle },
    { id: 'choose', title: labels.chooseTitle },
  ];
  if (faq.length) sections.push({ id: 'questions', title: labels.faqTitle });
  return {
    h1: row?.h1 || labels.indexH1,
    intro: labels.indexIntro,
    processes,
    faq,
    sections,
    cta: ctaCopy(t),
  };
}

/**
 * Head title and description of a service template from its row, after the rule 8 filter: title segments and
 * description sentences with unconfirmed claims (lead times, "instant quote", certifications ...) are dropped.
 * Used by the React pages and by middleware/meta.ts (Worker and Vercel), so both heads agree. Returns null
 * when there is no row or no title is left; callers then use their i18n fallback. The description falls back
 * to the same neutral sentence the page shows (index intro, or the process summary).
 */
export function serviceHeadMeta(
  slug: string,
  row: { title?: string | null; meta_description?: string | null } | null | undefined,
  labels: ServicePageLabels,
  t: Translate,
): { title: string; description: string } | null {
  if (!row) return null;
  const title = cleanTitle(row.title);
  if (!title) return null;
  const line = serviceLine(slug);
  const fallback = slug === 'index' ? labels.indexIntro : line ? t(line.descKey, line.desc) : '';
  return { title, description: stripUnconfirmed(row.meta_description) || fallback };
}
