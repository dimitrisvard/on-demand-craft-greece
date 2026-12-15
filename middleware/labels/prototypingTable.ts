// Rapid prototyping page: "a comparison table of the processes (best for, typical materials ...)" (SEO work order
// 2026-12-15, Phase 6.2). General engineering properties of each process only: minimum quantities, envelopes and
// lead times are not confirmed in docs/rebuild/FACTS.md and are left out until the owner confirms them.
import type { Lang } from '../types';

export interface PrototypingTable {
  caption: string;
  headers: [string, string, string];
  rows: Array<[string, string, string]>;
}

export const PROTOTYPING_TABLE: Record<Lang, PrototypingTable> = {
  en: {
    caption: 'Prototyping processes compared', headers: ['Process', 'Best for', 'Typical materials'],
    rows: [
      ['FDM 3D printing', 'Early form and fit checks, jigs and fixtures', 'ABS, PLA, PETG, nylon'],
      ['SLA 3D printing', 'Fine detail and smooth surfaces, appearance models', 'Standard, tough and clear resins'],
      ['SLS 3D printing', 'Functional plastic parts without support structures, snap fits', 'PA12, glass-filled PA12'],
      ['CNC machining', 'Functional parts in the production material, tight fits', 'Aluminium, stainless steel, steel, brass, POM, PEEK'],
      ['Sheet metal', 'Brackets, enclosures and panels from flat stock', 'Steel, stainless steel, aluminium'],
    ],
  },
  de: {
    caption: 'Prototyping-Verfahren im Vergleich', headers: ['Verfahren', 'Geeignet für', 'Typische Werkstoffe'],
    rows: [
      ['FDM-3D-Druck', 'Frühe Form- und Passungsprüfungen, Vorrichtungen', 'ABS, PLA, PETG, Nylon'],
      ['SLA-3D-Druck', 'Feine Details und glatte Oberflächen, Designmodelle', 'Standard-, zähe und transparente Harze'],
      ['SLS-3D-Druck', 'Funktionsteile aus Kunststoff ohne Stützstrukturen, Schnappverbindungen', 'PA12, glasgefülltes PA12'],
      ['CNC-Bearbeitung', 'Funktionsteile im Serienwerkstoff, enge Passungen', 'Aluminium, Edelstahl, Stahl, Messing, POM, PEEK'],
      ['Blechbearbeitung', 'Halter, Gehäuse und Bleche aus Tafelmaterial', 'Stahl, Edelstahl, Aluminium'],
    ],
  },
  fr: {
    caption: 'Procédés de prototypage comparés', headers: ['Procédé', 'Idéal pour', 'Matières courantes'],
    rows: [
      ['Impression 3D FDM', 'Premiers essais de forme et de montage, gabarits', 'ABS, PLA, PETG, nylon'],
      ['Impression 3D SLA', 'Détails fins et surfaces lisses, maquettes d’aspect', 'Résines standard, résistantes et transparentes'],
      ['Impression 3D SLS', 'Pièces plastiques fonctionnelles sans supports, clips', 'PA12, PA12 chargé verre'],
      ['Usinage CNC', 'Pièces fonctionnelles dans la matière de série, ajustements serrés', 'Aluminium, inox, acier, laiton, POM, PEEK'],
      ['Tôlerie', 'Supports, boîtiers et panneaux à partir de tôle', 'Acier, inox, aluminium'],
    ],
  },
  es: {
    caption: 'Procesos de prototipado comparados', headers: ['Proceso', 'Ideal para', 'Materiales habituales'],
    rows: [
      ['Impresión 3D FDM', 'Primeras pruebas de forma y ajuste, utillajes', 'ABS, PLA, PETG, nailon'],
      ['Impresión 3D SLA', 'Detalle fino y superficies lisas, modelos de aspecto', 'Resinas estándar, tenaces y transparentes'],
      ['Impresión 3D SLS', 'Piezas plásticas funcionales sin soportes, uniones a presión', 'PA12, PA12 con fibra de vidrio'],
      ['Mecanizado CNC', 'Piezas funcionales en el material de serie, ajustes precisos', 'Aluminio, acero inoxidable, acero, latón, POM, PEEK'],
      ['Chapa metálica', 'Soportes, carcasas y paneles a partir de chapa', 'Acero, acero inoxidable, aluminio'],
    ],
  },
  it: {
    caption: 'Processi di prototipazione a confronto', headers: ['Processo', 'Ideale per', 'Materiali tipici'],
    rows: [
      ['Stampa 3D FDM', 'Prime verifiche di forma e montaggio, attrezzature', 'ABS, PLA, PETG, nylon'],
      ['Stampa 3D SLA', 'Dettagli fini e superfici lisce, modelli estetici', 'Resine standard, tenaci e trasparenti'],
      ['Stampa 3D SLS', 'Parti plastiche funzionali senza supporti, incastri a scatto', 'PA12, PA12 caricato vetro'],
      ['Lavorazione CNC', 'Parti funzionali nel materiale di serie, accoppiamenti precisi', 'Alluminio, acciaio inox, acciaio, ottone, POM, PEEK'],
      ['Lamiera', 'Staffe, involucri e pannelli da lamiera piana', 'Acciaio, acciaio inox, alluminio'],
    ],
  },
  nl: {
    caption: 'Prototypingprocessen vergeleken', headers: ['Proces', 'Geschikt voor', 'Gangbare materialen'],
    rows: [
      ['FDM-3D-printen', 'Eerste vorm- en pascontroles, mallen en hulpstukken', 'ABS, PLA, PETG, nylon'],
      ['SLA-3D-printen', 'Fijne details en gladde oppervlakken, zichtmodellen', 'Standaard, taaie en heldere harsen'],
      ['SLS-3D-printen', 'Functionele kunststof onderdelen zonder ondersteuning, klikverbindingen', 'PA12, glasgevuld PA12'],
      ['CNC-verspanen', 'Functionele onderdelen in het seriemateriaal, nauwe passingen', 'Aluminium, rvs, staal, messing, POM, PEEK'],
      ['Plaatwerk', 'Beugels, behuizingen en panelen uit plaatmateriaal', 'Staal, rvs, aluminium'],
    ],
  },
  pl: {
    caption: 'Porównanie procesów prototypowania', headers: ['Proces', 'Najlepszy do', 'Typowe materiały'],
    rows: [
      ['Druk 3D FDM', 'Wczesne sprawdzenie kształtu i pasowania, przyrządy', 'ABS, PLA, PETG, nylon'],
      ['Druk 3D SLA', 'Drobne detale i gładkie powierzchnie, modele wizualne', 'Żywice standardowe, wytrzymałe i przezroczyste'],
      ['Druk 3D SLS', 'Funkcjonalne części z tworzyw bez podpór, zatrzaski', 'PA12, PA12 z włóknem szklanym'],
      ['Obróbka CNC', 'Części funkcjonalne z materiału seryjnego, ciasne pasowania', 'Aluminium, stal nierdzewna, stal, mosiądz, POM, PEEK'],
      ['Obróbka blach', 'Wsporniki, obudowy i panele z blachy', 'Stal, stal nierdzewna, aluminium'],
    ],
  },
  pt: {
    caption: 'Processos de prototipagem comparados', headers: ['Processo', 'Indicado para', 'Materiais típicos'],
    rows: [
      ['Impressão 3D FDM', 'Primeiros testes de forma e encaixe, gabaritos', 'ABS, PLA, PETG, nylon'],
      ['Impressão 3D SLA', 'Detalhe fino e superfícies lisas, modelos de aparência', 'Resinas padrão, resistentes e transparentes'],
      ['Impressão 3D SLS', 'Peças plásticas funcionais sem suportes, encaixes por pressão', 'PA12, PA12 com fibra de vidro'],
      ['Maquinagem CNC', 'Peças funcionais no material de série, ajustes apertados', 'Alumínio, aço inoxidável, aço, latão, POM, PEEK'],
      ['Chapa metálica', 'Suportes, caixas e painéis a partir de chapa', 'Aço, aço inoxidável, alumínio'],
    ],
  },
  sv: {
    caption: 'Prototypprocesser jämförda', headers: ['Process', 'Passar för', 'Vanliga material'],
    rows: [
      ['FDM-3D-printning', 'Tidiga form- och passningskontroller, fixturer', 'ABS, PLA, PETG, nylon'],
      ['SLA-3D-printning', 'Fina detaljer och släta ytor, utseendemodeller', 'Standard-, sega och klara hartser'],
      ['SLS-3D-printning', 'Funktionella plastdetaljer utan stödstrukturer, snäppfästen', 'PA12, glasfylld PA12'],
      ['CNC-bearbetning', 'Funktionella detaljer i seriematerialet, snäva passningar', 'Aluminium, rostfritt stål, stål, mässing, POM, PEEK'],
      ['Plåtbearbetning', 'Fästen, kapslingar och paneler av plåt', 'Stål, rostfritt stål, aluminium'],
    ],
  },
  da: {
    caption: 'Prototypeprocesser sammenlignet', headers: ['Proces', 'Bedst til', 'Typiske materialer'],
    rows: [
      ['FDM-3D-print', 'Tidlige form- og pasningstjek, fiksturer', 'ABS, PLA, PETG, nylon'],
      ['SLA-3D-print', 'Fine detaljer og glatte overflader, udseendemodeller', 'Standard-, seje og klare harpikser'],
      ['SLS-3D-print', 'Funktionelle plastdele uden støttestrukturer, snaplåse', 'PA12, glasfyldt PA12'],
      ['CNC-bearbejdning', 'Funktionelle dele i seriematerialet, snævre pasninger', 'Aluminium, rustfrit stål, stål, messing, POM, PEEK'],
      ['Pladebearbejdning', 'Beslag, kabinetter og paneler af plade', 'Stål, rustfrit stål, aluminium'],
    ],
  },
  fi: {
    caption: 'Prototypointimenetelmät vertailussa', headers: ['Menetelmä', 'Sopii parhaiten', 'Tyypilliset materiaalit'],
    rows: [
      ['FDM-3D-tulostus', 'Varhaiset muoto- ja sovitustarkastukset, kiinnittimet', 'ABS, PLA, PETG, nailon'],
      ['SLA-3D-tulostus', 'Pienet yksityiskohdat ja sileät pinnat, ulkonäkömallit', 'Perus-, sitkeät ja kirkkaat hartsit'],
      ['SLS-3D-tulostus', 'Toimivat muoviosat ilman tukirakenteita, napsautusliitokset', 'PA12, lasitäytteinen PA12'],
      ['CNC-koneistus', 'Toimivat osat sarjamateriaalista, tiukat sovitteet', 'Alumiini, ruostumaton teräs, teräs, messinki, POM, PEEK'],
      ['Levytyöt', 'Kiinnikkeet, kotelot ja paneelit levystä', 'Teräs, ruostumaton teräs, alumiini'],
    ],
  },
  nb: {
    caption: 'Prototypeprosesser sammenlignet', headers: ['Prosess', 'Best egnet til', 'Typiske materialer'],
    rows: [
      ['FDM-3D-printing', 'Tidlige form- og pasningskontroller, fiksturer', 'ABS, PLA, PETG, nylon'],
      ['SLA-3D-printing', 'Fine detaljer og glatte overflater, utseendemodeller', 'Standard-, seige og klare harpikser'],
      ['SLS-3D-printing', 'Funksjonelle plastdeler uten støttestrukturer, smekklåser', 'PA12, glassfylt PA12'],
      ['CNC-bearbeiding', 'Funksjonelle deler i seriematerialet, trange pasninger', 'Aluminium, rustfritt stål, stål, messing, POM, PEEK'],
      ['Platebearbeiding', 'Braketter, kabinetter og paneler av plate', 'Stål, rustfritt stål, aluminium'],
    ],
  },
  hu: {
    caption: 'Prototípusgyártási eljárások összehasonlítása', headers: ['Eljárás', 'Mire a legjobb', 'Jellemző anyagok'],
    rows: [
      ['FDM 3D-nyomtatás', 'Korai forma- és illesztésellenőrzés, készülékek', 'ABS, PLA, PETG, nejlon'],
      ['SLA 3D-nyomtatás', 'Finom részletek és sima felületek, megjelenési modellek', 'Standard, szívós és átlátszó gyanták'],
      ['SLS 3D-nyomtatás', 'Funkcionális műanyag alkatrészek támasz nélkül, pattintós kötések', 'PA12, üvegtöltésű PA12'],
      ['CNC-megmunkálás', 'Funkcionális alkatrészek a sorozatanyagból, szoros illesztések', 'Alumínium, rozsdamentes acél, acél, sárgaréz, POM, PEEK'],
      ['Lemezmegmunkálás', 'Konzolok, burkolatok és panelek síklemezből', 'Acél, rozsdamentes acél, alumínium'],
    ],
  },
  cs: {
    caption: 'Porovnání metod prototypování', headers: ['Metoda', 'Nejvhodnější pro', 'Typické materiály'],
    rows: [
      ['3D tisk FDM', 'Rané ověření tvaru a lícování, přípravky', 'ABS, PLA, PETG, nylon'],
      ['3D tisk SLA', 'Jemné detaily a hladké povrchy, vzhledové modely', 'Standardní, houževnaté a čiré pryskyřice'],
      ['3D tisk SLS', 'Funkční plastové díly bez podpor, západkové spoje', 'PA12, PA12 plněný sklem'],
      ['CNC obrábění', 'Funkční díly ze sériového materiálu, těsná uložení', 'Hliník, nerezová ocel, ocel, mosaz, POM, PEEK'],
      ['Zpracování plechu', 'Konzoly, kryty a panely z plechu', 'Ocel, nerezová ocel, hliník'],
    ],
  },
};
