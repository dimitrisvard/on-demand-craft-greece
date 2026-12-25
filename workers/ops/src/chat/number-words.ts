// Numbers written as words, in the 14 languages of the website and in Greek, for the output filter (output-filter.ts): "forty-five",
// "fünfundvierzig", "quarantacinque" and "czterdzieści pięć" are 45, so they can be compared with the digits of a page.
//
//   numberWordsOf(text)   the values of the number words of a text, as strings of digits
//
// Rules
//   - A word is a number only when all of it is made of the words below ("fortify" is none). Words that follow each other
//     are added up only from the larger to the smaller one ("twenty five", "cuarenta y cinco"), so "two or three" is two.
//   - Words that mean something else in another of the languages ("once", "sei", "hat", articles) count only as a part of
//     a longer number; "ten", a pronoun in Polish and Czech, also as the last word of the text.
//   - Greek words are read and written here without accents (greek.ts), with σ at the end of a word as well.
//   - Not covered: vague amounts ("a few", "hundreds of"), ordinals and halves.

import { plainGreek } from './greek';

const LIST = `
1 one ein eins einund un uno una een één um uma ett én egy jeden jedna jedno yksi ενα ενασ εναν ενοσ μια μιασ
2 two zwei deux dos due twee dwa dwie dwóch dois duas två to kaksi kahden kahdessa két kettő dva dvě dvou δυο
3 three drei trois tres tre drie trzy trzech três kolme kolmen kolmessa három tři tří τρια τρεισ τριων
4 four vier quatre cuatro quattro cztery czterech quatro fyra fire neljä neljän neljässä négy čtyři čtyř τεσσερα τεσσερισ τεσσαρων
5 five fünf cinq cinco cinque vijf pięć pięciu fem viisi viiden viidessä öt pět pěti πεντε
6 six sechs seis sei zes sześć sześciu sex seks kuusi kuuden kuudessa hat šest šesti εξι
7 seven sieben sept siete sette zeven siedem siedmiu sete sju syv seitsemän hét sedm sedmi επτα εφτα
8 eight acht huit ocho otto osiem ośmiu oito åtta otte åtte kahdeksan nyolc osm osmi οκτω οχτω
9 nine neun neuf nueve nove negen dziewięć dziewięciu nio ni yhdeksän kilenc devět devíti εννεα εννια
10 ten zehn dix diez dieci tien dziesięć dziesięciu dez tio ti kymmenen kymmenessä tíz deset deseti δεκα
11 eleven elf onze once undici jedenaście jedenastu elva elleve yksitoista tizenegy jedenáct jedenácti εντεκα ενδεκα
12 twelve zwölf douze doce dodici twaalf dwanaście dwunastu doze tolv kaksitoista tizenkét tizenkettő dvanáct dvanácti dozen dutzend douzaine docena dozzina dozijn tuzin dúzia dussin dusin tusina tucat tucet δωδεκα ντουζινα
13 thirteen dreizehn treize trece tredici dertien trzynaście treze tretton tretten kolmetoista tizenhárom třináct
14 fourteen vierzehn quatorze catorce quattordici veertien czternaście catorze fjorton fjorten neljätoista tizennégy čtrnáct
15 fifteen fünfzehn quinze quince quindici vijftien piętnaście piętnastu femton femten viisitoista tizenöt patnáct patnácti
16 sixteen sechzehn seize dieciséis sedici zestien szesnaście dezasseis sexton seksten kuusitoista tizenhat šestnáct
17 seventeen siebzehn diecisiete diciassette zeventien siedemnaście dezassete sjutton sytten seitsemäntoista tizenhét sedmnáct
18 eighteen achtzehn dieciocho diciotto achttien osiemnaście dezoito arton atten kahdeksantoista tizennyolc osmnáct
19 nineteen neunzehn diecinueve diciannove negentien dziewiętnaście dezenove dezanove nitton nitten yhdeksäntoista tizenkilenc devatenáct
20 twenty zwanzig vingt veinte veinti venti vent twintig dwadzieścia dwudziestu vinte tjugo tyve tjue kaksikymmentä kahdenkymmenen húsz huszon dvacet dvaceti εικοσι
30 thirty dreißig dreissig trente treinta trenta trent dertig trzydzieści trzydziestu trinta trettio tredive tretti kolmekymmentä harminc třicet třiceti τριαντα
40 forty vierzig quarante cuarenta quaranta quarant veertig czterdzieści czterdziestu quarenta fyrtio fyrre førti neljäkymmentä negyven čtyřicet čtyřiceti σαραντα
50 fifty fünfzig cinquante cincuenta cinquanta cinquant vijftig pięćdziesiąt pięćdziesięciu cinquenta femtio halvtreds femti viisikymmentä ötven padesát padesáti πενηντα
60 sixty sechzig soixante sesenta sessanta sessant zestig sześćdziesiąt sessenta sextio tres seksti kuusikymmentä hatvan šedesát εξηντα
70 seventy siebzig setenta settanta settant zeventig siedemdziesiąt sjuttio halvfjerds sytti seitsemänkymmentä hetven sedmdesát εβδομηντα
80 eighty achtzig quatrevingt quatrevingts ochenta ottanta ottant tachtig osiemdziesiąt oitenta åttio firs åtti kahdeksankymmentä nyolcvan osmdesát ογδοντα
90 ninety neunzig noventa novanta novant negentig dziewięćdziesiąt nittio halvfems nitti yhdeksänkymmentä kilencven devadesát ενενηντα
100 hundred hundert cent cien ciento cento honderd sto cem hundra hundrede hundre sata sadan száz εκατο εκατον
200 doscientos duzentos dwieście dvěstě διακοσια διακοσιεσ διακοσιοι διακοσιων διακοσιουσ
300 trescientos trezentos trzysta τριακοσια τριακοσιεσ τριακοσιοι τριακοσιων τριακοσιουσ
500 quinientos quinhentos pięćset πεντακοσια πεντακοσιεσ πεντακοσιοι πεντακοσιων πεντακοσιουσ
400 τετρακοσια τετρακοσιεσ τετρακοσιοι τετρακοσιων τετρακοσιουσ
600 εξακοσια εξακοσιεσ εξακοσιοι εξακοσιων εξακοσιουσ
700 επτακοσια επτακοσιεσ επτακοσιοι επτακοσιων επτακοσιουσ εφτακοσια εφτακοσιεσ εφτακοσιοι εφτακοσιων εφτακοσιουσ
800 οκτακοσια οκτακοσιεσ οκτακοσιοι οκτακοσιων οκτακοσιουσ οχτακοσια οχτακοσιεσ οχτακοσιοι οχτακοσιων οχτακοσιουσ
900 εννιακοσια εννιακοσιεσ εννιακοσιοι εννιακοσιων εννιακοσιουσ εννεακοσια εννεακοσιεσ εννεακοσιοι εννεακοσιων εννεακοσιουσ
1000 thousand tausend mille mil duizend tysiąc tusen tusind tuhat ezer tisíc χιλια χιλιεσ χιλιαδεσ χιλιαδων`;

const ATOMS = new Map<string, number>();
for (const line of LIST.trim().split('\n')) {
  const [value, ...list] = line.trim().split(/\s+/);
  // "tres" is Spanish 3 and Danish 60; the first line wins.
  for (const w of list) if (!ATOMS.has(w)) ATOMS.set(w, Number(value));
}
const LONGEST = Math.max(...[...ATOMS.keys()].map((w) => w.length));
/** Between the parts of one word: "fünfundvierzig", "vijfentwintig", "tweeëntwintig", "toogtyve". */
const LINKS = ['und', 'en', 'ën', 'og'];
/** Between two words: "cuarenta y cinco", "quarenta e cinco", "vingt et un", "one hundred and five". */
const JOINERS = new Set(['y', 'e', 'et', 'og', 'och', 'and', 'und', 'en', 'i', 'a']);
/** Another word in one of the languages: no number when it stands alone. */
const AMBIGUOUS = new Set(('one,ein,eins,un,uno,una,een,um,uma,ett,én,egy,to,ti,ni,fire,hat,sei,due,sete,ten,once,sex,seize,cent,mil,vent,hét,ενα,ενασ,εναν,ενοσ,μια,μιασ').split(','));

/** The parts of one word, or null when a rest is no number. */
function parts(word: string): number[] | null {
  const whole = ATOMS.get(word);
  if (whole !== undefined) return [whole];
  const seen = new Map<number, number[] | null>();
  const from = (i: number): number[] | null => {
    if (i === word.length) return [];
    const known = seen.get(i);
    if (known !== undefined) return known;
    seen.set(i, null);
    const starts = i === 0 ? [i] : [i, ...LINKS.filter((l) => word.startsWith(l, i)).map((l) => i + l.length)];
    for (const s of starts) {
      for (let n = Math.min(LONGEST, word.length - s); n >= 2; n--) {
        const v = ATOMS.get(word.slice(s, s + n));
        const rest = v === undefined ? null : from(s + n);
        if (v !== undefined && rest) {
          seen.set(i, [v, ...rest]);
          return [v, ...rest];
        }
      }
    }
    return null;
  };
  const found = from(0);
  // "toto", "nini": two units are no number. A compound holds a ten or more.
  return found && found.some((v) => v >= 10) ? found : null;
}

/** [2, 100, 5, 40] = 245. */
function valueOf(list: readonly number[]): number {
  let total = 0;
  let group = 0;
  for (const v of list) {
    if (v === 1000) {
      total += (group || 1) * 1000;
      group = 0;
    } else if (v === 100) group = group > 0 && group < 10 ? group * 100 : group + 100;
    else group += v;
  }
  return total + group;
}

export function numberWordsOf(text: string): Set<string> {
  const out = new Set<string>();
  // A hyphen joins like a space; every other character ends a number.
  for (const run of plainGreek(text.toLowerCase()).replace(/ς/g, 'σ').replace(/quatre[\s-]vingt/g, 'quatrevingt').split(/[^\p{L}\s-]+/u)) {
    const tokens = run.split(/[\s-]+/u).filter(Boolean);
    let i = 0;
    while (i < tokens.length) {
      const first = parts(tokens[i]);
      if (!first) {
        i++;
        continue;
      }
      const start = i;
      const list = [...first];
      let last = first[first.length - 1];
      i++;
      for (;;) {
        const at = JOINERS.has(tokens[i] ?? '') && last >= 20 ? i + 1 : i;
        const next = tokens[at] === undefined ? null : parts(tokens[at]);
        const value = next ? valueOf(next) : 0;
        // 20 5 | 100 45 | 2 100 | 5 1000 | 60 12 (soixante-douze) | 80 10 7 (quatre-vingt-dix-sept)
        const fits = next !== null && ((last === 10 && list.at(-2) !== undefined && [60, 80].includes(list.at(-2) as number) && value < 10) || (last >= 20 && last % 10 === 0 && value < (last >= 100 ? last : last === 60 || last === 80 ? 20 : 10)) || (at === i && (value === 100 || value === 1000) && last < value));
        if (!next || !fits) break;
        list.push(...next);
        last = next[next.length - 1];
        i = at + 1;
      }
      const alone = i - start === 1 && AMBIGUOUS.has(tokens[start]);
      if (!alone || (tokens[start] === 'ten' && /(?<!\p{L})ten[\s.!?]*$/iu.test(text))) out.add(String(valueOf(list)));
    }
  }
  return out;
}
