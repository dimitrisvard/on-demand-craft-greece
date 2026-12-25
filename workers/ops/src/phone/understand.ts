// What a caller said, as far as fixed code decides on it (roadmap WP 5.1). Pure. Speech is written down by a machine and
// may say anything: nothing in here is an instruction to a model, and nothing decides on more than the current step.
//
//   yesNo(text)              'yes' only when every word of the answer means yes or is polite; 'no' when it holds a no
//   isRefusal(text)          "no, thanks" and nothing else
//   intentOf(text)           quote | goodbye | person | stop_recording | null
//   languageWish(text)       "English, please"
//   heardLanguage(...)       the language that the speech recognition found
//   emailFromSpeech(text)    the address in "j o h n at example dot com", or null
//   emailFromPieces(p, text) the same for an address dictated with pauses: the earlier pieces and the newest one
//   maskSpokenEmail(text)    the text with "jane at example dot com" replaced, for a question that goes to the model
//   spelled(email, lang)     the address letter by letter, to be read back
//
// Rules
//   - Words of all four languages count in every call: people answer "ja" to an English question.
//   - yesNo: in doubt it is null. "Yes, but do not record", "yes?" and "okay" are no clear yes.
//   - A no ends something (the call, a detail) only as a bare refusal: "Which steel does not rust?" is a question.
//   - Greek is compared without accents (chat/greek.ts). THE GREEK WORDS ARE TO BE CHECKED BY A NATIVE SPEAKER.

import { plainGreek } from '../chat/greek';
import { isPhoneLang, type PhoneLang } from './number';
import { SYMBOL_NAMES } from './texts';

const set = (list: string): ReadonlySet<string> => new Set(plainGreek(list).replace(/ς/g, 'σ').trim().split(/\s+/));

/** Lower case, Greek without accents, σ at the end of a word too. */
export const plain = (text: string): string => plainGreek(text.normalize('NFC').toLowerCase()).replace(/ς/g, 'σ').replace(/[’‘ʼ]/g, "'");
const tokensOf = (text: string): string[] => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const YES = set(`yes yeah yep yup certainly absolutely ja jawohl jawoll natürlich selbstverständlich sì si certo certamente volentieri ναι βεβαίως βέβαια μάλιστα φυσικά`);
/** An answer to "Is that right?", but not to "May I record?". */
const RIGHT = set(`correct right exactly richtig genau stimmt korrekt esatto giusto corretto σωστά σωστό σωστή ακριβώς`);
const POLITE = set(`please thanks thank you sure fine ok okay of course that is it's s you may can do it go ahead i agree record the call this bitte danke gern gerne klar gut sie dürfen können das ist es einverstanden aufzeichnen aufnehmen
  prego grazie per favore va bene può pure registrare d'accordo d accordo è παρακαλώ ευχαριστώ εντάξει καλά μπορείτε να είναι το ηχογραφήσετε συμφωνώ`);
const NO = set(`no nope not don don't never nay wrong nein nee nicht falsch kein keine keinen niemals non mai niente nessuna nessun sbagliato λάθος όχι οχι μη μην δεν ποτέ δε`);

export function yesNo(text: string, o: { right?: true } = {}): 'yes' | 'no' | null {
  const tokens = tokensOf(text);
  if (tokens.length === 0 || tokens.length > 12) return null;
  const yes = (t: string): boolean => YES.has(t) || (o.right === true && RIGHT.has(t));
  const said = tokens.some(yes);
  // "Not correct" is a no, "yes, no" is neither.
  if (tokens.some((t) => NO.has(t))) return tokens.some((t) => YES.has(t)) ? null : 'no';
  if (!said || /[?;]\s*$/.test(text)) return null;
  return tokens.every((t) => yes(t) || POLITE.has(t)) ? 'yes' : null;
}

/** The only words that may stand next to a no in a refusal; "that is not clear" is none. */
const REFUSE = set(`no nope nay nein nee nichts nothing niente όχι οχι τίποτα`);
const THANKS = set(`thanks thank you very much many please ok okay danke schön sehr vielen dank bitte grazie mille tante prego ευχαριστώ πολύ παρακαλώ εντάξει`);

export function isRefusal(text: string): boolean {
  const tokens = tokensOf(text);
  return !/[?;]\s*$/.test(text) && tokens.some((t) => REFUSE.has(t)) && tokens.every((t) => REFUSE.has(t) || THANKS.has(t));
}

const phrase = (...list: string[]): RegExp => new RegExp(`(?<!\\p{L})(?:${list.map((p) => plain(p).replace(/ /g, '\\s+').replace(/\*/g, '\\p{L}*')).join('|')})(?!\\p{L})`, 'u');

const QUOTE = phrase('quote', 'quotes', 'quotation', 'upload link', 'the link', 'angebot', 'angebote', 'angebotsanfrage', 'den link', 'preventivo', 'preventivi', 'il link', 'προσφορά', 'προσφοράς', 'προσφορές', 'σύνδεσμο', 'τον σύνδεσμο');
const GOODBYE = phrase('bye', 'goodbye', 'good bye', "that's all", 'that is all', 'that was all', 'nothing else', 'no more questions', 'no further questions', 'no other questions', 'no thank you', 'no thanks', "no that's it", 'no that is it', 'that was it', "no i'm good", "no i'm fine", 'tschüss', 'tschüß', 'auf wiederhören', 'auf wiedersehen', 'das war alles', "das war's", 'das wars', 'das ist alles', 'nein danke', 'sonst nichts', 'keine fragen mehr', 'keine frage mehr', 'keine weiteren fragen', 'keine weitere frage',
  'arrivederci', 'è tutto', 'nient altro', "nient'altro", 'no grazie', 'nessuna altra domanda', "nessun'altra domanda", 'non ho altre domande', 'basta così', 'αντίο', 'αντίο σας', 'αυτά ήταν', 'αυτό ήταν', 'τίποτα άλλο', 'τίποτε άλλο', 'δεν έχω άλλη ερώτηση', 'δεν έχω άλλες ερωτήσεις', 'όχι ευχαριστώ');
const PERSON = phrase('a human', 'a person', 'real person', 'an operator', 'an employee', 'somebody else', 'someone else', 'einen menschen', 'einem menschen', 'einem mitarbeiter', 'einen mitarbeiter', 'einer person', 'una persona', 'un operatore', 'un essere umano',
  'άνθρωπο', 'εκπρόσωπο', 'υπάλληλο', 'κάποιον υπεύθυνο');
const STOP_RECORDING = phrase('stop recording', 'stop the recording', 'do not record', "don't record", 'no recording', 'delete the recording', 'aufzeichnung beenden', 'aufzeichnung stoppen', 'aufzeichnung löschen', 'aufnahme beenden', 'aufnahme stoppen', 'aufnahme löschen', 'nicht aufzeichnen', 'nicht aufnehmen', 'keine aufzeichnung', 'keine aufnahme',
  'non registrare', 'non registri', 'fermi la registrazione', 'fermare la registrazione', 'cancelli la registrazione', 'niente registrazione', 'μην ηχογραφείτε', 'μην ηχογραφήσετε', 'μη με ηχογραφείτε', 'σταματήστε την ηχογράφηση', 'σταματήστε να ηχογραφείτε', 'διαγράψτε την ηχογράφηση');

export type Intent = 'quote' | 'goodbye' | 'person' | 'stop_recording';

export function intentOf(text: string): Intent | null {
  const s = plain(text);
  if (STOP_RECORDING.test(s)) return 'stop_recording';
  if (tokensOf(text).length <= 7 && !/[?;]\s*$/.test(text) && GOODBYE.test(s.replace(/[\s.,!:;-]+/g, ' '))) return 'goodbye';
  if (PERSON.test(s)) return 'person';
  return QUOTE.test(s) ? 'quote' : null;
}

const SKIP = phrase('skip', 'none', 'no company', 'keine firma', 'nessuna', 'nessuna azienda', 'private', 'privately', 'weiter', 'überspringen', 'privat', 'salta', 'avanti', 'privato', 'επόμενο', 'καμία', 'ιδιώτης');
/** A detail the caller does not want to give. */
export const isSkip = (text: string): boolean => isRefusal(text) || (tokensOf(text).length <= 4 && SKIP.test(plain(text)));

const LANGUAGE_WORDS: ReadonlyArray<readonly [PhoneLang, RegExp]> = [
  ['en', phrase('english', 'englisch', 'inglese', 'αγγλικά')],
  ['de', phrase('german', 'deutsch', 'tedesco', 'γερμανικά')],
  ['it', phrase('italian', 'italiano', 'italienisch', 'ιταλικά')],
  ['el', phrase('greek', 'griechisch', 'greco', 'ελληνικά', 'ellinika', 'elinika')],
];
/** Keys of the telephone. */
export const LANG_KEYS: Readonly<Record<string, PhoneLang>> = { 1: 'en', 2: 'de', 3: 'it', 4: 'el' };

/** Words of a wish. Any other word makes it a sentence about something else: "Do you use German steel?" */
const WISH = set(`please speak talk continue switch change to in can could may we you i do does would like want prefer rather only just language possible is it hello hi yes ok okay thanks thank
  bitte auf sprechen sprich spreche sprache weiter wechseln zu können kann könnten wir sie ich möchte will lieber nur geht möglich ist es hallo guten tag ja danke gerne
  per favore parla parlo parlare parliamo possiamo può posso si vorrei preferisco solo lingua il la lo un pronto buongiorno sì grazie
  παρακαλώ μιλάτε μιλάω μιλήστε μιλήσουμε μιλήσω μπορούμε μπορώ μπορείτε να στα σε θέλω θα ήθελα προτιμώ μόνο γλώσσα γίνεται γεια σας ναι ευχαριστώ`);

export function languageWish(text: string): PhoneLang | null {
  const found = LANGUAGE_WORDS.filter(([, re]) => re.test(plain(text)));
  if (!tokensOf(text).every((t) => WISH.has(t) || LANGUAGE_WORDS.some(([, re]) => re.test(t)))) return null;
  return found.length === 1 ? found[0][0] : null;
}

/** `tag`: what the speech recognition says the caller spoke ("de", "de-DE"). A single word counts only when it belongs to
 *  that language alone: "no" and "okay" do not change the language of a call. */
export function heardLanguage(text: string, tag: unknown, current: PhoneLang): PhoneLang | null {
  const lang = typeof tag === 'string' ? tag.toLowerCase().split('-')[0] : '';
  if (!isPhoneLang(lang) || lang === current) return null;
  return tokensOf(text).length >= 2 || /^(?:ja|nein|sì|yes|ναι|οχι)$/.test(tokensOf(text)[0] ?? '') ? lang : null;
}

// ----- an e-mail address -----

const ADDRESS = /^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** Longest first. */
const SPOKEN: ReadonlyArray<readonly [RegExp, string]> = ([
  ['trattino basso|sottolineato|κατω παυλα|underscore|under score|unterstrich', '_'],
  ['at sign|at-zeichen|klammeraffe|chiocciola|παπακι|at|ät|et', '@'],
  ['full stop|dot|point|punkt|punto|τελεια', '.'],
  ['bindestrich|minuszeichen|minus|hyphen|dash|trattino|meno|παυλα', '-'],
  ['plus|più|συν', '+'],
  ['zero|null|μηδεν', '0'], ['one|eins|uno|ενα', '1'], ['two|zwei|zwo|due|δυο', '2'], ['three|drei|tre|τρια', '3'], ['four|vier|quattro|τεσσερα', '4'],
  ['five|fünf|cinque|πεντε', '5'], ['six|sechs|sei|εξι', '6'], ['seven|sieben|sette|επτα|εφτα', '7'], ['eight|acht|otto|οκτω|οχτω', '8'], ['nine|neun|nove|εννεα|εννια', '9'],
] as const).map(([words, sign]) => [new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`, 'gu'), sign]);

const LEAD = set(`my mail email address is it its the this that thats here send to yes ok okay so and sure please you can hello hi well um uh hm hmm
  meine mein mailadresse adresse ist lautet die das wäre an ja also bitte schicken senden sie es hallo ähm äh il mio la mia indirizzo è di posta elettronica sì allora ecco η το μου διεύθυνσή διεύθυνση ειναι ναι μειλ στο λοιπόν`);
const TAIL = set(`please thanks thank you that thats is it all okay ok and bitte danke das ist alles und prego grazie è tutto παρακαλώ ευχαριστώ αυτό είναι και`);
/** At the beginning of a piece: the caller starts again. */
const RESTART = set(`my it its mail email address meine mein adresse mailadresse mio mia indirizzo μου μειλ διεύθυνση διεύθυνσή`);
const isSign = (p: string | undefined): boolean => p !== undefined && /^[@._+-]$/.test(p);

/** The parts of a spoken address without the words around it. `led`: the words that stood before it. */
function partsOf(text: string): { parts: string[]; led: string[] } {
  let s = plain(text).slice(0, 400)
    .replace(/(?<!\p{L})e\s?-?\s?mail(?:[\s-]*(?:address|adresse))?(?!\p{L})/gu, ' email ').replace(/\bi mei?l\b/g, ' email ')
    // "it's", "that's it", "my email's", "l'indirizzo": the short word is no part of an address.
    .replace(/(?<!\p{L})(?:it|that|this|here|das|es)'s(?!\p{L})/gu, ' it ').replace(/(?<!\p{L})(e?mail|address|adresse)\s*'s(?!\p{L})/gu, '$1 ').replace(/(?<!\p{L})l'(?=\p{L})/gu, ' ');
  // "a as in Anton", "B wie Berta", "c come Como", "δ όπως Δημήτρης"
  s = s.replace(/(?<![\p{L}\p{N}])(\p{L})[\s,]+(?:as\s+in|like|for|wie|come|οπωσ)\s+\p{L}+/gu, '$1 ');
  // "double s", "doppel s", "doppia s", "διπλό s"
  s = s.replace(/(?<!\p{L})(?:double|doppel|doppelt|doppia|διπλο)[\s-]+(\p{L})(?!\p{L})/gu, '$1$1');
  for (const [re, sign] of SPOKEN) s = s.replace(re, ` ${sign} `);
  const parts = s.split(/[\s,;:!?'"()]+/u).filter(Boolean);
  const led: string[] = [];
  // "an at example dot com", "dot it": a word next to a sign belongs to the address.
  while (parts.length > 1 && LEAD.has(parts[0]) && !isSign(parts[1])) led.push(parts.shift() as string);
  while (parts.length > 1 && TAIL.has(parts[parts.length - 1].replace(/\.$/, '')) && parts[parts.length - 2] !== '.') parts.pop();
  return { parts, led };
}

export function emailFromSpeech(text: string): string | null {
  // Spelled letters are sometimes written J-O-H-N.
  const joined = partsOf(text).parts.map((p) => (/^\p{L}(?:-\p{L})+$/u.test(p) ? p.replace(/-/g, '') : p)).join('').replace(/\.+$/, '');
  return joined.length <= 254 && ADDRESS.test(joined) && !joined.includes('..') ? joined : null;
}

/** "let me see, one moment": more than two words without a letter alone or a sign are no part of an address. */
function isDictated(text: string): boolean {
  const { parts } = partsOf(text);
  return parts.length <= 2 || parts.some((p) => /^\p{L}$/u.test(p) || /[@._+-]/.test(p));
}

/** `earlier`: one piece per line. The pieces belong together, unless the caller has started again ("my address is ..."). */
export function emailFromPieces(earlier: string, text: string): string | null {
  const pieces = earlier.split('\n').filter((p) => p.trim() !== '' && isDictated(p));
  const open = isSign(partsOf(pieces.join(' ')).parts.at(-1));
  const again = !open && partsOf(text).led.some((p) => RESTART.has(p));
  return (again ? emailFromSpeech(text) : null) ?? emailFromSpeech([...pieces, text].join(' ')) ?? emailFromSpeech(text) ?? emailFromSpeech(`${earlier} ${text}`);
}

const LIKE = set('like for wie come οπωσ');
/** "At this point in" is no address. */
const POINT_BEFORE = /^(?:com|net|org|eu|de|gr|uk|info)$/;

/** Recognition is never complete, as in chat/redact.ts: an address in an unusual form stays. */
export function maskSpokenEmail(text: string): string {
  const tokens = [...text.matchAll(/[\p{L}\p{N}]+|@|\.(?=\p{L})/gu)].map((m) => {
    const word = plain(m[0]);
    const sign = /^[@.]$/.test(word) ? word : (SPOKEN.find(([re]) => word.replace(re, '') === '')?.[1] ?? '');
    return { at: m.index, end: m.index + m[0].length, word, sign, single: /^[\p{L}\p{N}]$/u.test(word) || /^\d$/.test(sign) };
  });
  const isDot = (i: number): boolean => tokens[i]?.sign === '.' && (tokens[i].word !== 'point' || POINT_BEFORE.test(tokens[i + 1]?.word ?? ''));
  const spans: Array<[number, number]> = [];
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i].sign !== '@') continue;
    let dot = i + 1;
    while (dot < tokens.length && !isDot(dot) && tokens[dot].sign !== '@') dot++;
    const domain = tokens.slice(i + 1, dot);
    // "at a temperature of ...": the name of a domain is spelled or has few words.
    if (!isDot(dot) || domain.length === 0 || (domain.length > 3 && !domain.every((t) => t.single || t.sign !== ''))) continue;
    let end = dot;
    while (isDot(end) && tokens[end + 1] && tokens[end + 1].sign === '') {
      end++;
      while (tokens[end].single && tokens[end + 1]?.single) end++;
      if (isDot(end + 1)) end++;
    }
    if (end === dot) continue;
    let start = i - 1;
    for (;;) {
      const [t, one, two, three] = [tokens[start], tokens[start - 1], tokens[start - 2], tokens[start - 3]];
      const joins = (x: typeof t): boolean => x.sign !== '' && x.sign !== '@' && !/^\d$/.test(x.sign);
      if (one && (joins(one) || joins(t) || (one.single && t.single))) start -= 1;
      else if (two?.single && LIKE.has(one.word)) start -= 2;
      else if (three?.single && two.word === 'as' && one.word === 'in') start -= 3;
      // "m wie Martha, a": the word that names the letter before.
      else if (t.single && ((three?.single && LIKE.has(two.word)) || (two?.word === 'as' && one.word === 'in'))) start -= 1;
      else if (t.single && tokens[start - 4]?.single && three.word === 'as' && two.word === 'in') start -= 1;
      else break;
    }
    spans.push([tokens[start].at, tokens[end].end]);
    i = end;
  }
  return spans.reverse().reduce((s, [from, to]) => `${s.slice(0, from)}[e-mail]${s.slice(to)}`, text);
}

/** One name per character, with pauses. */
export const spelled = (email: string, lang: PhoneLang): string => [...email].map((c) => SYMBOL_NAMES[lang][c] ?? (/[a-z]/.test(c) ? c.toUpperCase() : c)).join(', ');
