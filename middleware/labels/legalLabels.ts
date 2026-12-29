// Copy of the cookie policy, the terms placeholder and the labels of the legal layout, shared by the Worker
// renderer (middleware/renderers/legalPage.ts) and React (src/pages/CookiePolicy.tsx, src/pages/TermsPage.tsx,
// src/design/components/LegalDocument.tsx), so H1 and H2 match in every language. Per-language table, no i18n keys:
// the Worker renders it without the translation files.
//
// Facts (docs/rebuild/FACTS.md, rule 8): the storage entries and Google tags listed here are the ones the site
// sets (src/contexts/LanguageContext.tsx, src/components/CookieConsentBanner.tsx, quote popup, supabase-js session,
// the draft of the quote form, src/lib/attribution.ts and src/lib/googleTag.ts after consent). The banner says the same in
// short (cookie_consent_message). Durations of the Google cookies are Google's documented defaults.
import type { Lang } from '../types';

/** Date of the cookie policy text below (ISO). Change it whenever the text changes. */
export const COOKIE_POLICY_UPDATED = '2026-12-29';

/** The Analytics property of src/lib/googleTag.ts; it is part of a cookie's name. */
export const GA_MEASUREMENT_ID = 'G-G6T5PMFLRH';

export interface LegalLayoutCopy {
  updated: string;        // "Last updated" label before a date
  relatedPages: string;   // H2 above the related links of a legal page
}

export interface CookiePolicyCopy {
  title: string;          // document title, without the brand
  description: string;    // meta description
  h1: string;
  intro: string;
  colName: string;
  colPurpose: string;
  colDuration: string;
  untilDeleted: string;
  untilSignOut: string;
  untilTabClosed: string;
  years2: string;
  days90: string;
  necessaryH2: string;
  necessaryText: string;
  langPurpose: string;
  consentPurpose: string;
  popupPurpose: string;
  draftPurpose: string;
  sessionName: string;
  sessionPurpose: string;
  analyticsH2: string;
  analyticsText: string;
  analyticsRestricted: string;   // nothing is loaded or stored before the visitor accepts
  gaPurpose: string;
  gaStatePurpose: string;
  adsPurpose: string;
  visitPurpose: string;
  changeH2: string;
  changeText: string;
  changeButton: string;
  contactH2: string;
  contactText: string;    // ends before the privacy policy link
  privacyLink: string;
}

export interface TermsCopy {
  title: string;
  description: string;
  h1: string;
  text: string;
  contactH2: string;
  email: string;
  phone: string;
}

export interface LegalCopy {
  layout: LegalLayoutCopy;
  cookie: CookiePolicyCopy;
  terms: TermsCopy;
}

export const LEGAL_COPY: Record<Lang, LegalCopy> = {
  en: {
    layout: { updated: 'Last updated', relatedPages: 'Related pages' },
    cookie: {
      title: 'Cookie policy',
      description: 'Which cookies and browser storage micronshub.eu uses, why, for how long, and how to change your choice. Analytics and ad cookies only with your consent.',
      h1: 'Cookie policy',
      intro: 'This page explains which cookies and similar browser storage micronshub.eu uses and how you can change your choice. The site is operated by MICRONS HUB DV Ε.Ε., Heraklion, Greece.',
      colName: 'Name', colPurpose: 'Purpose', colDuration: 'Duration',
      untilDeleted: 'Until you delete it', untilSignOut: 'Until you sign out', untilTabClosed: 'Until you close the tab', years2: '2 years', days90: '90 days',
      necessaryH2: 'Necessary storage',
      necessaryText: 'These entries make the site work and are stored without asking you. They are kept in the local storage of your browser, not sent to us with every request, and never used for advertising.',
      langPurpose: 'Remembers the language you chose.',
      consentPurpose: 'Remembers your answer to the cookie banner.',
      popupPurpose: 'Stops the quote reminder from appearing again too soon.',
      draftPurpose: 'Keeps a quote request you have started, without its files, so that you can continue later. It is deleted when you send the request.',
      sessionName: 'Sign-in session',
      sessionPurpose: 'Keeps you signed in to your customer account. Only stored when you sign in.',
      analyticsH2: 'Analytics and advertising, only with your consent',
      analyticsText: 'If you accept, we use Google Analytics to understand how the site is used and Google Ads conversion tracking to see which ads lead to quote requests. The provider is Google Ireland Limited.',
      analyticsRestricted: 'Until you accept, neither service is loaded: your browser does not contact them and none of the entries below are stored. The same holds after you decline. If you had accepted before, both stop and their cookies are deleted.',
      gaPurpose: 'Google Analytics: tells visits apart.',
      gaStatePurpose: 'Google Analytics: keeps the state of a visit.',
      adsPurpose: 'Google Ads: links an ad click to a quote request.',
      visitPurpose: 'Our own entry: remembers the first page of your visit, the website you came from and the ad or campaign link you clicked. Sent to us only with a quote request.',
      changeH2: 'Changing your choice',
      changeText: 'You can change your choice at any time with the button below; the cookie banner then appears again. You can also delete cookies and site data in the settings of your browser.',
      changeButton: 'Change cookie settings',
      contactH2: 'Questions',
      contactText: 'For questions about cookies or personal data, write to info@micronshub.eu. More details are in our',
      privacyLink: 'privacy policy',
    },
    terms: {
      title: 'Terms and conditions',
      description: 'The terms and conditions of MICRONS HUB DV Ε.Ε. are being prepared.',
      h1: 'Terms and conditions',
      text: 'Our terms and conditions are being prepared and will be published on this page. If you have a question about the conditions of a quote or an order, please contact us.',
      contactH2: 'Contact',
      email: 'E-mail', phone: 'Phone',
    },
  },
  de: {
    layout: { updated: 'Zuletzt aktualisiert', relatedPages: 'Weitere Seiten' },
    cookie: {
      title: 'Cookie-Richtlinie',
      description: 'Welche Cookies und welchen Browserspeicher micronshub.eu verwendet, wozu, wie lange und wie Sie Ihre Wahl ändern. Analyse und Werbung nur mit Einwilligung.',
      h1: 'Cookie-Richtlinie',
      intro: 'Diese Seite erklärt, welche Cookies und ähnlichen Browserspeicher micronshub.eu verwendet und wie Sie Ihre Wahl ändern können. Betreiber der Website ist MICRONS HUB DV Ε.Ε., Heraklion, Griechenland.',
      colName: 'Name', colPurpose: 'Zweck', colDuration: 'Speicherdauer',
      untilDeleted: 'Bis Sie den Eintrag löschen', untilSignOut: 'Bis Sie sich abmelden', untilTabClosed: 'Bis Sie den Tab schließen', years2: '2 Jahre', days90: '90 Tage',
      necessaryH2: 'Notwendige Speicherung',
      necessaryText: 'Diese Einträge sind für den Betrieb der Website nötig und werden ohne Nachfrage gespeichert. Sie liegen im lokalen Speicher Ihres Browsers, werden nicht mit jeder Anfrage an uns gesendet und nie für Werbung verwendet.',
      langPurpose: 'Speichert die von Ihnen gewählte Sprache.',
      consentPurpose: 'Speichert Ihre Antwort auf den Cookie-Hinweis.',
      popupPurpose: 'Verhindert, dass der Angebotshinweis zu früh erneut erscheint.',
      draftPurpose: 'Bewahrt eine angefangene Anfrage ohne die Dateien auf, damit Sie später weitermachen können. Wird gelöscht, wenn Sie die Anfrage absenden.',
      sessionName: 'Anmeldesitzung',
      sessionPurpose: 'Hält Sie in Ihrem Kundenkonto angemeldet. Wird nur bei der Anmeldung gespeichert.',
      analyticsH2: 'Analyse und Werbung, nur mit Ihrer Einwilligung',
      analyticsText: 'Wenn Sie zustimmen, nutzen wir Google Analytics, um zu verstehen, wie die Website genutzt wird, und das Conversion-Tracking von Google Ads, um zu sehen, welche Anzeigen zu Angebotsanfragen führen. Anbieter ist Google Ireland Limited.',
      analyticsRestricted: 'Bis Sie zustimmen, wird keiner der beiden Dienste geladen: Ihr Browser nimmt keine Verbindung zu ihnen auf und keiner der folgenden Einträge wird gespeichert. Das gilt auch, wenn Sie ablehnen. Hatten Sie vorher zugestimmt, enden beide Dienste und ihre Cookies werden gelöscht.',
      gaPurpose: 'Google Analytics: unterscheidet Besuche.',
      gaStatePurpose: 'Google Analytics: speichert den Stand eines Besuchs.',
      adsPurpose: 'Google Ads: ordnet einen Anzeigenklick einer Angebotsanfrage zu.',
      visitPurpose: 'Eigener Eintrag: merkt sich die erste Seite Ihres Besuchs, die Website, von der Sie kamen, und die angeklickte Anzeige oder den Kampagnenlink. Wird nur mit einer Angebotsanfrage an uns gesendet.',
      changeH2: 'Ihre Wahl ändern',
      changeText: 'Sie können Ihre Wahl jederzeit mit der Schaltfläche unten ändern; der Cookie-Hinweis erscheint dann erneut. Außerdem können Sie Cookies und Websitedaten in den Einstellungen Ihres Browsers löschen.',
      changeButton: 'Cookie-Einstellungen ändern',
      contactH2: 'Fragen',
      contactText: 'Bei Fragen zu Cookies oder personenbezogenen Daten schreiben Sie an info@micronshub.eu. Weitere Einzelheiten finden Sie in unserer',
      privacyLink: 'Datenschutzerklärung',
    },
    terms: {
      title: 'Allgemeine Geschäftsbedingungen',
      description: 'Die Allgemeinen Geschäftsbedingungen der MICRONS HUB DV Ε.Ε. werden derzeit erstellt.',
      h1: 'Allgemeine Geschäftsbedingungen',
      text: 'Unsere Allgemeinen Geschäftsbedingungen werden derzeit erstellt und auf dieser Seite veröffentlicht. Wenn Sie eine Frage zu den Bedingungen eines Angebots oder einer Bestellung haben, wenden Sie sich bitte an uns.',
      contactH2: 'Kontakt',
      email: 'E-Mail', phone: 'Telefon',
    },
  },
  fr: {
    layout: { updated: 'Dernière mise à jour', relatedPages: 'Pages associées' },
    cookie: {
      title: 'Politique relative aux cookies',
      description: 'Quels cookies et quel stockage du navigateur micronshub.eu utilise, pourquoi, pour combien de temps, et comment modifier votre choix.',
      h1: 'Politique relative aux cookies',
      intro: 'Cette page explique quels cookies et stockages similaires du navigateur micronshub.eu utilise et comment vous pouvez modifier votre choix. Le site est exploité par MICRONS HUB DV Ε.Ε., Héraklion, Grèce.',
      colName: 'Nom', colPurpose: 'Finalité', colDuration: 'Durée',
      untilDeleted: 'Jusqu’à ce que vous le supprimiez', untilSignOut: 'Jusqu’à votre déconnexion', untilTabClosed: 'Jusqu’à la fermeture de l’onglet', years2: '2 ans', days90: '90 jours',
      necessaryH2: 'Stockage nécessaire',
      necessaryText: 'Ces éléments sont nécessaires au fonctionnement du site et sont enregistrés sans vous le demander. Ils restent dans le stockage local de votre navigateur, ne nous sont pas envoyés à chaque requête et ne servent jamais à la publicité.',
      langPurpose: 'Mémorise la langue que vous avez choisie.',
      consentPurpose: 'Mémorise votre réponse au bandeau cookies.',
      popupPurpose: 'Évite que le rappel de devis réapparaisse trop tôt.',
      draftPurpose: 'Conserve une demande de devis commencée, sans ses fichiers, pour que vous puissiez continuer plus tard. Supprimée lorsque vous envoyez la demande.',
      sessionName: 'Session de connexion',
      sessionPurpose: 'Vous garde connecté à votre compte client. Enregistrée uniquement lorsque vous vous connectez.',
      analyticsH2: 'Mesure d’audience et publicité, uniquement avec votre consentement',
      analyticsText: 'Si vous acceptez, nous utilisons Google Analytics pour comprendre l’utilisation du site et le suivi des conversions Google Ads pour savoir quelles annonces mènent à des demandes de devis. Le fournisseur est Google Ireland Limited.',
      analyticsRestricted: 'Tant que vous n’avez pas accepté, aucun des deux services n’est chargé : votre navigateur ne les contacte pas et aucune des entrées ci-dessous n’est enregistrée. Il en va de même après un refus. Si vous aviez accepté auparavant, les deux services s’arrêtent et leurs cookies sont supprimés.',
      gaPurpose: 'Google Analytics : distingue les visites.',
      gaStatePurpose: 'Google Analytics : conserve l’état d’une visite.',
      adsPurpose: 'Google Ads : relie un clic sur une annonce à une demande de devis.',
      visitPurpose: 'Notre propre entrée : mémorise la première page de votre visite, le site d’où vous venez et l’annonce ou le lien de campagne sur lequel vous avez cliqué. Transmise uniquement avec une demande de devis.',
      changeH2: 'Modifier votre choix',
      changeText: 'Vous pouvez modifier votre choix à tout moment avec le bouton ci-dessous ; le bandeau cookies s’affiche alors de nouveau. Vous pouvez aussi supprimer les cookies et les données du site dans les paramètres de votre navigateur.',
      changeButton: 'Modifier les paramètres des cookies',
      contactH2: 'Questions',
      contactText: 'Pour toute question sur les cookies ou les données personnelles, écrivez à info@micronshub.eu. Plus de détails figurent dans notre',
      privacyLink: 'politique de confidentialité',
    },
    terms: {
      title: 'Conditions générales',
      description: 'Les conditions générales de MICRONS HUB DV Ε.Ε. sont en cours de rédaction.',
      h1: 'Conditions générales',
      text: 'Nos conditions générales sont en cours de rédaction et seront publiées sur cette page. Pour toute question sur les conditions d’un devis ou d’une commande, veuillez nous contacter.',
      contactH2: 'Contact',
      email: 'E-mail', phone: 'Téléphone',
    },
  },
  es: {
    layout: { updated: 'Última actualización', relatedPages: 'Páginas relacionadas' },
    cookie: {
      title: 'Política de cookies',
      description: 'Qué cookies y qué almacenamiento del navegador usa micronshub.eu, para qué, durante cuánto tiempo y cómo cambiar su elección.',
      h1: 'Política de cookies',
      intro: 'Esta página explica qué cookies y almacenamiento similar del navegador usa micronshub.eu y cómo puede cambiar su elección. El sitio lo gestiona MICRONS HUB DV Ε.Ε., Heraklion, Grecia.',
      colName: 'Nombre', colPurpose: 'Finalidad', colDuration: 'Duración',
      untilDeleted: 'Hasta que lo elimine', untilSignOut: 'Hasta que cierre la sesión', untilTabClosed: 'Hasta que cierre la pestaña', years2: '2 años', days90: '90 días',
      necessaryH2: 'Almacenamiento necesario',
      necessaryText: 'Estas entradas hacen que el sitio funcione y se guardan sin preguntarle. Se quedan en el almacenamiento local de su navegador, no se nos envían con cada solicitud y nunca se usan para publicidad.',
      langPurpose: 'Recuerda el idioma que eligió.',
      consentPurpose: 'Recuerda su respuesta al aviso de cookies.',
      popupPurpose: 'Evita que el recordatorio de presupuesto vuelva a aparecer demasiado pronto.',
      draftPurpose: 'Guarda una solicitud de presupuesto empezada, sin sus archivos, para que pueda continuar más tarde. Se borra al enviar la solicitud.',
      sessionName: 'Sesión iniciada',
      sessionPurpose: 'Mantiene abierta la sesión de su cuenta de cliente. Solo se guarda cuando inicia sesión.',
      analyticsH2: 'Analítica y publicidad, solo con su consentimiento',
      analyticsText: 'Si acepta, usamos Google Analytics para entender cómo se usa el sitio y el seguimiento de conversiones de Google Ads para saber qué anuncios generan solicitudes de presupuesto. El proveedor es Google Ireland Limited.',
      analyticsRestricted: 'Mientras no acepte, no se carga ninguno de los dos servicios: su navegador no se conecta con ellos y no se guarda ninguna de las entradas siguientes. Lo mismo ocurre si rechaza. Si había aceptado antes, ambos servicios se detienen y sus cookies se borran.',
      gaPurpose: 'Google Analytics: distingue las visitas.',
      gaStatePurpose: 'Google Analytics: guarda el estado de una visita.',
      adsPurpose: 'Google Ads: relaciona un clic en un anuncio con una solicitud de presupuesto.',
      visitPurpose: 'Entrada propia: recuerda la primera página de su visita, el sitio web del que vino y el anuncio o enlace de campaña en el que hizo clic. Solo se nos envía con una solicitud de presupuesto.',
      changeH2: 'Cambiar su elección',
      changeText: 'Puede cambiar su elección en cualquier momento con el botón de abajo; el aviso de cookies vuelve a aparecer. También puede borrar las cookies y los datos del sitio en la configuración de su navegador.',
      changeButton: 'Cambiar la configuración de cookies',
      contactH2: 'Preguntas',
      contactText: 'Si tiene preguntas sobre cookies o datos personales, escriba a info@micronshub.eu. Encontrará más detalles en nuestra',
      privacyLink: 'política de privacidad',
    },
    terms: {
      title: 'Términos y condiciones',
      description: 'Los términos y condiciones de MICRONS HUB DV Ε.Ε. se están preparando.',
      h1: 'Términos y condiciones',
      text: 'Nuestros términos y condiciones se están preparando y se publicarán en esta página. Si tiene alguna pregunta sobre las condiciones de un presupuesto o de un pedido, póngase en contacto con nosotros.',
      contactH2: 'Contacto',
      email: 'Correo electrónico', phone: 'Teléfono',
    },
  },
  it: {
    layout: { updated: 'Ultimo aggiornamento', relatedPages: 'Pagine correlate' },
    cookie: {
      title: 'Informativa sui cookie',
      description: 'Quali cookie e quale memoria del browser usa micronshub.eu, perché, per quanto tempo e come modificare la propria scelta.',
      h1: 'Informativa sui cookie',
      intro: 'Questa pagina spiega quali cookie e memorie simili del browser usa micronshub.eu e come può modificare la sua scelta. Il sito è gestito da MICRONS HUB DV Ε.Ε., Heraklion, Grecia.',
      colName: 'Nome', colPurpose: 'Finalità', colDuration: 'Durata',
      untilDeleted: 'Finché non lo elimina', untilSignOut: 'Fino alla disconnessione', untilTabClosed: 'Fino alla chiusura della scheda', years2: '2 anni', days90: '90 giorni',
      necessaryH2: 'Memorizzazione necessaria',
      necessaryText: 'Queste voci servono al funzionamento del sito e vengono salvate senza chiederle il consenso. Restano nella memoria locale del suo browser, non ci vengono inviate a ogni richiesta e non sono mai usate per la pubblicità.',
      langPurpose: 'Ricorda la lingua scelta.',
      consentPurpose: 'Ricorda la sua risposta al banner dei cookie.',
      popupPurpose: 'Evita che il promemoria per il preventivo ricompaia troppo presto.',
      draftPurpose: 'Conserva una richiesta di preventivo iniziata, senza i file, per permetterle di continuare più tardi. Viene eliminata quando invia la richiesta.',
      sessionName: 'Sessione di accesso',
      sessionPurpose: 'La mantiene connesso al suo account cliente. Salvata solo quando accede.',
      analyticsH2: 'Statistiche e pubblicità, solo con il suo consenso',
      analyticsText: 'Se accetta, usiamo Google Analytics per capire come viene usato il sito e il monitoraggio delle conversioni di Google Ads per sapere quali annunci portano a richieste di preventivo. Il fornitore è Google Ireland Limited.',
      analyticsRestricted: 'Finché non accetta, nessuno dei due servizi viene caricato: il suo browser non li contatta e nessuna delle voci seguenti viene salvata. Lo stesso vale dopo un rifiuto. Se prima aveva accettato, entrambi i servizi si fermano e i loro cookie vengono eliminati.',
      gaPurpose: 'Google Analytics: distingue le visite.',
      gaStatePurpose: 'Google Analytics: conserva lo stato di una visita.',
      adsPurpose: 'Google Ads: collega il clic su un annuncio a una richiesta di preventivo.',
      visitPurpose: 'Voce nostra: ricorda la prima pagina della sua visita, il sito da cui è arrivato e l’annuncio o il link di campagna su cui ha fatto clic. Ci viene inviata solo con una richiesta di preventivo.',
      changeH2: 'Modificare la scelta',
      changeText: 'Può modificare la sua scelta in qualsiasi momento con il pulsante qui sotto; il banner dei cookie ricompare. Può anche cancellare cookie e dati del sito nelle impostazioni del suo browser.',
      changeButton: 'Modifica le impostazioni dei cookie',
      contactH2: 'Domande',
      contactText: 'Per domande su cookie o dati personali scriva a info@micronshub.eu. Maggiori dettagli sono nella nostra',
      privacyLink: 'informativa sulla privacy',
    },
    terms: {
      title: 'Termini e condizioni',
      description: 'I termini e condizioni di MICRONS HUB DV Ε.Ε. sono in preparazione.',
      h1: 'Termini e condizioni',
      text: 'I nostri termini e condizioni sono in preparazione e saranno pubblicati su questa pagina. Per domande sulle condizioni di un preventivo o di un ordine, la preghiamo di contattarci.',
      contactH2: 'Contatti',
      email: 'E-mail', phone: 'Telefono',
    },
  },
  nl: {
    layout: { updated: 'Laatst bijgewerkt', relatedPages: 'Gerelateerde pagina’s' },
    cookie: {
      title: 'Cookiebeleid',
      description: 'Welke cookies en welke browseropslag micronshub.eu gebruikt, waarvoor, hoe lang, en hoe u uw keuze wijzigt. Analyse en advertenties alleen met toestemming.',
      h1: 'Cookiebeleid',
      intro: 'Deze pagina legt uit welke cookies en vergelijkbare browseropslag micronshub.eu gebruikt en hoe u uw keuze kunt wijzigen. De site wordt beheerd door MICRONS HUB DV Ε.Ε., Heraklion, Griekenland.',
      colName: 'Naam', colPurpose: 'Doel', colDuration: 'Bewaartermijn',
      untilDeleted: 'Tot u het verwijdert', untilSignOut: 'Tot u uitlogt', untilTabClosed: 'Tot u het tabblad sluit', years2: '2 jaar', days90: '90 dagen',
      necessaryH2: 'Noodzakelijke opslag',
      necessaryText: 'Deze gegevens zijn nodig om de site te laten werken en worden opgeslagen zonder het u te vragen. Ze blijven in de lokale opslag van uw browser, worden niet bij elk verzoek naar ons gestuurd en nooit voor reclame gebruikt.',
      langPurpose: 'Onthoudt de taal die u hebt gekozen.',
      consentPurpose: 'Onthoudt uw antwoord op de cookiemelding.',
      popupPurpose: 'Voorkomt dat de offerteherinnering te snel opnieuw verschijnt.',
      draftPurpose: 'Bewaart een offerteaanvraag waaraan u bent begonnen, zonder de bestanden, zodat u later verder kunt gaan. Wordt verwijderd wanneer u de aanvraag verstuurt.',
      sessionName: 'Inlogsessie',
      sessionPurpose: 'Houdt u ingelogd in uw klantaccount. Alleen opgeslagen wanneer u inlogt.',
      analyticsH2: 'Analyse en advertenties, alleen met uw toestemming',
      analyticsText: 'Als u akkoord gaat, gebruiken we Google Analytics om te begrijpen hoe de site wordt gebruikt en conversietracking van Google Ads om te zien welke advertenties tot offerteaanvragen leiden. De aanbieder is Google Ireland Limited.',
      analyticsRestricted: 'Zolang u niet akkoord bent gegaan, wordt geen van beide diensten geladen: uw browser maakt er geen verbinding mee en geen van de onderstaande gegevens wordt opgeslagen. Hetzelfde geldt nadat u hebt geweigerd. Was u eerder akkoord gegaan, dan stoppen beide diensten en worden hun cookies verwijderd.',
      gaPurpose: 'Google Analytics: onderscheidt bezoeken.',
      gaStatePurpose: 'Google Analytics: bewaart de status van een bezoek.',
      adsPurpose: 'Google Ads: koppelt een klik op een advertentie aan een offerteaanvraag.',
      visitPurpose: 'Eigen item: onthoudt de eerste pagina van uw bezoek, de website waar u vandaan kwam en de advertentie of campagnelink waarop u klikte. Wordt alleen met een offerteaanvraag naar ons verzonden.',
      changeH2: 'Uw keuze wijzigen',
      changeText: 'U kunt uw keuze op elk moment wijzigen met de knop hieronder; de cookiemelding verschijnt dan opnieuw. U kunt cookies en sitegegevens ook verwijderen in de instellingen van uw browser.',
      changeButton: 'Cookie-instellingen wijzigen',
      contactH2: 'Vragen',
      contactText: 'Voor vragen over cookies of persoonsgegevens kunt u mailen naar info@micronshub.eu. Meer details staan in ons',
      privacyLink: 'privacybeleid',
    },
    terms: {
      title: 'Algemene voorwaarden',
      description: 'De algemene voorwaarden van MICRONS HUB DV Ε.Ε. worden opgesteld.',
      h1: 'Algemene voorwaarden',
      text: 'Onze algemene voorwaarden worden opgesteld en op deze pagina gepubliceerd. Hebt u een vraag over de voorwaarden van een offerte of een bestelling, neem dan contact met ons op.',
      contactH2: 'Contact',
      email: 'E-mail', phone: 'Telefoon',
    },
  },
  pl: {
    layout: { updated: 'Ostatnia aktualizacja', relatedPages: 'Powiązane strony' },
    cookie: {
      title: 'Polityka plików cookie',
      description: 'Jakich plików cookie i pamięci przeglądarki używa micronshub.eu, w jakim celu, jak długo i jak zmienić swój wybór. Analityka i reklamy tylko za zgodą.',
      h1: 'Polityka plików cookie',
      intro: 'Ta strona wyjaśnia, jakich plików cookie i podobnej pamięci przeglądarki używa micronshub.eu oraz jak możesz zmienić swój wybór. Operatorem serwisu jest MICRONS HUB DV Ε.Ε., Heraklion, Grecja.',
      colName: 'Nazwa', colPurpose: 'Cel', colDuration: 'Okres przechowywania',
      untilDeleted: 'Do czasu usunięcia', untilSignOut: 'Do wylogowania', untilTabClosed: 'Do zamknięcia karty', years2: '2 lata', days90: '90 dni',
      necessaryH2: 'Niezbędne dane w przeglądarce',
      necessaryText: 'Te wpisy są potrzebne do działania serwisu i zapisujemy je bez pytania. Pozostają w pamięci lokalnej przeglądarki, nie są wysyłane do nas z każdym żądaniem i nigdy nie służą do reklamy.',
      langPurpose: 'Zapamiętuje wybrany język.',
      consentPurpose: 'Zapamiętuje odpowiedź na komunikat o plikach cookie.',
      popupPurpose: 'Zapobiega zbyt szybkiemu ponownemu wyświetleniu przypomnienia o wycenie.',
      draftPurpose: 'Przechowuje rozpoczęte zapytanie ofertowe, bez plików, aby można było dokończyć je później. Jest usuwane po wysłaniu zapytania.',
      sessionName: 'Sesja logowania',
      sessionPurpose: 'Utrzymuje zalogowanie na koncie klienta. Zapisywana tylko po zalogowaniu.',
      analyticsH2: 'Analityka i reklama, tylko za Twoją zgodą',
      analyticsText: 'Jeśli wyrazisz zgodę, używamy Google Analytics, aby zrozumieć, jak korzystasz z serwisu, oraz śledzenia konwersji Google Ads, aby sprawdzić, które reklamy prowadzą do zapytań ofertowych. Dostawcą jest Google Ireland Limited.',
      analyticsRestricted: 'Dopóki nie wyrazisz zgody, żadna z tych usług nie jest ładowana: przeglądarka się z nimi nie łączy i żaden z poniższych wpisów nie jest zapisywany. Tak samo jest po odmowie. Jeśli wcześniej była udzielona zgoda, obie usługi przestają działać, a ich pliki cookie są usuwane.',
      gaPurpose: 'Google Analytics: rozróżnia wizyty.',
      gaStatePurpose: 'Google Analytics: przechowuje stan wizyty.',
      adsPurpose: 'Google Ads: łączy kliknięcie reklamy z zapytaniem ofertowym.',
      visitPurpose: 'Nasz własny wpis: zapamiętuje pierwszą stronę wizyty, witrynę, z której nastąpiło przejście, i klikniętą reklamę lub link kampanii. Trafia do nas tylko z zapytaniem ofertowym.',
      changeH2: 'Zmiana wyboru',
      changeText: 'Swój wybór możesz zmienić w każdej chwili przyciskiem poniżej; komunikat o plikach cookie pojawi się ponownie. Pliki cookie i dane witryny możesz też usunąć w ustawieniach przeglądarki.',
      changeButton: 'Zmień ustawienia plików cookie',
      contactH2: 'Pytania',
      contactText: 'Pytania dotyczące plików cookie lub danych osobowych prosimy kierować na adres info@micronshub.eu. Więcej szczegółów znajdziesz w naszej',
      privacyLink: 'polityce prywatności',
    },
    terms: {
      title: 'Regulamin',
      description: 'Regulamin MICRONS HUB DV Ε.Ε. jest w przygotowaniu.',
      h1: 'Regulamin',
      text: 'Nasz regulamin jest w przygotowaniu i zostanie opublikowany na tej stronie. Jeśli masz pytanie dotyczące warunków oferty lub zamówienia, skontaktuj się z nami.',
      contactH2: 'Kontakt',
      email: 'E-mail', phone: 'Telefon',
    },
  },
  pt: {
    layout: { updated: 'Última atualização', relatedPages: 'Páginas relacionadas' },
    cookie: {
      title: 'Política de cookies',
      description: 'Que cookies e que armazenamento do navegador o micronshub.eu utiliza, para quê, durante quanto tempo e como alterar a sua escolha.',
      h1: 'Política de cookies',
      intro: 'Esta página explica que cookies e armazenamento semelhante do navegador o micronshub.eu utiliza e como pode alterar a sua escolha. O site é gerido pela MICRONS HUB DV Ε.Ε., Heraklion, Grécia.',
      colName: 'Nome', colPurpose: 'Finalidade', colDuration: 'Duração',
      untilDeleted: 'Até o apagar', untilSignOut: 'Até terminar a sessão', untilTabClosed: 'Até fechar o separador', years2: '2 anos', days90: '90 dias',
      necessaryH2: 'Armazenamento necessário',
      necessaryText: 'Estas entradas fazem o site funcionar e são guardadas sem lhe perguntar. Ficam no armazenamento local do seu navegador, não nos são enviadas em cada pedido e nunca são usadas para publicidade.',
      langPurpose: 'Lembra o idioma que escolheu.',
      consentPurpose: 'Lembra a sua resposta ao aviso de cookies.',
      popupPurpose: 'Evita que o lembrete de orçamento volte a aparecer demasiado cedo.',
      draftPurpose: 'Guarda um pedido de orçamento começado, sem os ficheiros, para que possa continuar mais tarde. É apagado quando envia o pedido.',
      sessionName: 'Sessão iniciada',
      sessionPurpose: 'Mantém a sessão da sua conta de cliente iniciada. Só é guardada quando inicia sessão.',
      analyticsH2: 'Análise e publicidade, apenas com o seu consentimento',
      analyticsText: 'Se aceitar, usamos o Google Analytics para perceber como o site é utilizado e o acompanhamento de conversões do Google Ads para saber que anúncios levam a pedidos de orçamento. O fornecedor é a Google Ireland Limited.',
      analyticsRestricted: 'Enquanto não aceitar, nenhum dos dois serviços é carregado: o seu navegador não os contacta e nenhuma das entradas abaixo é guardada. O mesmo se aplica depois de recusar. Se tinha aceitado antes, ambos os serviços param e os respetivos cookies são apagados.',
      gaPurpose: 'Google Analytics: distingue as visitas.',
      gaStatePurpose: 'Google Analytics: guarda o estado de uma visita.',
      adsPurpose: 'Google Ads: associa um clique num anúncio a um pedido de orçamento.',
      visitPurpose: 'Entrada própria: memoriza a primeira página da sua visita, o site de onde veio e o anúncio ou link de campanha em que clicou. Só nos é enviada com um pedido de orçamento.',
      changeH2: 'Alterar a sua escolha',
      changeText: 'Pode alterar a sua escolha a qualquer momento com o botão abaixo; o aviso de cookies volta a aparecer. Também pode apagar os cookies e os dados do site nas definições do seu navegador.',
      changeButton: 'Alterar as definições de cookies',
      contactH2: 'Perguntas',
      contactText: 'Para questões sobre cookies ou dados pessoais, escreva para info@micronshub.eu. Encontra mais detalhes na nossa',
      privacyLink: 'política de privacidade',
    },
    terms: {
      title: 'Termos e condições',
      description: 'Os termos e condições da MICRONS HUB DV Ε.Ε. estão a ser preparados.',
      h1: 'Termos e condições',
      text: 'Os nossos termos e condições estão a ser preparados e serão publicados nesta página. Se tiver alguma questão sobre as condições de um orçamento ou de uma encomenda, contacte-nos.',
      contactH2: 'Contacto',
      email: 'E-mail', phone: 'Telefone',
    },
  },
  sv: {
    layout: { updated: 'Senast uppdaterad', relatedPages: 'Relaterade sidor' },
    cookie: {
      title: 'Cookiepolicy',
      description: 'Vilka cookies och vilken webbläsarlagring micronshub.eu använder, varför, hur länge och hur du ändrar ditt val. Analys och annonser bara med samtycke.',
      h1: 'Cookiepolicy',
      intro: 'Den här sidan förklarar vilka cookies och liknande webbläsarlagring micronshub.eu använder och hur du kan ändra ditt val. Webbplatsen drivs av MICRONS HUB DV Ε.Ε., Heraklion, Grekland.',
      colName: 'Namn', colPurpose: 'Syfte', colDuration: 'Lagringstid',
      untilDeleted: 'Tills du raderar den', untilSignOut: 'Tills du loggar ut', untilTabClosed: 'Tills du stänger fliken', years2: '2 år', days90: '90 dagar',
      necessaryH2: 'Nödvändig lagring',
      necessaryText: 'De här posterna behövs för att webbplatsen ska fungera och sparas utan att du tillfrågas. De ligger i webbläsarens lokala lagring, skickas inte till oss med varje förfrågan och används aldrig för reklam.',
      langPurpose: 'Kommer ihåg språket du valde.',
      consentPurpose: 'Kommer ihåg ditt svar på cookiemeddelandet.',
      popupPurpose: 'Hindrar att offertpåminnelsen visas igen för tidigt.',
      draftPurpose: 'Sparar en påbörjad offertförfrågan, utan filerna, så att du kan fortsätta senare. Raderas när du skickar förfrågan.',
      sessionName: 'Inloggningssession',
      sessionPurpose: 'Håller dig inloggad på ditt kundkonto. Sparas bara när du loggar in.',
      analyticsH2: 'Analys och annonsering, bara med ditt samtycke',
      analyticsText: 'Om du godkänner använder vi Google Analytics för att förstå hur webbplatsen används och konverteringsspårning i Google Ads för att se vilka annonser som leder till offertförfrågningar. Leverantör är Google Ireland Limited.',
      analyticsRestricted: 'Tills du godkänner laddas ingen av tjänsterna: din webbläsare kontaktar dem inte och ingen av posterna nedan sparas. Detsamma gäller efter att du har avböjt. Om du hade godkänt tidigare stoppas båda tjänsterna och deras cookies raderas.',
      gaPurpose: 'Google Analytics: skiljer besök åt.',
      gaStatePurpose: 'Google Analytics: sparar läget för ett besök.',
      adsPurpose: 'Google Ads: kopplar ett annonsklick till en offertförfrågan.',
      visitPurpose: 'Vår egen post: minns första sidan i ditt besök, webbplatsen du kom från och annonsen eller kampanjlänken du klickade på. Skickas till oss endast med en offertförfrågan.',
      changeH2: 'Ändra ditt val',
      changeText: 'Du kan när som helst ändra ditt val med knappen nedan; cookiemeddelandet visas då igen. Du kan också radera cookies och webbplatsdata i webbläsarens inställningar.',
      changeButton: 'Ändra cookieinställningar',
      contactH2: 'Frågor',
      contactText: 'Frågor om cookies eller personuppgifter skickar du till info@micronshub.eu. Mer information finns i vår',
      privacyLink: 'integritetspolicy',
    },
    terms: {
      title: 'Allmänna villkor',
      description: 'De allmänna villkoren för MICRONS HUB DV Ε.Ε. håller på att tas fram.',
      h1: 'Allmänna villkor',
      text: 'Våra allmänna villkor håller på att tas fram och publiceras på den här sidan. Om du har en fråga om villkoren för en offert eller en beställning är du välkommen att kontakta oss.',
      contactH2: 'Kontakt',
      email: 'E-post', phone: 'Telefon',
    },
  },
  da: {
    layout: { updated: 'Senest opdateret', relatedPages: 'Relaterede sider' },
    cookie: {
      title: 'Cookiepolitik',
      description: 'Hvilke cookies og hvilken browserlagring micronshub.eu bruger, hvorfor, hvor længe, og hvordan du ændrer dit valg. Analyse og annoncer kun med samtykke.',
      h1: 'Cookiepolitik',
      intro: 'Denne side forklarer, hvilke cookies og lignende browserlagring micronshub.eu bruger, og hvordan du kan ændre dit valg. Webstedet drives af MICRONS HUB DV Ε.Ε., Heraklion, Grækenland.',
      colName: 'Navn', colPurpose: 'Formål', colDuration: 'Varighed',
      untilDeleted: 'Indtil du sletter den', untilSignOut: 'Indtil du logger ud', untilTabClosed: 'Indtil du lukker fanen', years2: '2 år', days90: '90 dage',
      necessaryH2: 'Nødvendig lagring',
      necessaryText: 'Disse poster får webstedet til at fungere og gemmes uden at spørge dig. De ligger i browserens lokale lager, sendes ikke til os med hver forespørgsel og bruges aldrig til annoncering.',
      langPurpose: 'Husker det sprog, du har valgt.',
      consentPurpose: 'Husker dit svar på cookiebanneret.',
      popupPurpose: 'Forhindrer, at påmindelsen om tilbud vises igen for tidligt.',
      draftPurpose: 'Gemmer en påbegyndt tilbudsforespørgsel uden filerne, så du kan fortsætte senere. Slettes, når du sender forespørgslen.',
      sessionName: 'Login-session',
      sessionPurpose: 'Holder dig logget ind på din kundekonto. Gemmes kun, når du logger ind.',
      analyticsH2: 'Analyse og annoncering, kun med dit samtykke',
      analyticsText: 'Hvis du accepterer, bruger vi Google Analytics til at forstå, hvordan webstedet bruges, og konverteringssporing i Google Ads til at se, hvilke annoncer der fører til tilbudsforespørgsler. Udbyderen er Google Ireland Limited.',
      analyticsRestricted: 'Indtil du accepterer, indlæses ingen af de to tjenester: din browser kontakter dem ikke, og ingen af posterne nedenfor gemmes. Det samme gælder, efter at du har afvist. Hvis du havde accepteret tidligere, stopper begge tjenester, og deres cookies slettes.',
      gaPurpose: 'Google Analytics: skelner mellem besøg.',
      gaStatePurpose: 'Google Analytics: gemmer status for et besøg.',
      adsPurpose: 'Google Ads: forbinder et annonceklik med en tilbudsforespørgsel.',
      visitPurpose: 'Vores egen post: husker den første side i dit besøg, det websted, du kom fra, og den annonce eller det kampagnelink, du klikkede på. Sendes kun til os sammen med en tilbudsforespørgsel.',
      changeH2: 'Ændr dit valg',
      changeText: 'Du kan til enhver tid ændre dit valg med knappen nedenfor; cookiebanneret vises så igen. Du kan også slette cookies og webstedsdata i browserens indstillinger.',
      changeButton: 'Skift cookieindstillinger',
      contactH2: 'Spørgsmål',
      contactText: 'Spørgsmål om cookies eller personoplysninger kan sendes til info@micronshub.eu. Flere detaljer står i vores',
      privacyLink: 'privatlivspolitik',
    },
    terms: {
      title: 'Handelsbetingelser',
      description: 'Handelsbetingelserne for MICRONS HUB DV Ε.Ε. er under udarbejdelse.',
      h1: 'Handelsbetingelser',
      text: 'Vores handelsbetingelser er under udarbejdelse og bliver offentliggjort på denne side. Har du et spørgsmål om betingelserne for et tilbud eller en ordre, er du velkommen til at kontakte os.',
      contactH2: 'Kontakt',
      email: 'E-mail', phone: 'Telefon',
    },
  },
  fi: {
    layout: { updated: 'Päivitetty viimeksi', relatedPages: 'Liittyvät sivut' },
    cookie: {
      title: 'Evästekäytäntö',
      description: 'Mitä evästeitä ja selaimen tallennustilaa micronshub.eu käyttää, miksi, kuinka kauan ja miten voit muuttaa valintaasi. Analytiikka ja mainonta vain luvallasi.',
      h1: 'Evästekäytäntö',
      intro: 'Tällä sivulla kerrotaan, mitä evästeitä ja vastaavaa selaimen tallennustilaa micronshub.eu käyttää ja miten voit muuttaa valintaasi. Sivustoa ylläpitää MICRONS HUB DV Ε.Ε., Heraklion, Kreikka.',
      colName: 'Nimi', colPurpose: 'Tarkoitus', colDuration: 'Säilytysaika',
      untilDeleted: 'Kunnes poistat sen', untilSignOut: 'Kunnes kirjaudut ulos', untilTabClosed: 'Kunnes suljet välilehden', years2: '2 vuotta', days90: '90 päivää',
      necessaryH2: 'Välttämätön tallennus',
      necessaryText: 'Nämä tiedot tarvitaan sivuston toimintaan, ja ne tallennetaan kysymättä. Ne säilyvät selaimesi paikallisessa tallennustilassa, niitä ei lähetetä meille jokaisen pyynnön mukana eikä niitä koskaan käytetä mainontaan.',
      langPurpose: 'Muistaa valitsemasi kielen.',
      consentPurpose: 'Muistaa vastauksesi evästeilmoitukseen.',
      popupPurpose: 'Estää tarjousmuistutusta näkymästä uudelleen liian pian.',
      draftPurpose: 'Säilyttää aloittamasi tarjouspyynnön ilman tiedostoja, jotta voit jatkaa myöhemmin. Poistetaan, kun lähetät pyynnön.',
      sessionName: 'Kirjautumisistunto',
      sessionPurpose: 'Pitää sinut kirjautuneena asiakastilillesi. Tallennetaan vain, kun kirjaudut sisään.',
      analyticsH2: 'Analytiikka ja mainonta, vain suostumuksellasi',
      analyticsText: 'Jos hyväksyt, käytämme Google Analyticsia ymmärtääksemme, miten sivustoa käytetään, ja Google Adsin konversioseurantaa nähdäksemme, mitkä mainokset johtavat tarjouspyyntöihin. Palveluntarjoaja on Google Ireland Limited.',
      analyticsRestricted: 'Ennen kuin hyväksyt, kumpaakaan palvelua ei ladata: selaimesi ei ota niihin yhteyttä eikä mitään alla olevista tiedoista tallenneta. Sama koskee tilannetta, jossa olet kieltäytynyt. Jos olit aiemmin hyväksynyt, molemmat palvelut pysähtyvät ja niiden evästeet poistetaan.',
      gaPurpose: 'Google Analytics: erottaa käynnit toisistaan.',
      gaStatePurpose: 'Google Analytics: säilyttää käynnin tilan.',
      adsPurpose: 'Google Ads: yhdistää mainoksen napsautuksen tarjouspyyntöön.',
      visitPurpose: 'Oma merkintämme: muistaa käyntisi ensimmäisen sivun, sivuston, jolta tulit, ja mainoksen tai kampanjalinkin, jota napsautit. Lähetetään meille vain tarjouspyynnön mukana.',
      changeH2: 'Valinnan muuttaminen',
      changeText: 'Voit muuttaa valintaasi milloin tahansa alla olevalla painikkeella; evästeilmoitus näkyy silloin uudelleen. Voit myös poistaa evästeet ja sivustotiedot selaimesi asetuksista.',
      changeButton: 'Muuta evästeasetuksia',
      contactH2: 'Kysymykset',
      contactText: 'Evästeisiin tai henkilötietoihin liittyvät kysymykset voit lähettää osoitteeseen info@micronshub.eu. Lisätietoja on',
      privacyLink: 'tietosuojakäytännössämme',
    },
    terms: {
      title: 'Käyttöehdot',
      description: 'MICRONS HUB DV Ε.Ε.:n käyttöehtoja valmistellaan.',
      h1: 'Käyttöehdot',
      text: 'Käyttöehtojamme valmistellaan, ja ne julkaistaan tällä sivulla. Jos sinulla on kysyttävää tarjouksen tai tilauksen ehdoista, ota meihin yhteyttä.',
      contactH2: 'Yhteystiedot',
      email: 'Sähköposti', phone: 'Puhelin',
    },
  },
  nb: {
    layout: { updated: 'Sist oppdatert', relatedPages: 'Relaterte sider' },
    cookie: {
      title: 'Retningslinjer for informasjonskapsler',
      description: 'Hvilke informasjonskapsler og hvilken nettleserlagring micronshub.eu bruker, hvorfor, hvor lenge og hvordan du endrer valget ditt.',
      h1: 'Retningslinjer for informasjonskapsler',
      intro: 'Denne siden forklarer hvilke informasjonskapsler og lignende nettleserlagring micronshub.eu bruker, og hvordan du kan endre valget ditt. Nettstedet drives av MICRONS HUB DV Ε.Ε., Heraklion, Hellas.',
      colName: 'Navn', colPurpose: 'Formål', colDuration: 'Varighet',
      untilDeleted: 'Til du sletter den', untilSignOut: 'Til du logger ut', untilTabClosed: 'Til du lukker fanen', years2: '2 år', days90: '90 dager',
      necessaryH2: 'Nødvendig lagring',
      necessaryText: 'Disse oppføringene får nettstedet til å fungere og lagres uten at du blir spurt. De ligger i nettleserens lokale lagring, sendes ikke til oss med hver forespørsel og brukes aldri til reklame.',
      langPurpose: 'Husker språket du valgte.',
      consentPurpose: 'Husker svaret ditt på varselet om informasjonskapsler.',
      popupPurpose: 'Hindrer at påminnelsen om tilbud vises igjen for tidlig.',
      draftPurpose: 'Tar vare på en påbegynt tilbudsforespørsel, uten filene, slik at du kan fortsette senere. Slettes når du sender forespørselen.',
      sessionName: 'Påloggingsøkt',
      sessionPurpose: 'Holder deg pålogget kundekontoen din. Lagres bare når du logger på.',
      analyticsH2: 'Analyse og annonsering, bare med ditt samtykke',
      analyticsText: 'Hvis du godtar, bruker vi Google Analytics for å forstå hvordan nettstedet brukes, og konverteringssporing i Google Ads for å se hvilke annonser som fører til tilbudsforespørsler. Leverandøren er Google Ireland Limited.',
      analyticsRestricted: 'Før du godtar, lastes ingen av tjenestene inn: nettleseren din kontakter dem ikke, og ingen av oppføringene nedenfor lagres. Det samme gjelder etter at du har avslått. Hvis du hadde godtatt tidligere, stopper begge tjenestene, og informasjonskapslene deres slettes.',
      gaPurpose: 'Google Analytics: skiller besøk fra hverandre.',
      gaStatePurpose: 'Google Analytics: tar vare på statusen til et besøk.',
      adsPurpose: 'Google Ads: knytter et annonseklikk til en tilbudsforespørsel.',
      visitPurpose: 'Vår egen oppføring: husker den første siden i besøket ditt, nettstedet du kom fra, og annonsen eller kampanjelenken du klikket på. Sendes til oss bare sammen med en tilbudsforespørsel.',
      changeH2: 'Endre valget ditt',
      changeText: 'Du kan når som helst endre valget ditt med knappen nedenfor; varselet om informasjonskapsler vises da igjen. Du kan også slette informasjonskapsler og nettstedsdata i innstillingene i nettleseren.',
      changeButton: 'Endre innstillinger for informasjonskapsler',
      contactH2: 'Spørsmål',
      contactText: 'Spørsmål om informasjonskapsler eller personopplysninger kan sendes til info@micronshub.eu. Flere detaljer finner du i vår',
      privacyLink: 'personvernerklæring',
    },
    terms: {
      title: 'Vilkår og betingelser',
      description: 'Vilkårene og betingelsene til MICRONS HUB DV Ε.Ε. er under utarbeidelse.',
      h1: 'Vilkår og betingelser',
      text: 'Våre vilkår og betingelser er under utarbeidelse og blir publisert på denne siden. Har du spørsmål om betingelsene for et tilbud eller en bestilling, ta gjerne kontakt med oss.',
      contactH2: 'Kontakt',
      email: 'E-post', phone: 'Telefon',
    },
  },
  hu: {
    layout: { updated: 'Utoljára frissítve', relatedPages: 'Kapcsolódó oldalak' },
    cookie: {
      title: 'Sütikre vonatkozó szabályzat',
      description: 'Milyen sütiket és böngészőtárhelyet használ a micronshub.eu, milyen célból, mennyi ideig, és hogyan módosíthatja a döntését.',
      h1: 'Sütikre vonatkozó szabályzat',
      intro: 'Ez az oldal bemutatja, milyen sütiket és hasonló böngészőtárhelyet használ a micronshub.eu, és hogyan módosíthatja a döntését. A webhely üzemeltetője a MICRONS HUB DV Ε.Ε., Héraklion, Görögország.',
      colName: 'Név', colPurpose: 'Cél', colDuration: 'Időtartam',
      untilDeleted: 'Amíg nem törli', untilSignOut: 'Kijelentkezésig', untilTabClosed: 'A lap bezárásáig', years2: '2 év', days90: '90 nap',
      necessaryH2: 'Szükséges tárolás',
      necessaryText: 'Ezek a bejegyzések a webhely működéséhez kellenek, és kérdés nélkül tároljuk őket. A böngésző helyi tárhelyén maradnak, nem küldjük el őket nekünk minden kéréssel, és soha nem használjuk őket hirdetésre.',
      langPurpose: 'Megjegyzi a választott nyelvet.',
      consentPurpose: 'Megjegyzi a sütikről szóló értesítésre adott válaszát.',
      popupPurpose: 'Megakadályozza, hogy az árajánlat-emlékeztető túl hamar újra megjelenjen.',
      draftPurpose: 'Megőrzi a megkezdett ajánlatkérést a fájlok nélkül, hogy később folytathassa. Az ajánlatkérés elküldésekor törlődik.',
      sessionName: 'Bejelentkezési munkamenet',
      sessionPurpose: 'Bejelentkezve tartja az ügyfélfiókjában. Csak bejelentkezéskor tároljuk.',
      analyticsH2: 'Elemzés és hirdetés, csak az Ön hozzájárulásával',
      analyticsText: 'Ha elfogadja, a Google Analytics segítségével megismerjük, hogyan használják a webhelyet, a Google Ads konverziókövetésével pedig azt, hogy mely hirdetések vezetnek árajánlatkéréshez. A szolgáltató a Google Ireland Limited.',
      analyticsRestricted: 'Amíg nem fogadja el, egyik szolgáltatás sem töltődik be: a böngészője nem kapcsolódik hozzájuk, és az alábbi bejegyzések egyike sem kerül tárolásra. Ugyanez érvényes elutasítás után is. Ha korábban elfogadta, mindkét szolgáltatás leáll, és a sütijeiket töröljük.',
      gaPurpose: 'Google Analytics: megkülönbözteti a látogatásokat.',
      gaStatePurpose: 'Google Analytics: megőrzi egy látogatás állapotát.',
      adsPurpose: 'Google Ads: egy hirdetésre kattintást árajánlatkéréshez kapcsol.',
      visitPurpose: 'Saját bejegyzésünk: megjegyzi a látogatás első oldalát, a webhelyet, ahonnan érkezett, és a hirdetést vagy kampánylinket, amelyre kattintott. Csak árajánlatkéréssel együtt kapjuk meg.',
      changeH2: 'A döntés módosítása',
      changeText: 'Döntését bármikor módosíthatja az alábbi gombbal; ekkor a sütikről szóló értesítés újra megjelenik. A sütiket és a webhelyadatokat a böngésző beállításaiban is törölheti.',
      changeButton: 'Sütibeállítások módosítása',
      contactH2: 'Kérdések',
      contactText: 'A sütikkel vagy a személyes adatokkal kapcsolatos kérdéseit az info@micronshub.eu címre küldheti. További részletek az',
      privacyLink: 'adatvédelmi tájékoztatóban',
    },
    terms: {
      title: 'Általános szerződési feltételek',
      description: 'A MICRONS HUB DV Ε.Ε. általános szerződési feltételei előkészítés alatt állnak.',
      h1: 'Általános szerződési feltételek',
      text: 'Általános szerződési feltételeink előkészítés alatt állnak, és ezen az oldalon tesszük közzé őket. Ha kérdése van egy árajánlat vagy megrendelés feltételeivel kapcsolatban, kérjük, vegye fel velünk a kapcsolatot.',
      contactH2: 'Kapcsolat',
      email: 'E-mail', phone: 'Telefon',
    },
  },
  cs: {
    layout: { updated: 'Naposledy aktualizováno', relatedPages: 'Související stránky' },
    cookie: {
      title: 'Zásady používání souborů cookie',
      description: 'Jaké soubory cookie a jaké úložiště prohlížeče micronshub.eu používá, k čemu, jak dlouho a jak svou volbu změnit. Analytika a reklama jen s vaším souhlasem.',
      h1: 'Zásady používání souborů cookie',
      intro: 'Tato stránka vysvětluje, jaké soubory cookie a podobné úložiště prohlížeče micronshub.eu používá a jak můžete svou volbu změnit. Provozovatelem webu je MICRONS HUB DV Ε.Ε., Heraklion, Řecko.',
      colName: 'Název', colPurpose: 'Účel', colDuration: 'Doba uložení',
      untilDeleted: 'Dokud jej nesmažete', untilSignOut: 'Do odhlášení', untilTabClosed: 'Do zavření karty', years2: '2 roky', days90: '90 dní',
      necessaryH2: 'Nezbytné ukládání',
      necessaryText: 'Tyto záznamy jsou nutné pro fungování webu a ukládají se bez dotazu. Zůstávají v místním úložišti vašeho prohlížeče, neposílají se nám s každým požadavkem a nikdy se nepoužívají k reklamě.',
      langPurpose: 'Pamatuje si zvolený jazyk.',
      consentPurpose: 'Pamatuje si vaši odpověď na oznámení o souborech cookie.',
      popupPurpose: 'Zabraňuje tomu, aby se připomínka nabídky zobrazila znovu příliš brzy.',
      draftPurpose: 'Uchovává rozepsanou poptávku bez souborů, abyste mohli později pokračovat. Smaže se, když poptávku odešlete.',
      sessionName: 'Přihlašovací relace',
      sessionPurpose: 'Udržuje vás přihlášené k zákaznickému účtu. Ukládá se jen při přihlášení.',
      analyticsH2: 'Analytika a reklama, jen s vaším souhlasem',
      analyticsText: 'Pokud souhlasíte, používáme Google Analytics, abychom pochopili, jak se web používá, a sledování konverzí Google Ads, abychom viděli, které reklamy vedou k poptávkám. Poskytovatelem je Google Ireland Limited.',
      analyticsRestricted: 'Dokud nesouhlasíte, žádná z těchto služeb se nenačte: váš prohlížeč je nekontaktuje a žádná z níže uvedených položek se neuloží. Totéž platí po odmítnutí. Pokud jste předtím souhlasili, obě služby se zastaví a jejich soubory cookie se smažou.',
      gaPurpose: 'Google Analytics: rozlišuje návštěvy.',
      gaStatePurpose: 'Google Analytics: uchovává stav návštěvy.',
      adsPurpose: 'Google Ads: propojuje kliknutí na reklamu s poptávkou.',
      visitPurpose: 'Náš vlastní záznam: pamatuje si první stránku vaší návštěvy, web, ze kterého jste přišli, a reklamu nebo odkaz kampaně, na které jste klikli. Odesílá se nám pouze s poptávkou.',
      changeH2: 'Změna volby',
      changeText: 'Svou volbu můžete kdykoli změnit tlačítkem níže; oznámení o souborech cookie se pak zobrazí znovu. Soubory cookie a data webu můžete také smazat v nastavení prohlížeče.',
      changeButton: 'Změnit nastavení souborů cookie',
      contactH2: 'Dotazy',
      contactText: 'Dotazy k souborům cookie nebo osobním údajům posílejte na info@micronshub.eu. Další podrobnosti najdete v našich',
      privacyLink: 'zásadách ochrany osobních údajů',
    },
    terms: {
      title: 'Obchodní podmínky',
      description: 'Obchodní podmínky společnosti MICRONS HUB DV Ε.Ε. se připravují.',
      h1: 'Obchodní podmínky',
      text: 'Naše obchodní podmínky se připravují a budou zveřejněny na této stránce. Máte-li dotaz k podmínkám nabídky nebo objednávky, kontaktujte nás.',
      contactH2: 'Kontakt',
      email: 'E-mail', phone: 'Telefon',
    },
  },
};

export function legalCopy(lang: string): LegalCopy {
  return LEGAL_COPY[lang as Lang] ?? LEGAL_COPY.en;
}

export interface CookieTableRow { name: string; purpose: string; duration: string }

/** Rows of the two cookie tables, in display order (same in crawler HTML and React). */
export function cookieTables(lang: string): { necessary: CookieTableRow[]; analytics: CookieTableRow[] } {
  const c = legalCopy(lang).cookie;
  return {
    necessary: [
      { name: 'preferred-language', purpose: c.langPurpose, duration: c.untilDeleted },
      { name: 'cookie_consent_choice', purpose: c.consentPurpose, duration: c.untilDeleted },
      { name: 'mh_quote_popup_last_shown', purpose: c.popupPurpose, duration: c.untilDeleted },
      { name: 'mh_quote_draft_v1', purpose: c.draftPurpose, duration: c.untilDeleted },
      { name: 'sb-…-auth-token', purpose: `${c.sessionName}: ${c.sessionPurpose}`, duration: c.untilSignOut },
    ],
    analytics: [
      { name: '_ga', purpose: c.gaPurpose, duration: c.years2 },
      { name: `_ga_${GA_MEASUREMENT_ID.slice(2)}`, purpose: c.gaStatePurpose, duration: c.years2 },
      { name: '_gcl_au, _gcl_aw, _gcl_ls', purpose: c.adsPurpose, duration: c.days90 },
      { name: 'mh_first_visit', purpose: c.visitPurpose, duration: c.untilTabClosed },
    ],
  };
}

/** A date as the page shows it ("13 December 2026", "13. Dezember 2026" ...), UTC, the same in Worker and browser. */
export function formatLegalDate(lang: string, iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  // en-GB: day month year, as the site is written for European buyers; nb-NO for Norwegian Bokmål.
  const locale = lang === 'nb' ? 'nb-NO' : lang === 'en' ? 'en-GB' : lang;
  try {
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  } catch {
    return iso.slice(0, 10);
  }
}
