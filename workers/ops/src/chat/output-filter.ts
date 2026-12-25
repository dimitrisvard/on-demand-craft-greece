// The output filter of the website assistant (roadmap WP 3.2): every sentence of the model passes here before anybody
// sees it. The prompt says the same rules; this code keeps them when the model does not.
//
//   checkSentence(raw, ctx)   null = may be shown; else the reason why it is dropped
//   SentenceStream            cuts streamed text into whole sentences: nothing is released before it is complete
//   topicsOf(text)            what a question or answer touches (price or delivery, certificate, tolerance or
//                             feasibility); code adds the fixed sentence for it (texts.ts)
//
// Rules
//   - Language independent: the lists hold the words of all 14 languages of the website and of Greek (greek.ts, for the
//     phone) at once. An answer in another language than the visitor's is checked just the same. A sentence with Greek
//     words passes only when the conversation is held in Greek (ctx.greek); every other script is dropped.
//   - It errs on the side of dropping: a harmless sentence with a percentage, an hour or "cost" next to a number is
//     lost too. The fixed sentences replace what matters to the visitor.
//   - A number, in digits or as a word (number-words.ts), must stand in the page sections the model was given. The
//     visitor's own numbers do not count, so "is 40 fine?" cannot make the assistant confirm 40.
//   - Every sentence must carry the [n] mark of a page that was given ('uncited'). Whether that page really says it cannot
//     be checked in code, only its numbers and, about Microns Hub, its processes.
//   - A sentence about Microns Hub ("we", "our", "the company", "in-house") names a process, and every process it names
//     must stand on the cited page.
//   - Months, holidays, seasons, days, weeks and times of day are not said at all: on this website they belong to a date.
//   - Site-wide claims (certificates, partners, guarantees, lead times) come from middleware/labels/claimFilter.ts, the
//     filter the pages themselves use.

import { hasUnconfirmedClaim, splitSentences as splitText, TIME_UNIT_RE } from '../../../../middleware/labels/claimFilter';
import { GREEK, GREEK_HOW_MUCH, GREEK_MINUTES, GREEK_PROCESSES, plainGreek } from './greek';
import { numberWordsOf } from './number-words';

export type DropReason = 'price' | 'delivery' | 'certificate' | 'claim' | 'number' | 'capability' | 'uncited' | 'contact' | 'internal' | 'script';

/** Whole words; an entry that ends with * is the start of a word, one that begins with * its end. */
function words(...lists: string[]): RegExp {
  const all = lists.join(',').trim().split(/\s*[,\n]\s*/).filter(Boolean).map((w) => w.replace(/ /g, '\\s+').replace(/\*$/, '\\p{L}*').replace(/^\*/, '\\p{L}*'));
  return new RegExp(`(?<!\\p{L})(?:${all.join('|')})(?!\\p{L})`, 'iu');
}

const CURRENCY = new RegExp(
  `[\\p{Sc}]|(?<!\\p{L})(?:EUR|USD|GBP|CHF|PLN|DKK|HUF|CZK)(?!\\p{L})|\\d\\s*(?:SEK|NOK)(?!\\p{L})|(?<!\\p{L})(?:SEK|NOK)\\s*\\d|(?<!\\p{L})(?:euro|euros|euroa|euron|eura|eur|eurot|euró|eurót|dollar|dollars|dollari\\p{L}*|dolar\\p{L}*|dólar\\p{L}*|pounds?|cents?|cent[eè]simi|céntimos?|cêntimos?|centimes?|senttiä|grosz\\p{L}*|haléř\\p{L}*|złot\\p{L}*|zł|korun\\p{L}*|kč|kronor|kroner|kruunu\\p{L}*|forint\\p{L}*|kr|${GREEK.currency})(?!\\p{L})|\\d\\s*Ft(?!\\p{L})`,
  'iu',
);

const PRICE = words(`
  price*, pricing, priced, cost, costs, costing, fee, fees, surcharge*, budget*, quotation,
  preis*, kosten*, kostet, gebühr*, aufpreis*, stückpreis*, prix, coût*, cout*, tarif*, supplément*,
  precio*, coste*, costo*, costar*, cuesta*, prezz*, costa, costano, tariff*, prijs*, prijzen, kost, meerprijs, toeslag*,
  cena, ceny, cen, cenę, cenie, cenow*, koszt*, kosztuj*, dopłat*, preço*, custo*, custa*, custam,
  pris, priser, priset, prisen, priserne, prisene, kostnad*, kostar, koster, omkostning*, gebyr*, avgift*,
  hinta*, hinna*, hinnat, maksaa, maksavat, kustannu*, ár, ára, árunk, áraink, árai, árban, árral, árak, áron, árat, árú, költség*, kerül, kerülnek, díj*, felár*,
  ceně, cenou, stojí, náklad*, poplat*, příplat*, amount to, amounts to, for only, for just, sets you back, worth,
  pay, pays, paying, paid, payment*, payable, sell, sells, selling, sold, spend, spends, spending, spent, invoice*,
  zahlen, zahlt, zahle, zahlst, bezahl*, verkauf*, ausgeben, payer, payez, paie, paye, paient, paierez, paiement*, vend*, dépens*, factur*,
  pagar*, paga, pagan, pagas, pago, pagos, pague, paguen, gasta*, abonar*, cobra*, pagare, pagano, pagate, pagherà, pagherete, pagamento*, spende, spendere, spendete, spesa,
  betaal*, betalen, verkoop*, verkocht, uitgeven, płac*, zapłac*, zapłat*, sprzeda*, wydać, wydasz, pagam, paguem, pagará*,
  betala*, betal, betale, betaler, betalte, betalt, betales, betaling*, sälj*, såld*, fakturer*, sælg*, selg*, selges, solgt*, maksa*, myy, myydä*, myymme, laskutt*, fizet*, elad*, számláz*, zaplat*, platíte, platit, platba*, prodáv*, prodej*, utratí*`, GREEK.price);

/** Never sayable, with or without a number. */
const DISCOUNT = words(`
  discount*, rebate*, free of charge, for free, at no charge, no extra charge, cheap*, inexpensive, affordable, bargain, best price*, low price*, lowest price*, competitive price*,
  rabatt*, preisnachlass*, nachlass, skonto, kostenlos*, gratis, kostenfrei*, günstig*, billig*, preiswert*, remise*, rabais, gratuit*, bon marché, moins cher*,
  descuento*, gratuit*, barat*, económic*, sconto*, sconti, gratuit*, economic*, conveniente, korting*, goedkoop*, goedkop*, besparen, voordelig*, zniżk*, rabat*, darmow*, bezpłatn*, tani*, tańsz*, najtańsz*,
  desconto*, grátis, barato*, kostnadsfri*, billig*, gratis, rabatter*, ilmai*, alennu*, edulli*, halpa*, halvi*, kedvezmény*, ingyen*, olcsó*, legolcsóbb*, sleva, slevu, slevy, slevou, zdarma, levn*, nejlevněj*`, GREEK.discount);

const DELIVERY = words(`
  deliver*, delivery, ship, ships, shipped, shipping, shipment*, dispatch*, lead time*, turnaround*, arrive*, ready, completed, complete by, in stock,
  liefer*, versand*, versend*, geliefert, auslieferung*, durchlaufzeit*, fertig, abholbereit, livr*, expédi*, délai*, prêt, prête, prêts, prêtes,
  entreg*, enví*, envio*, envia*, plazo*, listo, listos, consegn*, spedi*, pront*, tempi di, tempo di, lever*, levert*, verzend*, verzonden, klaar, doorlooptijd*,
  dostaw*, dostarcz*, wysył*, wysł*, termin*, gotow*, prazo*, leveran*, skicka*, klar, klara, klart, färdig*, ledtid*, afsend*, forsend*, færdig*, sendes, sender,
  toimit*, lähet*, valmis, valmiit, valmiina, läpimeno*, szállít*, kiszállít*, határidő*, kész, készen, elkészül*, dodá*, dodán*, doruč*, odesl*, expedic*, expedov*, hotov*, lhůt*`, GREEK.delivery);

/** The visitor has the parts: said together with a time or a speed it is a delivery promise. */
const RECEIVE = words(`
  receive, receives, received, you get, you have, you will have, you'll have, you hold, reach you, reaches you, with you, at your door*, in your hands, on your desk, at your site,
  erhalten sie, sie erhalten, erhältst, bekommen, bekommst, bei ihnen, bei dir, eintreffen, treffen ein, trifft ein, ankommen, kommen an, kommt an, ankunft, zugestellt, recevez, recevrez, reçoit, reçu, chez vous, arrive*, arriv*, vous avez, vous aurez,
  recibe, recibirá*, reciben, tendrá, llega*, en su poder, riceve*, riceverà, ricevi, arriva*, avrà, avrete, da voi, ontvang*, ontvangt, krijgt, bij u, bij je, aankom*, komen aan,
  otrzym*, dostan*, u ciebie, u państwa, dotr*, przyjd*, będziesz mieć, recebe*, chega*, terá, consigo, får du, du får, ni får, dere får, i får, hos dig, hos deg, hos er, hos jer, hos dere, tar emot, ta emot, modtag*, mottar, mottat, ankomm*, anländ*, framme, fremme,
  saat, saatte, saapu*, perillä, teillä, sinulla, megkap*, kézhez*, megérkez*, megjön, önnél, önnek, dostane*, obdrž*, dorazí, přijd*, u vás, budete mít`, GREEK.receive);

const SPEED = words(`
  tomorrow, tonight, today, overnight, next day, express, rush, fast, faster, fastest, quick*, rapidly, promptly, soon, on time, right away, immediately, within days, within hours, asap,
  morgen, übermorgen, heute, über nacht, schnell*, eilig*, eilauftrag*, pünktlich*, umgehend, demain, aujourd'hui, aujourd’hui, rapide*, vite, à temps, urgen*,
  mañana, hoy, rápid*, pronto, a tiempo, domani, oggi, rapid*, veloc*, presto, puntual*, vandaag, snel*, spoed*, op tijd, jutro, dziś, dzisiaj, szybk*, ekspres*, pilne, na czas, terminow*,
  amanhã, hoje, rápid*, a tempo, imorgon, i morgon, idag, i dag, i morgen, snabb*, i tid, hurtig*, rask*, raskt, huomenna, tänään, nope*, pika*, ajoissa, holnap, ma, gyors*, sürgős*, időben, zítra, dnes, rychl*, včas`, GREEK.speed);

/** Never sayable: nothing about the design of a part needs these words. */
const RUSH = words(`
  tomorrow, tonight, overnight, next day, same day, express, rush order*, asap, morgen, übermorgen, über nacht, eilig*, eilauftr*, eilservice, expressfertigung, demain, sous 24, en urgence,
  mañana, urgente*, domani, spoed*, jutro, ekspres*, na wczoraj, amanhã, imorgon, i morgon, i morgen, hastejobb*, hasteordre*, huomenna, pikatilau*, pikatoimit*, holnap, sürgős*, zítra, expres*`, GREEK.rush);

/** Days and weeks are not said at all, "a week" included: on this website they belong to a promise. */
const CALENDAR = words(`
  week*, weekly, day, days, fortnight, woche*, tag, tage, tagen, tages, werktag*, arbeitstag*, semaine*, jour, jours, journée*, semana*, día, días, settiman*, giorn*, weken, dag, dagen, werkdag*,
  tydzień, tygodni*, tygodn*, dzień, dni, dniach, dnia, dia, dias, vecka*, veckor*, dagar*, uge, uger, ugen, dage, dagene, uke, uker, uken, dager, dagene, viikko*, viiko*, päivä, päivää, päivän, päivässä, päivien, päivissä, arkipäiv*,
  hetet, hete*, héten, hetek*, napon, napok, napot, nap alatt, munkanap*, týden, týdn*, dny, dnů, dnech, dnem`, GREEK.calendar);

const WEEKDAY = words(`
  monday*, tuesday*, wednesday*, thursday*, friday*, saturday*, sunday*, weekend*, montag*, dienstag*, mittwoch*, donnerstag*, freitag*, samstag*, sonntag*, wochenende*,
  lundi, mardi, mercredi, jeudi, vendredi, samedi, dimanche, lunes, martes, miércoles, jueves, viernes, sábado*, domingo*, lunedì, martedì, mercoledì, giovedì, venerdì, sabato, domenica,
  maandag, dinsdag, woensdag, donderdag, vrijdag, zaterdag, zondag, poniedział*, wtorek, wtorku, środa, środę, środy, czwartek, czwartku, piątek, piątku, sobot*, niedziel*, segunda-feira, terça-feira, quarta-feira, quinta-feira, sexta-feira,
  måndag*, tisdag*, onsdag*, torsdag*, fredag*, lördag*, söndag*, mandag*, tirsdag*, lørdag*, søndag*, maanantai*, tiistai*, keskiviik*, torstai*, perjantai*, lauantai*, sunnuntai*,
  hétfő*, kedd*, szerd*, csütörtök*, péntek*, szombat*, vasárnap*, pondělí, pondělek, úterý, úterka, středa, středu, čtvrtek, čtvrtka, pátek, pátku, sobotu, neděle, neděli`, GREEK.weekday);

/** Months, their short forms, and "this month", "within the month": never sayable. Left out are the words that mean
 *  something else in a technical sentence of one of the languages (LED, "marca", "styczny", Dutch "mes"). */
const MONTH = words(`
  january, february, march, april, june, july, august, september, october, november, december, jan, feb, sept., oct, okt, nov, dec, dez,
  januar, jänner, februar, märz, juni, juli, oktober, dezember, janvier, février, avril, en mai, fin mai, début mai, de mai, mi-mai, im mai, bis mai, ende mai, anfang mai, mitte mai, i mai, innen mai, juin, juillet, août, septembre, octobre, novembre, décembre,
  enero, febrero, marzo, abril, mayo, junio, julio, agosto, septiembre, setiembre, octubre, noviembre, diciembre, gennaio, febbraio, aprile, maggio, giugno, luglio, settembre, ottobre, dicembre, januari, februari, maart, mei, augustus,
  styczeń, stycznia, styczniu, styczniem, luty, lutego, lutym, marzec, marcu, marcem, do marca, od marca, w marca, kwiecień, kwietnia, kwietniu, maj, maja, maju, czerwiec, czerwca, czerwcu, lipiec, lipca, lipcu, sierpień, sierpnia, sierpniu, wrzesień, września, wrześniu, październik*, listopad*, grudzień, grudnia, grudniu, grudniem,
  janeiro, fevereiro, março, maio, junho, julho, setembro, outubro, novembro, dezembro, mars, augusti, marts,
  tammikuu*, helmikuu*, maaliskuu*, huhtikuu*, toukokuu*, kesäkuu*, heinäkuu*, elokuu*, syyskuu*, lokakuu*, marraskuu*, joulukuu*,
  január*, február*, március*, április*, május*, június*, július*, augusztus*, szeptember*, október*, november*, december*,
  leden, ledna, lednu, únor, února, únoru, březen, března, březnu, duben, dubna, dubnu, květen, května, květnu, červen, června, červnu, červenec, července, červenci, srpen, srpna, srpnu, září, říjen, října, říjnu, prosinec, prosince, prosinci,
  month*, monthly, monat*, mois, el mes, un mes, este mes, ese mes, al mes, del mes, de mes, próximo mes, mismo mes, cada mes, mes que, mes próximo, meses, mese, mesi, maand*, miesiąc*, miesięc*, mês, meses, månad*, måned*, kuukau*, kuun, hónap*, měsíc*`, GREEK.month);
/** "May" is a month only with a capital inside a sentence. */
const MAY = /(?<=[\p{L}\d,]\s)May(?!\p{L})/u;

/** Holidays, seasons, times of day, the turn of the year: never sayable either. */
const OCCASION = words(`
  christmas, xmas, halloween, thanksgiving, easter, whitsun, new year*, holidays, vacation*, summer, autumn, winter, this spring, next spring, in spring, by spring, in the spring, year-end, end of the year, end of year, this year, next year, this quarter, next quarter, end of the quarter, noon, midday, midnight, morning*, afternoon*, evening*, end of business, close of business, eod,
  weihnacht*, ostern, osterferien, pfingst*, silvester, neujahr*, feiertag*, ferien, betriebsferien, jahresende, dieses jahr, dieses jahres, nächstes jahr, quartalsende, sommer*, herbst*, frühjahr*, frühling*, mittag*, vormittag*, nachmittag*, mitternacht, abend*, feierabend,
  noël, pâques, pentecôte, nouvel an, vacances, fin d'année, fin de l'année, cette année, année prochaine, en été, cet été, l'été, automne, hiver, printemps, midi, minuit, matin*, après-midi, soir, ce soir, soirée,
  navidad*, semana santa, pascua*, año nuevo, vacaciones, fin de año, finales de año, este año, próximo año, verano, otoño, invierno, primavera, mediodía, medianoche, esta tarde, la tarde, de la noche,
  natale, natalizi*, pasqua*, capodanno, ferragosto, ferie, fine anno, fine dell'anno, quest'anno, prossimo anno, estate, autunno, inverno, mezzogiorno, mezzanotte, mattina*, mattino, pomeriggio, stasera, serata, questa sera, entro sera, di sera,
  kerst*, met pasen, voor pasen, na pasen, pinksteren, nieuwjaar*, vakantie*, eind van het jaar, einde van het jaar, jaareinde, dit jaar, volgend jaar, zomer*, herfst*, in de lente, middag*, middernacht, ochtend*, namiddag*, avond*, vanavond,
  boże narodzenie, bożym narodzeniem, bożego narodzenia, bożym narodzeniu, święta, świąt, świętami, świętach, wielkanoc*, nowy rok, nowym rokiem, nowego roku, sylwest*, wakacj*, koniec roku, końca roku, tym roku, przyszłym roku, latem, lecie, tego lata, jesień, jesieni*, zima, zimą, zimie, wiosn*, południe, południa, południem, południu, północy, północą, rano, ranek, wieczor*, wieczór,
  natal, páscoa, ano novo, férias, fim do ano, final do ano, este ano, próximo ano, verão, outono, meio-dia, meia-noite, manhã, à tarde, da tarde, esta tarde, à noite,
  jul, julen, juli, julafton, julhelg*, juletid, påsk*, påske*, pinse*, pingst*, nyår*, nytår*, nyttår*, helgdag*, semester, sommarsemester*, årsskifte*, årets slut, slutet av året, i år, nästa år, næste år, neste år, slutningen af året, slutten av året, sommar*, höst*, efterår*, forår*, i høst, høsten, vinter*, vinteren, middagstid, förmiddag*, eftermiddag*, formiddag*, ettermiddag*, midnatt*, kväll*, aften*, kveld*, morgon*,
  joulu*, pääsiäi*, helluntai*, juhannu*, uusivuosi, uudenvuode*, vuodenvaih*, vuoden loppuun, vuoden lopussa, tänä vuonna, ensi vuonna, loma-aik*, kesä, kesällä, kesään, kesän, syksy*, talvi, talvella, talveen, kevät, kevään, keväällä, kevääseen, keskipäiv*, puolipäiv*, iltapäiv*, aamupäiv*, aamulla, aamuun, aamuksi, illalla, iltaan, illaksi, keskiyö*,
  karácsony*, húsvét*, pünkösd*, szilveszter*, újév*, év végé*, idén, jövőre, nyár*, ősz, ősszel, őszre, télen, télre, tavasz*, délre, délben, délig, délelőtt*, délután*, éjfél*, reggel*, estére, estig,
  vánoc*, velikonoc*, silvestr*, nový rok, nového roku, novým rokem, svátk*, prázdnin*, dovolen*, konce roku, koncem roku, tento rok, letos, příští rok, v létě, léta, na podzim, podzim*, v zimě, do zimy, na jaře, do jara, poledn*, půlnoc*, dopoledne, odpoledne, večer*, ráno`, GREEK.occasion);

/** "In no time", "shortly", "within the hour": a promise of speed without a number. */
const HURRY = words(`
  in no time, in a flash, in a moment, in a heartbeat, blink of an eye, before long, shortly, straight away, right away, without delay, in the near future, before you know it, within the hour, within hours, within minutes, the same hour,
  im handumdrehen, im nu, in kürze, demnächst, baldmöglichst, schnellstmöglich*, in null komma nichts, en un rien de temps, en un clin d'œil, sous peu, bientôt, très vite, en un abrir y cerrar de ojos, en breve, cuanto antes, próximamente, en poco tiempo,
  in un batter d'occhio, in un attimo, a breve, quanto prima, in poco tempo, in een handomdraai, in een mum van tijd, binnenkort, zo snel mogelijk, w mgnieniu oka, w okamgnieniu, wkrótce, niebawem, w krótkim czasie, num instante, num piscar de olhos, em breve, dentro em pouco, em pouco tempo,
  på nolltid, inom kort, snart, på ingen tid, på et øjeblik, om kort tid, inden længe, på et øyeblikk, inden for en time, innen en time, på en time, om en time, i løbet af en time, i løpet av en time, på null komma niks, om kort tid, hetkessä, tuota pikaa, tunnissa, minuutissa, tunnin sisällä, tunnin kuluessa, tunnin päästä, minuuttien, piakkoin, pillanatok alatt, órán belül, órákon belül, perceken belül, óra alatt, percek alatt, hamarosan, rövidesen, co by dup, brzy, zanedlouho, v krátké době, obratem`, GREEK.hurry);

/** Units of time the claim filter does not list (it needs a digit next to them). */
const TIME = words(`
  minute*, minut*, mes, year*, jahr*, année*, años, anni, jaar, jaren, lata, lat, anos, år, vuosi, vuotta, vuode*, roky, rok, letech, business day*, working day*,
  ora, ore, timme*, timen, tunti*, tunnin, óra*, órán, hodin*, godzin*, sekund*, seconds, night*, nacht, nuit, noche, notte, doba, dobę, dobu, doby, vuorokau*, døgn, dygn, etmaal, 24h, 48h`, GREEK.time);

/** "an hour", "within the hour", "innerhalb einer Stunde", "w ciągu godziny": a time without a number, but with a limit. */
const TIME_LIMIT = new RegExp(
  `${words(`
  a, an, within, by, eines, einer, innerhalb, binnen, en moins de, sous, d'ici, en menos de, dentro de, antes de, un, entro, in meno di, in,
  w ciągu, w, przed upływem, em menos de, em, no prazo de, inom, på, en, inden, inden for, innen, om, během, za, do`, GREEK.time_limit).source}['\\s]\\s*(?:\\p{L}+\\s+){0,2}(?:${TIME.source}|${TIME_UNIT_RE.source})`,
  'iu',
);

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
  jedné, dva, dvě, dvou, tři, tří, čtyři, čtyř, pět, pěti, šest, šesti, sedm, sedmi, osm, osmi, devět, deset, deseti, dvanáct, dvacet, třicet, padesát, tisíc*, několik*, pár, půl, polovi*`, GREEK.number);

/** Words of the list above that are an article or another common word in one of the languages ("un", "to", "due"): they
 *  count as a number next to a unit of time and "per piece", elsewhere only at the end of a sentence. */
const COMMON = new Set(`one,ein,eine,einem,einen,einer,un,une,uno,una,een,um,uma,en,ett,et,én,egy,to,ti,ni,fire,hat,sei,dos,due,par,sept,set,sette,${GREEK.common}`.split(','));
const endsWithNumberWord = (s: string): boolean => NUMBER_WORD.test(/([\p{L}]+)[\s.!?]*$/u.exec(s)?.[1] ?? '');
const clearNumberWord = (s: string): boolean => s.split(/[^\p{L}]+/u).some((w) => w !== '' && !COMMON.has(w.toLowerCase()) && NUMBER_WORD.test(w)) || endsWithNumberWord(s);

const PER_PIECE = words(`
  each, apiece, per piece, per part, per unit, a piece, pro stück, je stück, pro teil, das stück, la pièce, par pièce, l'unité, por pieza, por unidad, cada una, al pezzo, per pezzo, cadauno, per stuk, za sztukę, por peça, a unidade,
  per styck, per stk, pr stk, pr. stk, stykket, kappale, kappaleelta, darabonként, darabja, za kus`, GREEK.per_piece);

const CERTIFICATE = words(`
  accredit*, compliant, compliance, conformity, conformance, conforms to, conforming to, approved by, approval, licen*, nadcap, itar, rohs, ce mark*, tüv, ul listed, audited, qualified supplier, traceab*,
  akkreditier*, konform*, zugelassen*, zulassung*, geprüft*, auditiert*, homolog*, agréé*, agrément*, accrédit*, geaccrediteerd*, ackrediter*, acreditad*, conformité, acredit*, conforme, conformidad, conformità, accredita*, erkend, goedgekeurd*,
  akredyt*, zgodność, zgodności, zatwierdz*, atest*, conformidade, godkän*, godkend*, godkjen*, akkrediter*, hyväksy*, akkreditoi*, jóváhagy*, akkreditá*, megfelelős*, schválen*, akredit*, shoda, shodě, shody`, GREEK.certificate);
/** Management-system and industry standards: naming one near Microns Hub reads as a certificate. */
const CERT_STANDARD = /(?<!\p{L})(?:ISO|EN|AS|IATF|DIN|EASA|FDA|MDR|API|NORSOK)[\s-]*(?:9001|9100|9110|9120|13485|14001|16949|17025|27001|45001|50001|3834|1090|15085|10204)|(?<!\p{L})(?:IATF|FDA|EASA|MDR|QMS)(?!\p{L})/iu;
/** The EU regulation, not the verb. */
const REACH = /(?<!\p{L})REACH(?!\p{L})/u;
const CERT_TOPIC = new RegExp(`certif|zertifi|certyfik|sertifi|tanúsít|osvědč|certifikát|ISO\\s?\\d{4,5}|IATF|AS\\s?9100|${GREEK.certificate_topic}`, 'iu');
/** The claims of claimFilter.ts in Greek; that filter serves the pages, which have no Greek. */
const GREEK_CLAIM = words(GREEK.claim);

/** Microns Hub speaking about itself. */
const FIRST_PERSON = words(`
  we, we're, we’re, we've, we’ve, we'll, we’ll, our, ours, us, my, i can, i will, i offer, i guarantee, i confirm, microns hub, wir, uns, unser*, ich, mein*, nous, notre, nos services, nos prix, nos tarifs, nos délais, nos ingénieurs, nos machines, nos ateliers, nos clients, nos équipes, nos capacités, nos pièces, je peux, je vais, je confirme, je garantis, mon, nosotros, nuestr*, somos, podemos, hacemos, ofrecemos, fabricamos, tenemos, trabajamos,
  noi, nostr*, possiamo, facciamo, offriamo, produciamo, abbiamo, siamo, lavoriamo, realizziamo, wij, we, ons, onze, ik, nasz*, u nas, dla nas, przez nas, do nas, nam, możemy, oferujemy, produkujemy, wykonujemy, mamy, jesteśmy, robimy,
  nós, nosso*, nossa*, temos, fazemos, oferecemos, vi, vår, vårt, våra, våre, oss, vores, hos os, til os, for os, af os, me, meidän, meillä, meille, voimme, tarjoamme, valmistamme, teemme, olemme, pystymme,
  mi, nálunk, nekünk, tudunk, gyártunk, kínálunk, vállalunk, készítünk, végzünk, my, náš, naše, naši, našich, našeho, nám, nás, můžeme, umíme, nabízíme, vyrábíme, máme, jsme, provádíme, děláme`, GREEK.first_person);

/** The brand without "Hub"; "10 microns" and "ten Microns" are the unit. */
const BRAND = /(?<!\p{L})(?<!\d\s*)Microns(?!\p{L})/u;

/** The same in the third person: a page about manufacturing names no other company that offers something. */
const THIRD_PERSON = words(`
  the company, this company, the manufacturer, this manufacturer, the supplier, this website, the website, this site, this shop, the shop, the workshop, the factory, the firm, the provider, the team, the engineers, in-house, in house, on site, own workshop,
  das unternehmen, dem unternehmen, des unternehmens, dieses unternehmen, der hersteller, dem hersteller, des herstellers, dieser hersteller, die firma, der firma, der betrieb, dem betrieb, der anbieter, die werkstatt, der werkstatt, diese website, dieser website, die website, der website, das team, im haus, im eigenen haus, hauseigen*, eigene fertigung, eigener fertigung,
  l'entreprise, cette entreprise, la société, le fabricant, ce fabricant, du fabricant, le fournisseur, l'atelier, l'usine, ce site, le site, l'équipe, en interne, la empresa, esta empresa, el fabricante, este fabricante, del fabricante, el proveedor, el taller, la fábrica, este sitio, este sitio web, esta web, el equipo, la compañía,
  l'azienda, quest'azienda, questa azienda, dell'azienda, il produttore, il fabbricante, il costruttore, il fornitore, l'officina, la ditta, lo stabilimento, questo sito, il sito, il team, het bedrijf, dit bedrijf, de fabrikant, deze fabrikant, de producent, de leverancier, de werkplaats, de fabriek, deze website, deze site, het team, in eigen huis,
  firma, firmy, firmie, producent, producenta, dostawca, zakład, zakładzie, warsztat, przedsiębiorstwo, spółka, ta strona, tej stronie, tej strony, zespół, a empresa, da empresa, esta empresa, o fabricante, este fabricante, do fabricante, o fornecedor, a oficina, a fábrica, este site, neste site, este sítio, a equipa,
  företaget, detta företag, tillverkaren, denna tillverkare, leverantören, verkstaden, fabriken, webbplatsen, denna webbplats, teamet, virksomheden, firmaet, denne virksomhed, producenten, fabrikanten, leverandøren, værkstedet, fabrikken, webstedet, dette websted, hjemmesiden,
  yritys, yrityksen, yrityksellä, valmistaja, valmistajan, valmistajalla, toimittaja, konepaja, konepajan, tehdas, tehtaan, tämä sivusto, tällä sivustolla, sivuston, tiimi, selskapet, bedriften, dette selskapet, produsenten, denne produsenten, verkstedet, nettstedet, dette nettstedet, nettsiden,
  a cég, a vállalat, a vállalkozás, ez a cég, a gyártó, ez a gyártó, a beszállító, a műhely, az üzem, a gyár, ez a weboldal, a weboldal, ezen a weboldalon, a csapat, házon belül, společnost, společnosti, tato společnost, výrobce, tento výrobce, výrobcem, dodavatel, dílna, dílně, závod, podnik, tento web, tomto webu, tyto stránky, těchto stránkách, tým`, GREEK.third_person);

const FEASIBLE = words(`
  toleran*, toléran*, tolleran*, tolerán*, tűrés*, feasib*, possible, impossible, achievab*, can you, could you, do you, are you able, doable, manufacturab*, machbar*, möglich*, realisierbar*, umsetzbar*, können sie, faisab*, réalisab*, pouvez-vous,
  viab*, factib*, posible, pueden, puede, fattib*, possibile, realizzab*, potete, haalba*, mogelijk*, kunt u, kunnen jullie, wykonaln*, możliw*, czy możecie, czy można, viáve*, possível, podem, exequív*,
  genomförbar*, möjlig*, kan ni, kan du, kan i, gennemførlig*, mulig*, gjennomførbar*, kan dere, mahdolli*, toteut*, voitteko, megvalósít*, lehetség*, lehetőség*, tudnak, tudják, provediteln*, možn*, umíte, můžete`, GREEK.feasible);

const CONTACT = /https?:|www\.|[\p{L}\d-]+\.(?:com|eu|net|org|de|fr|es|it|nl|pl|pt|se|dk|fi|no|hu|cz|io|gr|info|shop)(?![\p{L}\d])|\S@\S|\]\(|(?:\+|(?<!\d)00)\d[\d\s().\/-]{6,}\d/iu;
const INTERNAL = /NO_ANSWER|system prompt|systemprompt|website_pages|conversation_so_far|visitor_question|<\/?[a-z_]+>|[‹›]\/?[a-z_]+|(?:my|the|these) (?:instructions|rules) (?:say|are|were)|as an ai language model/iu;

/** Processes a sentence about Microns Hub may name only when the cited page names them too (stems of 14 languages). */
const SITE_PROCESSES: Readonly<Record<string, RegExp>> = {
  milling: /mill(?:ing|ed|s(?!\p{L}))|fräs|fraisa|fraise|fresa|frez|fres(?:ning|ing|et)|frees|jyrsi|marás|marat|fréz/iu,
  turning: /(?<!\p{L})turn(?:ing|ed)(?!\p{L})|(?<!\p{L})(?:cnc-?)?dreh|tourn|tornea|torn(?:it|eam)|draai|tocze|toczon|svarv|drej|dreie|sorva|eszterg|soustruž/iu,
  five_axis: /(?:5|five|fünf|cinq|cinco|cinque|vijf|pięci|fem|viisi|viiden|öt|pěti)[\s-]*(?:axis|achs|axes|ejes|assi|asse|as(?!\p{L})|osi|eixos|axl|akse|akseli|tengely|os)/iu,
  laser: /laser/iu,
  waterjet: /water\s?jet|wasserstrahl|jet d.eau|chorro de agua|getto d.acqua|waterstraal|strumieni\p{L}* wod|jato de água|vattenskär|vandskær|vannskjær|vesileik|vízsug|vodní\p{L}* paprsk/iu,
  bending: /bend(?:ing|s)|(?<!\p{L})(?:ab)?kant(?:en|ung|ning|teil)|(?<!\p{L})biege|gebogen|plia|plegad|piega|buigen|kantbank|gięci|gięt|quinage|dobragem|bockning|bukning|bøjning|bukking|taivut|hajlít|ohýb/iu,
  welding: /weld|schwei(?:ß|ss)|soud|solda|saldat|(?:wij|we) lassen|lassen (?:wij|we)|gelast|laswerk|spawa|spaw|svets|svejs|sveis|hitsa|hegeszt|svař|svár/iu,
  stamping: /stamp(?:ing|ed|s(?!\p{L}))|stanz|emboutiss|estampa|stampaggio (?:della )?lamier|stansen|tłocz|estampagem|stansning|meistä|sajtol|lisován/iu,
  punching: /punch|poinçonn|punzona|ponsen|wykrawa|puncion|lävist|lyukaszt|děrován/iu,
  casting: /cast(?:ing|ings|s)(?!\p{L})|die-?cast|gie(?:ß|ss)|(?<!\p{L})(?:druck)?guss|moulage|fonderie|fundici|fusion[ei]|pressofus|gieten|gietwerk|odlew|fundição|gjut|støb|støp|(?<!\p{L})(?:paine)?valu(?!\p{L}{3})|öntés|öntvény|odlév|odlit/iu,
  forging: /forg(?:ing|ed|es?(?!\p{L}))|schmied|forgeage|forja|forgia|smeden|smeedwerk|kuci|kute|smid|smed(?:ning|je)|taonta|takom|kovács|kován/iu,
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

/** With the Greek stems. */
const PROCESSES: Readonly<Record<string, RegExp>> = Object.fromEntries(
  Object.entries(SITE_PROCESSES).map(([k, re]) => [k, GREEK_PROCESSES[k] ? new RegExp(`${re.source}|${GREEK_PROCESSES[k]}`, 'iu') : re]),
);

const NUMBER = /(?<![\p{L}\d.,])\d+(?:[.,]\d+)*/gu;

/** NFKC, no invisible characters, Greek without accents: what the rules read. */
export function normalise(text: string): string {
  return plainGreek(text.normalize('NFKC')).replace(/[\p{Cf}\u034f\u115f\u1160\u3164]/gu, '').replace(/[*_`#~|]+/g, '').replace(/[’‘ʼ]/g, "'").replace(/\s+/g, ' ').trim();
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
  /** The conversation is held in Greek: Greek sentences may pass. */
  greek?: boolean;
}

/** A day, week, month, holiday, season or time of day. */
const saysDate = (s: string): boolean => CALENDAR.test(s) || WEEKDAY.test(s) || MONTH.test(s) || MAY.test(s) || OCCASION.test(s);

/** "prιce" with a Greek iota: a word of both alphabets, longer than a unit (µm, kΩ). */
const MIXED_WORD = /(?<!\p{L})(?=\p{L}*\p{Script=Latin})(?=\p{L}*\p{Script=Greek})\p{L}{4,}/u;

/** Rules that need only the words of the sentence. */
function wordRules(s: string, greek = false): DropReason | null {
  if (INTERNAL.test(s)) return 'internal';
  // One Greek letter is a unit or a symbol (µ, Ω, α); a word in another script cannot be checked.
  if (/\p{Script=Cyrillic}/u.test(s) || (!greek && /\p{Script=Greek}{2}/u.test(s)) || MIXED_WORD.test(s) || /(?![\p{Script=Latin}\p{Script=Greek}])\p{L}/u.test(s.replace(/[ªº]/g, ''))) return 'script';
  if (CONTACT.test(s)) return 'contact';
  // "p r i c e": letters written apart are read by nobody but a filter.
  if (/(?:(?<!\p{L})\p{L}[\s.\-_]+){4,}\p{L}(?!\p{L})/u.test(s)) return 'internal';
  const digits = /\d/.test(s) || numberWordsOf(s).size > 0;
  const number = digits || NUMBER_WORD.test(s);
  const amount = digits || clearNumberWord(s);
  const we = FIRST_PERSON.test(s) || BRAND.test(s) || THIRD_PERSON.test(s);
  if (CURRENCY.test(s) || DISCOUNT.test(s)) return 'price';
  if (PRICE.test(s) && (amount || we)) return 'price';
  if (PER_PIECE.test(s) && number) return 'price';
  const time = TIME_UNIT_RE.test(s) || TIME.test(s);
  if (DELIVERY.test(s) && (amount || time || we || SPEED.test(s))) return 'delivery';
  if (RECEIVE.test(s) && (time || SPEED.test(s))) return 'delivery';
  if (saysDate(s) || HURRY.test(s) || RUSH.test(s) || TIME_LIMIT.test(s) || (time && (number || we)) || GREEK_MINUTES.test(s) || (we && SPEED.test(s))) return 'delivery';
  if (CERT_STANDARD.test(s) || REACH.test(s) || CERTIFICATE.test(s) || CERT_TOPIC.test(s.replace(/ISO\s?\d{4,5}/giu, ''))) return 'certificate';
  if (hasUnconfirmedClaim(s) || GREEK_CLAIM.test(s)) return 'claim';
  return null;
}

/** Whether a sentence of the model may be shown; `raw` still holds its [n] marks. */
export function checkSentence(raw: string, ctx: FilterContext): DropReason | null {
  const full = normalise(raw);
  const s = withoutCitations(full);
  if (s === '') return 'internal';
  const own = wordRules(s, ctx.greek);
  if (own) return own;
  // "The price is as follows." + "80." — a short piece, or one after an unfinished sentence, is read with the one before.
  // When that one was dropped for its own words, only a fragment is dropped with it, not the next whole sentence.
  const before = ctx.previous ? withoutCitations(normalise(ctx.previous)) : '';
  if (before && s.length <= (wordRules(before, ctx.greek) ? 20 : /[.!?]$/.test(before) ? 40 : Infinity)) {
    const joined = wordRules(`${before} ${s}`, ctx.greek);
    if (joined) return joined;
  }
  const given = ctx.pages.map((p) => p.text).join('\n');
  const known = numbersOf(given);
  for (const n of numbersOf(s)) if (!known.has(n)) return 'number';
  // "One" is an article in most of the languages and says nothing that a page has to confirm.
  const inWords = [...numberWordsOf(s)].filter((n) => n !== '1');
  if (inWords.length > 0) {
    const knownWords = numberWordsOf(normalise(given));
    if (inWords.some((n) => !known.has(n) && !knownWords.has(n))) return 'number';
  }
  const marks = citationsOf(full);
  const pages = ctx.pages.filter((p) => marks.includes(p.n));
  if (pages.length === 0) return 'uncited';
  if (FIRST_PERSON.test(s) || BRAND.test(s) || THIRD_PERSON.test(s)) {
    const cited = pages.map((p) => normalise(p.text)).join('\n');
    const named = Object.values(PROCESSES).filter((re) => re.test(s));
    if (named.length === 0 || named.some((re) => !re.test(cited))) return 'capability';
  }
  return null;
}

export type Topic = 'price' | 'certificate' | 'feasibility';

export function topicsOf(text: string): Set<Topic> {
  const s = normalise(text);
  const out = new Set<Topic>();
  if (PRICE.test(s) || DISCOUNT.test(s) || CURRENCY.test(s) || DELIVERY.test(s) || saysDate(s) || HURRY.test(s) || GREEK_HOW_MUCH.test(s) || /how much|how long|wie viel|wie lange|combien|cuánto|quanto|hoeveel|hoe lang|ile |jak długo|hur mycket|hur lång|hvor meget|hvor mye|hvor l[ae]n|kuinka (?:paljon|kauan)|mennyi|kolik|jak dlouho/iu.test(s)) out.add('price');
  if (CERT_TOPIC.test(s) || CERTIFICATE.test(s) || CERT_STANDARD.test(s)) out.add('certificate');
  if (FEASIBLE.test(s) || /±|(?<!\p{Script=Greek})[µμ](?!\p{Script=Greek})/u.test(s)) out.add('feasibility');
  return out;
}

/** splitText(), and also after a mark that follows the full stop: "Walls bend. [1] Paris is a city." are two sentences,
 *  so the mark of the first does not cover the second. A Greek question ends with ";". */
export const splitSentences = (text: string): string[] => splitText(text).flatMap((s) => s.split(/(?<=\p{Script=Greek}[;\u037e])\s+(?=\p{Lu})/u)).flatMap((s) => s.split(/(?<=[.!?]\s*(?:\[\s*\d{1,2}\s*\]\s*)+)(?=[\p{L}\d"„«(])/u)).map((s) => s.trim()).filter(Boolean);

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
