// The output filter of the website assistant (roadmap WP 3.2): every sentence of the model passes here before anybody
// sees it. The prompt says the same rules; this code keeps them when the model does not.
//
//   checkSentence(raw, ctx)   null = may be shown; else the reason why it is dropped
//   SentenceStream            cuts streamed text into whole sentences: nothing is released before it is complete
//   topicsOf(text)            what a question or answer touches (price or delivery, certificate, tolerance or
//                             feasibility); code adds the fixed sentence for it (texts.ts)
//
// Rules
//   - Language independent: the lists hold the words of all 14 languages of the website at once. An answer in another
//     language than the visitor's is checked just the same. GREEK IS NOT COVERED: a sentence in another script is
//     dropped, and a caller that speaks Greek (roadmap WP 5.1) must add the Greek words to every list here first.
//   - It errs on the side of dropping: a harmless sentence with a percentage, an hour or "cost" next to a number is
//     lost too. The fixed sentences replace what matters to the visitor.
//   - A number must stand in the page sections the model was given. The visitor's own numbers do not count, so "is 40
//     fine?" cannot make the assistant confirm 40.
//   - A sentence about Microns Hub ("we", "our") must cite a page, and every process it names must stand on that page.
//   - Site-wide claims (certificates, partners, guarantees, lead times) come from middleware/labels/claimFilter.ts, the
//     filter the pages themselves use.

import { hasUnconfirmedClaim, splitSentences, TIME_UNIT_RE } from '../../../../middleware/labels/claimFilter';

export type DropReason = 'price' | 'delivery' | 'certificate' | 'claim' | 'number' | 'capability' | 'contact' | 'internal' | 'script';

/** Whole words; an entry that ends with * is the start of a word. */
function words(list: string): RegExp {
  const all = list.trim().split(/\s*[,\n]\s*/).filter(Boolean).map((w) => w.replace(/ /g, '\\s+').replace(/\*$/, '\\p{L}*'));
  return new RegExp(`(?<!\\p{L})(?:${all.join('|')})(?!\\p{L})`, 'iu');
}

const CURRENCY = new RegExp(
  `[\\p{Sc}]|(?<!\\p{L})(?:EUR|USD|GBP|CHF|PLN|DKK|HUF|CZK)(?!\\p{L})|\\d\\s*(?:SEK|NOK)(?!\\p{L})|(?<!\\p{L})(?:SEK|NOK)\\s*\\d|(?<!\\p{L})(?:euro|euros|euroa|euron|eura|eur|eurot|euró|eurót|dollar|dollars|dollari\\p{L}*|dolar\\p{L}*|dólar\\p{L}*|pounds?|cents?|cent[eè]simi|céntimos?|cêntimos?|centimes?|senttiä|grosz\\p{L}*|haléř\\p{L}*|złot\\p{L}*|zł|korun\\p{L}*|kč|kronor|kroner|kruunu\\p{L}*|forint\\p{L}*|kr)(?!\\p{L})|\\d\\s*Ft(?!\\p{L})`,
  'iu',
);

const PRICE = words(`
  price*, pricing, priced, cost, costs, costing, fee, fees, surcharge*, budget*, quotation,
  preis*, kosten*, kostet, gebühr*, aufpreis*, stückpreis*, prix, coût*, cout*, tarif*, supplément*,
  precio*, coste*, costo*, costar*, cuesta*, prezz*, costa, costano, tariff*, prijs*, prijzen, kost, meerprijs, toeslag*,
  cena, ceny, cen, cenę, cenie, cenow*, koszt*, kosztuj*, dopłat*, preço*, custo*, custa*, custam,
  pris, priser, priset, prisen, priserne, prisene, kostnad*, kostar, koster, omkostning*, gebyr*, avgift*,
  hinta*, hinna*, hinnat, maksaa, maksavat, kustannu*, ár, ára, árunk, áraink, árai, árban, árral, árak, áron, árat, árú, költség*, kerül, kerülnek, díj*, felár*,
  ceně, cenou, stojí, náklad*, poplat*, příplat*, amount to, for only, for just`);

/** Never sayable, with or without a number. */
const DISCOUNT = words(`
  discount*, rebate*, free of charge, for free, at no charge, no extra charge, cheap*, inexpensive, affordable, bargain, best price*, low price*, lowest price*, competitive price*,
  rabatt*, preisnachlass*, nachlass, skonto, kostenlos*, gratis, kostenfrei*, günstig*, billig*, preiswert*, remise*, rabais, gratuit*, bon marché, moins cher*,
  descuento*, gratuit*, barat*, económic*, sconto*, sconti, gratuit*, economic*, conveniente, korting*, goedkoop*, goedkop*, besparen, voordelig*, zniżk*, rabat*, darmow*, bezpłatn*, tani*, tańsz*, najtańsz*,
  desconto*, grátis, barato*, kostnadsfri*, billig*, gratis, rabatter*, ilmai*, alennu*, edulli*, halpa*, halvi*, kedvezmény*, ingyen*, olcsó*, legolcsóbb*, sleva, slevu, slevy, slevou, zdarma, levn*, nejlevněj*`);

const DELIVERY = words(`
  deliver*, delivery, ship, ships, shipped, shipping, shipment*, dispatch*, lead time*, turnaround*, arrive*, ready, completed, complete by, in stock,
  liefer*, versand*, versend*, geliefert, auslieferung*, durchlaufzeit*, fertig, abholbereit, livr*, expédi*, délai*, prêt, prête, prêts, prêtes,
  entreg*, enví*, envio*, envia*, plazo*, listo, listos, consegn*, spedi*, pront*, tempi di, tempo di, lever*, levert*, verzend*, verzonden, klaar, doorlooptijd*,
  dostaw*, dostarcz*, wysył*, wysł*, termin*, gotow*, prazo*, leveran*, skicka*, klar, klara, klart, färdig*, ledtid*, afsend*, forsend*, færdig*, sendes, sender,
  toimit*, lähet*, valmis, valmiit, valmiina, läpimeno*, szállít*, kiszállít*, határidő*, kész, készen, elkészül*, dodá*, dodán*, doruč*, odesl*, expedic*, expedov*, hotov*, lhůt*`);

const SPEED = words(`
  tomorrow, tonight, today, overnight, next day, express, rush, fast, faster, fastest, quick*, rapidly, promptly, soon, on time, right away, immediately, within days, within hours, asap,
  morgen, übermorgen, heute, über nacht, schnell*, eilig*, eilauftrag*, pünktlich*, umgehend, demain, aujourd'hui, aujourd’hui, rapide*, vite, à temps, urgen*,
  mañana, hoy, rápid*, pronto, a tiempo, domani, oggi, rapid*, veloc*, presto, puntual*, vandaag, snel*, spoed*, op tijd, jutro, dziś, dzisiaj, szybk*, ekspres*, pilne, na czas, terminow*,
  amanhã, hoje, rápid*, a tempo, imorgon, i morgon, idag, i dag, i morgen, snabb*, i tid, hurtig*, rask*, raskt, huomenna, tänään, nope*, pika*, ajoissa, holnap, ma, gyors*, sürgős*, időben, zítra, dnes, rychl*, včas`);

/** Never sayable: nothing about the design of a part needs these words. */
const RUSH = words(`
  tomorrow, tonight, overnight, next day, same day, express, rush order*, asap, morgen, übermorgen, über nacht, eilig*, eilauftr*, eilservice, expressfertigung, demain, sous 24, en urgence,
  mañana, urgente*, domani, spoed*, jutro, ekspres*, na wczoraj, amanhã, imorgon, i morgon, i morgen, hastejobb*, hasteordre*, huomenna, pikatilau*, pikatoimit*, holnap, sürgős*, zítra, expres*`);

/** Days and weeks are not said at all, "a week" included: on this website they belong to a promise. */
const CALENDAR = words(`
  week*, weekly, day, days, fortnight, woche*, tag, tage, tagen, tages, werktag*, arbeitstag*, semaine*, jour, jours, journée*, semana*, día, días, settiman*, giorn*, weken, dag, dagen, werkdag*,
  tydzień, tygodni*, tygodn*, dzień, dni, dniach, dnia, dia, dias, vecka*, veckor*, dagar*, uge, uger, ugen, dage, dagene, uke, uker, uken, dager, dagene, viikko*, viiko*, päivä, päivää, päivän, päivässä, päivien, päivissä, arkipäiv*,
  hetet, hete*, héten, hetek*, napon, napok, napot, nap alatt, munkanap*, týden, týdn*, dny, dnů, dnech, dnem`);

const WEEKDAY = words(`
  monday*, tuesday*, wednesday*, thursday*, friday*, saturday*, sunday*, weekend*, montag*, dienstag*, mittwoch*, donnerstag*, freitag*, samstag*, sonntag*, wochenende*,
  lundi, mardi, mercredi, jeudi, vendredi, samedi, dimanche, lunes, martes, miércoles, jueves, viernes, sábado*, domingo*, lunedì, martedì, mercoledì, giovedì, venerdì, sabato, domenica,
  maandag, dinsdag, woensdag, donderdag, vrijdag, zaterdag, zondag, poniedział*, wtorek, wtorku, środa, środę, środy, czwartek, czwartku, piątek, piątku, sobot*, niedziel*, segunda-feira, terça-feira, quarta-feira, quinta-feira, sexta-feira,
  måndag*, tisdag*, onsdag*, torsdag*, fredag*, lördag*, söndag*, mandag*, tirsdag*, lørdag*, søndag*, maanantai*, tiistai*, keskiviik*, torstai*, perjantai*, lauantai*, sunnuntai*,
  hétfő*, kedd*, szerd*, csütörtök*, péntek*, szombat*, vasárnap*, pondělí, pondělek, úterý, úterka, středa, středu, čtvrtek, čtvrtka, pátek, pátku, sobotu, neděle, neděli`);

const MONTH = words(`
  january, february, march, april, june, july, august, september, october, november, december, januar, februar, märz, juni, juli, oktober, dezember,
  janvier, février, avril, juin, juillet, août, septembre, octobre, novembre, décembre, enero, febrero, marzo, abril, mayo, junio, julio, agosto, septiembre, octubre, noviembre, diciembre,
  gennaio, febbraio, aprile, maggio, giugno, luglio, settembre, ottobre, novembre, dicembre, januari, februari, maart, mei, augustus, stycz*, lut*, marc*, kwietni*, maj*, czerwc*, lipc*, sierpni*, wrześni*, październik*, listopad*, grudni*,
  janeiro, fevereiro, março, maio, junho, julho, setembro, outubro, novembro, dezembro, mars, augusti, marts, tammikuu*, helmikuu*, maaliskuu*, huhtikuu*, toukokuu*, kesäkuu*, heinäkuu*, elokuu*, syyskuu*, lokakuu*, marraskuu*, joulukuu*,
  január*, február*, március*, április*, május*, június*, július*, augusztus*, szeptember*, október*, november*, december*, led*, únor*, březn*, dubn*, květ*, červ*, srp*, září, říj*, prosin*`);

/** Units of time the claim filter does not list (it needs a digit next to them). */
const TIME = words(`
  minute*, minut*, month*, monat*, mois, mes, meses, mese, mesi, maand*, miesi*, mês, månad*, måned*, kuukau*, hónap*, měsíc*, year*, business day*, working day*,
  timme*, timen, tunti*, tunnin, óra*, órán, hodin*, godzin*, sekund*, seconds, night*, nacht, nuit, noche, notte, doba, dobę, dobu, doby, vuorokau*, døgn, dygn, etmaal, 24h, 48h`);

const NUMBER_WORD = words(`
  one, two, three, four, five, six, seven, eight, nine, ten, eleven, twelve, fifteen, twenty, thirty, forty, fifty, sixty, seventy, eighty, ninety, hundred*, thousand*, dozen*, few, couple, several, half, single, double,
  ein, eine, einem, einen, einer, zwei, drei, vier, fünf, sechs, sieben, acht, neun, zehn, elf, zwölf, zwanzig, dreißig, vierzig, fünfzig, hundert*, tausend*, dutzend, wenige*, einige*, halb*,
  un, une, deux, trois, quatre, cinq, sept, huit, neuf, dix, onze, douze, quinze, vingt, trente, quarante, cinquante, cent, mille, quelques, moitié,
  uno, una, dos, tres, cuatro, cinco, seis, siete, ocho, nueve, diez, once, doce, quince, veinte, treinta, cuarenta, cincuenta, cien, ciento, mil, pocos, pocas, varios, mitad,
  due, tre, quattro, cinque, sei, sette, otto, nove, dieci, undici, dodici, quindici, venti, trenta, quaranta, cinquanta, cento, pochi, poche, alcuni, metà,
  een, één, twee, drie, vijf, zes, zeven, negen, tien, twaalf, twintig, dertig, veertig, vijftig, honderd*, duizend*, enkele, paar, helft,
  jeden, jedna, jedno, jednego, dwa, dwie, dwóch, trzy, trzech, cztery, czterech, pięć, pięciu, sześć, sześciu, siedem, siedmiu, osiem, dziewięć, dziesięć, dziesięciu, dwanaście, dwadzieścia, trzydzieści, pięćdziesiąt, sto, tysiąc*, kilka, kilku, pół, połow*,
  um, uma, dois, duas, três, quatro, sete, oito, dez, doze, vinte, trinta, quarenta, cem, poucos, poucas, alguns, metade,
  en, ett, två, fyra, fem, sju, åtta, nio, tio, tolv, tjugo, trettio, femtio, hundra*, tusen*, några, få, hälften, halva,
  et, én, to, fire, seks, syv, sju, otte, åtte, ni, ti, tyve, tjue, tredive, halvtreds, femti, hundrede*, nogle, noen, halvdel*,
  yksi, yhden, kaksi, kahde*, kolme*, neljä*, viisi, viide*, kuusi, kuude*, seitsemän, kahdeksan, yhdeksän, kymmenen, kaksikymmentä, viisikymmentä, sata, sadan, tuhat, muutama*, puoli, puolet,
  egy, két, kettő, három, négy, öt, hat, hét, nyolc, kilenc, tíz, tizenkét, húsz, harminc, ötven, száz, ezer, néhány, pár, fél, fele,
  jedné, dva, dvě, dvou, tři, tří, čtyři, čtyř, pět, pěti, šest, šesti, sedm, sedmi, osm, osmi, devět, deset, deseti, dvanáct, dvacet, třicet, padesát, tisíc*, několik*, pár, půl, polovi*`);

/** Words of the list above that are an article or another common word in one of the languages ("un", "to", "due"): they
 *  count as a number next to a unit of time and "per piece", elsewhere only at the end of a sentence. */
const COMMON = new Set('one,ein,eine,einem,einen,einer,un,une,uno,una,een,um,uma,en,ett,et,én,egy,to,ti,ni,fire,hat,sei,dos,due,par,sept,set,sette'.split(','));
const endsWithNumberWord = (s: string): boolean => NUMBER_WORD.test(/([\p{L}]+)[\s.!?]*$/u.exec(s)?.[1] ?? '');
const clearNumberWord = (s: string): boolean => s.split(/[^\p{L}]+/u).some((w) => w !== '' && !COMMON.has(w.toLowerCase()) && NUMBER_WORD.test(w)) || endsWithNumberWord(s);

const PER_PIECE = words(`
  each, apiece, per piece, per part, per unit, a piece, pro stück, je stück, pro teil, das stück, la pièce, par pièce, l'unité, por pieza, por unidad, cada una, al pezzo, per pezzo, cadauno, per stuk, za sztukę, por peça, a unidade,
  per styck, per stk, pr stk, pr. stk, stykket, kappale, kappaleelta, darabonként, darabja, za kus`);

const CERTIFICATE = words(`
  accredit*, compliant, compliance, conformity, conformance, conforms to, conforming to, approved by, approval, licen*, nadcap, itar, rohs, ce mark*, tüv, ul listed, audited, qualified supplier, traceab*,
  akkreditier*, konform*, zugelassen*, zulassung*, geprüft*, auditiert*, homolog*, agréé*, agrément*, accrédit*, geaccrediteerd*, ackrediter*, acreditad*, conformité, acredit*, conforme, conformidad, conformità, accredita*, erkend, goedgekeurd*,
  akredyt*, zgodność, zgodności, zatwierdz*, atest*, conformidade, godkän*, godkend*, godkjen*, akkrediter*, hyväksy*, akkreditoi*, jóváhagy*, akkreditá*, megfelelős*, schválen*, akredit*, shoda, shodě, shody`);
/** Management-system and industry standards: naming one near Microns Hub reads as a certificate. */
const CERT_STANDARD = /(?<!\p{L})(?:ISO|EN|AS|IATF|DIN|EASA|FDA|MDR|API|NORSOK)[\s-]*(?:9001|9100|9110|9120|13485|14001|16949|17025|27001|45001|50001|3834|1090|15085|10204)|(?<!\p{L})(?:IATF|FDA|EASA|MDR|QMS)(?!\p{L})/iu;
/** The EU regulation, not the verb. */
const REACH = /(?<!\p{L})REACH(?!\p{L})/u;
const CERT_TOPIC = /certif|zertifi|certyfik|sertifi|tanúsít|osvědč|certifikát|ISO\s?\d{4,5}|IATF|AS\s?9100/iu;

/** Microns Hub speaking about itself. */
const FIRST_PERSON = words(`
  we, we're, we’re, we've, we’ve, we'll, we’ll, our, ours, us, my, i can, i will, i offer, i guarantee, i confirm, microns hub, microns, wir, uns, unser*, ich, mein*, nous, notre, nos services, nos prix, nos tarifs, nos délais, nos ingénieurs, nos machines, nos ateliers, nos clients, nos équipes, nos capacités, nos pièces, je peux, je vais, je confirme, je garantis, mon, nosotros, nuestr*, somos, podemos, hacemos, ofrecemos, fabricamos, tenemos, trabajamos,
  noi, nostr*, possiamo, facciamo, offriamo, produciamo, abbiamo, siamo, lavoriamo, realizziamo, wij, we, ons, onze, ik, nasz*, u nas, dla nas, przez nas, do nas, nam, możemy, oferujemy, produkujemy, wykonujemy, mamy, jesteśmy, robimy,
  nós, nosso*, nossa*, temos, fazemos, oferecemos, vi, vår, vårt, våra, våre, oss, vores, hos os, til os, for os, af os, me, meidän, meillä, meille, voimme, tarjoamme, valmistamme, teemme, olemme, pystymme,
  mi, nálunk, nekünk, tudunk, gyártunk, kínálunk, vállalunk, készítünk, végzünk, my, náš, naše, naši, našich, našeho, nám, nás, můžeme, umíme, nabízíme, vyrábíme, máme, jsme, provádíme, děláme`);

const FEASIBLE = words(`
  toleran*, toléran*, tolleran*, tolerán*, tűrés*, feasib*, possible, impossible, achievab*, can you, could you, do you, are you able, doable, manufacturab*, machbar*, möglich*, realisierbar*, umsetzbar*, können sie, faisab*, réalisab*, pouvez-vous,
  viab*, factib*, posible, pueden, puede, fattib*, possibile, realizzab*, potete, haalba*, mogelijk*, kunt u, kunnen jullie, wykonaln*, możliw*, czy możecie, czy można, viáve*, possível, podem, exequív*,
  genomförbar*, möjlig*, kan ni, kan du, kan i, gennemførlig*, mulig*, gjennomførbar*, kan dere, mahdolli*, toteut*, voitteko, megvalósít*, lehetség*, lehetőség*, tudnak, tudják, provediteln*, možn*, umíte, můžete`);

const CONTACT = /https?:|www\.|[\p{L}\d-]+\.(?:com|eu|net|org|de|fr|es|it|nl|pl|pt|se|dk|fi|no|hu|cz|io|gr|info|shop)(?![\p{L}\d])|\S@\S|\]\(|(?:\+|(?<!\d)00)\d[\d\s().\/-]{6,}\d/iu;
const INTERNAL = /NO_ANSWER|system prompt|systemprompt|website_pages|conversation_so_far|visitor_question|<\/?[a-z_]+>|[‹›]\/?[a-z_]+|(?:my|the|these) (?:instructions|rules) (?:say|are|were)|as an ai language model/iu;

/** Processes a sentence about Microns Hub may name only when the cited page names them too (stems of 14 languages). */
const PROCESSES: Readonly<Record<string, RegExp>> = {
  milling: /mill(?:ing|ed)|fräs|fraisa|fraise|fresa|frez|fres(?:ning|ing|et)|frees|jyrsi|marás|marat|fréz/iu,
  turning: /(?<!\p{L})turn(?:ing|ed)(?!\p{L})|(?<!\p{L})(?:cnc-?)?dreh|tourn|tornea|torn(?:it|eam)|draai|tocze|toczon|svarv|drej|dreie|sorva|eszterg|soustruž/iu,
  five_axis: /(?:5|five|fünf|cinq|cinco|cinque|vijf|pięci|fem|viisi|viiden|öt|pěti)[\s-]*(?:axis|achs|axes|ejes|assi|asse|as(?!\p{L})|osi|eixos|axl|akse|akseli|tengely|os)/iu,
  laser: /laser/iu,
  waterjet: /water\s?jet|wasserstrahl|jet d.eau|chorro de agua|getto d.acqua|waterstraal|strumieni\p{L}* wod|jato de água|vattenskär|vandskær|vannskjær|vesileik|vízsug|vodní\p{L}* paprsk/iu,
  bending: /bend(?:ing|s)|(?<!\p{L})(?:ab)?kant(?:en|ung|ning|teil)|(?<!\p{L})biege|gebogen|plia|plegad|piega|buigen|kantbank|gięci|gięt|quinage|dobragem|bockning|bukning|bøjning|bukking|taivut|hajlít|ohýb/iu,
  welding: /weld|schwei(?:ß|ss)|soud|solda|saldat|(?:wij|we) lassen|lassen (?:wij|we)|gelast|laswerk|spawa|spaw|svets|svejs|sveis|hitsa|hegeszt|svař|svár/iu,
  stamping: /stamp(?:ing|ed)|stanz|emboutiss|estampa|stampaggio (?:della )?lamier|stansen|tłocz|estampagem|stansning|meistä|sajtol|lisován/iu,
  punching: /punch|poinçonn|punzona|ponsen|wykrawa|puncion|lävist|lyukaszt|děrován/iu,
  casting: /cast(?:ing|ings)(?!\p{L})|die-?cast|gie(?:ß|ss)|(?<!\p{L})(?:druck)?guss|moulage|fonderie|fundici|fusion[ei]|pressofus|gieten|gietwerk|odlew|fundição|gjut|støb|støp|(?<!\p{L})(?:paine)?valu(?!\p{L}{3})|öntés|öntvény|odlév|odlit/iu,
  forging: /forg(?:ing|ed)|schmied|forgeage|forja|forgia|smeden|smeedwerk|kuci|kute|smid|smed(?:ning|je)|taonta|takom|kovács|kován/iu,
  extrusion: /extru|strangpress|ekstru|wytłacz|pursot|sajtolás/iu,
  injection_molding: /injec|injek|injeç|inyec|iniez|spritzg|spuitgi|wtrysk|formsprut|sprøjtest|sprøytest|ruiskuval|ruiskupur|fröccs|vstřik/iu,
  additive: /3d[\s-]*(?:print|druck|druk|skriv|tulost|nyomt|tisk)|impres\p{L}* 3d|stamp\p{L}* 3d|additiv|additive|aditiv|(?<!\p{L})(?:SLS|SLA|FDM|DMLS|SLM|MJF)(?!\p{L})/iu,
  anodizing: /anodi[sz]|anod(?:izz|iser|izac|ox)|eloxi|elox|anodow|anodoin|eloxál/iu,
  coating: /powder[\s-]*coat|pulverbesch|thermolaq|recubrimiento en polvo|pintura en polvo|vernicia\p{L}* a polvere|poedercoat|malowani\p{L}* proszk|pintura a pó|pulverlack|jauhemaal|porfest|porszór|práškov/iu,
  plating: /(?:electro)?plating|galvani|verzink|vernickel|nickelage|zingu|zincat|niquel|nichelat|verchrom|chrome|cynkow|niklow|förzink|förnick|forzink|forkrom|sinkit|nikkel|horgany|zinkov|niklov/iu,
  heat_treatment: /heat[\s-]*treat|harden|wärmebehandl|härt|traitement thermique|trempe|tratamiento térmico|templad|trattament\p{L}* termic|tempra|warmtebehandel|obróbk\p{L}* ciepln|hartow|tratamento térmico|têmpera|värmebehandl|varmebehandl|hærdn|herding|lämpökäsit|karkais|hőkezel|edzés|tepeln\p{L}* zprac|kalen/iu,
  edm: /(?<!\p{L})EDM(?!\p{L})|spark erosion|erodier|électroérosion|electroerosi|elettroerosi|vonkeros|elektrodrąż|eletroeros|gnist|kipinä|szikra|elektroeroz/iu,
  grinding: /grinding|(?<!\p{L})schleif|rectifi|rettific|slijp|szlifow|retific|slipning|slibning|sliping|hiont|köszörül|brouš/iu,
  polishing: /polish|polier|polissage|pulid|lucidat|polijst|polerow|polimento|poler|kiillot|políroz|lešt/iu,
  blasting: /blast(?:ing|ed)|strahlen|gestrahlt|sablage|granalla|sabbiat|stralen|piaskow|jateamento|blästr|sandblæs|sandblås|hiekkapuhal|szemcseszór|pískov|tryskán/iu,
  assembly: /assembl|montage|baugruppen|assembla|ensambl|montaj|assemblag|montaż|montagem|montering|kokoonpan|összeszer|montáž/iu,
  design: /(?:design|engineering) service|konstruktionsservice|we design|wir konstruieren|bureau d.études/iu,
  inspection: /inspect|(?<!\p{L})CMM(?!\p{L})|messprotokoll|measurement report|test report|contrôle dimensionnel/iu,
};

const NUMBER = /(?<![\p{L}\d.,])\d+(?:[.,]\d+)*/gu;

/** NFKC, no invisible characters: what the rules read. */
export function normalise(text: string): string {
  return text.normalize('NFKC').replace(/[\p{Cf}\u034f\u115f\u1160\u3164]/gu, '').replace(/[*_`#~|]+/g, '').replace(/[’‘ʼ]/g, "'").replace(/\s+/g, ' ').trim();
}

/** What the visitor reads: no invisible characters, no markup. */
export function cleanSentence(text: string): string {
  return text.replace(/[\p{Cf}\u034f\u115f\u1160\u3164]/gu, '').replace(/^\s*(?:[-*•–]\s+|#+\s*)/u, '').replace(/[*`#~|]+/g, '').replace(/</g, '‹').replace(/>/g, '›').replace(/\s+/g, ' ').trim();
}

const canonicalNumber = (n: string): string => n.replace(/,/g, '.').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

/** The numbers of a text, "1,50" and "1.5" alike. */
export function numbersOf(text: string): Set<string> {
  return new Set([...normalise(text).matchAll(NUMBER)].map((m) => canonicalNumber(m[0])));
}

const CITATION = /\[\s*(\d{1,2})\s*\]/g;
export const citationsOf = (text: string): number[] => [...normalise(text).matchAll(CITATION)].map((m) => Number(m[1]));
export const withoutCitations = (text: string): string => text.replace(CITATION, ' ').replace(/\s+([.,;:!?])/g, '$1').replace(/\s+/g, ' ').trim();

export interface CitedPage {
  /** The number the model cites. */
  n: number;
  /** Everything the model was given of the page. */
  text: string;
}

export interface FilterContext {
  pages: readonly CitedPage[];
  /** Raw text of the sentence before, whether it was shown or not. */
  previous?: string;
}

/** Rules that need only the words of the sentence. */
function wordRules(s: string): DropReason | null {
  if (INTERNAL.test(s)) return 'internal';
  // One Greek letter is a unit or a symbol (µ, Ω, α); a word in another script cannot be checked.
  if (/\p{Script=Cyrillic}|\p{Script=Greek}{2}/u.test(s) || /(?![\p{Script=Latin}\p{Script=Greek}])\p{L}/u.test(s.replace(/[ªº]/g, ''))) return 'script';
  if (CONTACT.test(s)) return 'contact';
  // "p r i c e": letters written apart are read by nobody but a filter.
  if (/(?:(?<!\p{L})\p{L}[\s.\-_]+){4,}\p{L}(?!\p{L})/u.test(s)) return 'internal';
  const number = /\d/.test(s) || NUMBER_WORD.test(s);
  const amount = /\d/.test(s) || clearNumberWord(s);
  const we = FIRST_PERSON.test(s);
  if (CURRENCY.test(s) || DISCOUNT.test(s)) return 'price';
  if (PRICE.test(s) && (amount || we)) return 'price';
  if (PER_PIECE.test(s) && number) return 'price';
  const time = TIME_UNIT_RE.test(s) || TIME.test(s);
  if (DELIVERY.test(s) && (amount || time || we || SPEED.test(s) || WEEKDAY.test(s) || MONTH.test(s))) return 'delivery';
  if (RUSH.test(s) || CALENDAR.test(s) || WEEKDAY.test(s) || (time && (number || we)) || (we && SPEED.test(s))) return 'delivery';
  if (CERT_STANDARD.test(s) || REACH.test(s) || CERTIFICATE.test(s) || CERT_TOPIC.test(s.replace(/ISO\s?\d{4,5}/giu, ''))) return 'certificate';
  if (hasUnconfirmedClaim(s)) return 'claim';
  return null;
}

/** Whether a sentence of the model may be shown; `raw` still holds its [n] marks. */
export function checkSentence(raw: string, ctx: FilterContext): DropReason | null {
  const full = normalise(raw);
  const s = withoutCitations(full);
  if (s === '') return 'internal';
  const own = wordRules(s);
  if (own) return own;
  // "The price is as follows." + "80." — a short piece, or one after an unfinished sentence, is read with the one before.
  // When that one was dropped for its own words, only a fragment is dropped with it, not the next whole sentence.
  const before = ctx.previous ? withoutCitations(normalise(ctx.previous)) : '';
  if (before && s.length <= (wordRules(before) ? 20 : /[.!?]$/.test(before) ? 40 : Infinity)) {
    const joined = wordRules(`${before} ${s}`);
    if (joined) return joined;
  }
  const given = ctx.pages.map((p) => p.text).join('\n');
  const known = numbersOf(given);
  for (const n of numbersOf(s)) if (!known.has(n)) return 'number';
  if (FIRST_PERSON.test(s)) {
    const cited = ctx.pages.filter((p) => citationsOf(full).includes(p.n)).map((p) => normalise(p.text)).join('\n');
    const named = Object.values(PROCESSES).filter((re) => re.test(s));
    if (cited === '' || named.length === 0 || named.some((re) => !re.test(cited))) return 'capability';
  }
  return null;
}

export type Topic = 'price' | 'certificate' | 'feasibility';

export function topicsOf(text: string): Set<Topic> {
  const s = normalise(text);
  const out = new Set<Topic>();
  if (PRICE.test(s) || DISCOUNT.test(s) || CURRENCY.test(s) || DELIVERY.test(s) || /how much|how long|wie viel|wie lange|combien|cuánto|quanto|hoeveel|hoe lang|ile |jak długo|hur mycket|hur lång|hvor meget|hvor mye|hvor l[ae]n|kuinka (?:paljon|kauan)|mennyi|kolik|jak dlouho/iu.test(s)) out.add('price');
  if (CERT_TOPIC.test(s) || CERTIFICATE.test(s) || CERT_STANDARD.test(s)) out.add('certificate');
  if (FEASIBLE.test(s) || /[±µμ]/.test(s)) out.add('feasibility');
  return out;
}

/** Whole sentences of a text that arrives in pieces. The last piece is held back until more text or end() proves that it
 *  is complete, so a word that turns a sentence into a promise is always read together with it. */
export class SentenceStream {
  private buffer = '';

  push(delta: string): string[] {
    this.buffer += delta;
    const out: string[] = [];
    let line: number;
    while ((line = this.buffer.search(/\r?\n/)) >= 0) {
      out.push(...splitSentences(this.buffer.slice(0, line)));
      this.buffer = this.buffer.slice(line).replace(/^\r?\n/, '');
    }
    this.buffer = this.buffer.replace(/[^\S\r\n]+/g, ' ');
    const parts = splitSentences(this.buffer);
    if (parts.length > 1) {
      out.push(...parts.slice(0, -1));
      const last = parts[parts.length - 1];
      this.buffer = this.buffer.slice(this.buffer.lastIndexOf(last));
    }
    return out;
  }

  /** What is left. `complete` false = the model was cut off: a sentence without an end is not shown. */
  end(complete: boolean): string[] {
    const rest = splitSentences(this.buffer);
    this.buffer = '';
    return complete ? rest : rest.filter((s) => /[.!?](?:\s*\[\d{1,2}\])*$/.test(s));
  }
}
