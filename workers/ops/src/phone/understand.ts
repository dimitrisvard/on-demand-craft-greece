// What a caller said, as far as fixed code decides on it (roadmap WP 5.1). Pure. Speech is written down by a machine and
// may say anything: nothing in here is an instruction to a model, and nothing decides on more than the current step.
//
//   yesNo(text)              'yes' only when every word of the answer means yes or is polite; 'no' when it holds a no
//   intentOf(text)           quote | goodbye | person | stop_recording | null
//   languageWish(text)       "English, please"
//   heardLanguage(...)       the language that the speech recognition found
//   emailFromSpeech(text)    the address in "j o h n at example dot com", or null
//   spelled(email, lang)     the address letter by letter, to be read back
//
// Rules
//   - Words of all four languages count in every call: people answer "ja" to an English question.
//   - yesNo: in doubt it is null. "Yes, but do not record", "yes?" and "okay" are no clear yes.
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

const phrase = (...list: string[]): RegExp => new RegExp(`(?<!\\p{L})(?:${list.map((p) => plain(p).replace(/ /g, '\\s+').replace(/\*/g, '\\p{L}*')).join('|')})(?!\\p{L})`, 'u');

const QUOTE = phrase('quote', 'quotes', 'quotation', 'upload link', 'the link', 'angebot', 'angebote', 'angebotsanfrage', 'den link', 'preventivo', 'preventivi', 'il link', 'προσφορά', 'προσφοράς', 'προσφορές', 'σύνδεσμο', 'τον σύνδεσμο');
const GOODBYE = phrase('bye', 'goodbye', 'good bye', "that's all", 'that is all', 'that was all', 'nothing else', 'no thank you', 'no thanks', 'tschüss', 'tschüß', 'auf wiederhören', 'auf wiedersehen', 'das war alles', "das war's", 'das wars', 'nein danke',
  'arrivederci', 'è tutto', 'nient altro', "nient'altro", 'no grazie', 'αντίο', 'αντίο σας', 'αυτά ήταν', 'αυτό ήταν', 'τίποτα άλλο', 'τίποτε άλλο', 'όχι ευχαριστώ');
const PERSON = phrase('a human', 'a person', 'real person', 'an operator', 'an employee', 'somebody else', 'someone else', 'einen menschen', 'einem menschen', 'einem mitarbeiter', 'einen mitarbeiter', 'einer person', 'una persona', 'un operatore', 'un essere umano',
  'άνθρωπο', 'εκπρόσωπο', 'υπάλληλο', 'κάποιον υπεύθυνο');
const STOP_RECORDING = phrase('stop recording', 'stop the recording', 'do not record', "don't record", 'no recording', 'delete the recording', 'aufzeichnung beenden', 'aufzeichnung stoppen', 'aufzeichnung löschen', 'aufnahme beenden', 'aufnahme stoppen', 'aufnahme löschen', 'nicht aufzeichnen', 'nicht aufnehmen', 'keine aufzeichnung', 'keine aufnahme',
  'non registrare', 'non registri', 'fermi la registrazione', 'fermare la registrazione', 'cancelli la registrazione', 'niente registrazione', 'μην ηχογραφείτε', 'μην ηχογραφήσετε', 'μη με ηχογραφείτε', 'σταματήστε την ηχογράφηση', 'σταματήστε να ηχογραφείτε', 'διαγράψτε την ηχογράφηση');

export type Intent = 'quote' | 'goodbye' | 'person' | 'stop_recording';

export function intentOf(text: string): Intent | null {
  const s = plain(text);
  if (STOP_RECORDING.test(s)) return 'stop_recording';
  if (tokensOf(text).length <= 7 && GOODBYE.test(s)) return 'goodbye';
  if (PERSON.test(s)) return 'person';
  return QUOTE.test(s) ? 'quote' : null;
}

const SKIP = phrase('skip', 'none', 'no company', 'private', 'privately', 'weiter', 'überspringen', 'privat', 'salta', 'avanti', 'privato', 'επόμενο', 'καμία', 'ιδιώτης');
/** A detail the caller does not want to give. */
export const isSkip = (text: string): boolean => yesNo(text) === 'no' || (tokensOf(text).length <= 4 && SKIP.test(plain(text)));

const LANGUAGE_WORDS: ReadonlyArray<readonly [PhoneLang, RegExp]> = [
  ['en', phrase('english', 'englisch', 'inglese', 'αγγλικά')],
  ['de', phrase('german', 'deutsch', 'tedesco', 'γερμανικά')],
  ['it', phrase('italian', 'italiano', 'italienisch', 'ιταλικά')],
  ['el', phrase('greek', 'griechisch', 'greco', 'ελληνικά', 'ellinika', 'elinika')],
];
/** Keys of the telephone. */
export const LANG_KEYS: Readonly<Record<string, PhoneLang>> = { 1: 'en', 2: 'de', 3: 'it', 4: 'el' };

export function languageWish(text: string): PhoneLang | null {
  if (tokensOf(text).length > 6) return null;
  const found = LANGUAGE_WORDS.filter(([, re]) => re.test(plain(text)));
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

const LEAD = set(`my mail email address is it's its the it send to yes ok okay so and that's thats sure meine mein mailadresse adresse ist lautet die das wäre an ja also il mio la mia indirizzo è di posta elettronica sì allora η το μου διεύθυνσή διεύθυνση ειναι ναι email μειλ στο λοιπόν`);
const TAIL = set(`please thanks thank you that's that is it all okay ok bitte danke das ist alles prego grazie è tutto παρακαλώ ευχαριστώ αυτό είναι`);

export function emailFromSpeech(text: string): string | null {
  let s = plain(text).slice(0, 400).replace(/\be\s?-\s?mail\b/g, ' email ').replace(/\bi mei?l\b/g, ' email ');
  // "a as in Anton", "B wie Berta", "c come Como", "δ όπως Δημήτρης"
  s = s.replace(/(?<![\p{L}\p{N}])(\p{L})[\s,]+(?:as\s+in|like|for|wie|come|οπωσ)\s+\p{L}+/gu, '$1 ');
  // "double s", "doppel s", "doppia s", "διπλό s"
  s = s.replace(/(?<!\p{L})(?:double|doppel|doppelt|doppia|διπλο)[\s-]+(\p{L})(?!\p{L})/gu, '$1$1');
  for (const [re, sign] of SPOKEN) s = s.replace(re, ` ${sign} `);
  const parts = s.split(/[\s,;:!?'"()]+/u).filter(Boolean);
  // "an at example dot com", "dot it": a word next to a sign belongs to the address.
  while (parts.length > 1 && LEAD.has(parts[0]) && parts[1] !== '@') parts.shift();
  while (parts.length > 1 && TAIL.has(parts[parts.length - 1].replace(/\.$/, '')) && parts[parts.length - 2] !== '.') parts.pop();
  // Spelled letters are sometimes written J-O-H-N.
  const joined = parts.map((p) => (/^\p{L}(?:-\p{L})+$/u.test(p) ? p.replace(/-/g, '') : p)).join('').replace(/\.+$/, '');
  return joined.length <= 254 && ADDRESS.test(joined) && !joined.includes('..') ? joined : null;
}

/** One name per character, with pauses. */
export const spelled = (email: string, lang: PhoneLang): string => [...email].map((c) => SYMBOL_NAMES[lang][c] ?? (/[a-z]/.test(c) ? c.toUpperCase() : c)).join(', ');
