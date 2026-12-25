// Customer e-mail catalogue (rebuild step i18n-emails): subject and body texts of every e-mail a customer (not staff)
// receives, in the 14 site languages, chosen by the request's or the customer's language with English as fallback.
//
// Used by
//   - workers/ops/src/data-plane/rfq-notify.ts   request confirmation after the quote form (rfq_received)
//   - workers/ops/src/data-plane/auth/mail.ts    password reset (password_reset) and account link (account_link)
//   - workers/ops/src/outcomes/                  closing question of a quote: the four answers under the mail and the
//                                                 page behind each answer link (quote_reason, roadmap WP 2.3)
//   - workers/ops/src/mail-out/quote-send.ts     the sentence of a quote with choices (quote_options, roadmap WP 2.4)
//   - api/emails.js (run by the site Worker)      contact-form auto-reply (contact_reply), quote sent from the
//                                                 dashboard with the offer PDF (quote_sent), legacy confirmation
//
// Rules
//   - Plain JavaScript (an ES module with customer-messages.d.ts beside it), so api/emails.js, which is plain JS on
//     both the site Worker and the Vercel rollback, imports the same file as the TypeScript Workers.
//   - Staff alerts stay in English and are not in this file.
//   - No reply-time promise, lead time, certification or customer name (docs/rebuild/FACTS.md, rule 8). The only
//     durations are the validity of the auth links (one hour, 24 hours), which the auth code enforces.
//   - Placeholders are {name}, {number}, {qty}, {files} and {phone}. The texts hold no HTML; callers escape them.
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
    quote_options: {
      choose: 'The attached quotation lists more than one quantity or delivery time for some parts. You can choose in your Microns Hub account or tell us your choice in your reply.',
    },
    quote_reason: {
      price: 'The price',
      delivery_time: 'The delivery time',
      went_elsewhere: 'We chose another supplier',
      project_stopped: 'The project was stopped',
      title: 'What decided it?',
      answer: 'Your answer:',
      button: 'Send answer',
      thanks_title: 'Thank you for your answer',
      thanks: 'It helps us to prepare better quotations.',
      already: 'We already have an answer to this question.',
      invalid_title: 'This link is not valid',
      invalid: 'It is incomplete or too old. You can reply to our e-mail at any time.',
      retry: 'Your answer could not be saved. Please try again in a few minutes.',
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
    quote_options: {
      choose: 'Přiložená nabídka uvádí u některých dílů více množství nebo dodacích lhůt. Vybrat si můžete ve svém účtu Microns Hub nebo nám svou volbu sdělte v odpovědi.',
    },
    quote_reason: {
      price: 'Cena',
      delivery_time: 'Dodací lhůta',
      went_elsewhere: 'Vybrali jsme jiného dodavatele',
      project_stopped: 'Projekt byl zastaven',
      title: 'Co rozhodlo?',
      answer: 'Vaše odpověď:',
      button: 'Odeslat odpověď',
      thanks_title: 'Děkujeme za Vaši odpověď',
      thanks: 'Pomáhá nám připravovat lepší nabídky.',
      already: 'Odpověď na tuto otázku už máme.',
      invalid_title: 'Tento odkaz není platný',
      invalid: 'Je neúplný nebo příliš starý. Na náš e-mail můžete kdykoli odpovědět.',
      retry: 'Vaši odpověď se nepodařilo uložit. Zkuste to prosím znovu za několik minut.',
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
    quote_options: {
      choose: 'Det vedhæftede tilbud viser flere antal eller leveringstider for nogle emner. Du kan vælge på din Microns Hub-konto eller give os besked om dit valg i dit svar.',
    },
    quote_reason: {
      price: 'Prisen',
      delivery_time: 'Leveringstiden',
      went_elsewhere: 'Vi valgte en anden leverandør',
      project_stopped: 'Projektet blev stoppet',
      title: 'Hvad var afgørende?',
      answer: 'Dit svar:',
      button: 'Send svaret',
      thanks_title: 'Tak for dit svar',
      thanks: 'Det hjælper os med at lave bedre tilbud.',
      already: 'Vi har allerede et svar på dette spørgsmål.',
      invalid_title: 'Dette link er ikke gyldigt',
      invalid: 'Det er ufuldstændigt eller for gammelt. Du kan altid svare på vores e-mail.',
      retry: 'Dit svar kunne ikke gemmes. Prøv igen om et par minutter.',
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
    quote_options: {
      choose: 'Das beigefügte Angebot nennt für einige Teile mehrere Mengen oder Lieferzeiten. Sie können in Ihrem Microns-Hub-Konto wählen oder uns Ihre Wahl in Ihrer Antwort mitteilen.',
    },
    quote_reason: {
      price: 'Der Preis',
      delivery_time: 'Die Lieferzeit',
      went_elsewhere: 'Wir haben einen anderen Anbieter gewählt',
      project_stopped: 'Das Projekt wurde gestoppt',
      title: 'Was war ausschlaggebend?',
      answer: 'Ihre Antwort:',
      button: 'Antwort senden',
      thanks_title: 'Vielen Dank für Ihre Antwort',
      thanks: 'Sie hilft uns, bessere Angebote zu erstellen.',
      already: 'Zu dieser Frage liegt uns bereits eine Antwort vor.',
      invalid_title: 'Dieser Link ist nicht gültig',
      invalid: 'Er ist unvollständig oder zu alt. Sie können jederzeit auf unsere E-Mail antworten.',
      retry: 'Ihre Antwort konnte nicht gespeichert werden. Bitte versuchen Sie es in einigen Minuten erneut.',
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
    quote_options: {
      choose: 'La oferta adjunta incluye varias cantidades o plazos de entrega para algunas piezas. Puede elegir en su cuenta de Microns Hub o indicarnos su elección en su respuesta.',
    },
    quote_reason: {
      price: 'El precio',
      delivery_time: 'El plazo de entrega',
      went_elsewhere: 'Elegimos a otro proveedor',
      project_stopped: 'El proyecto se ha detenido',
      title: '¿Qué fue lo decisivo?',
      answer: 'Su respuesta:',
      button: 'Enviar respuesta',
      thanks_title: 'Gracias por su respuesta',
      thanks: 'Nos ayuda a preparar mejores ofertas.',
      already: 'Ya tenemos una respuesta a esta pregunta.',
      invalid_title: 'Este enlace no es válido',
      invalid: 'Está incompleto o es demasiado antiguo. Puede responder a nuestro correo en cualquier momento.',
      retry: 'No se ha podido guardar su respuesta. Inténtelo de nuevo dentro de unos minutos.',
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
    quote_options: {
      choose: 'Liitteenä olevassa tarjouksessa on joillekin osille useita määriä tai toimitusaikoja. Voit valita Microns Hub -tililläsi tai kertoa valintasi vastauksessasi.',
    },
    quote_reason: {
      price: 'Hinta',
      delivery_time: 'Toimitusaika',
      went_elsewhere: 'Valitsimme toisen toimittajan',
      project_stopped: 'Projekti keskeytettiin',
      title: 'Mikä ratkaisi asian?',
      answer: 'Vastauksesi:',
      button: 'Lähetä vastaus',
      thanks_title: 'Kiitos vastauksestasi',
      thanks: 'Se auttaa meitä laatimaan parempia tarjouksia.',
      already: 'Olemme jo saaneet vastauksen tähän kysymykseen.',
      invalid_title: 'Tämä linkki ei ole voimassa',
      invalid: 'Se on puutteellinen tai liian vanha. Voit vastata sähköpostiimme milloin tahansa.',
      retry: 'Vastaustasi ei voitu tallentaa. Yritä uudelleen muutaman minuutin kuluttua.',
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
    quote_options: {
      choose: 'L\'offre ci-jointe propose plusieurs quantités ou délais de livraison pour certaines pièces. Vous pouvez choisir dans votre compte Microns Hub ou nous indiquer votre choix dans votre réponse.',
    },
    quote_reason: {
      price: 'Le prix',
      delivery_time: 'Le délai de livraison',
      went_elsewhere: 'Nous avons choisi un autre fournisseur',
      project_stopped: 'Le projet a été arrêté',
      title: 'Qu’est-ce qui a été décisif ?',
      answer: 'Votre réponse :',
      button: 'Envoyer la réponse',
      thanks_title: 'Merci pour votre réponse',
      thanks: 'Elle nous aide à préparer de meilleures offres.',
      already: 'Nous avons déjà reçu une réponse à cette question.',
      invalid_title: 'Ce lien n’est pas valable',
      invalid: 'Il est incomplet ou trop ancien. Vous pouvez répondre à notre e-mail à tout moment.',
      retry: 'Votre réponse n’a pas pu être enregistrée. Veuillez réessayer dans quelques minutes.',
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
    quote_options: {
      choose: 'A mellékelt ajánlat egyes alkatrészekhez több mennyiséget vagy szállítási határidőt tartalmaz. Választhat a Microns Hub-fiókjában, vagy megírhatja választását a válaszában.',
    },
    quote_reason: {
      price: 'Az ár',
      delivery_time: 'A szállítási határidő',
      went_elsewhere: 'Másik beszállítót választottunk',
      project_stopped: 'A projekt leállt',
      title: 'Mi döntött?',
      answer: 'Az Ön válasza:',
      button: 'Válasz küldése',
      thanks_title: 'Köszönjük a válaszát',
      thanks: 'Segít nekünk abban, hogy jobb ajánlatokat készítsünk.',
      already: 'Erre a kérdésre már kaptunk választ.',
      invalid_title: 'Ez a hivatkozás nem érvényes',
      invalid: 'Hiányos vagy túl régi. E-mailünkre bármikor válaszolhat.',
      retry: 'A válaszát nem sikerült menteni. Kérjük, próbálja újra néhány perc múlva.',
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
    quote_options: {
      choose: 'L\'offerta allegata indica più quantità o tempi di consegna per alcuni pezzi. Può scegliere nel Suo account Microns Hub o comunicarci la Sua scelta nella risposta.',
    },
    quote_reason: {
      price: 'Il prezzo',
      delivery_time: 'I tempi di consegna',
      went_elsewhere: 'Abbiamo scelto un altro fornitore',
      project_stopped: 'Il progetto è stato interrotto',
      title: 'Che cosa è stato decisivo?',
      answer: 'La Sua risposta:',
      button: 'Invia la risposta',
      thanks_title: 'Grazie per la Sua risposta',
      thanks: 'Ci aiuta a preparare offerte migliori.',
      already: 'Abbiamo già ricevuto una risposta a questa domanda.',
      invalid_title: 'Questo link non è valido',
      invalid: 'È incompleto o troppo vecchio. Può rispondere alla nostra e-mail in qualsiasi momento.',
      retry: 'Non è stato possibile salvare la Sua risposta. Riprovi tra qualche minuto.',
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
    quote_options: {
      choose: 'Det vedlagte tilbudet viser flere antall eller leveringstider for noen deler. Du kan velge på Microns Hub-kontoen din eller gi oss beskjed om valget i svaret ditt.',
    },
    quote_reason: {
      price: 'Prisen',
      delivery_time: 'Leveringstiden',
      went_elsewhere: 'Vi valgte en annen leverandør',
      project_stopped: 'Prosjektet ble stoppet',
      title: 'Hva var avgjørende?',
      answer: 'Svaret ditt:',
      button: 'Send svaret',
      thanks_title: 'Takk for svaret',
      thanks: 'Det hjelper oss med å lage bedre tilbud.',
      already: 'Vi har allerede et svar på dette spørsmålet.',
      invalid_title: 'Denne lenken er ikke gyldig',
      invalid: 'Den er ufullstendig eller for gammel. Du kan når som helst svare på e-posten vår.',
      retry: 'Svaret ditt kunne ikke lagres. Prøv igjen om noen minutter.',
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
    quote_options: {
      choose: 'De bijgevoegde offerte vermeldt voor sommige onderdelen meerdere aantallen of levertijden. U kunt kiezen in uw Microns Hub-account of ons uw keuze laten weten in uw antwoord.',
    },
    quote_reason: {
      price: 'De prijs',
      delivery_time: 'De levertijd',
      went_elsewhere: 'We hebben een andere leverancier gekozen',
      project_stopped: 'Het project is gestopt',
      title: 'Wat gaf de doorslag?',
      answer: 'Uw antwoord:',
      button: 'Antwoord versturen',
      thanks_title: 'Bedankt voor uw antwoord',
      thanks: 'Het helpt ons om betere offertes te maken.',
      already: 'We hebben al een antwoord op deze vraag.',
      invalid_title: 'Deze link is niet geldig',
      invalid: 'De link is onvolledig of te oud. U kunt altijd op onze e-mail antwoorden.',
      retry: 'Uw antwoord kon niet worden opgeslagen. Probeer het over enkele minuten opnieuw.',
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
    quote_options: {
      choose: 'Załączona oferta zawiera dla niektórych części kilka ilości lub terminów dostawy. Wyboru można dokonać na koncie Microns Hub albo podać go w odpowiedzi.',
    },
    quote_reason: {
      price: 'Cena',
      delivery_time: 'Termin dostawy',
      went_elsewhere: 'Wybraliśmy innego dostawcę',
      project_stopped: 'Projekt został wstrzymany',
      title: 'Co zadecydowało?',
      answer: 'Twoja odpowiedź:',
      button: 'Wyślij odpowiedź',
      thanks_title: 'Dziękujemy za odpowiedź',
      thanks: 'Pomaga nam ona przygotowywać lepsze oferty.',
      already: 'Mamy już odpowiedź na to pytanie.',
      invalid_title: 'Ten link jest nieprawidłowy',
      invalid: 'Jest niepełny lub zbyt stary. W każdej chwili możesz odpowiedzieć na nasz e-mail.',
      retry: 'Nie udało się zapisać odpowiedzi. Spróbuj ponownie za kilka minut.',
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
    quote_options: {
      choose: 'A proposta em anexo indica várias quantidades ou prazos de entrega para algumas peças. Pode escolher na sua conta Microns Hub ou indicar-nos a sua escolha na resposta.',
    },
    quote_reason: {
      price: 'O preço',
      delivery_time: 'O prazo de entrega',
      went_elsewhere: 'Escolhemos outro fornecedor',
      project_stopped: 'O projeto foi interrompido',
      title: 'O que foi decisivo?',
      answer: 'A sua resposta:',
      button: 'Enviar resposta',
      thanks_title: 'Obrigado pela sua resposta',
      thanks: 'Ajuda-nos a preparar melhores propostas.',
      already: 'Já temos uma resposta a esta pergunta.',
      invalid_title: 'Este link não é válido',
      invalid: 'Está incompleto ou é demasiado antigo. Pode responder ao nosso e-mail a qualquer momento.',
      retry: 'Não foi possível guardar a sua resposta. Tente novamente dentro de alguns minutos.',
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
    quote_options: {
      choose: 'Den bifogade offerten anger flera antal eller leveranstider för vissa detaljer. Du kan välja i ditt Microns Hub-konto eller meddela oss ditt val i svaret.',
    },
    quote_reason: {
      price: 'Priset',
      delivery_time: 'Leveranstiden',
      went_elsewhere: 'Vi valde en annan leverantör',
      project_stopped: 'Projektet stoppades',
      title: 'Vad avgjorde?',
      answer: 'Ditt svar:',
      button: 'Skicka svaret',
      thanks_title: 'Tack för ditt svar',
      thanks: 'Det hjälper oss att ta fram bättre offerter.',
      already: 'Vi har redan ett svar på den här frågan.',
      invalid_title: 'Den här länken är inte giltig',
      invalid: 'Den är ofullständig eller för gammal. Du kan när som helst svara på vårt e-postmeddelande.',
      retry: 'Ditt svar kunde inte sparas. Försök igen om några minuter.',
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
