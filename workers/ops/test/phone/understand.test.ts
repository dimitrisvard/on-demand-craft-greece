// What fixed code reads out of speech (roadmap WP 5.1), in the four languages.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VOICE_OPENING } from '../../../shared/src/flags/registry';
import { PHONE_LANGS } from '../../src/phone/number';
import { ANSWER_TEXTS, MAIL_TEXTS, PHONE_TEXTS } from '../../src/phone/texts';
import { emailFromPieces, emailFromSpeech, heardLanguage, intentOf, isRefusal, isSkip, languageWish, maskSpokenEmail, spelled, yesNo } from '../../src/phone/understand';

describe('yes and no', () => {
  it.each(['Yes', 'yes please', 'Yes, you may record.', 'Certainly', 'Ja', 'Ja, bitte.', 'Ja, Sie dürfen aufzeichnen.', 'Sì', 'Sì, va bene', 'Certo', 'Ναι', 'ναι, παρακαλώ', 'Βεβαίως', 'ΝΑΙ'])('a clear yes: %s', (t) => {
    expect(yesNo(t)).toBe('yes');
  });
  it.each(['No', 'No thanks', "Don't", 'nope', 'Nein', 'Lieber nicht', 'No, grazie', 'Όχι', 'όχι, ευχαριστώ', 'Μην το κάνετε', 'ΟΧΙ'])('a no: %s', (t) => {
    expect(yesNo(t)).toBe('no');
  });
  it.each(['', 'okay', 'sure', 'Yes?', 'Yes, and what does it cost', 'Yes, no, well', 'What?', 'gut', 'va bene', 'εντάξει', 'Ναι;', 'ja aber warum', 'yesterday', 'Jana', 'I guess', 'correct'])('unclear: "%s"', (t) => {
    expect(yesNo(t)).toBeNull();
  });
  it('"correct" is a yes only to a read-back', () => {
    for (const t of ['Correct', 'Richtig', 'Esatto', 'Σωστά']) expect(yesNo(t, { right: true })).toBe('yes');
    for (const t of ['Not correct', 'Das ist falsch', 'Non è giusto', 'Δεν είναι σωστό', 'Λάθος']) expect(yesNo(t, { right: true })).toBe('no');
  });
});

describe('a refusal is a no and nothing else', () => {
  it.each(['No', 'No thanks', 'No, thank you.', 'nope', 'Nein', 'Nein, danke.', 'No, grazie', 'Niente, grazie', 'Όχι', 'όχι, ευχαριστώ', 'ΟΧΙ'])('%s', (t) => { expect(isRefusal(t)).toBe(true); });
  it.each(['Which aluminium does not corrode in sea water?', 'No, I have another question about titanium.', 'That is not clear', 'Das ist nicht klar', 'Welches Material ist nicht magnetisch?', 'Quale materiale non arrugginisce?', 'Ποιο υλικό δεν σκουριάζει;', 'Not more than fifty pieces', 'No?', 'thanks', ''])('not: "%s"', (t) => {
    expect(isRefusal(t)).toBe(false);
  });
});

describe('wishes', () => {
  it.each([
    ['I would like a quote', 'quote'], ['Ein Angebot bitte', 'quote'], ['Vorrei un preventivo', 'quote'], ['Θέλω προσφορά', 'quote'], ['Θέλω μία ΠΡΟΣΦΟΡΑ', 'quote'],
    ["No, that's all, thanks", 'goodbye'], ['Nein, das ist alles', 'goodbye'], ['No, non ho altre domande', 'goodbye'], ['Όχι, δεν έχω άλλη ερώτηση', 'goodbye'], ['Is there nothing else that floats?', null],
    ['Goodbye', 'goodbye'], ['Auf Wiederhören', 'goodbye'], ['Arrivederci', 'goodbye'], ['Αντίο σας', 'goodbye'],
    ['Can I speak to a person', 'person'], ['Einen Menschen bitte', 'person'], ['Vorrei parlare con una persona', 'person'], ['Θέλω να μιλήσω με άνθρωπο', 'person'],
    ['Stop the recording', 'stop_recording'], ['Bitte nicht aufzeichnen', 'stop_recording'], ['Fermi la registrazione', 'stop_recording'], ['Σταματήστε την ηχογράφηση', 'stop_recording'],
    ['Which steel is easy to weld?', null], ['Welcher Stahl lässt sich gut schweißen?', null],
  ])('%s', (text, intent) => { expect(intentOf(text)).toBe(intent); });
  it('a detail left out', () => {
    for (const t of ['skip', 'No company', 'weiter', 'privato', 'επόμενο', 'No', 'Nein danke', 'keine Firma']) expect(isSkip(t), t).toBe(true);
    for (const t of ['Nova Works', 'Weiterbau', '20', 'Not more than fifty pieces', 'nicht mehr als 50 Stück', 'A bracket, not too heavy, in aluminium', 'non più di cento', 'όχι πάνω από πενήντα']) expect(isSkip(t), t).toBe(false);
  });
  it.each(['Do you use German steel?', 'Do you ship to Italian customers?', 'Is it English oak?', "I don't speak English", 'Ist das deutscher Stahl?', 'Usate acciaio tedesco?'])('no wish for a language: %s', (t) => { expect(languageWish(t)).toBeNull(); });
  it.each([['Can we speak in German please', 'de'], ['Do you speak Italian?', 'it'], ['Können wir Englisch sprechen?', 'en'], ['Possiamo parlare in italiano, per favore', 'it'], ['Μπορούμε να μιλήσουμε ελληνικά;', 'el'], ['Greek', 'el']])('%s', (t, lang) => { expect(languageWish(t)).toBe(lang); });
  it('a language by its name, or by what is spoken', () => {
    expect([languageWish('English please'), languageWish('auf Deutsch bitte'), languageWish('ελληνικά'), languageWish('Do you have German steel in stock for my part today'), languageWish('English or German')]).toEqual(['en', 'de', 'el', null, null]);
    expect(heardLanguage('Ich habe eine Frage', 'de', 'en')).toBe('de');
    expect(heardLanguage('nein', 'de-DE', 'en')).toBe('de');
    expect([heardLanguage('no', 'it', 'en'), heardLanguage('okay', 'de', 'en'), heardLanguage('Bonjour à tous', 'fr', 'en'), heardLanguage('Hello there', 'en', 'en'), heardLanguage('Hello there', undefined, 'de')]).toEqual([null, null, null, null, null]);
  });
});

describe('an e-mail address in speech', () => {
  it.each([
    ['j o h n at example dot com', 'john@example.com'],
    ['My email is john.smith@example.com.', 'john.smith@example.com'],
    ['It is J-O-H-N at example dot co dot uk, thank you', 'john@example.co.uk'],
    ['a as in Anna, b like Bravo at example dot com', 'ab@example.com'],
    ['double s i at example dot com', 'ssi@example.com'],
    ['info underscore two at my dash firm dot eu', 'info_2@my-firm.eu'],
    ['m wie Martha, a wie Anton, x ät beispiel Punkt de', 'max@beispiel.de'],
    ['info Bindestrich eins Klammeraffe beispiel Punkt de', 'info-1@beispiel.de'],
    ['an ät beispiel Punkt de', 'an@beispiel.de'],
    ['a come Ancona, l chiocciola esempio punto it', 'al@esempio.it'],
    ['n i k o s παπάκι example τελεία gr', 'nikos@example.gr'],
    ["It's john at example dot com", 'john@example.com'],
    ["It's J-O-H-N at example dot com.", 'john@example.com'],
    ['It’s john at example dot com', 'john@example.com'],
    ["that's anna at example dot com", 'anna@example.com'],
    ["john at example dot com that's it", 'john@example.com'],
    ["john at example dot com, and that's all, thanks", 'john@example.com'],
    ["My email's john at example dot com", 'john@example.com'],
    ['Please send it to john at example dot com', 'john@example.com'],
    ['My e-mail address is john at example dot com', 'john@example.com'],
    ['Meine E-Mail-Adresse ist info at acme punkt de', 'info@acme.de'],
    ['Meine Email Adresse ist mail at acme punkt de', 'mail@acme.de'],
    ["L'indirizzo è anna chiocciola esempio punto it", 'anna@esempio.it'],
    ['hello dot world at example dot com', 'hello.world@example.com'],
    ['info κάτω παύλα τρία παπάκι example τελεία gr', 'info_3@example.gr'],
  ])('%s', (text, email) => { expect(emailFromSpeech(text)).toBe(email); });
  it.each(['', 'I do not have one', 'john at example', 'at example dot com', 'νίκος παπάκι example τελεία gr', 'john@@example.com', 'a..b@example.com', '<script>@example.com', `${'a'.repeat(80)} at example dot com`])('not an address: "%s"', (text) => {
    expect(emailFromSpeech(text)).toBeNull();
  });
  it.each([
    [['j o h n dot'], 's m i t h at example dot com', 'john.smith@example.com'],
    [['j o h n'], 's m i t h at example dot com', 'johnsmith@example.com'],
    [['my email is j o h n', 'dot'], 's m i t h at example dot com', 'john.smith@example.com'],
    [['It is john'], 'at example dot com', 'john@example.com'],
    // Not a piece of an address, or the caller starts again.
    [['let me see one moment'], 'john at example dot com', 'john@example.com'],
    [['hm'], 'john at example dot com', 'john@example.com'],
    [['j o n'], 'My address is john at example dot com', 'john@example.com'],
    [['john at example'], 'jane at example dot com', 'jane@example.com'],
    [['the big blue company'], 'at example dot com', 'bigbluecompany@example.com'],
  ])('in pieces: %s + "%s"', (pieces, text, email) => { expect(emailFromPieces(pieces.join('\n'), text)).toBe(email); });
  it.each([
    ['This is Jane, my email is jane at example dot com, which steel is best?', 'This is Jane, my email is [e-mail], which steel is best?'],
    ['Write to j a n e dot m at my dash firm dot co dot uk please', 'Write to [e-mail] please'],
    ['jane at example.com is mine', '[e-mail] is mine'],
    ['Schreiben Sie an m wie Martha, a wie Anton, x ät beispiel Punkt d e, danke', 'Schreiben Sie an [e-mail], danke'],
    ['scriva a gianna chiocciola esempio punto it grazie', 'scriva a [e-mail] grazie'],
    ['γράψτε στο nikos παπάκι example τελεία gr παρακαλώ', 'γράψτε στο [e-mail] παρακαλώ'],
  ])('is masked in a question: %s', (text, masked) => { expect(maskSpokenEmail(text)).toBe(masked); });
  it.each(['Can you hold a tolerance at one point five millimetres?', 'What happens at this point in the process?', 'Is steel good at a temperature of two hundred? Dot peening too?', 'I looked at it. Which steel is best?', 'Welcher Stahl hat einen Schmelzpunkt über tausend Grad?'])('a question without one stays: %s', (t) => { expect(maskSpokenEmail(t)).toBe(t); });
  it('is read back character by character', () => {
    expect(spelled('a_b-1@x.eu', 'en')).toBe('A, underscore, B, dash, 1, at, X, dot, E, U');
    expect(spelled('a@x.gr', 'el')).toBe('A, παπάκι, X, τελεία, G, R');
  });
});

describe('the fixed sentences', () => {
  const AI = { en: /AI assistant/, de: /KI-Assistent/, it: /intelligenza artificiale/, el: /τεχνητής νοημοσύνης/ };
  const NOTES = { en: /written notes/, de: /schriftliche Notizen/, it: /appunti scritti/, el: /γραπτές σημειώσεις/ };
  const RECORD = { en: /may I also record/, de: /auch aufzeichnen/, it: /posso anche registrarla/, el: /μπορώ και να την ηχογραφήσω/ };
  it.each(PHONE_LANGS)('%s: the first sentence says AI and notes and asks for permission', (lang) => {
    const first = PHONE_TEXTS[lang].opening.split(/[?;]/)[0];
    for (const re of [AI[lang], NOTES[lang], RECORD[lang]]) expect(first).toMatch(re);
    expect(first).not.toMatch(/[.!]/);
  });
  it.each(PHONE_LANGS)('%s: complete, no digit, no price, no date, no symbol a voice cannot read', (lang) => {
    const all = [...Object.values(PHONE_TEXTS[lang]), ...Object.values(ANSWER_TEXTS[lang])];
    expect(Object.keys(PHONE_TEXTS[lang])).toEqual(Object.keys(PHONE_TEXTS.en));
    for (const t of all) {
      expect(t.length).toBeGreaterThan(5);
      expect(t.replace('{letters}', '')).not.toMatch(/[\d€$%<>{}[\]@/]/);
    }
    expect(all.join(' ')).not.toMatch(/call you back|rufen Sie zurück|richiam|θα σας καλέσ/i);
    for (const t of Object.values(MAIL_TEXTS[lang])) expect(t).not.toMatch(/[\d€$%<>{}]/);
  });
});

describe('the opening sentence', () => {
  // A person approved exactly these words by the id VOICE_OPENING. Another wording: a new id here and in the registry, and
  // the draft for the lawyer (docs/roadmap/drafts/privacy-phone.md), never only the words.
  it('is the one of its id, and the draft for the lawyer has it word for word', () => {
    expect(VOICE_OPENING).toBe('opening_v1');
    expect((['en', 'de', 'it', 'el'] as const).map((l) => PHONE_TEXTS[l].opening)).toEqual([
      'Hello, this is the AI assistant of Microns Hub, I take written notes of our call, and I would like to ask: may I also record it? Please say yes or no.',
      'Guten Tag, hier spricht der KI-Assistent von Microns Hub, ich mache schriftliche Notizen zu unserem Gespräch und möchte Sie fragen: Darf ich es auch aufzeichnen? Bitte sagen Sie Ja oder Nein.',
      'Buongiorno, sono l’assistente di intelligenza artificiale di Microns Hub, prendo appunti scritti della nostra conversazione e vorrei chiederle: posso anche registrarla? Risponda sì o no, per favore.',
      'Γεια σας, είμαι ο βοηθός τεχνητής νοημοσύνης της Microns Hub, κρατάω γραπτές σημειώσεις από τη συνομιλία μας και θα ήθελα να σας ρωτήσω: μπορώ και να την ηχογραφήσω; Παρακαλώ πείτε ναι ή όχι.',
    ]);
    const draft = readFileSync(new URL('../../../../docs/roadmap/drafts/privacy-phone.md', import.meta.url), 'utf8');
    for (const t of Object.values(PHONE_TEXTS)) for (const k of ['opening', 'consent_again'] as const) expect(draft).toContain(t[k]);
  });
});
