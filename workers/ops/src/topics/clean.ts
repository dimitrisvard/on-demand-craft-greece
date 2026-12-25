// What a stranger typed, without what could name anybody (roadmap WP 7.1). A search, a chat question or a sentence of a
// request only becomes the input of a topic after it has passed here. Pure.
//
//   questionsIn(text)            the sentences that ask something ("?", and ";" in a Greek sentence)
//   cleanInput(text, o)          the text with every unknown word masked, or null when it is not used at all
//
// Rules
//   - Turned round: not "remove what looks like a name", but "keep only words our own published articles use". A name, a
//     company, a street or a product code is in no list and becomes […]. Recognition of names is never complete, so
//     nothing relies on it.
//   - A text is dropped as a whole when it holds an address or a number to call, introduces somebody, names a legal form
//     or a place to deliver to, names the customer of the request, or is masked for more than a third.
//   - Numbers stay when they can be technical ("M6", "1.4301", "0.5 mm"); a longer number is masked.
//   - Greek has no published articles: a fixed list of function words and technical stems stands in, and a word with a
//     capital inside the sentence is masked.
//     The lists of chat/greek.ts are something else: they name what an answer must NOT hold; a word found there is not
//     thereby harmless. topicsOf() reads them, so a Greek question about a price is dropped here as in every language.
//   - Questions about our price, delivery or certificates are no topic: the website answers them elsewhere.

import { redact } from '../chat/redact';
import { plainGreek } from '../chat/greek';
import { topicsOf } from '../chat/output-filter';
import { customerDataIn } from '../../../shared/src/business/partner-cost';
import { oneLine } from '../article-review/segments';

export const MASK = '[…]';
export const INPUT_CHARS = 200;

const plain = (w: string): string => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const WORD = /[\p{L}\d][\p{L}\d.,/+-]*[\p{L}\d]|[\p{L}\d]/gu;

/** The words of our own texts, lower case without accents. */
export function vocabularyOf(texts: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const t of texts) for (const m of t.replace(/<[^>]*>/g, ' ').matchAll(/\p{L}+/gu)) out.add(plain(m[0]));
  return out;
}

const INTRODUCES = /(?<!\p{L})(?:my name is|i am called|regards|sincerely|ich hei(?:ß|ss)e|mein name|grüße|je m['’]appelle|mon nom|cordialement|me llamo|mi nombre|saludos|mi chiamo|saluti|mijn naam|groeten|nazywam si[eę]|pozdrawiam|chamo-me|meu nome|cumprimentos|jag heter|hälsningar|jeg hedder|jeg heter|hilsen|nimeni on|terveisin|a nevem|üdvözlettel|jmenuji se|s pozdravem|με λένε|ονομάζομαι|λέγομαι|το όνομά μου|με εκτίμηση)(?!\p{L})/iu;
/** In any spelling where the letters mean nothing else, in capitals where they do ("ab 5 mm", "5 kg"). */
const LEGAL = /(?<!\p{L})(?:gmbh|mbh|ltd|llc|sarl|s\.r\.l|srl|s\.r\.o|kft|zrt|sp\.?\s?z\s?o\.?\s?o|b\.v|n\.v|s\.p\.a|s\.a|α\.ε|ε\.π\.ε|ι\.κ\.ε|ο\.ε|επε|ικε)(?!\p{L})/iu;
const LEGAL_CAPITALS = /(?<!\p{L})(?:AG|KG|OHG|GbR|UG|SA|SAS|SASU|SL|SLU|SpA|BV|NV|AB|AS|A\/S|ApS|Oy|Oyj|OY|Inc|INC|Corp|Limited|PLC|Plc|Lda|LDA|ΑΕ|ΟΕ)(?!\p{L}|\s?\d)/u;
const PLACE = /(?<!\p{L})(?:street|road|avenue|\p{L}*stra(?:ß|ss)e|calle|avenida|piazza|straat|ulica|deliver(?:y|ed)? to|ship(?:ped|ping)? to|οδ[οό]ς|λεωφ[οό]ρος)(?!\p{L})/iu;
/** "10115 Berlin": five digits before a capital. */
const POSTCODE = /(?<![\d.,])\d{5}\s+\p{Lu}\p{Ll}{2,}/u;
const BRAND = /microns?\s?hub/i;

/** "M6", "Ra1.6", "PA12", "1.4301", "10x20"; letters in front only where they mean something, never those of a drawing number. */
const TECHNICAL = /^(?:(?:m|r|ra|rz|h|t|s|it|hrc|hv|hb|pa|aw|en|iso|din|cw|c|x|dn|pn|st|g|al)?-?\d{1,4}(?:[.,]\d{1,3})?(?:[x×/-][a-z]?\d{1,4}(?:[.,]\d{1,3})?){0,2}[a-z]{0,3}|\d\.\d{4}|[a-z]{1,2})$/i;

/** Units and thread or tolerance words that stand in any language. */
const UNITS = new Set(['mm', 'cm', 'µm', 'μm', 'um', 'nm', 'kg', 'mpa', 'gpa', 'kn', 'hrc', 'hv', 'hb', 'ra', 'rz', 'cnc', 'cad', 'dxf', 'step', 'din', 'iso', 'en', 'inch']);

/** Greek function words and technical stems, without accents. */
const GREEK = new Set('ο η το οι τα του της των τον την στο στη στην στον στα στους στις ενα μια ενας ειναι και με για απο σε που ποιο ποια ποιος ποιες ποσο ποσα πως τι πρεπει μπορει μπορω μπορειτε γινεται γινουν κανω κανετε εχει εχω εχετε η δεν να θα αν οταν μεχρι πριν μετα μεταξυ καλυτερο καλυτερη διαφορα χρειαζεται χρησιμοποιω πιο πολυ λιγο χωρις ως κατα οπη οπες οπων'.split(' ').map(plain));
const GREEK_STEMS = ['κοπ', 'κοβ', 'λειζερ', 'λαμαριν', 'ελασμα', 'χαλυβ', 'ανοξειδωτ', 'αλουμιν', 'χαλκ', 'μπρουντζ', 'ορειχαλκ', 'τιταν', 'πλαστικ', 'καμψ', 'στραντζ', 'λυγισ', 'ακτιν', 'παχ', 'ανοχ', 'σπειρωμ', 'τρυπ', 'διατρησ', 'φρεζ', 'τορν', 'κατεργασ', 'μηχανουργ', 'συγκολλ', 'κολλησ', 'βαφ', 'ανοδιωσ', 'γαλβαν', 'επιφανει', 'τραχυτητ', 'σκληρ', 'αντοχ', 'διαβρωσ', 'υλικ', 'μεταλλ', 'σχεδι', 'αρχει', 'μορφ', 'πρωτοτυπ', 'χυτευσ', 'εκτυπωσ', 'εξαρτημ', 'κομματ', 'ελαχιστ', 'μεγιστ', 'μεγεθ', 'διαμετρ', 'μηκ', 'πλατ', 'βαθ', 'γωνι', 'ακμ', 'βιδ', 'παξιμαδ', 'θερμ', 'πιεσ', 'βαρ', 'μετρ', 'χιλιοστ'];

/** "Πόσο πάχος" asks for a thickness, not for a price (GREEK_HOW_MUCH in chat/greek.ts). */
const GREEK_MEASURE = new RegExp(`(?<!\\p{L})ποσ(?:ο|α|ες|ων|η|οι)\\s+(?=(?:${GREEK_STEMS.join('|')}))`, 'giu');

function greekKnown(w: string): boolean {
  return GREEK.has(w) || GREEK_STEMS.some((s) => w.startsWith(s) && w.length <= s.length + 7);
}

function known(word: string, vocabulary: ReadonlySet<string>, first: boolean): boolean {
  const w = plain(word);
  // Greek surnames begin like technical words (Χαλκιάς, Κοπανάς): a capital inside the sentence is a name.
  if (!first && /^\p{Lu}\p{Ll}/u.test(word) && /\p{Script=Greek}/u.test(word)) return false;
  if (/\d/.test(w)) return TECHNICAL.test(w) && w.replace(/\D/g, '').length <= 8;
  return w.split(/[^\p{L}]+/u).filter(Boolean).every((p) => p.length === 1 || UNITS.has(p) || vocabulary.has(p) || (/\p{Script=Greek}/u.test(p) && greekKnown(p)));
}

export function questionsIn(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\n+/)) {
    for (const m of line.matchAll(/[^.!?;]*(?:\.(?=\d)[^.!?;]*)*[.!?;]*/gu)) {
      const s = oneLine(m[0]);
      if (/\?$/.test(s) || (/;$/.test(s) && /\p{Script=Greek}/u.test(s))) out.push(s);
    }
  }
  return out;
}

/** names: how the sender of a request calls himself (customerNames() and his place). */
export function cleanInput(raw: string, o: { vocabulary: ReadonlySet<string>; names?: readonly string[] }): string | null {
  const text = oneLine(raw).slice(0, 1000);
  if (!text || [BRAND, INTRODUCES, LEGAL, LEGAL_CAPITALS, PLACE, POSTCODE].some((re) => re.test(text))) return null;
  if (/\[(?:e-mail|phone)\]/.test(redact(text).text) || customerDataIn(text, o.names ?? []) !== null) return null;
  const about = topicsOf(plainGreek(text).replace(GREEK_MEASURE, ' '));
  if (about.has('price') || about.has('certificate')) return null;
  let words = 0;
  let masked = 0;
  let kept = 0;
  const out = text.replace(WORD, (w) => {
    words++;
    if (known(w, o.vocabulary, words === 1)) {
      if (/\p{L}{4,}/u.test(w)) kept++;
      return w;
    }
    masked++;
    return MASK;
  });
  if (words === 0 || masked * 3 > words || kept < 1) return null;
  return oneLine(out.replace(/(?:\[…\][\s,/-]*){2,}/g, `${MASK} `).replace(/\s+([?;.,!])/g, '$1')).slice(0, INPUT_CHARS);
}
