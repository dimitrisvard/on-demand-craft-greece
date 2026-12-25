// What the telephone assistant says by itself, in the four languages of a call (roadmap WP 5.1). The answers to questions
// come from src/chat/answer.ts, with its fixed sentences; the two that speak of "this page" there have their own wording
// here (ANSWER_TEXTS).
//
// THE GREEK SENTENCES ARE TO BE CHECKED BY A NATIVE SPEAKER, and THE OPENING SENTENCE BY A LAWYER for Germany and Greece
// (drafts: docs/roadmap/drafts/privacy-phone.md).
//
// Rules
//   - `opening` is the first thing every caller hears: it is an AI, it takes notes, may it record. It cannot be interrupted.
//   - No price, no date, no promise that somebody calls back.
//   - Written to be heard: no symbols, no digits.
//   - The mail holds nothing the caller said: the address was dictated by somebody whose identity nobody checked.

import type { FixedText } from '../chat/texts';
import type { PhoneLang } from './number';

export type PhoneText =
  | 'opening' | 'consent_again' | 'consent_yes' | 'consent_no' | 'recording_failed' | 'recording_deleted'
  | 'help' | 'more' | 'moment' | 'question_limit' | 'person'
  | 'ask_name' | 'ask_company' | 'ask_part' | 'ask_quantity' | 'ask_email'
  | 'email_retry' | 'email_read' | 'email_confirm' | 'email_give_up' | 'link_sent' | 'link_not_sent'
  | 'still_there' | 'goodbye' | 'goodbye_silence' | 'goodbye_length' | 'failure';

export const PHONE_TEXTS: Readonly<Record<PhoneLang, Readonly<Record<PhoneText, string>>>> = {
  en: {
    opening: 'Hello, this is the AI assistant of Microns Hub, I take written notes of our call, and I would like to ask: may I also record it? Please say yes or no.',
    consent_again: 'I did not understand that. May I record this call? Please say yes or no.',
    consent_yes: 'Thank you. I am recording now.',
    consent_no: 'All right, I am not recording.',
    recording_failed: 'The recording does not work at the moment, so I only take notes.',
    recording_deleted: 'I have stopped the recording and it will be deleted.',
    help: 'How can I help you? Ask me a question about materials or manufacturing. Or say quote, and I will send you a link for your drawing by e-mail.',
    more: 'Do you have another question? Or would you like the link for a quote?',
    moment: 'One moment, please.',
    question_limit: 'I cannot answer more questions in this call. If you would like the link for your drawing, say quote.',
    person: 'I cannot connect you to a person. Our team will see this call. If you say quote, I will note your request.',
    ask_name: 'With pleasure. What is your name?',
    ask_company: 'Which company are you calling from?',
    ask_part: 'What kind of part do you need?',
    ask_quantity: 'How many pieces do you need?',
    ask_email: 'Which e-mail address should I send the link to? Please spell it letter by letter, and say at and dot.',
    email_retry: 'I did not get the address. Please spell it once more, slowly, letter by letter.',
    email_read: 'I understood: {letters}. Is that right? Please say yes or no.',
    email_confirm: 'Is the address right? Please say yes or no.',
    email_give_up: 'I could not note the address. You can send your drawing on our website, microns hub dot e u.',
    link_sent: 'Thank you. You will find the link for your drawing in your e-mail.',
    link_not_sent: 'I could not send the e-mail. You can send your drawing on our website, microns hub dot e u.',
    still_there: 'Are you still there?',
    goodbye: 'Thank you for your call. Goodbye.',
    goodbye_silence: 'I cannot hear you, so I am ending the call. Thank you for calling. Goodbye.',
    goodbye_length: 'I have to end the call here. Thank you for calling. Goodbye.',
    failure: 'I am sorry, the assistant of Microns Hub is not available at the moment. Our team will see that you called. You can also write to us on our website, microns hub dot e u. Goodbye.',
  },
  de: {
    opening: 'Guten Tag, hier spricht der KI-Assistent von Microns Hub, ich mache schriftliche Notizen zu unserem Gespräch und möchte Sie fragen: Darf ich es auch aufzeichnen? Bitte sagen Sie Ja oder Nein.',
    consent_again: 'Das habe ich nicht verstanden. Darf ich dieses Gespräch aufzeichnen? Bitte sagen Sie Ja oder Nein.',
    consent_yes: 'Danke. Die Aufzeichnung läuft jetzt.',
    consent_no: 'In Ordnung, ich zeichne nicht auf.',
    recording_failed: 'Die Aufzeichnung funktioniert gerade nicht, ich mache nur Notizen.',
    recording_deleted: 'Ich habe die Aufzeichnung beendet, sie wird gelöscht.',
    help: 'Wie kann ich Ihnen helfen? Stellen Sie mir eine Frage zu Werkstoffen oder zur Fertigung. Oder sagen Sie Angebot, dann schicke ich Ihnen per E-Mail einen Link für Ihre Zeichnung.',
    more: 'Haben Sie noch eine Frage? Oder möchten Sie den Link für ein Angebot?',
    moment: 'Einen Moment bitte.',
    question_limit: 'Weitere Fragen kann ich in diesem Gespräch nicht beantworten. Wenn Sie den Link für Ihre Zeichnung möchten, sagen Sie Angebot.',
    person: 'Ich kann Sie nicht mit einem Menschen verbinden. Unser Team sieht diesen Anruf. Wenn Sie Angebot sagen, nehme ich Ihre Anfrage auf.',
    ask_name: 'Gerne. Wie ist Ihr Name?',
    ask_company: 'Für welche Firma rufen Sie an?',
    ask_part: 'Was für ein Teil brauchen Sie?',
    ask_quantity: 'Wie viele Stück brauchen Sie?',
    ask_email: 'An welche E-Mail-Adresse soll ich den Link schicken? Bitte buchstabieren Sie sie und sagen Sie at und Punkt.',
    email_retry: 'Ich habe die Adresse nicht verstanden. Bitte buchstabieren Sie sie noch einmal langsam.',
    email_read: 'Ich habe verstanden: {letters}. Ist das richtig? Bitte sagen Sie Ja oder Nein.',
    email_confirm: 'Ist die Adresse richtig? Bitte sagen Sie Ja oder Nein.',
    email_give_up: 'Ich konnte die Adresse nicht aufnehmen. Sie können Ihre Zeichnung auf unserer Website senden, microns hub Punkt e u.',
    link_sent: 'Danke. Den Link für Ihre Zeichnung finden Sie in Ihren E-Mails.',
    link_not_sent: 'Ich konnte die E-Mail nicht senden. Sie können Ihre Zeichnung auf unserer Website senden, microns hub Punkt e u.',
    still_there: 'Sind Sie noch da?',
    goodbye: 'Danke für Ihren Anruf. Auf Wiederhören.',
    goodbye_silence: 'Ich höre Sie nicht und beende das Gespräch. Danke für Ihren Anruf. Auf Wiederhören.',
    goodbye_length: 'Ich muss das Gespräch hier beenden. Danke für Ihren Anruf. Auf Wiederhören.',
    failure: 'Es tut mir leid, der Assistent von Microns Hub ist im Moment nicht verfügbar. Unser Team sieht, dass Sie angerufen haben. Sie können uns auch über unsere Website schreiben, microns hub Punkt e u. Auf Wiederhören.',
  },
  it: {
    opening: 'Buongiorno, sono l’assistente di intelligenza artificiale di Microns Hub, prendo appunti scritti della nostra conversazione e vorrei chiederle: posso anche registrarla? Risponda sì o no, per favore.',
    consent_again: 'Non ho capito. Posso registrare questa chiamata? Risponda sì o no, per favore.',
    consent_yes: 'Grazie. La registrazione è attiva.',
    consent_no: 'Va bene, non registro.',
    recording_failed: 'Al momento la registrazione non funziona, quindi prendo solo appunti.',
    recording_deleted: 'Ho fermato la registrazione, che verrà cancellata.',
    help: 'Come posso aiutarla? Mi faccia una domanda sui materiali o sulla produzione. Oppure dica preventivo, e le invio per e-mail un link per il suo disegno.',
    more: 'Ha un’altra domanda? Oppure desidera il link per un preventivo?',
    moment: 'Un momento, per favore.',
    question_limit: 'In questa chiamata non posso rispondere ad altre domande. Se desidera il link per il suo disegno, dica preventivo.',
    person: 'Non posso metterla in contatto con una persona. Il nostro team vedrà questa chiamata. Se dice preventivo, annoto la sua richiesta.',
    ask_name: 'Volentieri. Come si chiama?',
    ask_company: 'Per quale azienda chiama?',
    ask_part: 'Di che tipo di pezzo ha bisogno?',
    ask_quantity: 'Quanti pezzi le servono?',
    ask_email: 'A quale indirizzo e-mail devo inviare il link? Lo dica lettera per lettera, con chiocciola e punto.',
    email_retry: 'Non ho capito l’indirizzo. Lo ripeta lentamente, lettera per lettera.',
    email_read: 'Ho capito: {letters}. È giusto? Risponda sì o no, per favore.',
    email_confirm: 'L’indirizzo è giusto? Risponda sì o no, per favore.',
    email_give_up: 'Non sono riuscito ad annotare l’indirizzo. Può inviare il suo disegno dal nostro sito, microns hub punto e u.',
    link_sent: 'Grazie. Trova il link per il suo disegno nella sua e-mail.',
    link_not_sent: 'Non sono riuscito a inviare l’e-mail. Può inviare il suo disegno dal nostro sito, microns hub punto e u.',
    still_there: 'È ancora in linea?',
    goodbye: 'Grazie per la chiamata. Arrivederci.',
    goodbye_silence: 'Non la sento, quindi termino la chiamata. Grazie per aver chiamato. Arrivederci.',
    goodbye_length: 'Devo terminare qui la chiamata. Grazie per aver chiamato. Arrivederci.',
    failure: 'Mi dispiace, l’assistente di Microns Hub non è disponibile al momento. Il nostro team vedrà che ha chiamato. Può anche scriverci dal nostro sito, microns hub punto e u. Arrivederci.',
  },
  el: {
    opening: 'Γεια σας, είμαι ο βοηθός τεχνητής νοημοσύνης της Microns Hub, κρατάω γραπτές σημειώσεις από τη συνομιλία μας και θα ήθελα να σας ρωτήσω: μπορώ και να την ηχογραφήσω; Παρακαλώ πείτε ναι ή όχι.',
    consent_again: 'Δεν το κατάλαβα. Μπορώ να ηχογραφήσω αυτή την κλήση; Παρακαλώ πείτε ναι ή όχι.',
    consent_yes: 'Ευχαριστώ. Η ηχογράφηση ξεκίνησε.',
    consent_no: 'Εντάξει, δεν ηχογραφώ.',
    recording_failed: 'Η ηχογράφηση δεν λειτουργεί αυτή τη στιγμή, οπότε κρατάω μόνο σημειώσεις.',
    recording_deleted: 'Σταμάτησα την ηχογράφηση και θα διαγραφεί.',
    help: 'Πώς μπορώ να σας βοηθήσω; Κάντε μου μια ερώτηση για υλικά ή για την κατασκευή εξαρτημάτων. Ή πείτε προσφορά, και θα σας στείλω με email έναν σύνδεσμο για το σχέδιό σας.',
    more: 'Έχετε άλλη ερώτηση; Ή θέλετε τον σύνδεσμο για μια προσφορά;',
    moment: 'Μια στιγμή, παρακαλώ.',
    question_limit: 'Δεν μπορώ να απαντήσω σε άλλες ερωτήσεις σε αυτή την κλήση. Αν θέλετε τον σύνδεσμο για το σχέδιό σας, πείτε προσφορά.',
    person: 'Δεν μπορώ να σας συνδέσω με κάποιον άνθρωπο. Η ομάδα μας θα δει αυτή την κλήση. Αν πείτε προσφορά, θα σημειώσω το αίτημά σας.',
    ask_name: 'Ευχαρίστως. Πώς ονομάζεστε;',
    ask_company: 'Από ποια εταιρεία καλείτε;',
    ask_part: 'Τι είδους εξάρτημα χρειάζεστε;',
    ask_quantity: 'Πόσα τεμάχια χρειάζεστε;',
    ask_email: 'Σε ποια διεύθυνση email να στείλω τον σύνδεσμο; Παρακαλώ πείτε την γράμμα προς γράμμα, με τις λέξεις παπάκι και τελεία.',
    email_retry: 'Δεν κατάλαβα τη διεύθυνση. Παρακαλώ πείτε την ξανά αργά, γράμμα προς γράμμα.',
    email_read: 'Κατάλαβα: {letters}. Είναι σωστό; Παρακαλώ πείτε ναι ή όχι.',
    email_confirm: 'Είναι σωστή η διεύθυνση; Παρακαλώ πείτε ναι ή όχι.',
    email_give_up: 'Δεν μπόρεσα να σημειώσω τη διεύθυνση. Μπορείτε να στείλετε το σχέδιό σας από τον ιστότοπό μας, microns hub τελεία e u.',
    link_sent: 'Ευχαριστώ. Θα βρείτε τον σύνδεσμο για το σχέδιό σας στα email σας.',
    link_not_sent: 'Δεν μπόρεσα να στείλω το email. Μπορείτε να στείλετε το σχέδιό σας από τον ιστότοπό μας, microns hub τελεία e u.',
    still_there: 'Είστε ακόμη στη γραμμή;',
    goodbye: 'Ευχαριστώ για την κλήση σας. Αντίο σας.',
    goodbye_silence: 'Δεν σας ακούω και τερματίζω την κλήση. Ευχαριστώ που καλέσατε. Αντίο σας.',
    goodbye_length: 'Πρέπει να τερματίσω την κλήση εδώ. Ευχαριστώ που καλέσατε. Αντίο σας.',
    failure: 'Λυπάμαι, ο βοηθός της Microns Hub δεν είναι διαθέσιμος αυτή τη στιγμή. Η ομάδα μας θα δει ότι καλέσατε. Μπορείτε επίσης να μας γράψετε από τον ιστότοπό μας, microns hub τελεία e u. Αντίο σας.',
  },
};

/** After the Greek opening, spoken in English: a foreign caller with a Greek number. Keys: LANG_KEYS in understand.ts. */
export const OTHER_LANGUAGE = 'For English, press one.';

/** Own wording of fixed sentences of src/chat/texts.ts. */
export const ANSWER_TEXTS: Readonly<Record<PhoneLang, Partial<Record<FixedText, string>>>> = {
  en: { no_answer: 'I have no answer to that. I can only help with questions about materials and manufacturing.', unavailable: 'I cannot answer questions at the moment. Our team will see your call.' },
  de: { no_answer: 'Darauf habe ich keine Antwort. Ich helfe nur bei Fragen zu Werkstoffen und zur Fertigung.', unavailable: 'Fragen kann ich im Moment nicht beantworten. Unser Team sieht Ihren Anruf.' },
  it: { no_answer: 'Non ho una risposta a questa domanda. Posso aiutare solo con domande sui materiali e sulla produzione.', unavailable: 'Al momento non posso rispondere a domande. Il nostro team vedrà la sua chiamata.' },
  el: { no_answer: 'Δεν έχω απάντηση σε αυτό. Μπορώ να βοηθήσω μόνο με ερωτήσεις για υλικά και για την κατασκευή εξαρτημάτων.', unavailable: 'Δεν μπορώ να απαντήσω σε ερωτήσεις αυτή τη στιγμή. Η ομάδα μας θα δει την κλήση σας.' },
};

/** The characters of an e-mail address that are not a letter or a digit, as they are read out. */
export const SYMBOL_NAMES: Readonly<Record<PhoneLang, Readonly<Record<string, string>>>> = {
  en: { '@': 'at', '.': 'dot', '-': 'dash', _: 'underscore', '+': 'plus' },
  de: { '@': 'at', '.': 'Punkt', '-': 'Bindestrich', _: 'Unterstrich', '+': 'plus' },
  it: { '@': 'chiocciola', '.': 'punto', '-': 'trattino', _: 'trattino basso', '+': 'più' },
  el: { '@': 'παπάκι', '.': 'τελεία', '-': 'παύλα', _: 'κάτω παύλα', '+': 'συν' },
};

export interface MailTexts { subject: string; hello: string; why: string; upload: string; button: string; portal: string; portal_button: string; not_you: string; regards: string }

/** The one mail of a call. */
export const MAIL_TEXTS: Readonly<Record<PhoneLang, MailTexts>> = {
  en: {
    subject: 'Your link to send a drawing to Microns Hub', hello: 'Hello,', why: 'This address was given in a telephone call to Microns Hub, with the wish to receive a link for a quote request.',
    upload: 'You can upload your drawing here:', button: 'Upload a drawing', portal: 'Your earlier requests are here:', portal_button: 'Open my requests',
    not_you: 'If you did not call us, please ignore this message. We send no further messages because of it.', regards: 'Kind regards',
  },
  de: {
    subject: 'Ihr Link, um Microns Hub eine Zeichnung zu senden', hello: 'Guten Tag,', why: 'Diese Adresse wurde in einem Anruf bei Microns Hub genannt, mit dem Wunsch, einen Link für eine Angebotsanfrage zu erhalten.',
    upload: 'Hier können Sie Ihre Zeichnung hochladen:', button: 'Zeichnung hochladen', portal: 'Ihre bisherigen Anfragen finden Sie hier:', portal_button: 'Meine Anfragen öffnen',
    not_you: 'Wenn Sie nicht angerufen haben, beachten Sie diese Nachricht bitte nicht. Wir senden deswegen keine weiteren Nachrichten.', regards: 'Mit freundlichen Grüßen',
  },
  it: {
    subject: 'Il suo link per inviare un disegno a Microns Hub', hello: 'Buongiorno,', why: 'Questo indirizzo è stato indicato in una telefonata a Microns Hub, con la richiesta di ricevere un link per un preventivo.',
    upload: 'Qui può caricare il suo disegno:', button: 'Carica un disegno', portal: 'Le sue richieste precedenti sono qui:', portal_button: 'Apri le mie richieste',
    not_you: 'Se non ci ha telefonato, ignori questo messaggio. Non le invieremo altri messaggi per questo motivo.', regards: 'Cordiali saluti',
  },
  el: {
    subject: 'Ο σύνδεσμος για να στείλετε σχέδιο στη Microns Hub', hello: 'Γεια σας,', why: 'Αυτή η διεύθυνση δόθηκε σε τηλεφωνική κλήση προς τη Microns Hub, με το αίτημα να σταλεί ένας σύνδεσμος για προσφορά.',
    upload: 'Εδώ μπορείτε να ανεβάσετε το σχέδιό σας (η σελίδα είναι στα αγγλικά):', button: 'Ανέβασμα σχεδίου', portal: 'Τα προηγούμενα αιτήματά σας είναι εδώ:', portal_button: 'Άνοιγμα των αιτημάτων μου',
    not_you: 'Αν δεν μας καλέσατε εσείς, αγνοήστε αυτό το μήνυμα. Δεν θα στείλουμε άλλο μήνυμα για αυτόν τον λόγο.', regards: 'Με εκτίμηση',
  },
};
