import { Lang } from '../types.js';
import { cleanTitle, hasUnconfirmedClaim, splitSentences } from './claimFilter.js';
import { labelsFor as serviceLabelsFor } from './servicePageLabels.js';
import { industryLinks, type IndustryLinks } from './industryLinks.js';

/**
 * Content pages from the content_pages table (about, contact, our-work, industries, education, legal-notice,
 * privacy-policy). Rebuild Phase 4 items 5-9, mockups About / Contact / OurWork / Industries.
 *
 * One view model for both renderers: the React pages (src/pages/content/*) and the Worker / Vercel renderer
 * (middleware/renderers/contentPage.ts, plus simplePage.ts and industries.ts when there is no row) build their
 * body from contentPageView(), so the H1 and the ordered H2s match in every language (work order 2.3).
 *
 * Rule 8: on the marketing pages the row text passes through claimFilter (lead times, reply times,
 * certifications, "platform / supplier network" positioning, which contradicts the confirmed direct-manufacturer
 * positioning). Legal pages (legal-notice, privacy-policy) are shown as written. Images in the rows are stock
 * pictures: they are replaced by Microns Hub's own workshop photos (decorative, alt="").
 */

type Translate = (key: string, fallback: string) => string;

// ---------------------------------------------------------------------------------------------------------
// Facts (docs/rebuild/FACTS.md, confirmed)
// ---------------------------------------------------------------------------------------------------------

export const COMPANY = {
  legalName: 'MICRONS HUB DV Ε.Ε.',
  vat: 'EL803129638',
  gemi: '190254227000',
  street: 'Industrial Area, Street B 4',
  postcode: '71601',
  city: 'Heraklion',
  region: 'Crete',
  country: 'Greece',
  phoneDisplay: '+30 697 007 7401',
  phoneHref: 'tel:+306970077401',
  email: 'info@micronshub.eu',
} as const;

export const COMPANY_ADDRESS = `${COMPANY.street}, ${COMPANY.postcode} ${COMPANY.city}, ${COMPANY.region}, ${COMPANY.country}`;

/**
 * The postal address as a visitor reads it: street, postcode and town as registered, the island and the country in
 * the page language (i18n-public-audit). COMPANY_ADDRESS stays the English form (structured data, llms.txt).
 */
export function companyAddress(t: Translate): string {
  return `${COMPANY.street}, ${COMPANY.postcode} ${COMPANY.city}, ${t('mh_place_region', COMPANY.region)}, ${t('mh_place_country', COMPANY.country)}`;
}

/** OpenStreetMap search for the address: a plain link, no map key, no embedded tracking. */
export const OSM_URL = `https://www.openstreetmap.org/search?query=${encodeURIComponent(`${COMPANY.street}, ${COMPANY.postcode} ${COMPANY.city}, ${COMPANY.country}`)}`;

/**
 * Case-study figures (quantities, tolerances, lead times, detailed descriptions) are not confirmed (FACTS:
 * "case-study numbers"). While this is false the Our work cards show title, process, material and finish only.
 */
export const CASE_FIGURES_CONFIRMED = false;

// ---------------------------------------------------------------------------------------------------------
// Extra rule 8 patterns for the marketing content pages (about, contact, our work, industries, education).
// The rows promise things FACTS lists as unconfirmed or that only the owner can offer: tolerances as promises
// (ISO 2768 classes, ± values), payment terms (NET30/60), discounts, special prices and sponsorship, a free DFM
// review, and market or volume figures ("11 industries", "more than 20 countries", "largest markets"). The
// shared claimFilter (also used by the service pages, where tolerance tables are reference data) stays as is;
// these patterns apply to content pages only. Sentences that match are dropped in both renderers.
// ---------------------------------------------------------------------------------------------------------

const FREE_WORDS = 'free|kostenlos|gratuit|gratis|gratuito|grátis|bezpłatn|darmow|kostnadsfri|ilmai|ingyenes|zdarma|bezplatn|vederlagsfri|uden beregning|maksut';

export const CONTENT_CLAIM_RES: RegExp[] = [
  // tolerance promises
  /ISO\s?2768|±\s?\d/iu,
  // payment terms
  /NET\s?-?[36]0|Zahlungsziel|échéance\s+\d|(?<![\p{L}])(?:30|60)\s?\/\s?(?:30|60)(?![\p{L}\d])/iu,
  // discounts, special prices, sponsorship
  /discount|rabatt|remise|descuento|sconto|korting|(?<![\p{L}])rabat|zniżk|desconto|alennu|kedvezm|slev[ayu]|sponsor|educational pric|tiered pric|startup pric|Sonderkondition|tarifs? préférentiel|precios? (?:especial|preferent|educativ)|prezzi (?:agevolat|special)|speciale prijz|preços? (?:especia|preferenc)|zvýhodněn|kedvezményes ár|tarifas? preferen|tariffe preferenzial|voorkeurstarie|stawki preferencyjn|fortrinstakst|etuhinnoittel|fortrinnsbeting|bildungspreis|tarifs? éducati|prezzi per l['’]istruzione|onderwijstarie|cen(?:y|ami|ach) edukacyjn|preços? educativ|utbildningspris|uddannelsespris|koulutushin|utdanningspris|oktatási ár|vzdělávací(?:mi|ch)? cen|tarifs? (?:éducation|education)|precios? para educación|preços? para educação|education pricing|patrocin|patrocín|sponzor|szponz|sponsr|scont[oi]|onderwijsprijz|oppilaitoshin|fortrinnstakst/iu,
  // "our office is not a production facility": FACTS confirm the parts are made in Heraklion (owner, 15 Dec 2026)
  /(?<![\p{L}])(?:not|nicht|kein\p{L}*|pas|no es|non è|niet|geen|nie jest|não é|inte|ikke|ei ole|nem|není|nejsou)(?![\p{L}])[^.!?]{0,30}(?:production facility|manufacturing (?:facility|site|plant)|Produktionsstätte|Fertigungsstätte|Produktionsstandort|site de production|usine|planta de producción|instalación de producción|fábrica|stabilimento|productielocatie|productiefaciliteit|fabriek|zakład\p{L}* produkcyjn\p{L}*|instalação de produção|produktionsanläggning|produktionsanlæg|tuotantolaito\p{L}*|tehdas|produksjonsanlegg|gyártóüzem\p{L}*|výrobní\p{L}* závod\p{L}*)/iu,
  // a free DFM review
  new RegExp(`(?:${FREE_WORDS})\\p{L}*[^.!?]{0,40}DFM|DFM[^.!?]{0,40}(?:${FREE_WORDS})`, 'iu'),
  // market, volume and count figures
  /largest markets|highest-volume|more than \d+|mehr als \d+|plus de \d+|más de \d+|più di \d+|meer dan \d+|ponad \d+|mais de \d+|över \d+|over \d+|yli \d+|több mint \d+|více než \d+|\d+\s+(?:[\p{L}-]+\s+){0,2}(?:industries|Branchen|secteurs|sectores|settori|sectoren|branż|setores|branscher|brancher|bransjer|toimialaa|iparág|odvětv)/iu,
];

const contentClaim = (sentence: string): boolean => hasUnconfirmedClaim(sentence) || CONTENT_CLAIM_RES.some((re) => re.test(sentence));

/** Row text of a marketing content page without the sentences that carry an unconfirmed claim. */
export function stripContentClaims(text: string | null | undefined): string {
  if (!text) return '';
  return splitSentences(text).filter((s) => !contentClaim(s)).join(' ');
}

const hasContentClaim = (text: string | null | undefined): boolean => !!text && splitSentences(text).some(contentClaim);

// ---------------------------------------------------------------------------------------------------------
// Labels (14 languages). Shared by React and the Worker, so headings are identical in both.
// ---------------------------------------------------------------------------------------------------------

export interface ContentPageLabels {
  related: string;
  aboutLead: string;
  whereTitle: string;
  whereText: string;
  whoTitle: string;
  /** "{name}" is replaced by the founder's name from the row's structured data. */
  whoText: string;
  companyTitle: string;
  legalName: string;
  vatNumber: string;
  gemi: string;
  address: string;
  phone: string;
  email: string;
  mapLink: string;
  contactLead: string;
  messageTitle: string;
  priceTitle: string;
  priceText: string;
  directTitle: string;
  casesTitle: string;
  casesNote: string;
  /** Our work while the case figures are unconfirmed (SEO work order Phase 6.2, default "Example projects"). */
  examplesTitle: string;
  examplesNote: string;
  ourWorkLead: string;
  galleryTitle: string;
  industryQuote: string;
  audienceTitle: string;
}

const EN: ContentPageLabels = {
  related: 'Related pages',
  aboutLead: 'Microns Hub makes custom parts for engineering teams across Europe, in Heraklion, Crete.',
  whereTitle: 'Where your parts are made',
  whereText: 'Microns Hub is a direct manufacturer. We make your parts ourselves in Heraklion, Crete, Greece, with no middlemen between your drawing and the machine.',
  whoTitle: 'Who runs the company',
  whoText: '{name} founded Microns Hub and runs the company.',
  companyTitle: 'Company details',
  legalName: 'Legal name',
  vatNumber: 'VAT number',
  gemi: 'Commercial register (GEMI)',
  address: 'Address',
  phone: 'Phone',
  email: 'E-mail',
  mapLink: 'Show the address on OpenStreetMap',
  contactLead: 'Questions about a design, a material or an order in progress. For a price, use the quote form: it is the fastest way.',
  messageTitle: 'Send a message',
  priceTitle: 'Need a price?',
  priceText: 'Send your files through the quote form. No account needed, and an engineer checks every request.',
  directTitle: 'Direct contact',
  casesTitle: 'Parts we have made',
  casesNote: 'Customer names are left out: the cases are anonymised. The photos show parts from our workshop, not always the exact part described.',
  examplesTitle: 'Example projects',
  examplesNote: 'These are example projects of the kind we make, without customer names. The photos show parts from our workshop, not always the exact part described.',
  ourWorkLead: 'Example projects of the kind we make: the process, the material and the finish behind each part. Send a drawing of a similar part and we quote it.',
  galleryTitle: 'From our workshop',
  industryQuote: 'Quote a part for this industry',
  audienceTitle: 'Who we work with',
};

export const CONTENT_PAGE_LABELS: Record<Lang, ContentPageLabels> = {
  en: EN,
  de: {
    related: 'Weitere Seiten',
    aboutLead: 'Microns Hub fertigt Sonderteile für Entwicklungsteams in ganz Europa, in Heraklion auf Kreta.',
    whereTitle: 'Wo Ihre Teile gefertigt werden',
    whereText: 'Microns Hub ist ein direkter Hersteller. Wir fertigen Ihre Teile selbst in Heraklion, Kreta, Griechenland, ohne Zwischenhändler zwischen Ihrer Zeichnung und der Maschine.',
    whoTitle: 'Wer das Unternehmen führt',
    whoText: '{name} hat Microns Hub gegründet und führt das Unternehmen.',
    companyTitle: 'Unternehmensangaben',
    legalName: 'Firmenname',
    vatNumber: 'USt-IdNr.',
    gemi: 'Handelsregister (GEMI)',
    address: 'Anschrift',
    phone: 'Telefon',
    email: 'E-Mail',
    mapLink: 'Adresse auf OpenStreetMap anzeigen',
    contactLead: 'Fragen zu einer Konstruktion, einem Werkstoff oder einem laufenden Auftrag. Für einen Preis nutzen Sie das Angebotsformular: Das ist der schnellste Weg.',
    messageTitle: 'Nachricht senden',
    priceTitle: 'Sie brauchen einen Preis?',
    priceText: 'Senden Sie Ihre Dateien über das Angebotsformular. Kein Konto nötig, und jede Anfrage prüft ein Ingenieur.',
    directTitle: 'Direkter Kontakt',
    casesTitle: 'Teile, die wir gefertigt haben',
    casesNote: 'Kundennamen sind weggelassen: Die Fälle sind anonymisiert. Die Fotos zeigen Teile aus unserer Werkstatt, nicht immer genau das beschriebene Teil.',
    examplesTitle: 'Beispielprojekte',
    examplesNote: 'Dies sind Beispielprojekte der Art, wie wir sie fertigen, ohne Kundennamen. Die Fotos zeigen Teile aus unserer Werkstatt, nicht immer genau das beschriebene Teil.',
    ourWorkLead: 'Beispielprojekte der Art, wie wir sie fertigen: Verfahren, Werkstoff und Oberfläche hinter jedem Teil. Senden Sie eine Zeichnung eines ähnlichen Teils, und wir erstellen ein Angebot.',
    galleryTitle: 'Aus unserer Werkstatt',
    industryQuote: 'Angebot für ein Teil aus dieser Branche',
    audienceTitle: 'Mit wem wir arbeiten',
  },
  fr: {
    related: 'Pages associées',
    aboutLead: 'Microns Hub fabrique des pièces sur mesure pour les équipes d’ingénierie de toute l’Europe, à Héraklion, en Crète.',
    whereTitle: 'Où vos pièces sont fabriquées',
    whereText: 'Microns Hub est un fabricant direct. Nous fabriquons vos pièces nous-mêmes à Héraklion, en Crète (Grèce), sans intermédiaire entre votre plan et la machine.',
    whoTitle: 'Qui dirige l’entreprise',
    whoText: '{name} a fondé Microns Hub et dirige l’entreprise.',
    companyTitle: 'Informations sur l’entreprise',
    legalName: 'Raison sociale',
    vatNumber: 'Numéro de TVA',
    gemi: 'Registre du commerce (GEMI)',
    address: 'Adresse',
    phone: 'Téléphone',
    email: 'E-mail',
    mapLink: 'Voir l’adresse sur OpenStreetMap',
    contactLead: 'Une question sur une conception, un matériau ou une commande en cours. Pour un prix, utilisez le formulaire de devis : c’est le moyen le plus rapide.',
    messageTitle: 'Envoyer un message',
    priceTitle: 'Besoin d’un prix ?',
    priceText: 'Envoyez vos fichiers via le formulaire de devis. Aucun compte nécessaire, et un ingénieur examine chaque demande.',
    directTitle: 'Contact direct',
    casesTitle: 'Pièces que nous avons fabriquées',
    casesNote: 'Les noms des clients ne sont pas cités : les cas sont anonymisés. Les photos montrent des pièces de notre atelier, pas toujours la pièce décrite.',
    examplesTitle: 'Exemples de projets',
    examplesNote: 'Ce sont des exemples de projets du type que nous fabriquons, sans nom de client. Les photos montrent des pièces de notre atelier, pas toujours la pièce décrite.',
    ourWorkLead: 'Exemples de projets du type que nous fabriquons : le procédé, le matériau et la finition de chaque pièce. Envoyez le plan d\'une pièce similaire et nous la chiffrons.',
    galleryTitle: 'De notre atelier',
    industryQuote: 'Demander un devis pour ce secteur',
    audienceTitle: 'Avec qui nous travaillons',
  },
  es: {
    related: 'Páginas relacionadas',
    aboutLead: 'Microns Hub fabrica piezas a medida para equipos de ingeniería de toda Europa, en Heraklion, Creta.',
    whereTitle: 'Dónde se fabrican sus piezas',
    whereText: 'Microns Hub es un fabricante directo. Fabricamos sus piezas nosotros mismos en Heraklion, Creta (Grecia), sin intermediarios entre su plano y la máquina.',
    whoTitle: 'Quién dirige la empresa',
    whoText: '{name} fundó Microns Hub y dirige la empresa.',
    companyTitle: 'Datos de la empresa',
    legalName: 'Razón social',
    vatNumber: 'Número de IVA',
    gemi: 'Registro mercantil (GEMI)',
    address: 'Dirección',
    phone: 'Teléfono',
    email: 'Correo electrónico',
    mapLink: 'Ver la dirección en OpenStreetMap',
    contactLead: 'Preguntas sobre un diseño, un material o un pedido en curso. Para un precio, use el formulario de presupuesto: es la vía más rápida.',
    messageTitle: 'Enviar un mensaje',
    priceTitle: '¿Necesita un precio?',
    priceText: 'Envíe sus archivos con el formulario de presupuesto. No hace falta cuenta, y un ingeniero revisa cada solicitud.',
    directTitle: 'Contacto directo',
    casesTitle: 'Piezas que hemos fabricado',
    casesNote: 'Los nombres de los clientes se omiten: los casos son anónimos. Las fotos muestran piezas de nuestro taller, no siempre la pieza exacta descrita.',
    examplesTitle: 'Proyectos de ejemplo',
    examplesNote: 'Son proyectos de ejemplo del tipo que fabricamos, sin nombres de clientes. Las fotos muestran piezas de nuestro taller, no siempre la pieza exacta descrita.',
    ourWorkLead: 'Proyectos de ejemplo del tipo que fabricamos: el proceso, el material y el acabado de cada pieza. Envíe el plano de una pieza similar y le hacemos una oferta.',
    galleryTitle: 'De nuestro taller',
    industryQuote: 'Pedir presupuesto para este sector',
    audienceTitle: 'Con quién trabajamos',
  },
  it: {
    related: 'Pagine correlate',
    aboutLead: 'Microns Hub realizza parti su misura per team di ingegneria in tutta Europa, a Heraklion, Creta.',
    whereTitle: 'Dove vengono prodotte le vostre parti',
    whereText: 'Microns Hub è un produttore diretto. Produciamo noi stessi le vostre parti a Heraklion, Creta (Grecia), senza intermediari tra il vostro disegno e la macchina.',
    whoTitle: 'Chi guida l’azienda',
    whoText: '{name} ha fondato Microns Hub e guida l’azienda.',
    companyTitle: 'Dati aziendali',
    legalName: 'Ragione sociale',
    vatNumber: 'Partita IVA',
    gemi: 'Registro delle imprese (GEMI)',
    address: 'Indirizzo',
    phone: 'Telefono',
    email: 'E-mail',
    mapLink: 'Vedi l’indirizzo su OpenStreetMap',
    contactLead: 'Domande su un progetto, un materiale o un ordine in corso. Per un prezzo, usate il modulo di preventivo: è la via più rapida.',
    messageTitle: 'Invia un messaggio',
    priceTitle: 'Serve un prezzo?',
    priceText: 'Inviate i vostri file con il modulo di preventivo. Nessun account richiesto, e un ingegnere controlla ogni richiesta.',
    directTitle: 'Contatto diretto',
    casesTitle: 'Parti che abbiamo realizzato',
    casesNote: 'I nomi dei clienti sono omessi: i casi sono anonimizzati. Le foto mostrano parti della nostra officina, non sempre la parte esatta descritta.',
    examplesTitle: 'Progetti di esempio',
    examplesNote: 'Sono progetti di esempio del tipo che realizziamo, senza nomi dei clienti. Le foto mostrano parti della nostra officina, non sempre la parte esatta descritta.',
    ourWorkLead: 'Progetti di esempio del tipo che realizziamo: il processo, il materiale e la finitura di ogni parte. Inviate il disegno di una parte simile e prepariamo un\'offerta.',
    galleryTitle: 'Dalla nostra officina',
    industryQuote: 'Preventivo per una parte di questo settore',
    audienceTitle: 'Con chi lavoriamo',
  },
  nl: {
    related: 'Gerelateerde pagina’s',
    aboutLead: 'Microns Hub maakt maatwerkonderdelen voor engineeringteams in heel Europa, in Heraklion op Kreta.',
    whereTitle: 'Waar uw onderdelen worden gemaakt',
    whereText: 'Microns Hub is een directe fabrikant. Wij maken uw onderdelen zelf in Heraklion, Kreta, Griekenland, zonder tussenpersonen tussen uw tekening en de machine.',
    whoTitle: 'Wie het bedrijf leidt',
    whoText: '{name} heeft Microns Hub opgericht en leidt het bedrijf.',
    companyTitle: 'Bedrijfsgegevens',
    legalName: 'Statutaire naam',
    vatNumber: 'Btw-nummer',
    gemi: 'Handelsregister (GEMI)',
    address: 'Adres',
    phone: 'Telefoon',
    email: 'E-mail',
    mapLink: 'Adres bekijken op OpenStreetMap',
    contactLead: 'Vragen over een ontwerp, een materiaal of een lopende order. Voor een prijs gebruikt u het offerteformulier: dat is de snelste weg.',
    messageTitle: 'Stuur een bericht',
    priceTitle: 'Een prijs nodig?',
    priceText: 'Stuur uw bestanden via het offerteformulier. Geen account nodig, en een engineer controleert elke aanvraag.',
    directTitle: 'Direct contact',
    casesTitle: 'Onderdelen die wij hebben gemaakt',
    casesNote: 'Klantnamen zijn weggelaten: de cases zijn geanonimiseerd. De foto’s tonen onderdelen uit onze werkplaats, niet altijd precies het beschreven onderdeel.',
    examplesTitle: 'Voorbeeldprojecten',
    examplesNote: 'Dit zijn voorbeeldprojecten van het soort dat we maken, zonder klantnamen. De foto’s tonen onderdelen uit onze werkplaats, niet altijd precies het beschreven onderdeel.',
    ourWorkLead: 'Voorbeeldprojecten van het soort dat we maken: het proces, het materiaal en de afwerking achter elk onderdeel. Stuur een tekening van een vergelijkbaar onderdeel en we maken een offerte.',
    galleryTitle: 'Uit onze werkplaats',
    industryQuote: 'Offerte voor een onderdeel uit deze sector',
    audienceTitle: 'Met wie wij werken',
  },
  pl: {
    related: 'Powiązane strony',
    aboutLead: 'Microns Hub wykonuje części na zamówienie dla zespołów inżynierskich w całej Europie, w Heraklionie na Krecie.',
    whereTitle: 'Gdzie powstają Twoje części',
    whereText: 'Microns Hub jest bezpośrednim producentem. Twoje części wykonujemy sami w Heraklionie na Krecie (Grecja), bez pośredników między rysunkiem a maszyną.',
    whoTitle: 'Kto prowadzi firmę',
    whoText: '{name} założył Microns Hub i prowadzi firmę.',
    companyTitle: 'Dane firmy',
    legalName: 'Nazwa prawna',
    vatNumber: 'Numer VAT',
    gemi: 'Rejestr handlowy (GEMI)',
    address: 'Adres',
    phone: 'Telefon',
    email: 'E-mail',
    mapLink: 'Pokaż adres w OpenStreetMap',
    contactLead: 'Pytania o projekt, materiał lub realizowane zamówienie. Aby otrzymać cenę, skorzystaj z formularza wyceny: to najszybsza droga.',
    messageTitle: 'Wyślij wiadomość',
    priceTitle: 'Potrzebujesz ceny?',
    priceText: 'Prześlij pliki przez formularz wyceny. Konto nie jest potrzebne, a każde zapytanie sprawdza inżynier.',
    directTitle: 'Kontakt bezpośredni',
    casesTitle: 'Części, które wykonaliśmy',
    casesNote: 'Nazwy klientów pominięto: przypadki są zanonimizowane. Zdjęcia pokazują części z naszego warsztatu, nie zawsze dokładnie opisaną część.',
    examplesTitle: 'Przykładowe projekty',
    examplesNote: 'To przykładowe projekty takiego rodzaju, jaki wykonujemy, bez nazw klientów. Zdjęcia pokazują części z naszego warsztatu, nie zawsze dokładnie opisaną część.',
    ourWorkLead: 'Przykładowe projekty takiego rodzaju, jaki wykonujemy: proces, materiał i wykończenie każdej części. Prześlij rysunek podobnej części, a przygotujemy wycenę.',
    galleryTitle: 'Z naszego warsztatu',
    industryQuote: 'Wycena części dla tej branży',
    audienceTitle: 'Z kim współpracujemy',
  },
  pt: {
    related: 'Páginas relacionadas',
    aboutLead: 'A Microns Hub fabrica peças por medida para equipas de engenharia em toda a Europa, em Heraklion, Creta.',
    whereTitle: 'Onde as suas peças são fabricadas',
    whereText: 'A Microns Hub é um fabricante direto. Fabricamos as suas peças nós mesmos em Heraklion, Creta (Grécia), sem intermediários entre o seu desenho e a máquina.',
    whoTitle: 'Quem dirige a empresa',
    whoText: '{name} fundou a Microns Hub e dirige a empresa.',
    companyTitle: 'Dados da empresa',
    legalName: 'Denominação social',
    vatNumber: 'Número de IVA',
    gemi: 'Registo comercial (GEMI)',
    address: 'Morada',
    phone: 'Telefone',
    email: 'E-mail',
    mapLink: 'Ver a morada no OpenStreetMap',
    contactLead: 'Perguntas sobre um projeto, um material ou uma encomenda em curso. Para um preço, use o formulário de orçamento: é o caminho mais rápido.',
    messageTitle: 'Enviar uma mensagem',
    priceTitle: 'Precisa de um preço?',
    priceText: 'Envie os seus ficheiros pelo formulário de orçamento. Não é preciso conta, e um engenheiro verifica cada pedido.',
    directTitle: 'Contacto direto',
    casesTitle: 'Peças que fabricámos',
    casesNote: 'Os nomes dos clientes são omitidos: os casos são anonimizados. As fotos mostram peças da nossa oficina, nem sempre a peça exata descrita.',
    examplesTitle: 'Projetos de exemplo',
    examplesNote: 'São projetos de exemplo do tipo que fabricamos, sem nomes de clientes. As fotos mostram peças da nossa oficina, nem sempre a peça exata descrita.',
    ourWorkLead: 'Projetos de exemplo do tipo que fabricamos: o processo, o material e o acabamento de cada peça. Envie o desenho de uma peça semelhante e enviamos um orçamento.',
    galleryTitle: 'Da nossa oficina',
    industryQuote: 'Pedir orçamento para este setor',
    audienceTitle: 'Com quem trabalhamos',
  },
  sv: {
    related: 'Relaterade sidor',
    aboutLead: 'Microns Hub tillverkar specialdetaljer för konstruktionsteam i hela Europa, i Heraklion på Kreta.',
    whereTitle: 'Var dina detaljer tillverkas',
    whereText: 'Microns Hub är en direkt tillverkare. Vi tillverkar dina detaljer själva i Heraklion på Kreta, Grekland, utan mellanhänder mellan din ritning och maskinen.',
    whoTitle: 'Vem som leder företaget',
    whoText: '{name} grundade Microns Hub och leder företaget.',
    companyTitle: 'Företagsuppgifter',
    legalName: 'Juridiskt namn',
    vatNumber: 'Momsregistreringsnummer',
    gemi: 'Handelsregister (GEMI)',
    address: 'Adress',
    phone: 'Telefon',
    email: 'E-post',
    mapLink: 'Visa adressen på OpenStreetMap',
    contactLead: 'Frågor om en konstruktion, ett material eller en pågående order. För ett pris använder du offertformuläret: det är snabbast.',
    messageTitle: 'Skicka ett meddelande',
    priceTitle: 'Behöver du ett pris?',
    priceText: 'Skicka dina filer via offertformuläret. Inget konto behövs, och en ingenjör granskar varje förfrågan.',
    directTitle: 'Direktkontakt',
    casesTitle: 'Detaljer vi har tillverkat',
    casesNote: 'Kundnamn är utelämnade: fallen är anonymiserade. Bilderna visar detaljer från vår verkstad, inte alltid exakt den beskrivna detaljen.',
    examplesTitle: 'Exempelprojekt',
    examplesNote: 'Det här är exempelprojekt av det slag vi tillverkar, utan kundnamn. Bilderna visar detaljer från vår verkstad, inte alltid exakt den beskrivna detaljen.',
    ourWorkLead: 'Exempelprojekt av det slag vi tillverkar: processen, materialet och ytbehandlingen bakom varje detalj. Skicka en ritning av en liknande detalj så lämnar vi en offert.',
    galleryTitle: 'Från vår verkstad',
    industryQuote: 'Begär offert för en detalj i den här branschen',
    audienceTitle: 'Vilka vi arbetar med',
  },
  da: {
    related: 'Relaterede sider',
    aboutLead: 'Microns Hub fremstiller specialdele til ingeniørteams i hele Europa, i Heraklion på Kreta.',
    whereTitle: 'Hvor dine dele fremstilles',
    whereText: 'Microns Hub er en direkte producent. Vi fremstiller selv dine dele i Heraklion på Kreta, Grækenland, uden mellemled mellem din tegning og maskinen.',
    whoTitle: 'Hvem der leder virksomheden',
    whoText: '{name} grundlagde Microns Hub og leder virksomheden.',
    companyTitle: 'Virksomhedsoplysninger',
    legalName: 'Juridisk navn',
    vatNumber: 'Momsnummer',
    gemi: 'Handelsregister (GEMI)',
    address: 'Adresse',
    phone: 'Telefon',
    email: 'E-mail',
    mapLink: 'Vis adressen på OpenStreetMap',
    contactLead: 'Spørgsmål om et design, et materiale eller en igangværende ordre. Brug tilbudsformularen for at få en pris: det er den hurtigste vej.',
    messageTitle: 'Send en besked',
    priceTitle: 'Brug for en pris?',
    priceText: 'Send dine filer via tilbudsformularen. Ingen konto nødvendig, og en ingeniør gennemgår hver forespørgsel.',
    directTitle: 'Direkte kontakt',
    casesTitle: 'Dele, vi har fremstillet',
    casesNote: 'Kundenavne er udeladt: sagerne er anonymiserede. Billederne viser dele fra vores værksted, ikke altid præcis den beskrevne del.',
    examplesTitle: 'Eksempelprojekter',
    examplesNote: 'Det er eksempelprojekter af den slags, vi laver, uden kundenavne. Billederne viser dele fra vores værksted, ikke altid præcis den beskrevne del.',
    ourWorkLead: 'Eksempelprojekter af den slags, vi laver: processen, materialet og overfladen bag hver del. Send en tegning af en lignende del, så giver vi et tilbud.',
    galleryTitle: 'Fra vores værksted',
    industryQuote: 'Få tilbud på en del til denne branche',
    audienceTitle: 'Hvem vi arbejder med',
  },
  fi: {
    related: 'Liittyvät sivut',
    aboutLead: 'Microns Hub valmistaa mittatilausosia suunnittelutiimeille kaikkialla Euroopassa, Heraklionissa Kreetalla.',
    whereTitle: 'Missä osasi valmistetaan',
    whereText: 'Microns Hub on suora valmistaja. Valmistamme osasi itse Heraklionissa Kreetalla, Kreikassa, ilman välikäsiä piirustuksesi ja koneen välillä.',
    whoTitle: 'Kuka yritystä johtaa',
    whoText: '{name} perusti Microns Hubin ja johtaa yritystä.',
    companyTitle: 'Yrityksen tiedot',
    legalName: 'Virallinen nimi',
    vatNumber: 'ALV-numero',
    gemi: 'Kaupparekisteri (GEMI)',
    address: 'Osoite',
    phone: 'Puhelin',
    email: 'Sähköposti',
    mapLink: 'Näytä osoite OpenStreetMapissa',
    contactLead: 'Kysymyksiä suunnittelusta, materiaalista tai käynnissä olevasta tilauksesta. Hintaa varten käytä tarjouslomaketta: se on nopein tapa.',
    messageTitle: 'Lähetä viesti',
    priceTitle: 'Tarvitsetko hinnan?',
    priceText: 'Lähetä tiedostosi tarjouslomakkeella. Tiliä ei tarvita, ja insinööri tarkistaa jokaisen pyynnön.',
    directTitle: 'Suora yhteys',
    casesTitle: 'Valmistamiamme osia',
    casesNote: 'Asiakkaiden nimet on jätetty pois: tapaukset on anonymisoitu. Kuvat näyttävät osia verstaaltamme, eivät aina juuri kuvattua osaa.',
    examplesTitle: 'Esimerkkiprojekteja',
    examplesNote: 'Nämä ovat esimerkkejä valmistamistamme projekteista ilman asiakkaiden nimiä. Kuvat näyttävät osia verstaaltamme, eivät aina juuri kuvattua osaa.',
    ourWorkLead: 'Esimerkkejä valmistamistamme projekteista: kunkin osan valmistusmenetelmä, materiaali ja pintakäsittely. Lähetä piirustus samankaltaisesta osasta, niin teemme tarjouksen.',
    galleryTitle: 'Verstaaltamme',
    industryQuote: 'Pyydä tarjous tämän toimialan osasta',
    audienceTitle: 'Keiden kanssa työskentelemme',
  },
  nb: {
    related: 'Relaterte sider',
    aboutLead: 'Microns Hub produserer spesialdeler for ingeniørteam i hele Europa, i Heraklion på Kreta.',
    whereTitle: 'Hvor delene dine lages',
    whereText: 'Microns Hub er en direkte produsent. Vi lager delene dine selv i Heraklion på Kreta, Hellas, uten mellomledd mellom tegningen din og maskinen.',
    whoTitle: 'Hvem som leder selskapet',
    whoText: '{name} grunnla Microns Hub og leder selskapet.',
    companyTitle: 'Selskapsopplysninger',
    legalName: 'Juridisk navn',
    vatNumber: 'MVA-nummer',
    gemi: 'Handelsregister (GEMI)',
    address: 'Adresse',
    phone: 'Telefon',
    email: 'E-post',
    mapLink: 'Vis adressen på OpenStreetMap',
    contactLead: 'Spørsmål om en konstruksjon, et materiale eller en pågående ordre. For en pris bruker du tilbudsskjemaet: det er raskest.',
    messageTitle: 'Send en melding',
    priceTitle: 'Trenger du en pris?',
    priceText: 'Send filene dine via tilbudsskjemaet. Ingen konto nødvendig, og en ingeniør går gjennom hver forespørsel.',
    directTitle: 'Direkte kontakt',
    casesTitle: 'Deler vi har laget',
    casesNote: 'Kundenavn er utelatt: sakene er anonymisert. Bildene viser deler fra verkstedet vårt, ikke alltid nøyaktig den beskrevne delen.',
    examplesTitle: 'Eksempelprosjekter',
    examplesNote: 'Dette er eksempelprosjekter av den typen vi lager, uten kundenavn. Bildene viser deler fra verkstedet vårt, ikke alltid nøyaktig den beskrevne delen.',
    ourWorkLead: 'Eksempelprosjekter av den typen vi lager: prosessen, materialet og overflaten bak hver del. Send en tegning av en lignende del, så gir vi et tilbud.',
    galleryTitle: 'Fra verkstedet vårt',
    industryQuote: 'Be om tilbud på en del for denne bransjen',
    audienceTitle: 'Hvem vi jobber med',
  },
  hu: {
    related: 'Kapcsolódó oldalak',
    aboutLead: 'A Microns Hub egyedi alkatrészeket gyárt mérnökcsapatoknak egész Európában, a krétai Héraklionban.',
    whereTitle: 'Hol készülnek az alkatrészei',
    whereText: 'A Microns Hub közvetlen gyártó. Az alkatrészeit mi magunk gyártjuk Héraklionban, Krétán (Görögország), közvetítő nélkül a rajza és a gép között.',
    whoTitle: 'Ki vezeti a céget',
    whoText: 'A Microns Hubot {name} alapította, és ő vezeti a céget.',
    companyTitle: 'Cégadatok',
    legalName: 'Cégnév',
    vatNumber: 'Közösségi adószám',
    gemi: 'Cégjegyzék (GEMI)',
    address: 'Cím',
    phone: 'Telefon',
    email: 'E-mail',
    mapLink: 'A cím megtekintése az OpenStreetMapen',
    contactLead: 'Kérdése van egy tervvel, anyaggal vagy folyamatban lévő rendeléssel kapcsolatban? Árajánlathoz használja az ajánlatkérő űrlapot: az a leggyorsabb.',
    messageTitle: 'Üzenet küldése',
    priceTitle: 'Árra van szüksége?',
    priceText: 'Küldje el fájljait az ajánlatkérő űrlapon. Nem kell fiók, és minden kérést egy mérnök ellenőriz.',
    directTitle: 'Közvetlen kapcsolat',
    casesTitle: 'Általunk gyártott alkatrészek',
    casesNote: 'Az ügyfelek nevét elhagytuk: az esetek anonimizáltak. A fotók műhelyünk alkatrészeit mutatják, nem mindig pontosan a leírt alkatrészt.',
    examplesTitle: 'Példaprojektek',
    examplesNote: 'Ezek példaprojektek abból a fajtából, amit gyártunk, ügyfélnevek nélkül. A fotók műhelyünk alkatrészeit mutatják, nem mindig pontosan a leírt alkatrészt.',
    ourWorkLead: 'Példaprojektek abból a fajtából, amit gyártunk: az egyes alkatrészek eljárása, anyaga és felületkezelése. Küldje el egy hasonló alkatrész rajzát, és ajánlatot adunk.',
    galleryTitle: 'Műhelyünkből',
    industryQuote: 'Árajánlat kérése ebben az iparágban',
    audienceTitle: 'Akikkel dolgozunk',
  },
  cs: {
    related: 'Související stránky',
    aboutLead: 'Microns Hub vyrábí díly na zakázku pro konstrukční týmy v celé Evropě, v Heraklionu na Krétě.',
    whereTitle: 'Kde se vaše díly vyrábějí',
    whereText: 'Microns Hub je přímý výrobce. Vaše díly vyrábíme sami v Heraklionu na Krétě (Řecko), bez prostředníků mezi vaším výkresem a strojem.',
    whoTitle: 'Kdo firmu vede',
    whoText: 'Microns Hub založil a vede {name}.',
    companyTitle: 'Údaje o společnosti',
    legalName: 'Obchodní firma',
    vatNumber: 'DIČ',
    gemi: 'Obchodní rejstřík (GEMI)',
    address: 'Adresa',
    phone: 'Telefon',
    email: 'E-mail',
    mapLink: 'Zobrazit adresu v OpenStreetMap',
    contactLead: 'Dotazy ke konstrukci, materiálu nebo rozpracované objednávce. Pro cenu použijte poptávkový formulář: je to nejrychlejší cesta.',
    messageTitle: 'Poslat zprávu',
    priceTitle: 'Potřebujete cenu?',
    priceText: 'Pošlete soubory přes poptávkový formulář. Účet není potřeba a každou poptávku kontroluje inženýr.',
    directTitle: 'Přímý kontakt',
    casesTitle: 'Díly, které jsme vyrobili',
    casesNote: 'Jména zákazníků jsou vynechána: případy jsou anonymizované. Fotografie ukazují díly z naší dílny, ne vždy přesně popsaný díl.',
    examplesTitle: 'Ukázkové projekty',
    examplesNote: 'Jde o ukázkové projekty takového druhu, jaký vyrábíme, bez jmen zákazníků. Fotografie ukazují díly z naší dílny, ne vždy přesně popsaný díl.',
    ourWorkLead: 'Ukázkové projekty takového druhu, jaký vyrábíme: technologie, materiál a povrchová úprava každého dílu. Pošlete výkres podobného dílu a připravíme nabídku.',
    galleryTitle: 'Z naší dílny',
    industryQuote: 'Poptat díl pro toto odvětví',
    audienceTitle: 'S kým spolupracujeme',
  },
};

export function contentLabelsFor(lang: Lang): ContentPageLabels {
  return CONTENT_PAGE_LABELS[lang] || EN;
}

// ---------------------------------------------------------------------------------------------------------
// Row shape (the subset both renderers read). FAQ items arrive as {question, answer} in the Worker and as
// {q, a} in React; both are accepted.
// ---------------------------------------------------------------------------------------------------------

export interface RowSection {
  type: string;
  h2?: string;
  intro?: string;
  paragraphs?: string[];
  items?: Array<{ term?: string; description: string }>;
  columns?: string[];
  rows?: string[][];
  cards?: Array<{ title: string; description: string; meta?: string; image_url?: string; image_alt?: string; href?: string }>;
  body?: string;
  button_label?: string;
  button_href?: string;
  image_url?: string;
  image_alt?: string;
}

export interface ContentRowLike {
  slug?: string;
  h1?: string | null;
  tagline?: string | null;
  lead_paragraph?: string | null;
  title?: string | null;
  meta_description?: string | null;
  sections?: RowSection[] | null;
  faq?: Array<{ question?: string; answer?: string; q?: string; a?: string }> | null;
  cross_links?: Array<{ label: string; href: string }> | null;
  structured_data?: { organization?: Record<string, unknown> } | Record<string, unknown> | null;
}

// ---------------------------------------------------------------------------------------------------------
// Photos: only Microns Hub's own workshop photos (docs/rebuild/IMAGES.md). Row images are stock pictures, so a
// workshop photo takes their place. These photos illustrate, they do not show the part named next to them, so
// their alt text says what the photo itself shows (SEO audit Phase 5.2: i18n key and English default).
// ---------------------------------------------------------------------------------------------------------

export interface PhotoRef {
  src: string;
  width: number;
  height: number;
  /** 400 w and 800 w WebP. */
  srcSet?: string;
  /** i18n key and English default of the alt text: what the photo shows. */
  alt?: [string, string];
}

/** Alt text of each workshop photo used on the content pages (keys exist in all 14 locale files). */
const PHOTO_ALT: Record<string, [string, string]> = {
  'milling-turning-47': ['mh_svc_photo_cnc', 'Turned shaft with flanges'],
  'sheet-metal-fabrication-28': ['mh_svc_photo_sheet', 'Welded stainless-steel trays made from sheet metal'],
  'milling-turning-52': ['mh_photo_housing', 'Machined housing and gear'],
  'injection-molding-3': ['mh_photo_mould', 'Mould tooling'],
  'sheet-metal-fabrication-24': ['mh_photo_profiles', 'Laser-cut profiles'],
  'milling-turning-44': ['mh_photo_flanges', 'Machined flanges'],
  'milling-turning-15': ['mh_svc_photo_rp', 'Machined POM prototype part'],
  'injection-molding-2': ['mh_svc_photo_im', 'Two halves of a bottle mould'],
  'milling-turning-41': ['mh_svc_photo_sf', 'Polished stainless-steel blade'],
  'sheet-metal-fabrication-12': ['mh_photo_links', 'Batch of laser-cut steel links'],
};

const W = (name: string, width: number, height: number): PhotoRef => ({
  src: `/images/workshop/${name}-800.webp`,
  srcSet: `/images/workshop/${name}-400.webp 400w, /images/workshop/${name}-800.webp ${width}w`,
  width,
  height,
  alt: PHOTO_ALT[name],
});

/** Curated workshop photos used in place of stock pictures, in a fixed order. */
export const STAND_IN_PHOTOS: PhotoRef[] = [
  W('milling-turning-47', 800, 600),
  W('sheet-metal-fabrication-28', 601, 800),
  W('milling-turning-52', 600, 800),
  W('injection-molding-3', 600, 800),
  W('sheet-metal-fabrication-24', 601, 800),
  W('milling-turning-44', 600, 800),
  W('milling-turning-15', 600, 800),
  W('injection-molding-2', 800, 600),
  W('milling-turning-41', 600, 800),
  W('sheet-metal-fabrication-12', 601, 800),
];

const OWN_PHOTO_RE = /^\/(?:images\/workshop\/|lovable-uploads\/(?:milling-turning|sheet-metal-fabrication|injection-molding)-)/;

/** The row image when it is one of our own photos, otherwise the stand-in photo for this position. */
export function photoFor(url: string | undefined, position: number): PhotoRef | null {
  if (url && OWN_PHOTO_RE.test(url)) {
    const name = url.match(/\/((?:milling-turning|sheet-metal-fabrication|injection-molding)-\d+)/)?.[1];
    return { src: url, width: 800, height: 600, alt: name ? PHOTO_ALT[name] : undefined };
  }
  if (!url) return null;
  return STAND_IN_PHOTOS[position % STAND_IN_PHOTOS.length];
}

/** Process photos for the Our work cards, chosen from the card's process text. */
const PROCESS_PHOTOS: Array<{ re: RegExp; photos: PhotoRef[] }> = [
  { re: /inject|spritzg|moul|mold|moldeo|stampaggio|spuitg|wtrysk|injeç|formsprut|ruisku|fröccs|vstřik/iu, photos: [W('injection-molding-3', 600, 800), W('injection-molding-2', 800, 600)] },
  { re: /sheet|blech|tôle|chapa|lamiera|plaat|blach|plåt|plade|ohutlevy|levy|lemez|plech/iu, photos: [W('sheet-metal-fabrication-28', 601, 800), W('sheet-metal-fabrication-24', 601, 800), W('sheet-metal-fabrication-12', 601, 800)] },
  { re: /cnc|turn|mill|dreh|fräs|tourn|fraise|torne|fresa|torni|draai|frez|toczen|svarv|fräs|drej|fræs|sorv|mars|soustruž|frézov/iu, photos: [W('milling-turning-47', 800, 600), W('milling-turning-52', 600, 800), W('milling-turning-44', 600, 800), W('milling-turning-15', 600, 800)] },
];

export function processPhoto(text: string, position: number): PhotoRef | null {
  for (const p of PROCESS_PHOTOS) if (p.re.test(text)) return p.photos[position % p.photos.length];
  return null;
}

/** Workshop gallery on the Our work page: photo and the i18n key of its process name (translated keys). */
export const WORKSHOP_GALLERY: Array<{ photo: PhotoRef; key: string; fallback: string }> = [
  { photo: W('milling-turning-52', 600, 800), key: 'mh_photo_housing', fallback: 'Machined housing and gear' },
  { photo: W('sheet-metal-fabrication-28', 601, 800), key: 'mh_photo_trays', fallback: 'Bent sheet-metal trays' },
  { photo: W('milling-turning-47', 800, 600), key: 'mh_photo_shaft', fallback: 'Turned shaft assembly' },
  { photo: W('injection-molding-3', 600, 800), key: 'mh_photo_mould', fallback: 'Mould tooling' },
  { photo: W('sheet-metal-fabrication-24', 601, 800), key: 'mh_photo_profiles', fallback: 'Laser-cut profiles' },
  { photo: W('milling-turning-44', 600, 800), key: 'mh_photo_flanges', fallback: 'Machined flanges' },
];

// ---------------------------------------------------------------------------------------------------------
// View model
// ---------------------------------------------------------------------------------------------------------

export type ContentSlug = 'about' | 'contact' | 'our-work' | 'industries' | 'education' | 'legal-notice' | 'privacy-policy' | string;

const LEGAL_SLUGS = new Set(['legal-notice', 'privacy-policy']);

/** Stable anchors of the industry sections (rows list the industries in the same order in all languages). */
export const INDUSTRY_ANCHORS = [
  'aerospace', 'automotive', 'medical', 'robotics', 'electronics',
  'energy', 'consumer-goods', 'industrial-equipment', 'research', 'marine',
] as const;

export interface CaseField { label: string; value: string }

export type ViewSection =
  | { kind: 'prose'; id: string; title: string; paragraphs: string[]; photo: PhotoRef | null }
  | { kind: 'list'; id: string; title: string; intro: string; ordered: boolean; items: Array<{ term: string; description: string }> }
  | { kind: 'table'; id: string; title: string; intro: string; columns: string[]; rows: string[][] }
  | { kind: 'cards'; id: string; title: string; intro: string; cards: Array<{ title: string; description: string; meta: string; href: string; photo: PhotoRef | null }> }
  | { kind: 'cases'; id: string; title: string; intro: string; note: string; cases: Array<{ title: string; description: string; fields: CaseField[]; photo: PhotoRef | null; process: string }> }
  | { kind: 'industry'; id: string; title: string; paragraphs: string[]; photo: PhotoRef | null; links: IndustryLinks }
  | { kind: 'audience'; id: string; title: string; items: Array<{ title: string; text: string }> }
  | { kind: 'where'; id: string; title: string; text: string }
  | { kind: 'who'; id: string; title: string; text: string }
  | { kind: 'company'; id: string; title: string; rows: Array<{ label: string; value: string; href?: string }>; mapHref: string; mapLabel: string }
  | { kind: 'message'; id: string; title: string }
  | { kind: 'price'; id: string; title: string; text: string }
  | { kind: 'direct'; id: string; title: string; rows: Array<{ label: string; value: string; href?: string }>; mapHref: string; mapLabel: string }
  | { kind: 'gallery'; id: string; title: string; items: Array<{ photo: PhotoRef; caption: string }> }
  | { kind: 'faq'; id: string; title: string; items: Array<{ question: string; answer: string }> }
  | { kind: 'related'; id: string; title: string; links: Array<{ label: string; href: string }> };

export interface ContentPageView {
  slug: string;
  h1: string;
  lead: string;
  /** In-page anchor list (industries): rendered as a nav, never as a heading. */
  nav: Array<{ id: string; title: string }>;
  sections: ViewSection[];
  /** Closing band (an H2); null on the contact page (it has its own "Need a price?" block) and legal pages. */
  cta: { title: string; text: string; quote: string; engineer: string } | null;
}

const STEP_PREFIX_RE = /^\p{L}+\s+\d+\s*[-—–:.]\s*/u;

function slugify(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

/** Splits card meta "Process: 5-axis CNC · Material: Al 6061-T6 · Qty: 25" into label/value pairs. */
export function parseMeta(meta: string | undefined): CaseField[] {
  if (!meta) return [];
  return meta.split(/\s*[·|•]\s*/u).map((part) => {
    const i = part.indexOf(':');
    return i > 0 ? { label: part.slice(0, i).trim(), value: part.slice(i + 1).trim() } : { label: '', value: part.trim() };
  }).filter((f) => f.value);
}

const PURE_NUMBER_RE = /^[\d\s.,'’]+$/;

function faqItems(row: ContentRowLike | null): Array<{ question: string; answer: string }> {
  return (row?.faq ?? [])
    .map((f) => ({ question: (f?.question ?? f?.q ?? '').trim(), answer: (f?.answer ?? f?.a ?? '').trim() }))
    .filter((f) => f.question && f.answer);
}

function founderOf(row: ContentRowLike | null): string {
  const org = (row?.structured_data as { organization?: Record<string, unknown> } | null | undefined)?.organization;
  const f = org?.founder;
  if (typeof f === 'string') return f.trim();
  if (f && typeof f === 'object' && typeof (f as { name?: unknown }).name === 'string') return ((f as { name: string }).name).trim();
  return '';
}

/** H1 and lead without a row: the i18n keys the old simple pages used (lead filtered like row text). */
export function contentFallback(slug: string, t: Translate): { h1: string; lead: string } {
  switch (slug) {
    case 'about': return { h1: t('about_hero_title', 'About Microns Hub'), lead: t('about_hero_subtitle', '') };
    case 'contact': return { h1: t('contact_hero_title', 'Contact Us'), lead: '' };
    case 'our-work': return { h1: t('our_work_title', 'Our Work'), lead: t('our_work_intro', '') };
    case 'industries': return { h1: t('industries_hero_title', 'Industries We Serve'), lead: t('industries_hero_desc', '') };
    default: return { h1: '', lead: '' };
  }
}

export interface ContentViewOptions {
  /** Overrides of the fallback H1 and lead used when there is no row. */
  fallbackH1?: string;
  fallbackLead?: string;
}

export function ctaCopy(t: Translate): NonNullable<ContentPageView['cta']> {
  return {
    title: t('mh_cta_title', 'Have a drawing ready?'),
    text: t('mh_cta_text', 'Send it in. An engineer checks it and comes back with a price and a delivery date. No account needed.'),
    quote: t('mh_get_quote', 'Get a quote'),
    engineer: t('mh_cta_engineer', 'Talk to an engineer'),
  };
}

/**
 * The page as both renderers show it. `row` may be null (REST failure, unpublished): the page then shows the
 * fallback H1 and lead and its fixed blocks (about: where and company details; contact: the three contact blocks;
 * industries: the industries from the i18n keys; our work: the workshop gallery).
 */
export function contentPageView(slug: ContentSlug, row: ContentRowLike | null, lang: Lang, t: Translate, opts: ContentViewOptions = {}): ContentPageView {
  const L = contentLabelsFor(lang);
  const S = serviceLabelsFor(lang);
  const legal = LEGAL_SLUGS.has(slug);
  const strip = (s: string | null | undefined) => (legal ? (s ?? '').trim() : stripContentClaims(s));
  const claim = (s: string | null | undefined) => !legal && hasContentClaim(s);

  const fb = contentFallback(slug, t);
  // The H1 is the page name and is not filtered ("Education & Research Partnerships" is not a claim).
  const h1 = row?.h1?.trim() || opts.fallbackH1 || fb.h1;
  let lead = row
    ? strip(row.lead_paragraph) || strip(row.tagline)
    : strip(opts.fallbackLead ?? fb.lead);
  if (slug === 'about' && !lead) lead = L.aboutLead;
  if (slug === 'industries' && !lead) lead = t('mh_home_industries_intro', 'Each sector has its own typical parts, materials and paperwork.');
  if (slug === 'contact') lead = L.contactLead;
  if (slug === 'our-work' && !CASE_FIGURES_CONFIRMED) lead = L.ourWorkLead;

  const sections: ViewSection[] = [];
  const used = new Set<string>();
  const uniqueId = (base: string, i: number) => {
    let id = base || `section-${i + 1}`;
    if (used.has(id)) id = `${id}-${i + 1}`;
    used.add(id);
    return id;
  };

  let ctaRow: RowSection | null = null;
  const rowSections = (row?.sections ?? []).filter((s) => s && typeof s === 'object');

  // Education: the leading one-paragraph prose sections are the audiences, shown as one section.
  let audienceCount = 0;
  if (slug === 'education') {
    while (audienceCount < rowSections.length && rowSections[audienceCount].type === 'prose' && (rowSections[audienceCount].paragraphs?.length ?? 0) <= 1) audienceCount++;
    if (audienceCount < 2) audienceCount = 0;
  }
  // Industries: the leading prose sections are the industries, each with a stable anchor.
  let industryCount = 0;
  if (slug === 'industries') {
    while (industryCount < rowSections.length && rowSections[industryCount].type === 'prose') industryCount++;
  }

  if (slug === 'about') sections.push({ kind: 'where', id: 'where', title: L.whereTitle, text: L.whereText });
  if (slug === 'contact') {
    sections.push({ kind: 'message', id: 'message', title: L.messageTitle });
    sections.push({ kind: 'price', id: 'price', title: L.priceTitle, text: L.priceText });
    sections.push({
      kind: 'direct', id: 'direct', title: L.directTitle,
      rows: [
        { label: L.email, value: COMPANY.email, href: `mailto:${COMPANY.email}` },
        { label: L.phone, value: COMPANY.phoneDisplay, href: COMPANY.phoneHref },
        { label: L.address, value: companyAddress(t) },
      ],
      mapHref: OSM_URL, mapLabel: L.mapLink,
    });
  }

  if (audienceCount) {
    const items = rowSections.slice(0, audienceCount)
      .filter((s) => !claim(s.h2))
      .map((s) => ({ title: s.h2 ?? '', text: strip((s.paragraphs ?? [])[0]) }))
      .filter((it) => it.title && it.text);
    if (items.length) sections.push({ kind: 'audience', id: uniqueId('audience', 0), title: L.audienceTitle, items });
  }

  // The contact page stays short: its row sections repeat the contact details (and carry reply-time claims).
  const bodySections = slug === 'contact' ? [] : rowSections;
  bodySections.forEach((s, i) => {
    if (i < audienceCount) return;
    if (s.type === 'cta') { ctaRow = ctaRow ?? s; return; }
    const title = (s.h2 ?? '').trim();
    if (!title || claim(title)) return;
    const intro = strip(s.intro);

    if (slug === 'industries' && i < industryCount) {
      const paragraphs = (s.paragraphs ?? []).map(strip).filter(Boolean);
      if (!paragraphs.length) return;
      const anchor = industryCount === INDUSTRY_ANCHORS.length ? INDUSTRY_ANCHORS[i] : slugify(title);
      sections.push({ kind: 'industry', id: uniqueId(anchor, i), title, paragraphs, photo: photoFor(s.image_url, i) ?? STAND_IN_PHOTOS[i % STAND_IN_PHOTOS.length], links: industryLinks(anchor, paragraphs, lang) });
      return;
    }

    switch (s.type) {
      case 'prose': {
        const paragraphs = (s.paragraphs ?? []).map(strip).filter(Boolean);
        if (!paragraphs.length) return;
        sections.push({ kind: 'prose', id: uniqueId(slugify(title), i), title, paragraphs, photo: photoFor(s.image_url, i) });
        return;
      }
      case 'list': {
        // Our work: "what each case study shared" describes the projects as real ones; dropped with the case figures.
        if (slug === 'our-work' && !CASE_FIGURES_CONFIRMED) return;
        const raw = (s.items ?? []).filter((it) => it && !claim(it.term));
        const ordered = raw.length > 1 && raw.every((it) => STEP_PREFIX_RE.test(it.term ?? ''));
        const items = raw
          .map((it) => ({ term: (it.term ?? '').replace(ordered ? STEP_PREFIX_RE : /^$/, '').trim(), description: strip(it.description) }))
          .filter((it) => it.description);
        if (!items.length) return;
        sections.push({ kind: 'list', id: uniqueId(slugify(title), i), title, intro, ordered, items });
        return;
      }
      case 'table': {
        // Our work: the summary table is case-study figures (quantities, ranges), unconfirmed (FACTS).
        if (slug === 'our-work' && !CASE_FIGURES_CONFIRMED) return;
        // About: the row's "company facts" table repeats the confirmed legal block below (and words the legal form
        // differently from it). The legal block from FACTS is the one source.
        if (slug === 'about' && (s.rows ?? []).some((r) => Array.isArray(r) && r.some((c) => typeof c === 'string' && (c.includes(COMPANY.gemi) || c.includes(COMPANY.vat))))) return;
        const columns = s.columns ?? [];
        if (columns.some((c) => claim(c))) return;
        const rows = (s.rows ?? []).filter((r) => Array.isArray(r) && !r.some((c) => claim(c)));
        if (!rows.length || !columns.length) return;
        sections.push({ kind: 'table', id: uniqueId(slugify(title), i), title, intro, columns, rows });
        return;
      }
      case 'grid':
      case 'cards': {
        if (slug === 'our-work') {
          const cases = (s.cards ?? [])
            .filter((c) => c && c.title && !claim(c.title))
            .map((c, ci) => {
              const all = parseMeta(c.meta).filter((f) => !claim(`${f.label} ${f.value}`) && !claim(f.value));
              const fields = CASE_FIGURES_CONFIRMED ? all : all.filter((f) => !PURE_NUMBER_RE.test(f.value));
              const process = all[0]?.value ?? '';
              return {
                title: c.title,
                description: CASE_FIGURES_CONFIRMED ? strip(c.description) : '',
                fields,
                process,
                photo: processPhoto(`${process} ${c.title}`, ci),
              };
            });
          if (!cases.length) return;
          // Unconfirmed case figures: shown as example projects (SEO work order Phase 6.2, default answer).
          sections.push({
            kind: 'cases', id: uniqueId('cases', i), title: CASE_FIGURES_CONFIRMED ? title : L.examplesTitle,
            intro: CASE_FIGURES_CONFIRMED ? intro : '', note: CASE_FIGURES_CONFIRMED ? L.casesNote : L.examplesNote, cases,
          });
          return;
        }
        const cards = (s.cards ?? [])
          .filter((c) => c && c.title && !claim(c.title))
          .map((c, ci) => ({
            title: c.title,
            description: strip(c.description),
            meta: parseMeta(c.meta).filter((f) => !claim(`${f.label} ${f.value}`)).map((f) => (f.label ? `${f.label}: ${f.value}` : f.value)).join(', '),
            href: c.href ?? '',
            photo: photoFor(c.image_url, ci),
          }))
          .filter((c) => c.description || c.meta);
        if (!cards.length) return;
        sections.push({ kind: 'cards', id: uniqueId(slugify(title), i), title, intro, cards });
        return;
      }
      default:
        return;
    }
  });

  // No-row fallbacks keep the page useful and give the crawler the same headings React shows.
  if (!row && slug === 'industries') {
    INDUSTRY_FALLBACK.forEach((ind, i) => {
      const text = strip(t(`industry_${ind.key}_desc`, ''));
      sections.push({ kind: 'industry', id: uniqueId(ind.anchor, i), title: t(`industry_${ind.key}`, ind.name), paragraphs: text ? [text] : [], photo: STAND_IN_PHOTOS[i % STAND_IN_PHOTOS.length], links: industryLinks(ind.anchor, text ? [text] : [], lang) });
    });
  }

  if (slug === 'our-work') {
    sections.push({ kind: 'gallery', id: 'workshop', title: L.galleryTitle, items: WORKSHOP_GALLERY.map((g) => ({ photo: g.photo, caption: t(g.key, g.fallback) })) });
  }

  if (slug === 'about') {
    const founder = founderOf(row);
    if (founder) sections.push({ kind: 'who', id: 'who', title: L.whoTitle, text: L.whoText.replace('{name}', founder) });
    sections.push({
      kind: 'company', id: 'company', title: L.companyTitle,
      rows: [
        { label: L.legalName, value: COMPANY.legalName },
        { label: L.vatNumber, value: COMPANY.vat },
        { label: L.gemi, value: COMPANY.gemi },
        { label: L.address, value: companyAddress(t) },
        { label: L.phone, value: COMPANY.phoneDisplay, href: COMPANY.phoneHref },
        { label: L.email, value: COMPANY.email, href: `mailto:${COMPANY.email}` },
      ],
      mapHref: OSM_URL, mapLabel: L.mapLink,
    });
  }

  // An answer cut down to a bare "Yes." says nothing: drop items with less than 20 characters left.
  const faq = legal
    ? faqItems(row)
    : faqItems(row)
      .filter((f) => !hasContentClaim(f.question))
      .map((f) => ({ ...f, answer: stripContentClaims(f.answer) }))
      .filter((f) => f.answer.length >= 20);
  if (faq.length) sections.push({ kind: 'faq', id: 'questions', title: S.faqTitle, items: faq });

  if (slug !== 'contact' && !legal) {
    const links = (row?.cross_links ?? []).filter((l) => l && l.href && l.label && !claim(l.label));
    if (links.length) sections.push({ kind: 'related', id: 'related', title: L.related, links });
  }

  let cta: ContentPageView['cta'] = null;
  if (slug !== 'contact' && !legal) {
    const base = ctaCopy(t);
    const c = ctaRow as RowSection | null;
    const title = c?.h2 && !claim(c.h2) ? c.h2 : base.title;
    const text = (c && strip(c.body)) || base.text;
    cta = { ...base, title, text };
  }

  const nav = slug === 'industries'
    ? sections.filter((s) => s.kind === 'industry').map((s) => ({ id: s.id, title: s.title }))
    : [];

  return { slug, h1, lead, nav, sections, cta };
}

const INDUSTRY_FALLBACK = [
  { key: 'aerospace', anchor: 'aerospace', name: 'Aerospace' },
  { key: 'automotive', anchor: 'automotive', name: 'Automotive' },
  { key: 'medical', anchor: 'medical', name: 'Medical' },
  { key: 'robotics', anchor: 'robotics', name: 'Robotics' },
  { key: 'electronics', anchor: 'electronics', name: 'Electronics' },
  { key: 'energy', anchor: 'energy', name: 'Energy' },
  { key: 'consumer-goods', anchor: 'consumer-goods', name: 'Consumer Goods' },
  { key: 'machine-building', anchor: 'industrial-equipment', name: 'Machine Building' },
] as const;

/** Ordered H2 titles of the page as rendered (sections, then the closing band). Tests compare against this. */
export function contentPageH2s(view: ContentPageView): string[] {
  return [...view.sections.map((s) => s.title), ...(view.cta ? [view.cta.title] : [])];
}

/**
 * Head title and description from a row after the rule 8 filter (legal pages unfiltered). Used by both SEO
 * handlers (Worker and Vercel middleware) and the React pages, so both heads agree. Null without a row.
 */
/**
 * A head description of whole sentences, at most 160 characters (SEO work order Phase 6.1): a lead paragraph used as
 * the fallback is cut at a sentence end, never mid-word; empty when its first sentence alone is longer.
 */
export function fitDescription(text: string, max = 160): string {
  let out = '';
  for (const sentence of splitSentences(text)) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (next.length > max) break;
    out = next;
  }
  return out;
}

export function contentHeadMeta(
  slug: string,
  row: { title?: string | null; meta_description?: string | null; h1?: string | null; lead_paragraph?: string | null; tagline?: string | null } | null | undefined,
  lang: Lang = 'en',
): { title: string; description: string } | null {
  if (!row) return null;
  const legal = LEGAL_SLUGS.has(slug);
  const rawTitle = legal
    ? (row.title ?? '')
    : cleanTitle(row.title).split(' | ').filter((seg) => seg && !hasContentClaim(seg)).join(' | ');
  const base = rawTitle || row.h1 || '';
  if (!base) return null;
  const title = base.includes('Microns Hub') ? base : `${base} | Microns Hub`;
  const L = contentLabelsFor(lang);
  const description = legal
    ? (row.meta_description ?? '')
    : fitDescription(stripContentClaims(row.meta_description))
      || (slug === 'contact' ? L.contactLead : '')
      || fitDescription(stripContentClaims(row.lead_paragraph)) || fitDescription(stripContentClaims(row.tagline))
      || (slug === 'about' ? L.aboutLead : '');
  return { title, description };
}
