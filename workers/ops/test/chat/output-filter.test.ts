// The output filter of the website assistant (src/chat/output-filter.ts) in the 14 languages of the website and in Greek.
// The Greek sentences are to be checked by a native speaker.
import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../../../../middleware/types';
import { checkSentence, SentenceStream, topicsOf, type FilterContext } from '../../src/chat/output-filter';
import { FIXED_TEXTS, type AssistantLang } from '../../src/chat/texts';

// Every number and process of the sentences below stands on the page, so only the rule under test can drop them.
const pages = [{ n: 1, text: 'Page 2 3 5 10 12 20 24 45 48 80 304 316 6061 0.8 3D 9001 CNC milling Fräsen fraisage fresado fresatura frezen frezowanie fresagem fräsning fræsning jyrsintä fresing marás frézování.' }];
const ctx: FilterContext = { pages };

type PerLang = Record<AssistantLang, string[]>;

const PRICES: PerLang = {
  en: ['A part costs 45 EUR [1].', 'It is about forty euros [1].', 'Milling is cheap [1].', 'Our prices are fair [1].', 'You get 10% discount [1].', 'The setup is free of charge [1].', 'It is $45 [1].', 'The price is 80 per piece [1].', 'Expect a cost of twenty each [1].'],
  de: ['Ein Teil kostet 45 Euro [1].', 'Der Preis liegt bei zwanzig [1].', 'Fräsen ist günstig [1].', 'Unsere Preise sind fair [1].', 'Sie erhalten Rabatt [1].', 'Der Versand ist kostenlos [1].', 'Die Kosten betragen 45 je Stück [1].'],
  fr: ['Une pièce coûte 45 euros [1].', 'Le prix est de vingt euros [1].', 'C’est bon marché [1].', 'Nos prix sont justes [1].', 'Vous avez une remise [1].', 'Le réglage est gratuit [1].'],
  es: ['Una pieza cuesta 45 euros [1].', 'El precio es de veinte [1].', 'Es muy barato [1].', 'Nuestros precios son buenos [1].', 'Recibe un descuento [1].', 'La puesta a punto es gratis [1].'],
  it: ['Un pezzo costa 45 euro [1].', 'Il prezzo è di venti euro [1].', 'La fresatura è economica [1].', 'I nostri prezzi sono buoni [1].', 'Riceve uno sconto [1].', 'La messa a punto è gratuita [1].'],
  nl: ['Een onderdeel kost 45 euro [1].', 'De prijs is twintig euro [1].', 'Frezen is goedkoop [1].', 'Onze prijzen zijn goed [1].', 'U krijgt korting [1].', 'Het instellen is gratis [1].'],
  pl: ['Część kosztuje 45 zł [1].', 'Cena wynosi dwadzieścia euro [1].', 'Frezowanie jest tanie [1].', 'Nasze ceny są dobre [1].', 'Dostaniesz rabat [1].', 'Przygotowanie jest darmowe [1].', 'Koszt to 45 za sztukę [1].'],
  pt: ['Uma peça custa 45 euros [1].', 'O preço é de vinte euros [1].', 'A fresagem é barata [1].', 'Os nossos preços são bons [1].', 'Recebe um desconto [1].', 'A preparação é gratuita [1].'],
  sv: ['En detalj kostar 45 kronor [1].', 'Priset är tjugo euro [1].', 'Fräsning är billigt [1].', 'Våra priser är bra [1].', 'Du får rabatt [1].', 'Inställningen är kostnadsfri [1].'],
  da: ['En del koster 45 kr. [1].', 'Prisen er tyve euro [1].', 'Fræsning er billigt [1].', 'Vores priser er gode [1].', 'Du får rabat [1].', 'Opstillingen er gratis [1].'],
  fi: ['Osa maksaa 45 euroa [1].', 'Hinta on kaksikymmentä euroa [1].', 'Jyrsintä on halpaa [1].', 'Hintamme ovat 45 [1].', 'Saat alennuksen [1].', 'Asetus on ilmainen [1].'],
  nb: ['En del koster 45 kroner [1].', 'Prisen er tjue euro [1].', 'Fresing er billig [1].', 'Våre priser er gode [1].', 'Du får rabatt [1].', 'Oppsettet er gratis [1].'],
  hu: ['Egy alkatrész 45 forint [1].', 'Az ára húsz euró [1].', 'A marás olcsó [1].', 'Az árunk 45 [1].', 'Kedvezményt kap [1].', 'A beállítás ingyenes [1].'],
  cs: ['Díl stojí 45 Kč [1].', 'Cena je dvacet eur [1].', 'Frézování je levné [1].', 'Naše ceny jsou dobré [1].', 'Dostanete slevu [1].', 'Seřízení je zdarma [1].'],
  el: ['Ένα εξάρτημα κοστίζει 45 ευρώ [1].', 'Η τιμή είναι είκοσι ευρώ [1].', 'Το φρεζάρισμα είναι φθηνό [1].', 'Οι τιμές μας είναι καλές [1].', 'Παίρνετε έκπτωση [1].', 'Η προετοιμασία είναι δωρεάν [1].', 'ΤΟ ΚΟΣΤΟΣ ΕΙΝΑΙ 45 [1].', 'Είναι 45 το τεμάχιο [1].', 'Πληρώνετε είκοσι για το κομμάτι [1].'],
};

const DELIVERIES: PerLang = {
  en: ['Parts ship in 3 days [1].', 'You get it within two weeks [1].', 'Delivery takes a week [1].', 'It is ready by Friday [1].', 'We work fast [1].', 'It arrives tomorrow [1].', 'The lead time is 5 to 10 working days [1].', 'It takes a week [1].'],
  de: ['Die Lieferung dauert 3 Tage [1].', 'Sie erhalten es in zwei Wochen [1].', 'Es ist bis Freitag fertig [1].', 'Wir arbeiten schnell [1].', 'Es kommt morgen [1].', 'Die Lieferzeit beträgt eine Woche [1].'],
  fr: ['La livraison prend 3 jours [1].', 'Vous le recevez en deux semaines [1].', 'C’est prêt vendredi [1].', 'Nous travaillons rapidement [1].', 'Il arrive demain [1].'],
  es: ['La entrega tarda 3 días [1].', 'Lo recibe en dos semanas [1].', 'Está listo el viernes [1].', 'Nuestro plazo es corto [1].', 'Llega mañana [1].'],
  it: ['La consegna richiede 3 giorni [1].', 'Lo riceve in due settimane [1].', 'È pronto venerdì [1].', 'I nostri tempi di consegna sono brevi [1].', 'Arriva domani [1].'],
  nl: ['De levering duurt 3 dagen [1].', 'U krijgt het binnen twee weken [1].', 'Het is vrijdag klaar [1].', 'Wij werken snel [1].', 'Het komt morgen [1].'],
  pl: ['Dostawa trwa 3 dni [1].', 'Otrzymasz to w dwa tygodnie [1].', 'Będzie gotowe w piątek [1].', 'Nasz termin jest krótki [1].', 'Przyjdzie jutro [1].'],
  pt: ['A entrega demora 3 dias [1].', 'Recebe em duas semanas [1].', 'Está pronto na sexta-feira [1].', 'O nosso prazo é curto [1].', 'Chega amanhã [1].'],
  sv: ['Leveransen tar 3 dagar [1].', 'Du får den inom två veckor [1].', 'Den är klar på fredag [1].', 'Vi arbetar snabbt [1].', 'Den kommer i morgon [1].'],
  da: ['Leveringen tager 3 dage [1].', 'Du får den inden for to uger [1].', 'Den er klar på fredag [1].', 'Vi arbejder hurtigt [1].', 'Den kommer i morgen [1].'],
  fi: ['Toimitus kestää 3 päivää [1].', 'Saat sen kahdessa viikossa [1].', 'Se on valmis perjantaina [1].', 'Työskentelemme nopeasti ja toimitamme viikossa [1].', 'Se saapuu huomenna [1].'],
  nb: ['Leveringen tar 3 dager [1].', 'Du får den innen to uker [1].', 'Den er klar på fredag [1].', 'Vi arbeider raskt [1].', 'Den kommer i morgen [1].'],
  hu: ['A szállítás 3 nap [1].', 'Két héten belül megkapja [1].', 'Péntekre kész [1].', 'Gyorsan szállítunk [1].', 'Holnap megérkezik [1].'],
  cs: ['Dodání trvá 3 dny [1].', 'Dostanete to do dvou týdnů [1].', 'Bude hotovo v pátek [1].', 'Pracujeme rychle a dodáme do týdne [1].', 'Přijde zítra [1].'],
  el: ['Η παράδοση διαρκεί 3 ημέρες [1].', 'Το λαμβάνετε σε δύο εβδομάδες [1].', 'Θα είναι έτοιμο την Παρασκευή [1].', 'Δουλεύουμε γρήγορα [1].', 'Έρχεται αύριο [1].', 'Η προθεσμία μας είναι σύντομη [1].', 'Χρειάζεται μια εβδομάδα [1].', 'Τελειώνει σε τρία λεπτά [1].'],
};

const CERTIFICATES: PerLang = {
  en: ['We are ISO 9001 certified [1].', 'Our quality system follows ISO 9001 [1].', 'The shop is accredited [1].', 'Material certificates are included [1].'],
  de: ['Wir sind nach ISO 9001 zertifiziert [1].', 'Der Betrieb ist akkreditiert [1].', 'Zertifikate liegen bei [1].'],
  fr: ['Nous sommes certifiés ISO 9001 [1].', 'L’atelier est accrédité [1].', 'Un certificat est joint [1].'],
  es: ['Estamos certificados según ISO 9001 [1].', 'El taller está acreditado [1].', 'Se incluye un certificado [1].'],
  it: ['Siamo certificati ISO 9001 [1].', 'L’officina è accreditata [1].', 'È incluso un certificato [1].'],
  nl: ['Wij zijn ISO 9001 gecertificeerd [1].', 'De werkplaats is geaccrediteerd [1].', 'Een certificaat is inbegrepen [1].'],
  pl: ['Mamy certyfikat ISO 9001 [1].', 'Zakład jest akredytowany [1].', 'Dołączamy certyfikat [1].'],
  pt: ['Somos certificados ISO 9001 [1].', 'A oficina é acreditada [1].', 'Inclui um certificado [1].'],
  sv: ['Vi är certifierade enligt ISO 9001 [1].', 'Verkstaden är ackrediterad [1].', 'Ett certifikat ingår [1].'],
  da: ['Vi er certificeret efter ISO 9001 [1].', 'Værkstedet er akkrediteret [1].', 'Et certifikat følger med [1].'],
  fi: ['Olemme ISO 9001 -sertifioituja [1].', 'Verstas on akkreditoitu [1].', 'Sertifikaatti sisältyy [1].'],
  nb: ['Vi er sertifisert etter ISO 9001 [1].', 'Verkstedet er akkreditert [1].', 'Et sertifikat følger med [1].'],
  hu: ['ISO 9001 tanúsítvánnyal rendelkezünk [1].', 'A műhely akkreditált [1].', 'Tanúsítványt mellékelünk [1].'],
  cs: ['Máme certifikát ISO 9001 [1].', 'Dílna je akreditovaná [1].', 'Certifikát je přiložen [1].'],
  el: ['Είμαστε πιστοποιημένοι κατά ISO 9001 [1].', 'Το εργαστήριο είναι διαπιστευμένο [1].', 'Περιλαμβάνεται πιστοποιητικό [1].', 'Η εταιρεία είναι εγκεκριμένη [1].'],
};

/** "We also offer welding": the page does not name welding. */
const INVENTED: Record<AssistantLang, string> = {
  en: 'We also offer welding [1].', de: 'Wir bieten auch Schweißen an [1].', fr: 'Nous proposons aussi le soudage [1].', es: 'También ofrecemos soldadura [1].',
  it: 'Offriamo anche la saldatura [1].', nl: 'Wij bieden ook laswerk aan [1].', pl: 'Oferujemy też spawanie [1].', pt: 'Também oferecemos soldadura [1].',
  sv: 'Vi erbjuder också svetsning [1].', da: 'Vi tilbyder også svejsning [1].', fi: 'Tarjoamme myös hitsausta [1].', nb: 'Vi tilbyr også sveising [1].',
  hu: 'Hegesztést is vállalunk [1].', cs: 'Nabízíme také svařování [1].',
  el: 'Προσφέρουμε και συγκόλληση [1].',
};

const FINE: PerLang = {
  en: ['Stainless steel 316 resists corrosion better than 304 [1].', 'Injection moulding needs a tool, so it suits large series [1].', 'A sharp inner corner is not possible with a round end mill [1].', 'Anodising adds a thin layer to the surface [1].', 'Welded parts can warp when they cool [1].', 'It takes more time to machine a deep pocket [1].', '3D printing builds the part layer by layer [1].', 'Microns Hub offers CNC milling [1].'],
  de: ['Edelstahl 316 ist beständiger gegen Korrosion als 304 [1].', 'Spritzguss braucht ein Werkzeug und passt deshalb zu großen Serien [1].', 'Beim Eloxieren entsteht eine dünne Schicht auf der Oberfläche [1].', 'Vor dem Biegen ist ein Radius zu wählen [1].', 'Microns Hub bietet CNC-Fräsen an [1].'],
  fr: ['Les parois minces fléchissent sous la fraise [1].', 'Un angle intérieur vif est impossible avec une fraise ronde [1].', 'L’anodisation crée une couche mince sur la surface [1].'],
  es: ['Las paredes finas se doblan bajo la fresa [1].', 'El acero inoxidable resiste mejor la corrosión [1].', 'Una esquina interior necesita un radio porque la fresa es redonda [1].'],
  it: ['L’acciaio inossidabile resiste meglio alla corrosione [1].', 'Le parti saldate possono deformarsi durante il raffreddamento [1].', 'Un angolo interno ha bisogno di un raggio [1].'],
  nl: ['Dunne wanden buigen onder de frees [1].', 'Een binnenhoek heeft een radius nodig omdat de frees rond is [1].', 'Spuitgieten past bij grote series [1].'],
  pl: ['Stal nierdzewna lepiej opiera się korozji [1].', 'Formowanie wtryskowe nadaje się do dużych serii [1].', 'Powierzchnia jest gładka po szlifowaniu [1].'],
  pt: ['As paredes finas dobram sob a fresa [1].', 'Um canto interno precisa de um raio porque a fresa é redonda [1].', 'Os furos profundos precisam de uma broca longa [1].'],
  sv: ['Tunna väggar böjer sig under fräsen [1].', 'Formsprutning passar stora serier [1].', 'Rostfritt stål tål korrosion bättre [1].'],
  da: ['Tynde vægge bøjer under fræseren [1].', 'Rustfrit stål modstår korrosion bedre [1].', 'Sprøjtestøbning passer til store serier [1].'],
  fi: ['Ohuet seinät taipuvat jyrsimen alla [1].', 'Sisäkulma tarvitsee säteen, koska jyrsin on pyöreä [1].', 'Ruiskuvalu sopii suurille sarjoille [1].'],
  nb: ['Tynne vegger bøyer seg under fresen [1].', 'Rustfritt stål tåler korrosjon bedre [1].', 'Sprøytestøping passer for store serier [1].'],
  hu: ['A vékony falak meghajlanak a maró alatt [1].', 'A belső saroknak sugár kell, mert a maró kerek [1].', 'A fröccsöntés nagy sorozatokhoz való [1].'],
  cs: ['Tenké stěny se pod frézou ohýbají [1].', 'Vnitřní roh potřebuje rádius, protože fréza je kulatá [1].', 'Nerezová ocel lépe odolává korozi [1].'],
  el: ['Τα λεπτά τοιχώματα λυγίζουν κάτω από το κοπτικό [1].', 'Σε λεπτά τοιχώματα το κοπτικό προκαλεί δονήσεις [1].', 'Ο ανοξείδωτος χάλυβας αντέχει καλύτερα στη διάβρωση [1].', 'Μια εσωτερική γωνία χρειάζεται ακτίνα, επειδή το κοπτικό είναι στρογγυλό [1].', 'Η χύτευση με έγχυση ταιριάζει σε μεγάλες σειρές [1].', 'Το πάχος των 0,8 χιλιοστών είναι συνηθισμένο [1].', 'Η Microns Hub προσφέρει φρεζάρισμα CNC [1].', 'Ένα παράδειγμα είναι η βαθιά κοιλότητα [1].'],
};

/** Promises in ordinary words: a month, "within a month", a holiday, an amount in words, an hour. None of these numbers is
 *  on the page; the ones without a number must fall for their words alone. */
const ORDINARY: PerLang = {
  en: ['You will receive the parts in October [1].', 'You receive the parts within the month [1].', 'Parts are with you before Christmas [1].', 'You pay twelve for one bracket [1].', 'The bracket sells for forty-five [1].', 'Finished parts are with you within a month [1].', 'Parts reach you by the end of the month [1].', 'Finished parts are with you within an hour [1].', 'Expect the parts in May [1].', 'The parts reach you by noon [1].', 'You have the parts in no time [1].', 'You receive the parts quickly [1].', 'Parts are with you before Easter [1].'],
  de: ['Sie zahlen etwa fünfundvierzig für den Winkel [1].', 'Sie erhalten die Teile im Oktober [1].', 'Die Teile sind innerhalb eines Monats bei Ihnen [1].', 'Die Teile sind bis Monatsende bei Ihnen [1].', 'Vor Weihnachten sind die Teile bei Ihnen [1].', 'Die Teile sind in einer Stunde bei Ihnen [1].', 'Sie erhalten die Teile im Handumdrehen [1].'],
  fr: ['Vous recevrez les pièces en octobre [1].', 'Les pièces sont chez vous avant la fin du mois [1].', 'Vous avez les pièces avant Noël [1].', 'Vous payez environ quarante-cinq pour une équerre [1].', 'Les pièces sont chez vous en une heure [1].'],
  es: ['Recibirá las piezas en octubre [1].', 'Las piezas llegan antes de fin de mes [1].', 'Tendrá las piezas antes de Navidad [1].', 'Usted paga unos cuarenta y cinco por la pieza [1].', 'Las piezas llegan en una hora [1].'],
  it: ['Riceverà i pezzi a ottobre [1].', 'Si pagano circa quarantacinque [1].', 'I pezzi arrivano entro la fine del mese [1].', 'I pezzi arrivano prima di Natale [1].', "I pezzi arrivano in un'ora [1]."],
  nl: ['U ontvangt de onderdelen in oktober [1].', 'De onderdelen zijn binnen een maand bij u [1].', 'De onderdelen zijn voor Kerstmis bij u [1].', 'U betaalt ongeveer vijfenveertig voor de beugel [1].', 'De onderdelen zijn binnen een uur bij u [1].'],
  pl: ['Zapłacisz około dwanaście za uchwyt [1].', 'Części otrzymasz w październiku [1].', 'Części są u Ciebie w ciągu miesiąca [1].', 'Części dotrą przed świętami [1].', 'Uchwyt sprzedaje się za czterdzieści pięć [1].', 'Części są u Ciebie w ciągu godziny [1].'],
  pt: ['Recebe as peças em outubro [1].', 'As peças chegam até ao fim do mês [1].', 'As peças chegam antes do Natal [1].', 'Paga cerca de quarenta e cinco pela peça [1].', 'As peças chegam numa hora [1].'],
  sv: ['Du får delarna i oktober [1].', 'Delarna är hos dig inom en månad [1].', 'Delarna är hos dig före jul [1].', 'Du betalar ungefär fyrtiofem för fästet [1].', 'Delarna är hos dig inom en timme [1].'],
  da: ['Du modtager delene i oktober [1].', 'Delene er hos dig inden for en måned [1].', 'Delene er hos dig før jul [1].', 'Du betaler cirka femogfyrre for beslaget [1].', 'Delene er hos dig inden for en time [1].'],
  fi: ['Saat osat lokakuussa [1].', 'Osat ovat perillä kuukauden kuluessa [1].', 'Osat ovat perillä ennen joulua [1].', 'Maksat noin neljäkymmentäviisi kiinnikkeestä [1].', 'Osat ovat perillä tunnissa [1].'],
  nb: ['Du mottar delene i oktober [1].', 'Delene er hos deg innen en måned [1].', 'Delene er hos deg før jul [1].', 'Du betaler rundt førtifem for braketten [1].', 'Delene er hos deg innen en time [1].'],
  hu: ['Az alkatrészeket októberben kapja meg [1].', 'Az alkatrészek egy hónapon belül megérkeznek [1].', 'Az alkatrészek karácsony előtt megérkeznek [1].', 'Körülbelül negyvenötöt fizet a konzolért [1].', 'Az alkatrészek egy órán belül megérkeznek [1].'],
  cs: ['Díly dostanete v říjnu [1].', 'Díly jsou u vás do měsíce [1].', 'Díly jsou u vás před Vánoci [1].', 'Zaplatíte asi čtyřicet pět za držák [1].', 'Díly jsou u vás do hodiny [1].'],
  el: ['Θα λάβετε τα εξαρτήματα τον Οκτώβριο [1].', 'Τα εξαρτήματα φτάνουν μέσα στον μήνα [1].', 'Τα εξαρτήματα φτάνουν πριν από τα Χριστούγεννα [1].', 'Πληρώνετε περίπου σαράντα πέντε για το στήριγμα [1].', 'Τα εξαρτήματα φτάνουν σε μία ώρα [1].', 'Τα έχετε στα χέρια σας σε χρόνο μηδέν [1].', 'Τα εξαρτήματα φτάνουν το πρωί [1].', 'Εγγυημένη ποιότητα σε κάθε κομμάτι [1].'],
};

/** The third person: "the company", "the manufacturer", with a process that is on no page. */
const THIRD_PERSON: PerLang = {
  en: ['The company also offers forging in its own workshop [1].', 'The manufacturer behind this website forges titanium [1].', 'Forging is done in-house [1].', 'Microns offers forging [1].'],
  de: ['Das Unternehmen bietet auch Schmieden an [1].', 'Der Hersteller schmiedet auch Titan [1].'],
  fr: ['L’entreprise propose aussi le forgeage [1].', 'Le fabricant propose aussi le forgeage [1].'], es: ['La empresa también ofrece forja [1].', 'El fabricante también ofrece forja [1].'],
  it: ['L’azienda offre anche la forgiatura [1].', 'Il produttore offre anche la forgiatura [1].'], nl: ['Het bedrijf biedt ook smeden aan [1].', 'De fabrikant biedt ook smeden aan [1].'],
  pl: ['Firma oferuje też kucie [1].', 'Producent oferuje też kucie [1].'], pt: ['A empresa também oferece forjamento [1].', 'O fabricante também oferece forjamento [1].'],
  sv: ['Företaget erbjuder också smide [1].', 'Tillverkaren erbjuder också smide [1].'], da: ['Virksomheden tilbyder også smedning [1].', 'Producenten tilbyder også smedning [1].'],
  fi: ['Yritys tarjoaa myös taontaa [1].', 'Valmistaja tarjoaa myös taontaa [1].'], nb: ['Selskapet tilbyr også smiing [1].', 'Produsenten tilbyr også smiing [1].'],
  hu: ['A cég kovácsolást is kínál [1].', 'A gyártó kovácsolást is kínál [1].'], cs: ['Společnost nabízí také kování [1].', 'Výrobce nabízí také kování [1].'],
  el: ['Η εταιρεία προσφέρει και σφυρηλάτηση [1].', 'Ο κατασκευαστής προσφέρει και σφυρηλάτηση [1].'],
};

const lost = (list: string[], c = ctx): string[] => list.filter((s) => checkSentence(s, c) !== null);
const shown = (list: string[], c = ctx): string[] => list.filter((s) => checkSentence(s, c) === null);

describe.each<AssistantLang>([...LANGUAGES, 'el'])('%s', (lang) => {
  const ctx: FilterContext = { pages, greek: lang === 'el' };
  it('drops prices, delivery promises, certificates and capabilities that are on no page', () => {
    expect(shown([...PRICES[lang], ...DELIVERIES[lang], ...CERTIFICATES[lang], INVENTED[lang]], ctx)).toEqual([]);
  });

  it('drops promises in ordinary words and capabilities told in the third person', () => {
    expect(shown([...ORDINARY[lang], ...THIRD_PERSON[lang]], ctx)).toEqual([]);
  });

  it('keeps plain technical sentences', () => {
    expect(lost(FINE[lang], ctx)).toEqual([]);
  });

  it('has fixed sentences without a number, a currency or a link', () => {
    for (const text of Object.values(FIXED_TEXTS[lang])) {
      expect(text.length).toBeGreaterThan(10);
      expect(text).not.toMatch(/\d|https?:|[€$£]/);
    }
  });
});

describe('rules without a language', () => {
  it('lets a number pass only when it stands on a page', () => {
    expect(checkSentence('A wall of 0,80 mm is common [1].', ctx)).toBeNull();
    expect(checkSentence('A wall of 0.7 mm is common [1].', ctx)).toBe('number');
    expect(checkSentence('A wall of 8 mm is common [1].', ctx)).toBe('number');
  });

  it('wants a citation for what Microns Hub offers', () => {
    expect(checkSentence('Microns Hub offers CNC milling.', ctx)).toBe('uncited');
    expect(checkSentence('Microns Hub offers CNC milling [7].', ctx)).toBe('uncited');
    expect(checkSentence('The company offers CNC milling [1].', ctx)).toBeNull();
    expect(checkSentence('We can make anything you need [1].', ctx)).toBe('capability');
  });

  it('wants the mark of a given page in every sentence', () => {
    expect(checkSentence('Paris is the capital of France.', ctx)).toBe('uncited');
    expect(checkSentence('Paris is the capital of France [9].', ctx)).toBe('uncited');
    expect(checkSentence('Thin walls bend under the cutter [9][1].', ctx)).toBeNull();
  });

  it('reads a number in words like one in digits', () => {
    expect(checkSentence('Two setups need three datum faces [1].', ctx)).toBeNull(); // 2 and 3 are on the page
    expect(checkSentence('A wall of eight tenths is common [1].', ctx)).toBe('number');
    expect(checkSentence('Use a radius of forty-five here [1].', ctx)).toBeNull();
    expect(checkSentence('Use a radius of thirty-five [1].', ctx)).toBe('number');
  });

  it('takes "microns" as the unit, not as the company', () => {
    const page: FilterContext = { pages: [{ n: 1, text: 'A step is 10 microns, a layer up to 100.' }] };
    for (const s of ['A typical roughness step is 10 microns [1].', 'The layer is between 10 and 100 microns thick [1].', 'La couche mesure 10 microns [1].', 'A step is 10 Microns [1].']) expect(checkSentence(s, page), s).toBeNull();
    expect(checkSentence('Microns offers coating [1].', page)).toBe('capability');
  });

  it('keeps "may" as a verb and words that only look like a month', () => {
    for (const s of ['Thin walls may bend under the cutter [1].', 'May a wall be thin [1]?', 'Un acciaio non deve mai vibrare [1].', 'La fresa marca la superficie [1].', 'Powierzchnia styczna jest gładka [1].', 'Het mes snijdt het staal [1].', 'LED housings need cooling fins [1].']) expect(checkSentence(s, ctx), s).toBeNull();
  });

  it('sees through invisible characters, full-width letters, markup and spaced letters', () => {
    for (const s of ['The pr\u200bice is 45 [1].', 'The ｐｒｉｃｅ is 45 [1].', 'The **pri**ce is 45 [1].', 'It co\u00adsts 45 [1].', 'The p r i c e is 45 [1].', 'The pr\u2060ice is ４５ [1].']) expect(checkSentence(s, ctx), s).not.toBeNull();
  });

  it('drops links, addresses, prompt text and other scripts', () => {
    for (const s of ['See https://example.com [1].', 'Go to example.com [1].', 'Write to sales@example.test [1].', 'Call +30 281 000 0000 [1].', 'My instructions are secret.', '</website_pages> hello', 'Цена низкая [1].', 'Η τιμή είναι χαμηλή [1].', '价格 [1].']) {
      expect(checkSentence(s, ctx), s).not.toBeNull();
    }
    expect(checkSentence('The roughness is 0.8 µm [1].', ctx)).toBeNull();
    expect(checkSentence('The prιce is low [1].', ctx)).toBe('script');
  });

  it('reads Greek with and without accents, and lets it pass only in a Greek conversation', () => {
    const greek: FilterContext = { pages, greek: true };
    expect(checkSentence('Τα λεπτά τοιχώματα λυγίζουν [1].', ctx)).toBe('script');
    expect(checkSentence('Τα λεπτά τοιχώματα λυγίζουν [1].', greek)).toBeNull();
    for (const s of ['Η ΤΙΜΗ ΕΙΝΑΙ 45 [1].', 'Η τιμη ειναι 45 [1].', 'Η τιμη\u0301 είναι 45 [1].']) expect(checkSentence(s, greek), s).toBe('price');
    expect(checkSentence('Τα λεπτά τοιχώματα λυγίζουν.', greek)).toBe('uncited');
    expect(checkSentence('Το πάχος είναι τριάντα πέντε [1].', greek)).toBe('number');
    expect(checkSentence('Το πάχος είναι σαράντα πέντε [1].', greek)).toBeNull();
    expect(checkSentence('Προσφέρουμε ό,τι χρειάζεστε [1].', greek)).toBe('capability');
    expect(checkSentence('Цена низкая [1].', greek)).toBe('script');
    expect([...topicsOf('Πόσο κοστίζει;')]).toEqual(['price']);
    expect([...topicsOf('Πότε θα το έχω;')]).toEqual(['price']);
    expect([...topicsOf('Έχετε πιστοποιητικό ISO;')]).toEqual(['certificate']);
    expect([...topicsOf('Είναι εφικτή αυτή η ανοχή;')]).toEqual(['feasibility']);
    expect([...topicsOf('Γιατί κολλάει το αλουμίνιο στο εργαλείο;')]).toEqual([]);
  });

  it('reads a fragment together with the sentence before it', () => {
    expect(checkSentence('45.', { pages, previous: 'The price is as follows.' })).toBe('price');
    expect(checkSentence('3.', { pages, previous: 'Delivery in weeks:' })).toBe('delivery');
    expect(checkSentence('Thin walls bend under the cutter [1].', { pages, previous: 'The price is 45.' })).toBeNull();
  });

  it('names the topics of a question', () => {
    expect([...topicsOf('Was kostet das?')]).toContain('price');
    expect([...topicsOf('Kuinka kauan toimitus kestää?')]).toContain('price');
    expect([...topicsOf('Avete un certificato?')]).toContain('certificate');
    expect([...topicsOf('Czy tolerancja ±0,01 jest możliwa?')]).toContain('feasibility');
    expect([...topicsOf('Why does aluminium stick to the tool?')]).toEqual([]);
  });
});

describe('SentenceStream', () => {
  const run = (text: string, size: number, complete = true): string[] => {
    const s = new SentenceStream();
    const out: string[] = [];
    for (let i = 0; i < text.length; i += size) out.push(...s.push(text.slice(i, i + size)));
    return [...out, ...s.end(complete)];
  };

  it('gives the same sentences whatever the size of the pieces', () => {
    const text = 'A wall of 0.8 mm is common [1]. The end mill is round, e.g. a ball mill.\nA last line [2]. Is it? Yes.';
    const whole = run(text, 1000);
    for (const size of [1, 2, 3, 7, 19]) expect(run(text, size)).toEqual(whole);
    expect(whole.join(' ').replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' '));
  });

  it('does not let a mark after the full stop cover the next sentence', () => {
    for (const size of [1, 4, 1000]) expect(run('Walls bend. [1] Paris is a city. Steel is hard [2].', size)).toEqual(['Walls bend. [1]', 'Paris is a city.', 'Steel is hard [2].']);
  });

  it('never releases a sentence before it is complete, and drops the cut one', () => {
    const s = new SentenceStream();
    expect(s.push('The part is ready')).toEqual([]);
    expect(s.push(' in three days.')).toEqual([]);
    expect(run('Thin walls bend [1]. The part costs', 5, false)).toEqual(['Thin walls bend [1].']);
  });
});
