// Customer e-mail catalogue (rebuild step i18n-emails): subject and body texts of every e-mail a customer (not staff)
// receives, in the 14 site languages, chosen by the request's or the customer's language with English as fallback.
//
// Used by
//   - workers/ops/src/data-plane/rfq-notify.ts   request confirmation after the quote form (rfq_received)
//   - workers/ops/src/data-plane/auth/mail.ts    password reset (password_reset) and account link (account_link)
//   - api/emails.js (run by the site Worker)      contact-form auto-reply (contact_reply), quote sent from the
//                                                 dashboard with the offer PDF (quote_sent), legacy confirmation
//   - workers/ops/src/orders/                    order status mails, review request, reorder reminder (order*) and
//                                                 the review page (order_review_page)
//
// Rules
//   - Plain JavaScript (an ES module with customer-messages.d.ts beside it), so api/emails.js, which is plain JS on
//     both the site Worker and the Vercel rollback, imports the same file as the TypeScript Workers.
//   - Staff alerts stay in English and are not in this file.
//   - No reply-time promise, lead time, certification or customer name (docs/rebuild/FACTS.md, rule 8). The only
//     durations are the validity of the auth links (one hour, 24 hours), which the auth code enforces.
//   - Placeholders are {name}, {number}, {qty}, {files}, {phone}, {link}, {carrier}, {tracking} and {stars}. The texts hold no HTML; callers escape them.
//   - A key missing in a language falls back to the English text of that key.

/** The site languages (src/i18n, middleware/labels). */
export const CUSTOMER_LANGUAGES = Object.freeze(['cs', 'da', 'de', 'en', 'es', 'fi', 'fr', 'hu', 'it', 'nb', 'nl', 'pl', 'pt', 'sv']);

export const DEFAULT_CUSTOMER_LANGUAGE = 'en';

/** Phone number printed in the contact auto-reply (already used by the offer PDF and the old auto-reply). */
export const CONTACT_PHONE = '+30 697 007 7401';

export const CUSTOMER_MESSAGES = Object.freeze({
  en: {
    common: { hello: 'Hello {name},', hello_anon: 'Hello,', regards: 'Kind regards' },
    rfq_received: {
      subject: 'We received your quote request {number}',
      thanks: 'Thank you for your request. We have received it under the number {number}.',
      sent_heading: 'What you sent us:',
      quantity: 'quantity {qty}',
      files: 'files: {files}',
      files_line: 'Files: {files}',
      next_heading: 'What happens next:',
      step1: '1. We review your request, files and specifications.',
      step2: '2. We reply with a quote, or with questions if something is unclear.',
      step3: '3. You accept the quote and we start production.',
      add: 'If a file is missing or you want to add notes, reply to this e-mail and mention {number}.',
    },
    contact_reply: {
      subject: 'Thank you for contacting Microns Hub',
      heading: 'Thank you for your message',
      body: 'We have received your message and will answer you by e-mail. To send us a drawing or file, reply to this e-mail with it attached.',
      your_message: 'Your message:',
      next_heading: 'What happens next:',
      next1: 'We read your message.',
      next2: 'We answer by e-mail.',
      next3: 'If it is urgent, call us at {phone}.',
    },
    quote_sent: {
      subject: 'Your quotation {number} from Microns Hub',
      intro: 'Thank you for your request. Please find our quotation {number} attached as a PDF.',
      accept: 'To accept the quotation or to ask for changes, simply reply to this e-mail.',
      questions: 'If you have any questions about the quotation, we will be glad to help.',
      details: 'Details',
      ref: 'Reference number',
      company: 'Company',
      contact: 'Contact',
      date: 'Date',
    },
    password_reset: {
      subject: 'Reset your Microns Hub password',
      intro: 'We received a request to reset the password of your Microns Hub account.',
      action: 'Open this link within one hour to choose a new password:',
      button: 'Choose a new password',
      outro: 'If you did not ask for this, you can ignore this e-mail; your password stays as it is.',
    },
    account_link: {
      subject: 'Confirm your e-mail address to see your earlier requests',
      intro: 'A new Microns Hub account was registered with this e-mail address, which we already know from earlier requests.',
      action: 'Open this link within 24 hours to confirm the address and see those requests in the account:',
      next: 'You will then choose the password of the account. Every other sign-in of the account ends, and the password given at registration no longer works.',
      button: 'Confirm my e-mail address',
      outro: 'If you did not register, you can ignore this e-mail; nothing is linked until the link is opened.',
    },
    order: {
      number: 'Order number: {number}',
      parts: 'Parts:',
      account: 'You can follow the order in your account: {link}',
      questions: 'If you have a question about this order, reply to this e-mail.',
    },
    order_confirmed: {
      subject: 'Your order {number} is confirmed',
      intro: 'Thank you for your order. We have confirmed it under the number {number}.',
    },
    order_in_production: {
      subject: 'Your order {number} is in production',
      intro: 'We have started production of your order {number}.',
      photo: 'A photo from production is attached.',
    },
    order_shipped: {
      subject: 'Your order {number} has been shipped',
      intro: 'Your order {number} has been handed to the carrier and is on its way to you.',
      carrier: 'Carrier: {carrier}',
      tracking: 'Tracking number: {tracking}',
    },
    order_delivered: {
      subject: 'Your order {number} has been delivered',
      intro: 'Your order {number} has been marked as delivered. Please check the parts when you unpack them.',
      problem: 'If a part is missing or damaged, reply to this e-mail, with photos if possible.',
    },
    order_review: {
      subject: 'How satisfied are you with order {number}?',
      intro: 'We have delivered your order {number}. How satisfied are you with it?',
      rate: 'Choose your rating:',
      public: 'You can also write a public review if you like:',
      once: 'This is our only request for a rating for this order. If you do not want e-mails like this, reply to this e-mail and tell us.',
    },
    order_review_page: {
      title: 'Your rating for order {number}',
      lead: 'Choose a rating and confirm it.',
      stars: '{stars} of 5 stars',
      button: 'Send rating',
      choose: 'Choose a number of stars first.',
      thanks: 'Thank you. We have saved your rating.',
      public: 'You can also write a public review if you like:',
      low: 'What should we have done better? Your message goes straight to the owner.',
      comment: 'Your message',
      comment_button: 'Send message',
      comment_thanks: 'Thank you. We have passed your message on.',
      invalid: 'This link is no longer valid.',
    },
    order_reorder: {
      subject: 'Do you need the parts from order {number} again?',
      intro: 'Some time ago we made the parts of order {number} for you. We still have the details of that order.',
      action: 'To order the same parts again, open this page:',
      changes: 'If something has changed, reply to this e-mail and tell us what is different.',
    },
  },

  cs: {
    common: { hello: 'Dobrý den, {name},', hello_anon: 'Dobrý den,', regards: 'S pozdravem' },
    rfq_received: {
      subject: 'Vaši poptávku {number} jsme přijali',
      thanks: 'Děkujeme za Vaši poptávku. Přijali jsme ji pod číslem {number}.',
      sent_heading: 'Co jste nám poslali:',
      quantity: 'množství {qty}',
      files: 'soubory: {files}',
      files_line: 'Soubory: {files}',
      next_heading: 'Jak budeme postupovat:',
      step1: '1. Prověříme Vaši poptávku, soubory a specifikace.',
      step2: '2. Pošleme Vám cenovou nabídku, nebo se zeptáme, pokud bude něco nejasné.',
      step3: '3. Nabídku přijmete a my zahájíme výrobu.',
      add: 'Pokud chybí některý soubor nebo chcete doplnit poznámky, odpovězte na tento e-mail a uveďte číslo {number}.',
    },
    contact_reply: {
      subject: 'Děkujeme, že jste kontaktovali Microns Hub',
      heading: 'Děkujeme za Vaši zprávu',
      body: 'Vaši zprávu jsme přijali a odpovíme Vám e-mailem. Pokud nám chcete poslat výkres nebo soubor, odpovězte na tento e-mail a přiložte ho.',
      your_message: 'Vaše zpráva:',
      next_heading: 'Jak budeme postupovat:',
      next1: 'Přečteme si Vaši zprávu.',
      next2: 'Odpovíme Vám e-mailem.',
      next3: 'V naléhavých případech nám zavolejte na číslo {phone}.',
    },
    quote_sent: {
      subject: 'Vaše cenová nabídka {number} od Microns Hub',
      intro: 'Děkujeme za Vaši poptávku. V příloze najdete naši cenovou nabídku {number} ve formátu PDF.',
      accept: 'Chcete-li nabídku přijmout nebo požádat o změny, stačí odpovědět na tento e-mail.',
      questions: 'S případnými dotazy k nabídce Vám rádi pomůžeme.',
      details: 'Podrobnosti',
      ref: 'Referenční číslo',
      company: 'Firma',
      contact: 'Kontaktní osoba',
      date: 'Datum',
    },
    password_reset: {
      subject: 'Obnovení hesla k účtu Microns Hub',
      intro: 'Obdrželi jsme žádost o obnovení hesla k Vašemu účtu Microns Hub.',
      action: 'Otevřete tento odkaz do jedné hodiny a zvolte si nové heslo:',
      button: 'Zvolit nové heslo',
      outro: 'Pokud jste o to nežádali, můžete tento e-mail ignorovat; Vaše heslo zůstane beze změny.',
    },
    account_link: {
      subject: 'Potvrďte svou e-mailovou adresu a zobrazte své dřívější poptávky',
      intro: 'S touto e-mailovou adresou, kterou známe z dřívějších poptávek, byl zaregistrován nový účet Microns Hub.',
      action: 'Otevřete tento odkaz do 24 hodin, potvrďte adresu a zobrazte tyto poptávky v účtu:',
      next: 'Poté si zvolíte heslo k účtu. Všechna ostatní přihlášení k účtu skončí a heslo zadané při registraci přestane platit.',
      button: 'Potvrdit mou e-mailovou adresu',
      outro: 'Pokud jste se neregistrovali, můžete tento e-mail ignorovat; dokud odkaz neotevřete, nic se nepropojí.',
    },
    order: {
      number: 'Číslo objednávky: {number}',
      parts: 'Díly:',
      account: 'Objednávku můžete sledovat ve svém účtu: {link}',
      questions: 'Máte-li k této objednávce dotaz, odpovězte na tento e-mail.',
    },
    order_confirmed: {
      subject: 'Vaše objednávka {number} je potvrzena',
      intro: 'Děkujeme za objednávku. Potvrdili jsme ji pod číslem {number}.',
    },
    order_in_production: {
      subject: 'Vaše objednávka {number} je ve výrobě',
      intro: 'Zahájili jsme výrobu vaší objednávky {number}.',
      photo: 'V příloze posíláme fotografii z výroby.',
    },
    order_shipped: {
      subject: 'Vaše objednávka {number} byla odeslána',
      intro: 'Vaše objednávka {number} byla předána dopravci a je na cestě k vám.',
      carrier: 'Dopravce: {carrier}',
      tracking: 'Číslo zásilky: {tracking}',
    },
    order_delivered: {
      subject: 'Vaše objednávka {number} byla doručena',
      intro: 'Vaše objednávka {number} je vedena jako doručená. Při vybalování prosím díly zkontrolujte.',
      problem: 'Pokud nějaký díl chybí nebo je poškozený, odpovězte na tento e-mail, pokud možno s fotografiemi.',
    },
    order_review: {
      subject: 'Jak jste spokojeni s objednávkou {number}?',
      intro: 'Vaši objednávku {number} jsme doručili. Jak jste s ní spokojeni?',
      rate: 'Vyberte své hodnocení:',
      public: 'Chcete-li, můžete napsat i veřejnou recenzi:',
      once: 'O hodnocení této objednávky žádáme jen jednou. Pokud takové e-maily nechcete dostávat, odpovězte na tento e-mail a dejte nám vědět.',
    },
    order_review_page: {
      title: 'Vaše hodnocení objednávky {number}',
      lead: 'Vyberte hodnocení a potvrďte ho.',
      stars: '{stars} z 5 hvězdiček',
      button: 'Odeslat hodnocení',
      choose: 'Nejprve vyberte počet hvězdiček.',
      thanks: 'Děkujeme. Vaše hodnocení jsme uložili.',
      public: 'Chcete-li, můžete napsat i veřejnou recenzi:',
      low: 'Co jsme měli udělat lépe? Vaše zpráva jde přímo majiteli.',
      comment: 'Vaše zpráva',
      comment_button: 'Odeslat zprávu',
      comment_thanks: 'Děkujeme. Vaši zprávu jsme předali.',
      invalid: 'Tento odkaz už není platný.',
    },
    order_reorder: {
      subject: 'Potřebujete díly z objednávky {number} znovu?',
      intro: 'Před časem jsme pro vás vyrobili díly z objednávky {number}. Údaje o této objednávce stále máme.',
      action: 'Chcete-li stejné díly objednat znovu, otevřete tuto stránku:',
      changes: 'Pokud se něco změnilo, odpovězte na tento e-mail a napište nám, co je jinak.',
    },
  },

  da: {
    common: { hello: 'Kære {name},', hello_anon: 'Hej,', regards: 'Med venlig hilsen' },
    rfq_received: {
      subject: 'Vi har modtaget din tilbudsforespørgsel {number}',
      thanks: 'Tak for din forespørgsel. Vi har modtaget den under nummer {number}.',
      sent_heading: 'Det har du sendt os:',
      quantity: 'antal {qty}',
      files: 'filer: {files}',
      files_line: 'Filer: {files}',
      next_heading: 'Sådan fortsætter vi:',
      step1: '1. Vi gennemgår din forespørgsel, dine filer og specifikationer.',
      step2: '2. Vi svarer med et tilbud eller med spørgsmål, hvis noget er uklart.',
      step3: '3. Du accepterer tilbuddet, og vi går i gang med produktionen.',
      add: 'Hvis en fil mangler, eller du vil tilføje bemærkninger, så svar på denne e-mail og angiv nummer {number}.',
    },
    contact_reply: {
      subject: 'Tak for din henvendelse til Microns Hub',
      heading: 'Tak for din besked',
      body: 'Vi har modtaget din besked og svarer dig pr. e-mail. Hvis du vil sende os en tegning eller en fil, så svar på denne e-mail med den vedhæftet.',
      your_message: 'Din besked:',
      next_heading: 'Sådan fortsætter vi:',
      next1: 'Vi læser din besked.',
      next2: 'Vi svarer pr. e-mail.',
      next3: 'Hvis det haster, så ring til os på {phone}.',
    },
    quote_sent: {
      subject: 'Dit tilbud {number} fra Microns Hub',
      intro: 'Tak for din forespørgsel. Vedhæftet finder du vores tilbud {number} som PDF.',
      accept: 'Hvis du vil acceptere tilbuddet eller ønsker ændringer, skal du blot svare på denne e-mail.',
      questions: 'Har du spørgsmål til tilbuddet, hjælper vi gerne.',
      details: 'Detaljer',
      ref: 'Referencenummer',
      company: 'Virksomhed',
      contact: 'Kontaktperson',
      date: 'Dato',
    },
    password_reset: {
      subject: 'Nulstil din adgangskode til Microns Hub',
      intro: 'Vi har modtaget en anmodning om at nulstille adgangskoden til din Microns Hub-konto.',
      action: 'Åbn dette link inden for en time for at vælge en ny adgangskode:',
      button: 'Vælg en ny adgangskode',
      outro: 'Hvis du ikke har bedt om dette, kan du se bort fra denne e-mail; din adgangskode forbliver uændret.',
    },
    account_link: {
      subject: 'Bekræft din e-mailadresse for at se dine tidligere forespørgsler',
      intro: 'Der er oprettet en ny Microns Hub-konto med denne e-mailadresse, som vi allerede kender fra tidligere forespørgsler.',
      action: 'Åbn dette link inden for 24 timer for at bekræfte adressen og se disse forespørgsler på kontoen:',
      next: 'Derefter vælger du kontoens adgangskode. Alle andre logins på kontoen afsluttes, og den adgangskode, der blev angivet ved oprettelsen, virker ikke længere.',
      button: 'Bekræft min e-mailadresse',
      outro: 'Hvis du ikke har oprettet en konto, kan du se bort fra denne e-mail; intet bliver knyttet sammen, før linket åbnes.',
    },
    order: {
      number: 'Ordrenummer: {number}',
      parts: 'Emner:',
      account: 'Du kan følge ordren på din konto: {link}',
      questions: 'Hvis du har et spørgsmål om ordren, så svar på denne e-mail.',
    },
    order_confirmed: {
      subject: 'Din ordre {number} er bekræftet',
      intro: 'Tak for din ordre. Vi har bekræftet den under nummer {number}.',
    },
    order_in_production: {
      subject: 'Din ordre {number} er i produktion',
      intro: 'Vi er begyndt på produktionen af din ordre {number}.',
      photo: 'Et foto fra produktionen er vedhæftet.',
    },
    order_shipped: {
      subject: 'Din ordre {number} er afsendt',
      intro: 'Din ordre {number} er overdraget til transportøren og er på vej til dig.',
      carrier: 'Transportør: {carrier}',
      tracking: 'Sporingsnummer: {tracking}',
    },
    order_delivered: {
      subject: 'Din ordre {number} er leveret',
      intro: 'Din ordre {number} er registreret som leveret. Kontrollér emnerne, når du pakker dem ud.',
      problem: 'Hvis et emne mangler eller er beskadiget, så svar på denne e-mail, gerne med fotos.',
    },
    order_review: {
      subject: 'Hvor tilfreds er du med ordre {number}?',
      intro: 'Vi har leveret din ordre {number}. Hvor tilfreds er du med den?',
      rate: 'Vælg din vurdering:',
      public: 'Hvis du har lyst, kan du også skrive en offentlig anmeldelse:',
      once: 'Dette er den eneste gang, vi beder om en vurdering af denne ordre. Hvis du ikke ønsker sådanne e-mails, så svar på denne og sig til.',
    },
    order_review_page: {
      title: 'Din vurdering af ordre {number}',
      lead: 'Vælg en vurdering, og bekræft den.',
      stars: '{stars} af 5 stjerner',
      button: 'Send vurdering',
      choose: 'Vælg først et antal stjerner.',
      thanks: 'Tak. Vi har gemt din vurdering.',
      public: 'Hvis du har lyst, kan du også skrive en offentlig anmeldelse:',
      low: 'Hvad skulle vi have gjort bedre? Din besked går direkte til ejeren.',
      comment: 'Din besked',
      comment_button: 'Send besked',
      comment_thanks: 'Tak. Vi har givet din besked videre.',
      invalid: 'Dette link er ikke længere gyldigt.',
    },
    order_reorder: {
      subject: 'Har du brug for emnerne fra ordre {number} igen?',
      intro: 'For noget tid siden fremstillede vi emnerne i ordre {number} til dig. Vi har stadig oplysningerne om den ordre.',
      action: 'Åbn denne side for at bestille de samme emner igen:',
      changes: 'Hvis noget har ændret sig, så svar på denne e-mail, og fortæl os, hvad der er anderledes.',
    },
  },

  de: {
    common: { hello: 'Guten Tag {name},', hello_anon: 'Guten Tag,', regards: 'Mit freundlichen Grüßen' },
    rfq_received: {
      subject: 'Wir haben Ihre Angebotsanfrage {number} erhalten',
      thanks: 'Vielen Dank für Ihre Anfrage. Wir haben sie unter der Nummer {number} erhalten.',
      sent_heading: 'Ihre Angaben:',
      quantity: 'Menge {qty}',
      files: 'Dateien: {files}',
      files_line: 'Dateien: {files}',
      next_heading: 'So geht es weiter:',
      step1: '1. Wir prüfen Ihre Anfrage, Ihre Dateien und Spezifikationen.',
      step2: '2. Wir senden Ihnen ein Angebot oder melden uns mit Rückfragen, falls etwas unklar ist.',
      step3: '3. Sie nehmen das Angebot an, und wir beginnen mit der Fertigung.',
      add: 'Fehlt eine Datei oder möchten Sie Hinweise ergänzen, antworten Sie einfach auf diese E-Mail und nennen Sie die Nummer {number}.',
    },
    contact_reply: {
      subject: 'Vielen Dank für Ihre Nachricht an Microns Hub',
      heading: 'Vielen Dank für Ihre Nachricht',
      body: 'Wir haben Ihre Nachricht erhalten und antworten Ihnen per E-Mail. Wenn Sie uns eine Zeichnung oder Datei senden möchten, antworten Sie auf diese E-Mail und hängen Sie sie an.',
      your_message: 'Ihre Nachricht:',
      next_heading: 'So geht es weiter:',
      next1: 'Wir lesen Ihre Nachricht.',
      next2: 'Wir antworten Ihnen per E-Mail.',
      next3: 'In dringenden Fällen rufen Sie uns an: {phone}.',
    },
    quote_sent: {
      subject: 'Ihr Angebot {number} von Microns Hub',
      intro: 'Vielen Dank für Ihre Anfrage. Im Anhang finden Sie unser Angebot {number} als PDF.',
      accept: 'Um das Angebot anzunehmen oder Änderungen anzufragen, antworten Sie einfach auf diese E-Mail.',
      questions: 'Bei Fragen zum Angebot helfen wir Ihnen gern weiter.',
      details: 'Angaben',
      ref: 'Referenznummer',
      company: 'Firma',
      contact: 'Ansprechpartner',
      date: 'Datum',
    },
    password_reset: {
      subject: 'Passwort für Ihr Konto bei Microns Hub zurücksetzen',
      intro: 'Wir haben eine Anfrage erhalten, das Passwort Ihres Kontos bei Microns Hub zurückzusetzen.',
      action: 'Öffnen Sie diesen Link innerhalb einer Stunde, um ein neues Passwort festzulegen:',
      button: 'Neues Passwort festlegen',
      outro: 'Falls Sie dies nicht angefordert haben, können Sie diese E-Mail ignorieren; Ihr Passwort bleibt unverändert.',
    },
    account_link: {
      subject: 'Bestätigen Sie Ihre E-Mail-Adresse, um Ihre früheren Anfragen zu sehen',
      intro: 'Mit dieser E-Mail-Adresse, die wir bereits von früheren Anfragen kennen, wurde ein neues Konto bei Microns Hub registriert.',
      action: 'Öffnen Sie diesen Link innerhalb von 24 Stunden, um die Adresse zu bestätigen und diese Anfragen in Ihrem Konto zu sehen:',
      next: 'Anschließend legen Sie das Passwort des Kontos fest. Alle anderen Anmeldungen des Kontos werden beendet, und das bei der Registrierung angegebene Passwort gilt nicht mehr.',
      button: 'E-Mail-Adresse bestätigen',
      outro: 'Falls Sie sich nicht registriert haben, können Sie diese E-Mail ignorieren; es wird nichts verknüpft, solange der Link nicht geöffnet wird.',
    },
    order: {
      number: 'Auftragsnummer: {number}',
      parts: 'Teile:',
      account: 'In Ihrem Konto können Sie den Auftrag verfolgen: {link}',
      questions: 'Wenn Sie eine Frage zu diesem Auftrag haben, antworten Sie einfach auf diese E-Mail.',
    },
    order_confirmed: {
      subject: 'Ihr Auftrag {number} ist bestätigt',
      intro: 'Vielen Dank für Ihren Auftrag. Wir haben ihn unter der Nummer {number} bestätigt.',
    },
    order_in_production: {
      subject: 'Ihr Auftrag {number} ist in Produktion',
      intro: 'Wir haben mit der Fertigung Ihres Auftrags {number} begonnen.',
      photo: 'Ein Foto aus der Fertigung ist angehängt.',
    },
    order_shipped: {
      subject: 'Ihr Auftrag {number} wurde versendet',
      intro: 'Ihr Auftrag {number} wurde dem Versanddienst übergeben und ist auf dem Weg zu Ihnen.',
      carrier: 'Versanddienst: {carrier}',
      tracking: 'Sendungsnummer: {tracking}',
    },
    order_delivered: {
      subject: 'Ihr Auftrag {number} wurde zugestellt',
      intro: 'Ihr Auftrag {number} ist als zugestellt vermerkt. Bitte prüfen Sie die Teile beim Auspacken.',
      problem: 'Wenn ein Teil fehlt oder beschädigt ist, antworten Sie auf diese E-Mail, möglichst mit Fotos.',
    },
    order_review: {
      subject: 'Wie zufrieden sind Sie mit Auftrag {number}?',
      intro: 'Wir haben Ihren Auftrag {number} geliefert. Wie zufrieden sind Sie damit?',
      rate: 'Wählen Sie Ihre Bewertung:',
      public: 'Wenn Sie möchten, können Sie auch eine öffentliche Bewertung schreiben:',
      once: 'Dies ist unsere einzige Bitte um eine Bewertung für diesen Auftrag. Wenn Sie solche E-Mails nicht erhalten möchten, antworten Sie kurz auf diese E-Mail.',
    },
    order_review_page: {
      title: 'Ihre Bewertung zu Auftrag {number}',
      lead: 'Wählen Sie eine Bewertung und bestätigen Sie sie.',
      stars: '{stars} von 5 Sternen',
      button: 'Bewertung absenden',
      choose: 'Bitte wählen Sie zuerst eine Anzahl Sterne.',
      thanks: 'Vielen Dank. Wir haben Ihre Bewertung gespeichert.',
      public: 'Wenn Sie möchten, können Sie auch eine öffentliche Bewertung schreiben:',
      low: 'Was hätten wir besser machen sollen? Ihre Nachricht geht direkt an den Inhaber.',
      comment: 'Ihre Nachricht',
      comment_button: 'Nachricht senden',
      comment_thanks: 'Vielen Dank. Wir haben Ihre Nachricht weitergegeben.',
      invalid: 'Dieser Link ist nicht mehr gültig.',
    },
    order_reorder: {
      subject: 'Brauchen Sie die Teile aus Auftrag {number} noch einmal?',
      intro: 'Vor einiger Zeit haben wir die Teile von Auftrag {number} für Sie gefertigt. Die Angaben zu diesem Auftrag liegen uns noch vor.',
      action: 'Um dieselben Teile erneut zu bestellen, öffnen Sie diese Seite:',
      changes: 'Wenn sich etwas geändert hat, antworten Sie auf diese E-Mail und schreiben Sie uns, was anders ist.',
    },
  },

  es: {
    common: { hello: 'Hola, {name}:', hello_anon: 'Hola:', regards: 'Saludos cordiales' },
    rfq_received: {
      subject: 'Hemos recibido su solicitud de presupuesto {number}',
      thanks: 'Gracias por su solicitud. La hemos recibido con el número {number}.',
      sent_heading: 'Lo que nos ha enviado:',
      quantity: 'cantidad {qty}',
      files: 'archivos: {files}',
      files_line: 'Archivos: {files}',
      next_heading: 'Próximos pasos:',
      step1: '1. Revisamos su solicitud, sus archivos y especificaciones.',
      step2: '2. Le respondemos con un presupuesto o con preguntas si algo no está claro.',
      step3: '3. Usted acepta el presupuesto y comenzamos la fabricación.',
      add: 'Si falta algún archivo o desea añadir comentarios, responda a este correo indicando el número {number}.',
    },
    contact_reply: {
      subject: 'Gracias por contactar con Microns Hub',
      heading: 'Gracias por su mensaje',
      body: 'Hemos recibido su mensaje y le responderemos por correo electrónico. Para enviarnos un plano o un archivo, responda a este correo y adjúntelo.',
      your_message: 'Su mensaje:',
      next_heading: 'Próximos pasos:',
      next1: 'Leemos su mensaje.',
      next2: 'Le respondemos por correo electrónico.',
      next3: 'Si es urgente, llámenos al {phone}.',
    },
    quote_sent: {
      subject: 'Su presupuesto {number} de Microns Hub',
      intro: 'Gracias por su solicitud. Adjuntamos nuestro presupuesto {number} en formato PDF.',
      accept: 'Para aceptar el presupuesto o solicitar cambios, basta con responder a este correo.',
      questions: 'Si tiene alguna pregunta sobre el presupuesto, estaremos encantados de ayudarle.',
      details: 'Detalles',
      ref: 'Número de referencia',
      company: 'Empresa',
      contact: 'Persona de contacto',
      date: 'Fecha',
    },
    password_reset: {
      subject: 'Restablezca su contraseña de Microns Hub',
      intro: 'Hemos recibido una solicitud para restablecer la contraseña de su cuenta de Microns Hub.',
      action: 'Abra este enlace en el plazo de una hora para elegir una nueva contraseña:',
      button: 'Elegir una nueva contraseña',
      outro: 'Si no lo ha solicitado, puede ignorar este correo; su contraseña no cambiará.',
    },
    account_link: {
      subject: 'Confirme su dirección de correo para ver sus solicitudes anteriores',
      intro: 'Se ha registrado una nueva cuenta de Microns Hub con esta dirección de correo, que ya conocemos por solicitudes anteriores.',
      action: 'Abra este enlace en un plazo de 24 horas para confirmar la dirección y ver esas solicitudes en la cuenta:',
      next: 'A continuación elegirá la contraseña de la cuenta. Se cerrarán todas las demás sesiones de la cuenta y la contraseña indicada en el registro dejará de funcionar.',
      button: 'Confirmar mi dirección de correo',
      outro: 'Si no se ha registrado, puede ignorar este correo; no se vinculará nada hasta que se abra el enlace.',
    },
    order: {
      number: 'Número de pedido: {number}',
      parts: 'Piezas:',
      account: 'Puede seguir el pedido en su cuenta: {link}',
      questions: 'Si tiene alguna pregunta sobre este pedido, responda a este correo.',
    },
    order_confirmed: {
      subject: 'Su pedido {number} está confirmado',
      intro: 'Gracias por su pedido. Lo hemos confirmado con el número {number}.',
    },
    order_in_production: {
      subject: 'Su pedido {number} está en producción',
      intro: 'Hemos empezado la producción de su pedido {number}.',
      photo: 'Adjuntamos una foto de la producción.',
    },
    order_shipped: {
      subject: 'Su pedido {number} ha sido enviado',
      intro: 'Su pedido {number} se ha entregado al transportista y está en camino.',
      carrier: 'Transportista: {carrier}',
      tracking: 'Número de seguimiento: {tracking}',
    },
    order_delivered: {
      subject: 'Su pedido {number} ha sido entregado',
      intro: 'Su pedido {number} consta como entregado. Compruebe las piezas al desembalarlas.',
      problem: 'Si falta alguna pieza o está dañada, responda a este correo, con fotos si es posible.',
    },
    order_review: {
      subject: '¿Está satisfecho con el pedido {number}?',
      intro: 'Hemos entregado su pedido {number}. ¿Está satisfecho con él?',
      rate: 'Elija su valoración:',
      public: 'Si lo desea, también puede escribir una opinión pública:',
      once: 'Esta es la única vez que le pedimos una valoración de este pedido. Si no desea recibir correos como este, responda y díganoslo.',
    },
    order_review_page: {
      title: 'Su valoración del pedido {number}',
      lead: 'Elija una valoración y confírmela.',
      stars: '{stars} de 5 estrellas',
      button: 'Enviar valoración',
      choose: 'Elija primero un número de estrellas.',
      thanks: 'Gracias. Hemos guardado su valoración.',
      public: 'Si lo desea, también puede escribir una opinión pública:',
      low: '¿Qué deberíamos haber hecho mejor? Su mensaje llega directamente al propietario.',
      comment: 'Su mensaje',
      comment_button: 'Enviar mensaje',
      comment_thanks: 'Gracias. Hemos transmitido su mensaje.',
      invalid: 'Este enlace ya no es válido.',
    },
    order_reorder: {
      subject: '¿Necesita de nuevo las piezas del pedido {number}?',
      intro: 'Hace un tiempo fabricamos para usted las piezas del pedido {number}. Aún conservamos los datos de ese pedido.',
      action: 'Para volver a pedir las mismas piezas, abra esta página:',
      changes: 'Si algo ha cambiado, responda a este correo y díganos qué es diferente.',
    },
  },

  fi: {
    common: { hello: 'Hei {name},', hello_anon: 'Hei,', regards: 'Ystävällisin terveisin' },
    rfq_received: {
      subject: 'Olemme vastaanottaneet tarjouspyyntösi {number}',
      thanks: 'Kiitos tarjouspyynnöstäsi. Olemme vastaanottaneet sen numerolla {number}.',
      sent_heading: 'Lähettämäsi tiedot:',
      quantity: 'määrä {qty}',
      files: 'tiedostot: {files}',
      files_line: 'Tiedostot: {files}',
      next_heading: 'Näin jatkamme:',
      step1: '1. Käymme läpi tarjouspyyntösi, tiedostosi ja vaatimukset.',
      step2: '2. Lähetämme sinulle tarjouksen tai kysymyksiä, jos jokin on epäselvää.',
      step3: '3. Hyväksyt tarjouksen, ja aloitamme valmistuksen.',
      add: 'Jos tiedosto puuttuu tai haluat lisätä huomautuksia, vastaa tähän sähköpostiin ja mainitse numero {number}.',
    },
    contact_reply: {
      subject: 'Kiitos, että otit yhteyttä Microns Hubiin',
      heading: 'Kiitos viestistäsi',
      body: 'Olemme vastaanottaneet viestisi ja vastaamme sinulle sähköpostitse. Jos haluat lähettää meille piirustuksen tai tiedoston, vastaa tähän sähköpostiin ja liitä se mukaan.',
      your_message: 'Viestisi:',
      next_heading: 'Näin jatkamme:',
      next1: 'Luemme viestisi.',
      next2: 'Vastaamme sähköpostitse.',
      next3: 'Kiireellisissä asioissa soita meille numeroon {phone}.',
    },
    quote_sent: {
      subject: 'Tarjouksesi {number} – Microns Hub',
      intro: 'Kiitos tarjouspyynnöstäsi. Liitteenä on tarjouksemme {number} PDF-muodossa.',
      accept: 'Jos haluat hyväksyä tarjouksen tai pyytää muutoksia, vastaa vain tähän sähköpostiin.',
      questions: 'Autamme mielellämme, jos sinulla on kysyttävää tarjouksesta.',
      details: 'Tiedot',
      ref: 'Viitenumero',
      company: 'Yritys',
      contact: 'Yhteyshenkilö',
      date: 'Päivämäärä',
    },
    password_reset: {
      subject: 'Vaihda Microns Hub -tilisi salasana',
      intro: 'Saimme pyynnön vaihtaa Microns Hub -tilisi salasana.',
      action: 'Avaa tämä linkki tunnin kuluessa ja valitse uusi salasana:',
      button: 'Valitse uusi salasana',
      outro: 'Jos et pyytänyt tätä, voit jättää tämän viestin huomiotta; salasanasi pysyy ennallaan.',
    },
    account_link: {
      subject: 'Vahvista sähköpostiosoitteesi nähdäksesi aiemmat tarjouspyyntösi',
      intro: 'Tällä sähköpostiosoitteella, jonka tunnemme jo aiemmista tarjouspyynnöistä, on rekisteröity uusi Microns Hub -tili.',
      action: 'Avaa tämä linkki 24 tunnin kuluessa vahvistaaksesi osoitteen ja nähdäksesi nuo tarjouspyynnöt tililläsi:',
      next: 'Sen jälkeen valitset tilin salasanan. Kaikki tilin muut kirjautumiset päättyvät, eikä rekisteröinnissä annettu salasana enää toimi.',
      button: 'Vahvista sähköpostiosoitteeni',
      outro: 'Jos et rekisteröitynyt, voit jättää tämän viestin huomiotta; mitään ei yhdistetä ennen kuin linkki avataan.',
    },
    order: {
      number: 'Tilausnumero: {number}',
      parts: 'Osat:',
      account: 'Voit seurata tilausta omalla tililläsi: {link}',
      questions: 'Jos sinulla on kysyttävää tästä tilauksesta, vastaa tähän sähköpostiin.',
    },
    order_confirmed: {
      subject: 'Tilauksesi {number} on vahvistettu',
      intro: 'Kiitos tilauksestasi. Olemme vahvistaneet sen numerolla {number}.',
    },
    order_in_production: {
      subject: 'Tilauksesi {number} on tuotannossa',
      intro: 'Olemme aloittaneet tilauksesi {number} valmistuksen.',
      photo: 'Liitteenä on kuva tuotannosta.',
    },
    order_shipped: {
      subject: 'Tilauksesi {number} on lähetetty',
      intro: 'Tilauksesi {number} on luovutettu kuljetusyhtiölle ja on matkalla sinulle.',
      carrier: 'Kuljetusyhtiö: {carrier}',
      tracking: 'Seurantanumero: {tracking}',
    },
    order_delivered: {
      subject: 'Tilauksesi {number} on toimitettu',
      intro: 'Tilauksesi {number} on merkitty toimitetuksi. Tarkista osat, kun purat paketin.',
      problem: 'Jos jokin osa puuttuu tai on vaurioitunut, vastaa tähän sähköpostiin, mielellään kuvien kanssa.',
    },
    order_review: {
      subject: 'Kuinka tyytyväinen olet tilaukseen {number}?',
      intro: 'Olemme toimittaneet tilauksesi {number}. Kuinka tyytyväinen olet siihen?',
      rate: 'Valitse arviosi:',
      public: 'Halutessasi voit kirjoittaa myös julkisen arvostelun:',
      once: 'Tämä on ainoa kerta, kun pyydämme arviota tästä tilauksesta. Jos et halua tällaisia sähköposteja, vastaa tähän viestiin ja kerro siitä meille.',
    },
    order_review_page: {
      title: 'Arviosi tilauksesta {number}',
      lead: 'Valitse arvio ja vahvista se.',
      stars: '{stars}/5 tähteä',
      button: 'Lähetä arvio',
      choose: 'Valitse ensin tähtien määrä.',
      thanks: 'Kiitos. Arviosi on tallennettu.',
      public: 'Halutessasi voit kirjoittaa myös julkisen arvostelun:',
      low: 'Mitä meidän olisi pitänyt tehdä paremmin? Viestisi menee suoraan omistajalle.',
      comment: 'Viestisi',
      comment_button: 'Lähetä viesti',
      comment_thanks: 'Kiitos. Olemme välittäneet viestisi eteenpäin.',
      invalid: 'Tämä linkki ei ole enää voimassa.',
    },
    order_reorder: {
      subject: 'Tarvitsetko tilauksen {number} osia uudelleen?',
      intro: 'Valmistimme sinulle jokin aika sitten tilauksen {number} osat. Tilauksen tiedot ovat yhä tallessa.',
      action: 'Jos haluat tilata samat osat uudelleen, avaa tämä sivu:',
      changes: 'Jos jokin on muuttunut, vastaa tähän sähköpostiin ja kerro, mikä on toisin.',
    },
  },

  fr: {
    common: { hello: 'Bonjour {name},', hello_anon: 'Bonjour,', regards: 'Cordialement' },
    rfq_received: {
      subject: 'Nous avons bien reçu votre demande de devis {number}',
      thanks: "Merci pour votre demande. Nous l'avons bien reçue sous le numéro {number}.",
      sent_heading: 'Ce que vous nous avez envoyé :',
      quantity: 'quantité {qty}',
      files: 'fichiers : {files}',
      files_line: 'Fichiers : {files}',
      next_heading: 'Les prochaines étapes :',
      step1: '1. Nous examinons votre demande, vos fichiers et vos spécifications.',
      step2: "2. Nous vous répondons avec un devis, ou avec des questions si un point n'est pas clair.",
      step3: '3. Vous acceptez le devis et nous lançons la fabrication.',
      add: "S'il manque un fichier ou si vous souhaitez ajouter des remarques, répondez à cet e-mail en indiquant le numéro {number}.",
    },
    contact_reply: {
      subject: "Merci d'avoir contacté Microns Hub",
      heading: 'Merci pour votre message',
      body: 'Nous avons bien reçu votre message et vous répondrons par e-mail. Pour nous envoyer un plan ou un fichier, répondez à cet e-mail en le joignant.',
      your_message: 'Votre message :',
      next_heading: 'Les prochaines étapes :',
      next1: 'Nous lisons votre message.',
      next2: 'Nous vous répondons par e-mail.',
      next3: "En cas d'urgence, appelez-nous au {phone}.",
    },
    quote_sent: {
      subject: 'Votre devis {number} de Microns Hub',
      intro: 'Merci pour votre demande. Vous trouverez ci-joint notre devis {number} au format PDF.',
      accept: 'Pour accepter le devis ou demander des modifications, il vous suffit de répondre à cet e-mail.',
      questions: 'Pour toute question concernant le devis, nous restons à votre disposition.',
      details: 'Détails',
      ref: 'Numéro de référence',
      company: 'Société',
      contact: 'Interlocuteur',
      date: 'Date',
    },
    password_reset: {
      subject: 'Réinitialisez votre mot de passe Microns Hub',
      intro: 'Nous avons reçu une demande de réinitialisation du mot de passe de votre compte Microns Hub.',
      action: "Ouvrez ce lien dans l'heure qui suit pour choisir un nouveau mot de passe :",
      button: 'Choisir un nouveau mot de passe',
      outro: "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail ; votre mot de passe reste inchangé.",
    },
    account_link: {
      subject: 'Confirmez votre adresse e-mail pour voir vos demandes précédentes',
      intro: 'Un nouveau compte Microns Hub a été créé avec cette adresse e-mail, que nous connaissons déjà grâce à des demandes précédentes.',
      action: "Ouvrez ce lien dans les 24 heures pour confirmer l'adresse et retrouver ces demandes dans le compte :",
      next: "Vous choisirez ensuite le mot de passe du compte. Toutes les autres sessions du compte seront fermées et le mot de passe indiqué lors de l'inscription ne fonctionnera plus.",
      button: 'Confirmer mon adresse e-mail',
      outro: "Si vous ne vous êtes pas inscrit, ignorez cet e-mail ; rien n'est associé tant que le lien n'est pas ouvert.",
    },
    order: {
      number: 'Numéro de commande : {number}',
      parts: 'Pièces :',
      account: 'Vous pouvez suivre la commande dans votre compte : {link}',
      questions: 'Si vous avez une question sur cette commande, répondez à cet e-mail.',
    },
    order_confirmed: {
      subject: 'Votre commande {number} est confirmée',
      intro: "Merci pour votre commande. Nous l'avons confirmée sous le numéro {number}.",
    },
    order_in_production: {
      subject: 'Votre commande {number} est en production',
      intro: 'Nous avons commencé la production de votre commande {number}.',
      photo: 'Une photo prise en production est jointe.',
    },
    order_shipped: {
      subject: 'Votre commande {number} a été expédiée',
      intro: 'Votre commande {number} a été remise au transporteur et est en route vers vous.',
      carrier: 'Transporteur : {carrier}',
      tracking: 'Numéro de suivi : {tracking}',
    },
    order_delivered: {
      subject: 'Votre commande {number} a été livrée',
      intro: 'Votre commande {number} est enregistrée comme livrée. Merci de vérifier les pièces au déballage.',
      problem: 'Si une pièce manque ou est abîmée, répondez à cet e-mail, si possible avec des photos.',
    },
    order_review: {
      subject: 'Êtes-vous satisfait de la commande {number} ?',
      intro: 'Nous avons livré votre commande {number}. En êtes-vous satisfait ?',
      rate: 'Choisissez votre note :',
      public: 'Si vous le souhaitez, vous pouvez aussi publier un avis :',
      once: "C'est notre seule demande d'avis pour cette commande. Si vous ne souhaitez pas recevoir ce type d'e-mail, répondez à celui-ci pour nous le dire.",
    },
    order_review_page: {
      title: 'Votre avis sur la commande {number}',
      lead: 'Choisissez une note et confirmez-la.',
      stars: 'Note de {stars} sur 5',
      button: 'Envoyer la note',
      choose: "Choisissez d'abord un nombre d'étoiles.",
      thanks: 'Merci. Nous avons enregistré votre note.',
      public: 'Si vous le souhaitez, vous pouvez aussi publier un avis :',
      low: "Qu'aurions-nous dû mieux faire ? Votre message parvient directement au gérant.",
      comment: 'Votre message',
      comment_button: 'Envoyer le message',
      comment_thanks: 'Merci. Nous avons transmis votre message.',
      invalid: "Ce lien n'est plus valable.",
    },
    order_reorder: {
      subject: 'Avez-vous de nouveau besoin des pièces de la commande {number} ?',
      intro: 'Il y a quelque temps, nous avons fabriqué pour vous les pièces de la commande {number}. Nous avons conservé les données de cette commande.',
      action: 'Pour commander à nouveau les mêmes pièces, ouvrez cette page :',
      changes: 'Si quelque chose a changé, répondez à cet e-mail en nous indiquant ce qui est différent.',
    },
  },

  hu: {
    common: { hello: 'Tisztelt {name}!', hello_anon: 'Tisztelt Ügyfelünk!', regards: 'Üdvözlettel' },
    rfq_received: {
      subject: 'Megkaptuk ajánlatkérését ({number})',
      thanks: 'Köszönjük megkeresését. Ajánlatkérését {number} számon rögzítettük.',
      sent_heading: 'Az Ön által küldött adatok:',
      quantity: 'mennyiség: {qty}',
      files: 'fájlok: {files}',
      files_line: 'Fájlok: {files}',
      next_heading: 'A következő lépések:',
      step1: '1. Átnézzük ajánlatkérését, a fájlokat és a műszaki előírásokat.',
      step2: '2. Árajánlattal válaszolunk, vagy kérdéseket teszünk fel, ha valami nem egyértelmű.',
      step3: '3. Ön elfogadja az árajánlatot, mi pedig megkezdjük a gyártást.',
      add: 'Ha hiányzik egy fájl, vagy megjegyzést szeretne hozzáadni, válaszoljon erre az e-mailre, és adja meg a(z) {number} számot.',
    },
    contact_reply: {
      subject: 'Köszönjük, hogy felvette a kapcsolatot a Microns Hubbal',
      heading: 'Köszönjük üzenetét',
      body: 'Üzenetét megkaptuk, és e-mailben válaszolunk. Ha rajzot vagy fájlt szeretne küldeni, válaszoljon erre az e-mailre, és csatolja azt.',
      your_message: 'Az Ön üzenete:',
      next_heading: 'A következő lépések:',
      next1: 'Elolvassuk üzenetét.',
      next2: 'E-mailben válaszolunk.',
      next3: 'Sürgős esetben hívjon minket a {phone} telefonszámon.',
    },
    quote_sent: {
      subject: 'A Microns Hub árajánlata: {number}',
      intro: 'Köszönjük ajánlatkérését. Mellékelten PDF formátumban küldjük árajánlatunkat ({number}).',
      accept: 'Az árajánlat elfogadásához vagy módosítás kéréséhez egyszerűen válaszoljon erre az e-mailre.',
      questions: 'Ha kérdése van az árajánlattal kapcsolatban, szívesen segítünk.',
      details: 'Részletek',
      ref: 'Hivatkozási szám',
      company: 'Cég',
      contact: 'Kapcsolattartó',
      date: 'Dátum',
    },
    password_reset: {
      subject: 'Microns Hub-jelszavának visszaállítása',
      intro: 'Kérést kaptunk Microns Hub-fiókja jelszavának visszaállítására.',
      action: 'Új jelszó megadásához egy órán belül nyissa meg ezt a linket:',
      button: 'Új jelszó megadása',
      outro: 'Ha nem Ön kérte, hagyja figyelmen kívül ezt az e-mailt; jelszava változatlan marad.',
    },
    account_link: {
      subject: 'Erősítse meg e-mail-címét korábbi ajánlatkéréseinek megtekintéséhez',
      intro: 'Ezzel az e-mail-címmel, amelyet korábbi ajánlatkérésekből már ismerünk, új Microns Hub-fiókot regisztráltak.',
      action: '24 órán belül nyissa meg ezt a linket a cím megerősítéséhez és a korábbi ajánlatkérések megtekintéséhez a fiókban:',
      next: 'Ezután megadja a fiók jelszavát. A fiók minden más bejelentkezése megszűnik, és a regisztrációkor megadott jelszó többé nem érvényes.',
      button: 'E-mail-címem megerősítése',
      outro: 'Ha nem Ön regisztrált, hagyja figyelmen kívül ezt az e-mailt; amíg a linket nem nyitják meg, semmi sem kapcsolódik össze.',
    },
    order: {
      number: 'Rendelésszám: {number}',
      parts: 'Alkatrészek:',
      account: 'A rendelést a fiókjában követheti nyomon: {link}',
      questions: 'Ha kérdése van a rendeléssel kapcsolatban, válaszoljon erre az e-mailre.',
    },
    order_confirmed: {
      subject: 'Visszaigazoltuk a(z) {number} számú rendelését',
      intro: 'Köszönjük a rendelését. A(z) {number} számon visszaigazoltuk.',
    },
    order_in_production: {
      subject: 'Megkezdtük a(z) {number} számú rendelés gyártását',
      intro: 'Megkezdtük a(z) {number} számú rendelésének gyártását.',
      photo: 'Mellékelünk egy fényképet a gyártásról.',
    },
    order_shipped: {
      subject: 'Feladtuk a(z) {number} számú rendelését',
      intro: 'A(z) {number} számú rendelése már a szállítónál van, és úton van Önhöz.',
      carrier: 'Szállító: {carrier}',
      tracking: 'Nyomkövetési szám: {tracking}',
    },
    order_delivered: {
      subject: 'Kézbesítettük a(z) {number} számú rendelését',
      intro: 'A(z) {number} számú rendelése kézbesítettként szerepel nálunk. Kérjük, kicsomagoláskor ellenőrizze az alkatrészeket.',
      problem: 'Ha egy alkatrész hiányzik vagy sérült, válaszoljon erre az e-mailre, lehetőleg fényképekkel.',
    },
    order_review: {
      subject: 'Mennyire elégedett a(z) {number} számú rendeléssel?',
      intro: 'Kézbesítettük a(z) {number} számú rendelését. Mennyire elégedett vele?',
      rate: 'Válassza ki az értékelését:',
      public: 'Ha szeretné, nyilvános véleményt is írhat:',
      once: 'Ehhez a rendeléshez csak egyszer kérünk értékelést. Ha nem szeretne ilyen e-maileket kapni, válaszoljon erre, és jelezze nekünk.',
    },
    order_review_page: {
      title: 'A(z) {number} számú rendelés értékelése',
      lead: 'Válasszon értékelést, és erősítse meg.',
      stars: '{stars} csillag az 5-ből',
      button: 'Értékelés küldése',
      choose: 'Először válassza ki a csillagok számát.',
      thanks: 'Köszönjük. Elmentettük az értékelését.',
      public: 'Ha szeretné, nyilvános véleményt is írhat:',
      low: 'Mit kellett volna jobban csinálnunk? Az üzenete közvetlenül a tulajdonoshoz kerül.',
      comment: 'Az Ön üzenete',
      comment_button: 'Üzenet küldése',
      comment_thanks: 'Köszönjük. Továbbítottuk az üzenetét.',
      invalid: 'Ez a hivatkozás már nem érvényes.',
    },
    order_reorder: {
      subject: 'Szüksége van újra a(z) {number} számú rendelés alkatrészeire?',
      intro: 'Egy ideje legyártottuk Önnek a(z) {number} számú rendelés alkatrészeit. A rendelés adatai még megvannak nálunk.',
      action: 'Ha ugyanezeket az alkatrészeket újra megrendelné, nyissa meg ezt az oldalt:',
      changes: 'Ha valami megváltozott, válaszoljon erre az e-mailre, és írja meg, mi más.',
    },
  },

  it: {
    common: { hello: 'Gentile {name},', hello_anon: 'Gentile cliente,', regards: 'Cordiali saluti' },
    rfq_received: {
      subject: 'Abbiamo ricevuto la Sua richiesta di preventivo {number}',
      thanks: "Grazie per la Sua richiesta. L'abbiamo ricevuta con il numero {number}.",
      sent_heading: 'Cosa ci ha inviato:',
      quantity: 'quantità {qty}',
      files: 'file: {files}',
      files_line: 'File: {files}',
      next_heading: 'Prossimi passi:',
      step1: '1. Esaminiamo la Sua richiesta, i file e le specifiche.',
      step2: '2. Le rispondiamo con un preventivo, oppure con delle domande se qualcosa non è chiaro.',
      step3: '3. Lei accetta il preventivo e avviamo la produzione.',
      add: 'Se manca un file o desidera aggiungere delle note, risponda a questa e-mail indicando il numero {number}.',
    },
    contact_reply: {
      subject: 'Grazie per aver contattato Microns Hub',
      heading: 'Grazie per il Suo messaggio',
      body: 'Abbiamo ricevuto il Suo messaggio e Le risponderemo via e-mail. Per inviarci un disegno o un file, risponda a questa e-mail allegandolo.',
      your_message: 'Il Suo messaggio:',
      next_heading: 'Prossimi passi:',
      next1: 'Leggiamo il Suo messaggio.',
      next2: 'Le rispondiamo via e-mail.',
      next3: 'In caso di urgenza, ci chiami al numero {phone}.',
    },
    quote_sent: {
      subject: 'Il Suo preventivo {number} da Microns Hub',
      intro: 'Grazie per la Sua richiesta. In allegato trova il nostro preventivo {number} in formato PDF.',
      accept: 'Per accettare il preventivo o richiedere modifiche, è sufficiente rispondere a questa e-mail.',
      questions: 'Per qualsiasi domanda sul preventivo, saremo lieti di aiutarLa.',
      details: 'Dettagli',
      ref: 'Numero di riferimento',
      company: 'Azienda',
      contact: 'Referente',
      date: 'Data',
    },
    password_reset: {
      subject: 'Reimposti la password del Suo account Microns Hub',
      intro: 'Abbiamo ricevuto una richiesta di reimpostazione della password del Suo account Microns Hub.',
      action: "Apra questo link entro un'ora per scegliere una nuova password:",
      button: 'Scegli una nuova password',
      outro: 'Se non ha richiesto Lei la reimpostazione, può ignorare questa e-mail; la Sua password resta invariata.',
    },
    account_link: {
      subject: 'Confermi il Suo indirizzo e-mail per vedere le Sue richieste precedenti',
      intro: 'Con questo indirizzo e-mail, che conosciamo già da richieste precedenti, è stato registrato un nuovo account Microns Hub.',
      action: "Apra questo link entro 24 ore per confermare l'indirizzo e vedere quelle richieste nell'account:",
      next: "Sceglierà poi la password dell'account. Tutti gli altri accessi all'account verranno chiusi e la password indicata alla registrazione non sarà più valida.",
      button: 'Conferma il mio indirizzo e-mail',
      outro: 'Se non si è registrato, può ignorare questa e-mail; nulla viene collegato finché il link non viene aperto.',
    },
    order: {
      number: "Numero d'ordine: {number}",
      parts: 'Pezzi:',
      account: "Può seguire l'ordine nel Suo account: {link}",
      questions: 'Se ha una domanda su questo ordine, risponda a questa e-mail.',
    },
    order_confirmed: {
      subject: 'Il Suo ordine {number} è confermato',
      intro: 'Grazie per il Suo ordine. Lo abbiamo confermato con il numero {number}.',
    },
    order_in_production: {
      subject: 'Il Suo ordine {number} è in produzione',
      intro: 'Abbiamo iniziato la produzione del Suo ordine {number}.',
      photo: 'In allegato trova una foto della produzione.',
    },
    order_shipped: {
      subject: 'Il Suo ordine {number} è stato spedito',
      intro: 'Il Suo ordine {number} è stato affidato al corriere ed è in viaggio verso di Lei.',
      carrier: 'Corriere: {carrier}',
      tracking: 'Numero di tracciamento: {tracking}',
    },
    order_delivered: {
      subject: 'Il Suo ordine {number} è stato consegnato',
      intro: "Il Suo ordine {number} risulta consegnato. La preghiamo di controllare i pezzi quando apre l'imballo.",
      problem: 'Se un pezzo manca o è danneggiato, risponda a questa e-mail, se possibile con delle foto.',
    },
    order_review: {
      subject: "È soddisfatto dell'ordine {number}?",
      intro: 'Abbiamo consegnato il Suo ordine {number}. Ne è soddisfatto?',
      rate: 'Scelga la Sua valutazione:',
      public: 'Se lo desidera, può anche scrivere una recensione pubblica:',
      once: 'Questa è la nostra unica richiesta di valutazione per questo ordine. Se non desidera ricevere e-mail come questa, risponda e ce lo faccia sapere.',
    },
    order_review_page: {
      title: "La Sua valutazione dell'ordine {number}",
      lead: 'Scelga una valutazione e la confermi.',
      stars: '{stars} su 5 stelle',
      button: 'Invia la valutazione',
      choose: 'Scelga prima un numero di stelle.',
      thanks: 'Grazie. Abbiamo salvato la Sua valutazione.',
      public: 'Se lo desidera, può anche scrivere una recensione pubblica:',
      low: 'Che cosa avremmo dovuto fare meglio? Il Suo messaggio arriva direttamente al titolare.',
      comment: 'Il Suo messaggio',
      comment_button: 'Invia il messaggio',
      comment_thanks: 'Grazie. Abbiamo inoltrato il Suo messaggio.',
      invalid: 'Questo link non è più valido.',
    },
    order_reorder: {
      subject: "Le servono di nuovo i pezzi dell'ordine {number}?",
      intro: "Qualche tempo fa abbiamo prodotto per Lei i pezzi dell'ordine {number}. Abbiamo ancora i dati di quell'ordine.",
      action: 'Per ordinare di nuovo gli stessi pezzi, apra questa pagina:',
      changes: 'Se qualcosa è cambiato, risponda a questa e-mail e ci dica che cosa è diverso.',
    },
  },

  nb: {
    common: { hello: 'Hei {name},', hello_anon: 'Hei,', regards: 'Med vennlig hilsen' },
    rfq_received: {
      subject: 'Vi har mottatt din tilbudsforespørsel {number}',
      thanks: 'Takk for forespørselen. Vi har mottatt den med nummer {number}.',
      sent_heading: 'Dette har du sendt oss:',
      quantity: 'antall {qty}',
      files: 'filer: {files}',
      files_line: 'Filer: {files}',
      next_heading: 'Slik går vi videre:',
      step1: '1. Vi går gjennom forespørselen, filene og spesifikasjonene dine.',
      step2: '2. Vi svarer med et tilbud, eller med spørsmål hvis noe er uklart.',
      step3: '3. Du godtar tilbudet, og vi starter produksjonen.',
      add: 'Hvis en fil mangler eller du vil legge til merknader, kan du svare på denne e-posten og oppgi nummer {number}.',
    },
    contact_reply: {
      subject: 'Takk for at du kontaktet Microns Hub',
      heading: 'Takk for meldingen din',
      body: 'Vi har mottatt meldingen din og svarer deg på e-post. Vil du sende oss en tegning eller en fil, kan du svare på denne e-posten med vedlegget.',
      your_message: 'Meldingen din:',
      next_heading: 'Slik går vi videre:',
      next1: 'Vi leser meldingen din.',
      next2: 'Vi svarer på e-post.',
      next3: 'Hvis det haster, ring oss på {phone}.',
    },
    quote_sent: {
      subject: 'Ditt tilbud {number} fra Microns Hub',
      intro: 'Takk for forespørselen. Vedlagt finner du vårt tilbud {number} som PDF.',
      accept: 'For å godta tilbudet eller be om endringer kan du ganske enkelt svare på denne e-posten.',
      questions: 'Har du spørsmål om tilbudet, hjelper vi deg gjerne.',
      details: 'Detaljer',
      ref: 'Referansenummer',
      company: 'Firma',
      contact: 'Kontaktperson',
      date: 'Dato',
    },
    password_reset: {
      subject: 'Tilbakestill passordet ditt hos Microns Hub',
      intro: 'Vi har mottatt en forespørsel om å tilbakestille passordet til Microns Hub-kontoen din.',
      action: 'Åpne denne lenken innen én time for å velge et nytt passord:',
      button: 'Velg et nytt passord',
      outro: 'Hvis du ikke ba om dette, kan du se bort fra denne e-posten; passordet ditt forblir uendret.',
    },
    account_link: {
      subject: 'Bekreft e-postadressen din for å se dine tidligere forespørsler',
      intro: 'Det er registrert en ny Microns Hub-konto med denne e-postadressen, som vi allerede kjenner fra tidligere forespørsler.',
      action: 'Åpne denne lenken innen 24 timer for å bekrefte adressen og se disse forespørslene i kontoen:',
      next: 'Deretter velger du passordet til kontoen. Alle andre innlogginger på kontoen avsluttes, og passordet du oppga ved registreringen, virker ikke lenger.',
      button: 'Bekreft e-postadressen min',
      outro: 'Hvis du ikke har registrert deg, kan du se bort fra denne e-posten; ingenting kobles sammen før lenken åpnes.',
    },
    order: {
      number: 'Ordrenummer: {number}',
      parts: 'Deler:',
      account: 'Du kan følge ordren på kontoen din: {link}',
      questions: 'Hvis du har et spørsmål om ordren, kan du svare på denne e-posten.',
    },
    order_confirmed: {
      subject: 'Ordren din {number} er bekreftet',
      intro: 'Takk for ordren. Vi har bekreftet den med nummer {number}.',
    },
    order_in_production: {
      subject: 'Ordren din {number} er i produksjon',
      intro: 'Vi har startet produksjonen av ordren din {number}.',
      photo: 'Et bilde fra produksjonen er vedlagt.',
    },
    order_shipped: {
      subject: 'Ordren din {number} er sendt',
      intro: 'Ordren din {number} er overlevert til transportøren og er på vei til deg.',
      carrier: 'Transportør: {carrier}',
      tracking: 'Sporingsnummer: {tracking}',
    },
    order_delivered: {
      subject: 'Ordren din {number} er levert',
      intro: 'Ordren din {number} er registrert som levert. Kontroller delene når du pakker dem ut.',
      problem: 'Hvis en del mangler eller er skadet, kan du svare på denne e-posten, gjerne med bilder.',
    },
    order_review: {
      subject: 'Hvor fornøyd er du med ordre {number}?',
      intro: 'Vi har levert ordren din {number}. Hvor fornøyd er du med den?',
      rate: 'Velg din vurdering:',
      public: 'Hvis du vil, kan du også skrive en offentlig omtale:',
      once: 'Dette er den eneste gangen vi ber om en vurdering av denne ordren. Hvis du ikke ønsker slike e-poster, kan du svare på denne og si fra.',
    },
    order_review_page: {
      title: 'Din vurdering av ordre {number}',
      lead: 'Velg en vurdering og bekreft den.',
      stars: '{stars} av 5 stjerner',
      button: 'Send vurdering',
      choose: 'Velg et antall stjerner først.',
      thanks: 'Takk. Vi har lagret vurderingen din.',
      public: 'Hvis du vil, kan du også skrive en offentlig omtale:',
      low: 'Hva burde vi ha gjort bedre? Meldingen din går rett til eieren.',
      comment: 'Din melding',
      comment_button: 'Send melding',
      comment_thanks: 'Takk. Vi har gitt meldingen din videre.',
      invalid: 'Denne lenken er ikke lenger gyldig.',
    },
    order_reorder: {
      subject: 'Trenger du delene fra ordre {number} igjen?',
      intro: 'For en tid siden laget vi delene i ordre {number} for deg. Vi har fortsatt opplysningene om den ordren.',
      action: 'Åpne denne siden for å bestille de samme delene igjen:',
      changes: 'Hvis noe er endret, kan du svare på denne e-posten og fortelle oss hva som er annerledes.',
    },
  },

  nl: {
    common: { hello: 'Beste {name},', hello_anon: 'Geachte heer, mevrouw,', regards: 'Met vriendelijke groet' },
    rfq_received: {
      subject: 'We hebben uw offerteaanvraag {number} ontvangen',
      thanks: 'Hartelijk dank voor uw aanvraag. We hebben deze ontvangen onder nummer {number}.',
      sent_heading: 'Wat u ons hebt gestuurd:',
      quantity: 'aantal {qty}',
      files: 'bestanden: {files}',
      files_line: 'Bestanden: {files}',
      next_heading: 'Hoe gaat het verder:',
      step1: '1. We beoordelen uw aanvraag, bestanden en specificaties.',
      step2: '2. We sturen u een offerte, of stellen vragen als iets niet duidelijk is.',
      step3: '3. U gaat akkoord met de offerte en wij starten de productie.',
      add: 'Ontbreekt er een bestand of wilt u opmerkingen toevoegen? Beantwoord dan deze e-mail en vermeld nummer {number}.',
    },
    contact_reply: {
      subject: 'Bedankt voor uw bericht aan Microns Hub',
      heading: 'Bedankt voor uw bericht',
      body: 'We hebben uw bericht ontvangen en antwoorden u per e-mail. Wilt u ons een tekening of bestand sturen? Beantwoord dan deze e-mail met het bestand als bijlage.',
      your_message: 'Uw bericht:',
      next_heading: 'Hoe gaat het verder:',
      next1: 'We lezen uw bericht.',
      next2: 'We antwoorden u per e-mail.',
      next3: 'Is het dringend? Bel ons op {phone}.',
    },
    quote_sent: {
      subject: 'Uw offerte {number} van Microns Hub',
      intro: 'Hartelijk dank voor uw aanvraag. In de bijlage vindt u onze offerte {number} als PDF.',
      accept: 'Wilt u de offerte accepteren of wijzigingen aanvragen? Beantwoord dan gewoon deze e-mail.',
      questions: 'Hebt u vragen over de offerte? Wij helpen u graag.',
      details: 'Gegevens',
      ref: 'Referentienummer',
      company: 'Bedrijf',
      contact: 'Contactpersoon',
      date: 'Datum',
    },
    password_reset: {
      subject: 'Stel uw Microns Hub-wachtwoord opnieuw in',
      intro: 'We hebben een verzoek ontvangen om het wachtwoord van uw Microns Hub-account opnieuw in te stellen.',
      action: 'Open deze link binnen een uur om een nieuw wachtwoord te kiezen:',
      button: 'Nieuw wachtwoord kiezen',
      outro: 'Hebt u dit niet aangevraagd? Dan kunt u deze e-mail negeren; uw wachtwoord blijft ongewijzigd.',
    },
    account_link: {
      subject: 'Bevestig uw e-mailadres om uw eerdere aanvragen te zien',
      intro: 'Er is een nieuw Microns Hub-account geregistreerd met dit e-mailadres, dat we al kennen van eerdere aanvragen.',
      action: 'Open deze link binnen 24 uur om het adres te bevestigen en die aanvragen in het account te zien:',
      next: 'Daarna kiest u het wachtwoord van het account. Alle andere aanmeldingen van het account worden beëindigd en het wachtwoord dat bij de registratie is opgegeven, werkt niet meer.',
      button: 'Mijn e-mailadres bevestigen',
      outro: 'Hebt u zich niet geregistreerd? Dan kunt u deze e-mail negeren; er wordt niets gekoppeld zolang de link niet wordt geopend.',
    },
    order: {
      number: 'Ordernummer: {number}',
      parts: 'Onderdelen:',
      account: 'U kunt de bestelling volgen in uw account: {link}',
      questions: 'Hebt u een vraag over deze bestelling? Beantwoord dan deze e-mail.',
    },
    order_confirmed: {
      subject: 'Uw bestelling {number} is bevestigd',
      intro: 'Bedankt voor uw bestelling. We hebben deze bevestigd onder nummer {number}.',
    },
    order_in_production: {
      subject: 'Uw bestelling {number} is in productie',
      intro: 'We zijn begonnen met de productie van uw bestelling {number}.',
      photo: 'Een foto uit de productie is bijgevoegd.',
    },
    order_shipped: {
      subject: 'Uw bestelling {number} is verzonden',
      intro: 'Uw bestelling {number} is overgedragen aan de vervoerder en is onderweg naar u.',
      carrier: 'Vervoerder: {carrier}',
      tracking: 'Trackingnummer: {tracking}',
    },
    order_delivered: {
      subject: 'Uw bestelling {number} is bezorgd',
      intro: 'Uw bestelling {number} staat als bezorgd geregistreerd. Controleer de onderdelen bij het uitpakken.',
      problem: "Ontbreekt er een onderdeel of is er iets beschadigd? Beantwoord dan deze e-mail, zo mogelijk met foto's.",
    },
    order_review: {
      subject: 'Hoe tevreden bent u over bestelling {number}?',
      intro: 'We hebben uw bestelling {number} geleverd. Hoe tevreden bent u erover?',
      rate: 'Kies uw beoordeling:',
      public: 'Als u wilt, kunt u ook een openbare beoordeling schrijven:',
      once: 'Dit is ons enige verzoek om een beoordeling van deze bestelling. Wilt u dit soort e-mails niet ontvangen, beantwoord dan deze e-mail en laat het ons weten.',
    },
    order_review_page: {
      title: 'Uw beoordeling van bestelling {number}',
      lead: 'Kies een beoordeling en bevestig die.',
      stars: '{stars} van 5 sterren',
      button: 'Beoordeling versturen',
      choose: 'Kies eerst een aantal sterren.',
      thanks: 'Bedankt. We hebben uw beoordeling opgeslagen.',
      public: 'Als u wilt, kunt u ook een openbare beoordeling schrijven:',
      low: 'Wat hadden we beter moeten doen? Uw bericht gaat rechtstreeks naar de eigenaar.',
      comment: 'Uw bericht',
      comment_button: 'Bericht versturen',
      comment_thanks: 'Bedankt. We hebben uw bericht doorgegeven.',
      invalid: 'Deze link is niet meer geldig.',
    },
    order_reorder: {
      subject: 'Hebt u de onderdelen van bestelling {number} opnieuw nodig?',
      intro: 'Enige tijd geleden hebben we de onderdelen van bestelling {number} voor u gemaakt. We hebben de gegevens van die bestelling nog.',
      action: 'Open deze pagina om dezelfde onderdelen opnieuw te bestellen:',
      changes: 'Is er iets veranderd? Beantwoord dan deze e-mail en laat ons weten wat er anders is.',
    },
  },

  pl: {
    common: { hello: 'Dzień dobry, {name},', hello_anon: 'Szanowni Państwo,', regards: 'Z poważaniem' },
    rfq_received: {
      subject: 'Otrzymaliśmy Państwa zapytanie ofertowe {number}',
      thanks: 'Dziękujemy za zapytanie. Otrzymaliśmy je pod numerem {number}.',
      sent_heading: 'Przesłane dane:',
      quantity: 'ilość {qty}',
      files: 'pliki: {files}',
      files_line: 'Pliki: {files}',
      next_heading: 'Co dalej:',
      step1: '1. Analizujemy zapytanie, pliki i specyfikację.',
      step2: '2. Odpowiadamy ofertą lub pytaniami, jeśli coś jest niejasne.',
      step3: '3. Po akceptacji oferty rozpoczynamy produkcję.',
      add: 'Jeśli brakuje pliku lub chcą Państwo dodać uwagi, prosimy odpowiedzieć na tę wiadomość, podając numer {number}.',
    },
    contact_reply: {
      subject: 'Dziękujemy za kontakt z Microns Hub',
      heading: 'Dziękujemy za wiadomość',
      body: 'Otrzymaliśmy Państwa wiadomość i odpowiemy e-mailem. Aby przesłać nam rysunek lub plik, prosimy odpowiedzieć na tę wiadomość z załącznikiem.',
      your_message: 'Państwa wiadomość:',
      next_heading: 'Co dalej:',
      next1: 'Czytamy Państwa wiadomość.',
      next2: 'Odpowiadamy e-mailem.',
      next3: 'W pilnych sprawach prosimy dzwonić pod numer {phone}.',
    },
    quote_sent: {
      subject: 'Oferta {number} od Microns Hub',
      intro: 'Dziękujemy za zapytanie. W załączniku przesyłamy naszą ofertę {number} w formacie PDF.',
      accept: 'Aby przyjąć ofertę lub poprosić o zmiany, wystarczy odpowiedzieć na tę wiadomość.',
      questions: 'W razie pytań dotyczących oferty chętnie pomożemy.',
      details: 'Szczegóły',
      ref: 'Numer referencyjny',
      company: 'Firma',
      contact: 'Osoba kontaktowa',
      date: 'Data',
    },
    password_reset: {
      subject: 'Resetowanie hasła do konta Microns Hub',
      intro: 'Otrzymaliśmy prośbę o zresetowanie hasła do Państwa konta Microns Hub.',
      action: 'Aby ustawić nowe hasło, prosimy otworzyć ten link w ciągu godziny:',
      button: 'Ustaw nowe hasło',
      outro: 'Jeśli to nie Państwo wysłali tę prośbę, można zignorować tę wiadomość; hasło pozostanie bez zmian.',
    },
    account_link: {
      subject: 'Prosimy potwierdzić adres e-mail, aby zobaczyć wcześniejsze zapytania',
      intro: 'Z użyciem tego adresu e-mail, znanego nam już z wcześniejszych zapytań, zarejestrowano nowe konto Microns Hub.',
      action: 'Prosimy otworzyć ten link w ciągu 24 godzin, aby potwierdzić adres i zobaczyć te zapytania na koncie:',
      next: 'Następnie ustawią Państwo hasło do konta. Wszystkie inne sesje konta zostaną zakończone, a hasło podane przy rejestracji przestanie działać.',
      button: 'Potwierdź mój adres e-mail',
      outro: 'Jeśli to nie Państwo się rejestrowali, można zignorować tę wiadomość; nic nie zostanie powiązane, dopóki link nie zostanie otwarty.',
    },
    order: {
      number: 'Numer zamówienia: {number}',
      parts: 'Części:',
      account: 'Zamówienie możesz śledzić na swoim koncie: {link}',
      questions: 'Jeśli masz pytanie dotyczące tego zamówienia, odpowiedz na tę wiadomość.',
    },
    order_confirmed: {
      subject: 'Zamówienie {number} zostało potwierdzone',
      intro: 'Dziękujemy za zamówienie. Potwierdziliśmy je pod numerem {number}.',
    },
    order_in_production: {
      subject: 'Zamówienie {number} jest w produkcji',
      intro: 'Rozpoczęliśmy produkcję zamówienia {number}.',
      photo: 'W załączniku przesyłamy zdjęcie z produkcji.',
    },
    order_shipped: {
      subject: 'Zamówienie {number} zostało wysłane',
      intro: 'Zamówienie {number} zostało przekazane przewoźnikowi i jest w drodze.',
      carrier: 'Przewoźnik: {carrier}',
      tracking: 'Numer przesyłki: {tracking}',
    },
    order_delivered: {
      subject: 'Zamówienie {number} zostało dostarczone',
      intro: 'Zamówienie {number} jest oznaczone jako dostarczone. Prosimy sprawdzić części przy rozpakowywaniu.',
      problem: 'Jeśli brakuje części lub jest ona uszkodzona, odpowiedz na tę wiadomość, w miarę możliwości ze zdjęciami.',
    },
    order_review: {
      subject: 'Jak oceniasz zamówienie {number}?',
      intro: 'Dostarczyliśmy zamówienie {number}. Czy spełnia Twoje oczekiwania?',
      rate: 'Wybierz ocenę:',
      public: 'Jeśli chcesz, możesz też napisać publiczną opinię:',
      once: 'To nasza jedyna prośba o ocenę tego zamówienia. Jeśli nie chcesz otrzymywać takich wiadomości, odpowiedz na nią i daj nam znać.',
    },
    order_review_page: {
      title: 'Twoja ocena zamówienia {number}',
      lead: 'Wybierz ocenę i ją potwierdź.',
      stars: '{stars} z 5 gwiazdek',
      button: 'Wyślij ocenę',
      choose: 'Najpierw wybierz liczbę gwiazdek.',
      thanks: 'Dziękujemy. Zapisaliśmy Twoją ocenę.',
      public: 'Jeśli chcesz, możesz też napisać publiczną opinię:',
      low: 'Co powinniśmy byli zrobić lepiej? Twoja wiadomość trafi bezpośrednio do właściciela.',
      comment: 'Twoja wiadomość',
      comment_button: 'Wyślij wiadomość',
      comment_thanks: 'Dziękujemy. Przekazaliśmy Twoją wiadomość.',
      invalid: 'Ten link jest już nieważny.',
    },
    order_reorder: {
      subject: 'Czy znów potrzebujesz części z zamówienia {number}?',
      intro: 'Jakiś czas temu wykonaliśmy dla Ciebie części z zamówienia {number}. Nadal mamy dane tego zamówienia.',
      action: 'Aby ponownie zamówić te same części, otwórz tę stronę:',
      changes: 'Jeśli coś się zmieniło, odpowiedz na tę wiadomość i napisz, co jest inne.',
    },
  },

  pt: {
    common: { hello: 'Olá {name},', hello_anon: 'Olá,', regards: 'Com os melhores cumprimentos' },
    rfq_received: {
      subject: 'Recebemos o seu pedido de orçamento {number}',
      thanks: 'Obrigado pelo seu pedido. Recebemo-lo com o número {number}.',
      sent_heading: 'O que nos enviou:',
      quantity: 'quantidade {qty}',
      files: 'ficheiros: {files}',
      files_line: 'Ficheiros: {files}',
      next_heading: 'Próximos passos:',
      step1: '1. Analisamos o seu pedido, os ficheiros e as especificações.',
      step2: '2. Respondemos com um orçamento ou com perguntas, caso algo não esteja claro.',
      step3: '3. Aceita o orçamento e iniciamos a produção.',
      add: 'Se faltar algum ficheiro ou quiser acrescentar observações, responda a este e-mail indicando o número {number}.',
    },
    contact_reply: {
      subject: 'Obrigado por contactar a Microns Hub',
      heading: 'Obrigado pela sua mensagem',
      body: 'Recebemos a sua mensagem e responderemos por e-mail. Para nos enviar um desenho ou ficheiro, responda a este e-mail com o anexo.',
      your_message: 'A sua mensagem:',
      next_heading: 'Próximos passos:',
      next1: 'Lemos a sua mensagem.',
      next2: 'Respondemos por e-mail.',
      next3: 'Se for urgente, ligue-nos para {phone}.',
    },
    quote_sent: {
      subject: 'O seu orçamento {number} da Microns Hub',
      intro: 'Obrigado pelo seu pedido. Em anexo encontra o nosso orçamento {number} em PDF.',
      accept: 'Para aceitar o orçamento ou pedir alterações, basta responder a este e-mail.',
      questions: 'Se tiver alguma questão sobre o orçamento, teremos todo o gosto em ajudar.',
      details: 'Detalhes',
      ref: 'Número de referência',
      company: 'Empresa',
      contact: 'Pessoa de contacto',
      date: 'Data',
    },
    password_reset: {
      subject: 'Redefina a sua palavra-passe da Microns Hub',
      intro: 'Recebemos um pedido para redefinir a palavra-passe da sua conta Microns Hub.',
      action: 'Abra esta ligação no prazo de uma hora para escolher uma nova palavra-passe:',
      button: 'Escolher uma nova palavra-passe',
      outro: 'Se não fez este pedido, pode ignorar este e-mail; a sua palavra-passe mantém-se.',
    },
    account_link: {
      subject: 'Confirme o seu endereço de e-mail para ver os seus pedidos anteriores',
      intro: 'Foi registada uma nova conta Microns Hub com este endereço de e-mail, que já conhecemos de pedidos anteriores.',
      action: 'Abra esta ligação no prazo de 24 horas para confirmar o endereço e ver esses pedidos na conta:',
      next: 'Em seguida, escolherá a palavra-passe da conta. Todas as outras sessões da conta serão terminadas e a palavra-passe indicada no registo deixará de funcionar.',
      button: 'Confirmar o meu endereço de e-mail',
      outro: 'Se não se registou, pode ignorar este e-mail; nada é associado enquanto a ligação não for aberta.',
    },
    order: {
      number: 'Número da encomenda: {number}',
      parts: 'Peças:',
      account: 'Pode acompanhar a encomenda na sua conta: {link}',
      questions: 'Se tiver alguma pergunta sobre esta encomenda, responda a este e-mail.',
    },
    order_confirmed: {
      subject: 'A sua encomenda {number} está confirmada',
      intro: 'Obrigado pela sua encomenda. Confirmámo-la com o número {number}.',
    },
    order_in_production: {
      subject: 'A sua encomenda {number} está em produção',
      intro: 'Iniciámos a produção da sua encomenda {number}.',
      photo: 'Segue em anexo uma fotografia da produção.',
    },
    order_shipped: {
      subject: 'A sua encomenda {number} foi expedida',
      intro: 'A sua encomenda {number} foi entregue à transportadora e está a caminho.',
      carrier: 'Transportadora: {carrier}',
      tracking: 'Número de seguimento: {tracking}',
    },
    order_delivered: {
      subject: 'A sua encomenda {number} foi entregue',
      intro: 'A sua encomenda {number} está registada como entregue. Verifique as peças ao desembalar.',
      problem: 'Se faltar alguma peça ou se estiver danificada, responda a este e-mail, se possível com fotografias.',
    },
    order_review: {
      subject: 'Está satisfeito com a encomenda {number}?',
      intro: 'Entregámos a sua encomenda {number}. Está satisfeito com ela?',
      rate: 'Escolha a sua avaliação:',
      public: 'Se quiser, também pode escrever uma avaliação pública:',
      once: 'Este é o nosso único pedido de avaliação para esta encomenda. Se não quiser receber e-mails como este, responda e diga-nos.',
    },
    order_review_page: {
      title: 'A sua avaliação da encomenda {number}',
      lead: 'Escolha uma avaliação e confirme-a.',
      stars: '{stars} de 5 estrelas',
      button: 'Enviar avaliação',
      choose: 'Escolha primeiro um número de estrelas.',
      thanks: 'Obrigado. Guardámos a sua avaliação.',
      public: 'Se quiser, também pode escrever uma avaliação pública:',
      low: 'O que devíamos ter feito melhor? A sua mensagem chega diretamente ao proprietário.',
      comment: 'A sua mensagem',
      comment_button: 'Enviar mensagem',
      comment_thanks: 'Obrigado. Transmitimos a sua mensagem.',
      invalid: 'Esta ligação já não é válida.',
    },
    order_reorder: {
      subject: 'Precisa novamente das peças da encomenda {number}?',
      intro: 'Há algum tempo produzimos para si as peças da encomenda {number}. Ainda temos os dados dessa encomenda.',
      action: 'Para voltar a encomendar as mesmas peças, abra esta página:',
      changes: 'Se algo mudou, responda a este e-mail e diga-nos o que é diferente.',
    },
  },

  sv: {
    common: { hello: 'Hej {name},', hello_anon: 'Hej,', regards: 'Med vänliga hälsningar' },
    rfq_received: {
      subject: 'Vi har tagit emot din offertförfrågan {number}',
      thanks: 'Tack för din förfrågan. Vi har tagit emot den med nummer {number}.',
      sent_heading: 'Det här skickade du till oss:',
      quantity: 'antal {qty}',
      files: 'filer: {files}',
      files_line: 'Filer: {files}',
      next_heading: 'Så här går vi vidare:',
      step1: '1. Vi går igenom din förfrågan, dina filer och specifikationer.',
      step2: '2. Vi svarar med en offert, eller med frågor om något är oklart.',
      step3: '3. Du godkänner offerten och vi startar tillverkningen.',
      add: 'Om en fil saknas eller om du vill lägga till kommentarer kan du svara på det här e-postmeddelandet och ange nummer {number}.',
    },
    contact_reply: {
      subject: 'Tack för att du kontaktade Microns Hub',
      heading: 'Tack för ditt meddelande',
      body: 'Vi har tagit emot ditt meddelande och svarar dig via e-post. Om du vill skicka en ritning eller en fil kan du svara på det här e-postmeddelandet med filen bifogad.',
      your_message: 'Ditt meddelande:',
      next_heading: 'Så här går vi vidare:',
      next1: 'Vi läser ditt meddelande.',
      next2: 'Vi svarar via e-post.',
      next3: 'Om det är brådskande kan du ringa oss på {phone}.',
    },
    quote_sent: {
      subject: 'Din offert {number} från Microns Hub',
      intro: 'Tack för din förfrågan. Bifogat finns vår offert {number} som PDF.',
      accept: 'Om du vill godkänna offerten eller önskar ändringar svarar du bara på det här e-postmeddelandet.',
      questions: 'Har du frågor om offerten hjälper vi gärna till.',
      details: 'Detaljer',
      ref: 'Referensnummer',
      company: 'Företag',
      contact: 'Kontaktperson',
      date: 'Datum',
    },
    password_reset: {
      subject: 'Återställ ditt lösenord hos Microns Hub',
      intro: 'Vi har fått en begäran om att återställa lösenordet till ditt Microns Hub-konto.',
      action: 'Öppna den här länken inom en timme för att välja ett nytt lösenord:',
      button: 'Välj ett nytt lösenord',
      outro: 'Om du inte har begärt detta kan du bortse från det här e-postmeddelandet; ditt lösenord förblir oförändrat.',
    },
    account_link: {
      subject: 'Bekräfta din e-postadress för att se dina tidigare förfrågningar',
      intro: 'Ett nytt Microns Hub-konto har registrerats med den här e-postadressen, som vi redan känner till från tidigare förfrågningar.',
      action: 'Öppna den här länken inom 24 timmar för att bekräfta adressen och se de förfrågningarna i kontot:',
      next: 'Därefter väljer du kontots lösenord. Alla andra inloggningar på kontot avslutas och lösenordet som angavs vid registreringen fungerar inte längre.',
      button: 'Bekräfta min e-postadress',
      outro: 'Om du inte har registrerat dig kan du bortse från det här e-postmeddelandet; ingenting kopplas ihop förrän länken öppnas.',
    },
    order: {
      number: 'Ordernummer: {number}',
      parts: 'Delar:',
      account: 'Du kan följa ordern på ditt konto: {link}',
      questions: 'Svara på det här e-postmeddelandet om du har en fråga om ordern.',
    },
    order_confirmed: {
      subject: 'Din order {number} är bekräftad',
      intro: 'Tack för din order. Vi har bekräftat den med nummer {number}.',
    },
    order_in_production: {
      subject: 'Din order {number} är i produktion',
      intro: 'Vi har påbörjat produktionen av din order {number}.',
      photo: 'Ett foto från produktionen är bifogat.',
    },
    order_shipped: {
      subject: 'Din order {number} har skickats',
      intro: 'Din order {number} har lämnats till transportören och är på väg till dig.',
      carrier: 'Transportör: {carrier}',
      tracking: 'Spårningsnummer: {tracking}',
    },
    order_delivered: {
      subject: 'Din order {number} har levererats',
      intro: 'Din order {number} är registrerad som levererad. Kontrollera delarna när du packar upp dem.',
      problem: 'Om en del saknas eller är skadad, svara på det här e-postmeddelandet, gärna med foton.',
    },
    order_review: {
      subject: 'Hur nöjd är du med order {number}?',
      intro: 'Vi har levererat din order {number}. Hur nöjd är du med den?',
      rate: 'Välj ditt betyg:',
      public: 'Om du vill kan du även skriva ett offentligt omdöme:',
      once: 'Det här är vår enda fråga om betyg för den här ordern. Om du inte vill ha sådana här e-postmeddelanden, svara och säg till.',
    },
    order_review_page: {
      title: 'Ditt betyg för order {number}',
      lead: 'Välj ett betyg och bekräfta det.',
      stars: '{stars} av 5 stjärnor',
      button: 'Skicka betyg',
      choose: 'Välj först ett antal stjärnor.',
      thanks: 'Tack. Vi har sparat ditt betyg.',
      public: 'Om du vill kan du även skriva ett offentligt omdöme:',
      low: 'Vad borde vi ha gjort bättre? Ditt meddelande går direkt till ägaren.',
      comment: 'Ditt meddelande',
      comment_button: 'Skicka meddelande',
      comment_thanks: 'Tack. Vi har fört ditt meddelande vidare.',
      invalid: 'Den här länken gäller inte längre.',
    },
    order_reorder: {
      subject: 'Behöver du delarna från order {number} igen?',
      intro: 'För en tid sedan tillverkade vi delarna i order {number} åt dig. Vi har kvar uppgifterna om den ordern.',
      action: 'Öppna den här sidan för att beställa samma delar igen:',
      changes: 'Om något har ändrats, svara på det här e-postmeddelandet och berätta vad som är annorlunda.',
    },
  },
});

/** True when `value` is one of the 14 site languages. */
export function isCustomerLanguage(value) {
  return typeof value === 'string' && CUSTOMER_LANGUAGES.includes(value);
}

/**
 * The site language of a raw value ('de', 'DE', 'de-AT', 'de_AT'), or null. 'no' and 'nn' map to 'nb' (Norwegian).
 */
export function languageOf(value) {
  if (typeof value !== 'string') return null;
  const base = value.trim().toLowerCase().split(/[-_]/)[0];
  const lang = base === 'no' || base === 'nn' ? 'nb' : base;
  return isCustomerLanguage(lang) ? lang : null;
}

/** The language for a customer e-mail: the value when it names a site language, else English. */
export function customerLanguage(value) {
  return languageOf(value) ?? DEFAULT_CUSTOMER_LANGUAGE;
}

/** Fills {placeholders}; a missing value leaves the placeholder text empty. `escape` is applied to the values. */
export function fillTemplate(template, vars = {}, escape) {
  return String(template).replace(/\{([a-z_]+)\}/g, (_, key) => {
    const v = vars[key];
    if (v === undefined || v === null) return '';
    return escape ? escape(String(v)) : String(v);
  });
}

/** The raw template of group.key in `lang`, or the English one when the language or the key is missing. */
export function customerTemplate(lang, group, key) {
  const l = customerLanguage(lang);
  const own = CUSTOMER_MESSAGES[l] && CUSTOMER_MESSAGES[l][group] ? CUSTOMER_MESSAGES[l][group][key] : undefined;
  if (typeof own === 'string') return own;
  const en = CUSTOMER_MESSAGES.en[group] ? CUSTOMER_MESSAGES.en[group][key] : undefined;
  if (typeof en !== 'string') throw new Error(`customer-messages: unknown text ${group}.${key}`);
  return en;
}

/** group.key in `lang` (English fallback) with the placeholders filled. */
export function customerText(lang, group, key, vars) {
  return fillTemplate(customerTemplate(lang, group, key), vars);
}

/** The greeting line: "Hello {name}," in the language, or the neutral greeting without a name. */
export function greeting(lang, name) {
  const n = typeof name === 'string' ? name.trim() : '';
  return n ? customerText(lang, 'common', 'hello', { name: n }) : customerText(lang, 'common', 'hello_anon');
}

/**
 * The page language the quote form stored with a request: the first parts_details[].original_values.language that
 * names a site language (rebuild step i18n-emails; the rfqs table has no language column). Accepts the stored JSON
 * text or the parsed array. Null when none is stored (requests sent before this step, e-mail intake).
 */
export function languageOfParts(partsDetails) {
  let parts = partsDetails;
  if (typeof parts === 'string') {
    try {
      parts = JSON.parse(parts);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parts)) return null;
  for (const p of parts) {
    const ov = p && typeof p === 'object' ? p.original_values : null;
    const lang = ov && typeof ov === 'object' ? languageOf(ov.language) : null;
    if (lang) return lang;
  }
  return null;
}

const COUNTRY_LANGUAGE = [
  [/^(de|at|li|germany|deutschland|austria|osterreich)$/, 'de'],
  [/^(fr|france)$/, 'fr'],
  [/^(es|spain|espana)$/, 'es'],
  [/^(it|italy|italia)$/, 'it'],
  [/^(nl|netherlands|the netherlands|nederland)$/, 'nl'],
  [/^(pl|poland|polska)$/, 'pl'],
  [/^(pt|portugal)$/, 'pt'],
  [/^(cz|czechia|czech republic|cesko|ceska republika)$/, 'cs'],
  [/^(dk|denmark|danmark)$/, 'da'],
  [/^(fi|finland|suomi)$/, 'fi'],
  [/^(hu|hungary|magyarorszag)$/, 'hu'],
  [/^(no|norway|norge)$/, 'nb'],
  [/^(se|sweden|sverige)$/, 'sv'],
];

/** The site language of a country (ISO code or name, English or native), or null (multilingual or unknown). */
export function languageOfCountry(country) {
  const c = String(country ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!c) return null;
  for (const [re, lang] of COUNTRY_LANGUAGE) if (re.test(c)) return lang;
  return null;
}

/**
 * The language of the e-mails about one request: an explicit language, else the one stored with the parts, else
 * the country's, else English.
 */
export function requestLanguage({ language, partsDetails, country } = {}) {
  return languageOf(language) ?? languageOfParts(partsDetails) ?? languageOfCountry(country) ?? DEFAULT_CUSTOMER_LANGUAGE;
}
