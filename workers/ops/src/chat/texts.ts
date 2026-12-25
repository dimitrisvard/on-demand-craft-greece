// The fixed sentences of the assistants in the 14 languages of the website (roadmap WP 3.2) and in Greek, which only the
// phone speaks (WP 5.1). THE GREEK SENTENCES ARE TO BE CHECKED BY A NATIVE SPEAKER. Code adds them, not
// the model, so they are there in every answer that needs them. They never pass the output filter: they hold no
// number, no promise and no claim, and a test keeps it that way.
//
//   disclosure    start of the first answer of a conversation: it is an AI assistant
//   engineer      when tolerances or feasibility come up
//   no_price      when the question or a removed sentence is about a price, a discount or a delivery date
//   no_certificate  the same for certificates
//   no_answer     no page answers it, or it is not about manufacturing
//   closing       end of every answer; the way to upload a drawing (link: quotePath())
//   limit         the visitor reached a limit
//   unavailable   cost cap reached or an error

import { localizedPath } from '../../../../middleware/slugs';
import type { Lang } from '../../../../middleware/types';

export type FixedText = 'disclosure' | 'engineer' | 'no_price' | 'no_certificate' | 'no_answer' | 'closing' | 'limit' | 'unavailable';

/** A language an assistant answers in: those of the website, and Greek on the phone. */
export type AssistantLang = Lang | 'el';
/** The language of the pages for it; the website has no Greek ones. */
export const siteLang = (lang: AssistantLang): Lang => (lang === 'el' ? 'en' : lang);

export const FIXED_TEXTS: Readonly<Record<AssistantLang, Readonly<Record<FixedText, string>>>> = {
  en: {
    disclosure: 'I am the AI assistant of Microns Hub. I answer from the pages of this website and I can make mistakes.',
    engineer: 'Our engineer will confirm tolerances and feasibility after looking at your drawing.',
    no_price: 'I cannot give prices, discounts or delivery dates. You find them in the quote for your drawing.',
    no_certificate: 'I cannot make any statement about certificates. Please ask our team.',
    no_answer: 'I found no page on this website that answers this. I can only help with questions about manufacturing and this website.',
    closing: 'Upload your drawing to request a quote.',
    limit: 'You have reached the limit of the assistant. You can still send us your drawing or a message.',
    unavailable: 'The assistant is not available at the moment. You can still send us your drawing or a message.',
  },
  de: {
    disclosure: 'Ich bin der KI-Assistent von Microns Hub. Ich antworte anhand der Seiten dieser Website und kann Fehler machen.',
    engineer: 'Toleranzen und Machbarkeit bestätigt unser Ingenieur, sobald er Ihre Zeichnung gesehen hat.',
    no_price: 'Preise, Rabatte und Liefertermine kann ich nicht nennen. Sie stehen im Angebot zu Ihrer Zeichnung.',
    no_certificate: 'Zu Zertifikaten kann ich keine Aussage machen. Bitte fragen Sie unser Team.',
    no_answer: 'Ich habe auf dieser Website keine Seite gefunden, die das beantwortet. Ich helfe nur bei Fragen zur Fertigung und zu dieser Website.',
    closing: 'Laden Sie Ihre Zeichnung hoch, um ein Angebot anzufragen.',
    limit: 'Sie haben das Limit des Assistenten erreicht. Ihre Zeichnung oder eine Nachricht können Sie uns weiterhin senden.',
    unavailable: 'Der Assistent ist im Moment nicht verfügbar. Ihre Zeichnung oder eine Nachricht können Sie uns weiterhin senden.',
  },
  fr: {
    disclosure: 'Je suis l’assistant IA de Microns Hub. Je réponds à partir des pages de ce site et je peux me tromper.',
    engineer: 'Notre ingénieur confirmera les tolérances et la faisabilité après avoir vu votre plan.',
    no_price: 'Je ne peux pas indiquer de prix, de remise ni de date de livraison. Vous les trouverez dans le devis établi pour votre plan.',
    no_certificate: 'Je ne peux rien affirmer au sujet des certificats. Veuillez poser la question à notre équipe.',
    no_answer: 'Je n’ai trouvé aucune page de ce site qui réponde à cette question. Je ne peux aider que pour la fabrication et pour ce site.',
    closing: 'Envoyez votre plan pour demander un devis.',
    limit: 'Vous avez atteint la limite de l’assistant. Vous pouvez toujours nous envoyer votre plan ou un message.',
    unavailable: 'L’assistant n’est pas disponible pour le moment. Vous pouvez toujours nous envoyer votre plan ou un message.',
  },
  es: {
    disclosure: 'Soy el asistente de IA de Microns Hub. Respondo a partir de las páginas de este sitio web y puedo equivocarme.',
    engineer: 'Nuestro ingeniero confirmará las tolerancias y la viabilidad después de ver su plano.',
    no_price: 'No puedo indicar precios, descuentos ni fechas de entrega. Los encontrará en el presupuesto de su plano.',
    no_certificate: 'No puedo afirmar nada sobre certificados. Consulte a nuestro equipo.',
    no_answer: 'No he encontrado ninguna página de este sitio web que responda a esto. Solo puedo ayudar con preguntas sobre fabricación y sobre este sitio web.',
    closing: 'Suba su plano para solicitar un presupuesto.',
    limit: 'Ha alcanzado el límite del asistente. Aún puede enviarnos su plano o un mensaje.',
    unavailable: 'El asistente no está disponible en este momento. Aún puede enviarnos su plano o un mensaje.',
  },
  it: {
    disclosure: 'Sono l’assistente IA di Microns Hub. Rispondo in base alle pagine di questo sito e posso commettere errori.',
    engineer: 'Il nostro ingegnere confermerà le tolleranze e la fattibilità dopo aver visto il suo disegno.',
    no_price: 'Non posso indicare prezzi, sconti o date di consegna. Li troverà nel preventivo per il suo disegno.',
    no_certificate: 'Non posso fare affermazioni sui certificati. Si rivolga al nostro team.',
    no_answer: 'Non ho trovato su questo sito una pagina che risponda a questa domanda. Posso aiutare solo con domande sulla produzione e su questo sito.',
    closing: 'Carichi il suo disegno per richiedere un preventivo.',
    limit: 'Ha raggiunto il limite dell’assistente. Può comunque inviarci il suo disegno o un messaggio.',
    unavailable: 'L’assistente non è disponibile al momento. Può comunque inviarci il suo disegno o un messaggio.',
  },
  nl: {
    disclosure: 'Ik ben de AI-assistent van Microns Hub. Ik antwoord op basis van de pagina’s van deze website en kan fouten maken.',
    engineer: 'Onze engineer bevestigt toleranties en haalbaarheid nadat hij uw tekening heeft bekeken.',
    no_price: 'Ik kan geen prijzen, kortingen of leverdata noemen. U vindt ze in de offerte voor uw tekening.',
    no_certificate: 'Ik kan geen uitspraak doen over certificaten. Vraag het aan ons team.',
    no_answer: 'Ik heb op deze website geen pagina gevonden die dit beantwoordt. Ik kan alleen helpen bij vragen over productie en over deze website.',
    closing: 'Upload uw tekening om een offerte aan te vragen.',
    limit: 'U hebt de limiet van de assistent bereikt. U kunt ons nog steeds uw tekening of een bericht sturen.',
    unavailable: 'De assistent is op dit moment niet beschikbaar. U kunt ons nog steeds uw tekening of een bericht sturen.',
  },
  pl: {
    disclosure: 'Jestem asystentem AI firmy Microns Hub. Odpowiadam na podstawie stron tej witryny i mogę się mylić.',
    engineer: 'Tolerancje i wykonalność potwierdzi nasz inżynier po obejrzeniu rysunku.',
    no_price: 'Nie mogę podawać cen, rabatów ani terminów dostawy. Znajdą je Państwo w wycenie do rysunku.',
    no_certificate: 'Nie mogę wypowiadać się na temat certyfikatów. Prosimy zapytać nasz zespół.',
    no_answer: 'Nie znalazłem w tej witrynie strony, która na to odpowiada. Pomagam tylko w pytaniach o produkcję i o tę witrynę.',
    closing: 'Prześlij rysunek, aby poprosić o wycenę.',
    limit: 'Osiągnięto limit asystenta. Nadal można przesłać nam rysunek lub wiadomość.',
    unavailable: 'Asystent jest chwilowo niedostępny. Nadal można przesłać nam rysunek lub wiadomość.',
  },
  pt: {
    disclosure: 'Sou o assistente de IA da Microns Hub. Respondo com base nas páginas deste site e posso cometer erros.',
    engineer: 'O nosso engenheiro confirmará as tolerâncias e a viabilidade depois de ver o seu desenho.',
    no_price: 'Não posso indicar preços, descontos nem datas de entrega. Pode encontrá-los no orçamento para o seu desenho.',
    no_certificate: 'Não posso fazer afirmações sobre certificados. Pergunte à nossa equipa.',
    no_answer: 'Não encontrei neste site uma página que responda a isto. Só posso ajudar com perguntas sobre fabrico e sobre este site.',
    closing: 'Envie o seu desenho para pedir um orçamento.',
    limit: 'Atingiu o limite do assistente. Ainda pode enviar-nos o seu desenho ou uma mensagem.',
    unavailable: 'O assistente não está disponível neste momento. Ainda pode enviar-nos o seu desenho ou uma mensagem.',
  },
  sv: {
    disclosure: 'Jag är Microns Hubs AI-assistent. Jag svarar utifrån sidorna på den här webbplatsen och kan göra fel.',
    engineer: 'Vår ingenjör bekräftar toleranser och genomförbarhet efter att ha sett din ritning.',
    no_price: 'Jag kan inte ange priser, rabatter eller leveransdatum. Du hittar dem i offerten för din ritning.',
    no_certificate: 'Jag kan inte uttala mig om certifikat. Fråga vårt team.',
    no_answer: 'Jag hittade ingen sida på den här webbplatsen som besvarar detta. Jag kan bara hjälpa till med frågor om tillverkning och om webbplatsen.',
    closing: 'Ladda upp din ritning för att begära en offert.',
    limit: 'Du har nått assistentens gräns. Du kan fortfarande skicka din ritning eller ett meddelande till oss.',
    unavailable: 'Assistenten är inte tillgänglig just nu. Du kan fortfarande skicka din ritning eller ett meddelande till oss.',
  },
  da: {
    disclosure: 'Jeg er Microns Hubs AI-assistent. Jeg svarer ud fra siderne på dette websted og kan tage fejl.',
    engineer: 'Vores ingeniør bekræfter tolerancer og gennemførlighed efter at have set din tegning.',
    no_price: 'Jeg kan ikke oplyse priser, rabatter eller leveringsdatoer. Du finder dem i tilbuddet på din tegning.',
    no_certificate: 'Jeg kan ikke udtale mig om certifikater. Spørg vores team.',
    no_answer: 'Jeg fandt ingen side på dette websted, der besvarer det. Jeg kan kun hjælpe med spørgsmål om produktion og om dette websted.',
    closing: 'Upload din tegning for at bede om et tilbud.',
    limit: 'Du har nået assistentens grænse. Du kan stadig sende os din tegning eller en besked.',
    unavailable: 'Assistenten er ikke tilgængelig i øjeblikket. Du kan stadig sende os din tegning eller en besked.',
  },
  fi: {
    disclosure: 'Olen Microns Hubin tekoälyavustaja. Vastaan tämän verkkosivuston sivujen perusteella ja voin erehtyä.',
    engineer: 'Insinöörimme vahvistaa toleranssit ja toteutettavuuden nähtyään piirustuksesi.',
    no_price: 'En voi ilmoittaa hintoja, alennuksia tai toimituspäiviä. Löydät ne piirustuksesi tarjouksesta.',
    no_certificate: 'En voi ottaa kantaa sertifikaatteihin. Kysy tiimiltämme.',
    no_answer: 'En löytänyt tältä sivustolta sivua, joka vastaisi tähän. Voin auttaa vain valmistusta ja tätä sivustoa koskevissa kysymyksissä.',
    closing: 'Lataa piirustuksesi ja pyydä tarjous.',
    limit: 'Olet saavuttanut avustajan rajan. Voit silti lähettää meille piirustuksen tai viestin.',
    unavailable: 'Avustaja ei ole juuri nyt käytettävissä. Voit silti lähettää meille piirustuksen tai viestin.',
  },
  nb: {
    disclosure: 'Jeg er KI-assistenten til Microns Hub. Jeg svarer ut fra sidene på dette nettstedet og kan ta feil.',
    engineer: 'Ingeniøren vår bekrefter toleranser og gjennomførbarhet etter å ha sett tegningen din.',
    no_price: 'Jeg kan ikke oppgi priser, rabatter eller leveringsdatoer. Du finner dem i tilbudet på tegningen din.',
    no_certificate: 'Jeg kan ikke uttale meg om sertifikater. Spør teamet vårt.',
    no_answer: 'Jeg fant ingen side på dette nettstedet som svarer på dette. Jeg kan bare hjelpe med spørsmål om produksjon og om nettstedet.',
    closing: 'Last opp tegningen din for å be om et tilbud.',
    limit: 'Du har nådd grensen for assistenten. Du kan fortsatt sende oss tegningen din eller en melding.',
    unavailable: 'Assistenten er ikke tilgjengelig akkurat nå. Du kan fortsatt sende oss tegningen din eller en melding.',
  },
  hu: {
    disclosure: 'A Microns Hub MI-asszisztense vagyok. A weboldal oldalai alapján válaszolok, és tévedhetek.',
    engineer: 'A tűréseket és a megvalósíthatóságot mérnökünk erősíti meg, miután megnézte a rajzot.',
    no_price: 'Árakat, kedvezményeket és szállítási határidőket nem tudok megadni. Ezeket a rajzhoz készült árajánlat tartalmazza.',
    no_certificate: 'Tanúsítványokról nem tudok nyilatkozni. Kérjük, kérdezze meg csapatunkat.',
    no_answer: 'Nem találtam olyan oldalt ezen a weboldalon, amely erre választ ad. Csak a gyártással és ezzel a weboldallal kapcsolatos kérdésekben tudok segíteni.',
    closing: 'Töltse fel a rajzát, és kérjen árajánlatot.',
    limit: 'Elérte az asszisztens korlátját. A rajzát vagy egy üzenetet továbbra is elküldhet nekünk.',
    unavailable: 'Az asszisztens jelenleg nem érhető el. A rajzát vagy egy üzenetet továbbra is elküldhet nekünk.',
  },
  cs: {
    disclosure: 'Jsem AI asistent společnosti Microns Hub. Odpovídám podle stránek tohoto webu a mohu se mýlit.',
    engineer: 'Tolerance a proveditelnost potvrdí náš inženýr, jakmile uvidí váš výkres.',
    no_price: 'Nemohu uvádět ceny, slevy ani termíny dodání. Najdete je v nabídce k vašemu výkresu.',
    no_certificate: 'K certifikátům se nemohu vyjadřovat. Zeptejte se prosím našeho týmu.',
    no_answer: 'Na tomto webu jsem nenašel stránku, která na to odpovídá. Mohu pomoci jen s dotazy k výrobě a k tomuto webu.',
    closing: 'Nahrajte svůj výkres a požádejte o nabídku.',
    limit: 'Dosáhli jste limitu asistenta. Stále nám můžete poslat výkres nebo zprávu.',
    unavailable: 'Asistent teď není k dispozici. Stále nám můžete poslat výkres nebo zprávu.',
  },
  el: {
    disclosure: 'Είμαι ο βοηθός τεχνητής νοημοσύνης της Microns Hub. Απαντώ με βάση τις σελίδες του ιστότοπου και μπορεί να κάνω λάθη.',
    engineer: 'Ο μηχανικός μας θα επιβεβαιώσει τις ανοχές και τη δυνατότητα κατασκευής αφού δει το σχέδιό σας.',
    no_price: 'Δεν μπορώ να δώσω τιμές, εκπτώσεις ή ημερομηνίες παράδοσης. Θα τις βρείτε στην προσφορά για το σχέδιό σας.',
    no_certificate: 'Δεν μπορώ να πω κάτι για πιστοποιητικά. Παρακαλώ ρωτήστε την ομάδα μας.',
    no_answer: 'Δεν βρήκα στον ιστότοπο κάποια σελίδα που να απαντά σε αυτό. Μπορώ να βοηθήσω μόνο με ερωτήσεις για την κατασκευή εξαρτημάτων και για αυτόν τον ιστότοπο.',
    closing: 'Ανεβάστε το σχέδιό σας για να ζητήσετε προσφορά.',
    limit: 'Φτάσατε στο όριο του βοηθού. Μπορείτε ακόμη να μας στείλετε το σχέδιό σας ή ένα μήνυμα.',
    unavailable: 'Ο βοηθός δεν είναι διαθέσιμος αυτή τη στιγμή. Μπορείτε ακόμη να μας στείλετε το σχέδιό σας ή ένα μήνυμα.',
  },
};

export const fixedText = (lang: AssistantLang, key: FixedText): string => FIXED_TEXTS[lang][key];

/** Path of the page where a visitor uploads a drawing. */
export const quotePath = (lang: Lang): string => localizedPath(lang, 'quote');
