// Stopgap for rebuild rule 8 (no unconfirmed business facts) on text that comes from the service_pages
// rows. Those rows were written before the owner's decisions and still contain lead times, reply times,
// certification claims and "supplier network / partner" wording, which contradicts the confirmed
// positioning (Microns Hub is a direct manufacturer, FACTS F-01 / F-03). Until the rows are rewritten
// (owner action, see docs/rebuild/notes/p4-services.md), both the React page and the Worker renderer pass
// row text through these helpers, so the visible page and the crawler HTML drop the same sentences.
//
// The filter works sentence by sentence and is language independent: the patterns list the words of all
// 14 site languages. It errs on the side of dropping a sentence.

// Time units (a lead-time or reply-time claim needs a number next to one of these).
const TIME_UNITS = [
  // en
  'day', 'days', 'week', 'weeks', 'hour', 'hours',
  // de
  'tag', 'tage', 'tagen', 'werktag', 'werktage', 'werktagen', 'arbeitstag', 'arbeitstage', 'arbeitstagen', 'woche', 'wochen', 'stunde', 'stunden',
  // fr
  'jour', 'jours', 'semaine', 'semaines', 'heure', 'heures',
  // es / pt
  'día', 'días', 'dias', 'semana', 'semanas', 'hora', 'horas',
  // it
  'giorno', 'giorni', 'settimana', 'settimane',
  // nl
  'dag', 'dagen', 'werkdag', 'werkdagen', 'weken', 'uur',
  // pl
  'dzień', 'dni', 'dniach', 'tydzień', 'tygodnie', 'tygodni', 'tygodniach', 'godzin', 'godziny',
  // sv / da / nb
  'dagar', 'dagars', 'arbetsdag', 'arbetsdagar', 'arbetsdagars', 'vecka', 'veckor', 'veckors', 'timmar', 'timmars',
  'dage', 'dages', 'arbejdsdag', 'arbejdsdage', 'arbejdsdages', 'uge', 'uger', 'ugers', 'timer', 'timers',
  'dager', 'dagers', 'virkedag', 'virkedager', 'virkedagers', 'uke', 'uker', 'ukers',
  // fi
  'päivä', 'päivää', 'päivässä', 'päivän', 'työpäivä', 'työpäivää', 'työpäivässä', 'työpäivän', 'viikko', 'viikkoa', 'viikossa', 'tuntia', 'tunnissa',
  // hu
  'nap', 'napon', 'napos', 'napot', 'munkanap', 'munkanapon', 'munkanapot', 'hét', 'hetet', 'héten', 'hetes', 'óra', 'órán',
  // cs
  'dny', 'dní', 'dnů', 'dnech', 'týden', 'týdny', 'týdnů', 'týdnech', 'hodin', 'hodiny',
  // cs compounds written after the number ("3denní", "5denní dodání")
  'denní', 'denního', 'denních', 'denním', 'týdenní', 'týdenních',
];

const L = '\\p{L}';
const word = (alternatives: string[]) => new RegExp(`(?<![${L}])(?:${alternatives.join('|')})(?![${L}])`, 'iu');

const TIME_UNIT_RE = word(TIME_UNITS);
const DIGIT_RE = /\d/;

// Claims that do not depend on a number.
const CLAIM_RES: RegExp[] = [
  // supplier network / partners (contradicts the confirmed direct-manufacturer positioning)
  /partner|partenaire|parceir|kumppan|socios? de producción/iu,
  /network|netzwerk|réseau|red de proveedores|rete di|netwerk|sieć|sieci(?![\p{L}])|rede de|nätverk|netværk|verkosto|nettverk|hálózat|síť|sít[ěi]/iu,
  /marketplace|plattform|platform|plateforme|plataforma|piattaforma|platforma|platformu?/iu,
  // certifications, certificates and inspection documents (FACTS F-09)
  /ISO\s*9001|ISO\s*13485|AS\s*9100|EN\s*9100|IATF|EN\s*10204|PPAP|ISO-standard/iu,
  /certif|zertifi|certyfik|sertifi|tanúsít|osvědč|first article inspection/iu,
  // competitor comparisons and price promises
  /xometry|proto\s?labs|sculpteo|(?<![\p{L}])hubs(?![\p{L}])|guarant|garant|gwaranc|takuu|záruk/iu,
  /competitor|wettbewerber|konkurrent|concurrent|competidor|concorrent|konkurencj|kilpailij|versenytárs/iu,
  // instant or automatic prices (the quote is made by an engineer, see the home FAQ)
  /instant|quoting engine|sofort|automatisch|immédiat|instantan|istantane|natychmiast|välittöm|azonnal|okamžit|omedelbar|øyeblikkelig|umiddelbar|øjeblikkelig/iu,
  // example prices (not confirmed)
  /€\s?\d|\d\s?€|(?<![\p{L}])EUR(?![\p{L}])/u,
  // reply-time promises without a number
  /same (?:working )?day|within the (?:same )?working day|within hours|am selben (?:Werk)?tag|noch am selben Tag|le jour même|el mismo día|lo stesso giorno|dezelfde (?:werk)?dag|tego samego dnia|no mesmo dia|samma (?:arbets)?dag|samme (?:arbejds)?dag|samme (?:virke)?dag|saman päivän|ugyanazon a napon|tentýž den|týž den/iu,
];

/** True when the sentence carries a claim the owner has not confirmed. */
export function hasUnconfirmedClaim(sentence: string): boolean {
  if (!sentence) return false;
  if (DIGIT_RE.test(sentence) && TIME_UNIT_RE.test(sentence)) return true;
  return CLAIM_RES.some((re) => re.test(sentence));
}

/** Split text into sentences, keeping the punctuation. Decimal points ("0.1 mm") are not split points. */
export function splitSentences(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?])\s+(?=[\p{Lu}\d"„«(])/u)
    .map((s) => s.trim())
    .filter(Boolean);
  // An abbreviation before a number is not a sentence end ("Ca. 4 Tage Aufpreis", "approx. 5 days"): glue the
  // fragment to the next one so the whole claim is dropped together.
  const out: string[] = [];
  for (const p of parts) {
    const prev = out[out.length - 1];
    if (prev !== undefined && ABBREV_END_RE.test(prev)) out[out.length - 1] = `${prev} ${p}`;
    else out.push(p);
  }
  return out;
}

const ABBREV_END_RE = /(?<![\p{L}])(?:ca|cca|approx|appr|aprox|env|ok|kb|ung|inkl|z\.\s?B|bzw|vgl|etc|nr|n)\.$/iu;

/** Text with every sentence that carries an unconfirmed claim removed (empty string when nothing is left). */
export function stripUnconfirmed(text: string | null | undefined): string {
  if (!text) return '';
  return splitSentences(text).filter((s) => !hasUnconfirmedClaim(s)).join(' ');
}

/** FAQ items with claim sentences removed from the answers; items whose answer becomes empty are dropped. */
export function cleanFaq<T extends { question: string; answer: string }>(items: T[] | null | undefined): T[] {
  return (items ?? [])
    .filter((f) => f && f.question && !hasUnconfirmedClaim(f.question))
    .map((f) => ({ ...f, answer: stripUnconfirmed(f.answer) }))
    .filter((f) => f.answer.length > 0);
}

/** Items whose text fields carry a claim are dropped as a whole (a half-cleaned capability would mislead). */
export function dropClaimItems<T extends object>(items: T[] | null | undefined, fields: (keyof T)[]): T[] {
  return (items ?? []).filter((it) => it && fields.every((f) => {
    const v = it[f];
    return typeof v !== 'string' || !splitSentences(v).some(hasUnconfirmedClaim);
  }));
}

/**
 * Page title from a row with every segment that carries a claim removed. Titles are built from segments
 * separated by "|", "—" or "–" ("CNC Machining Services | 3-5 Day Lead Time, EU Delivery | Microns Hub").
 * Returns an empty string when nothing is left.
 */
export function cleanTitle(title: string | null | undefined): string {
  if (!title) return '';
  return title
    .split(/\s+[|—–]\s+/u)
    .map((s) => s.trim())
    .filter((s) => s && !hasUnconfirmedClaim(s))
    .join(' | ');
}
