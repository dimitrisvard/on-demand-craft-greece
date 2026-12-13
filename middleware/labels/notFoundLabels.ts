// Not-found page copy, shared by the Worker 404 body (middleware/renderers/notFound.ts, seo.strict_404 on) and
// the React page (src/pages/NotFound.tsx), so H1 and H2 match in every language. Per-language table, no i18n keys:
// the Worker renders it without the translation files. Layout follows docs/rebuild/mockups/screens/NotFound.dc.html
// (no site search: the site has no search route, so the mockup's search field and "Search the site" are left out).
import type { Lang } from '../types';

export interface NotFoundCopy {
  title: string;        // document title, without the brand
  h1: string;
  text: string;
  home: string;         // button: home page
  quote: string;        // button: quote form
  listHeading: string;  // H2 above the list of popular pages
  services: string;
  cnc: string;
  industries: string;
  blog: string;
  contact: string;
}

export const NOT_FOUND_COPY: Record<Lang, NotFoundCopy> = {
  en: { title: 'Page not found', h1: 'This page does not exist', text: 'The link may be old, or the address may have a typo. Pick one of the pages people look for most.', home: 'Go to the home page', quote: 'Get a quote', listHeading: 'Pages people look for', services: 'Manufacturing services', cnc: 'CNC machining', industries: 'Industries', blog: 'Engineering guides', contact: 'Contact' },
  de: { title: 'Seite nicht gefunden', h1: 'Diese Seite gibt es nicht', text: 'Der Link ist vielleicht veraltet, oder die Adresse enthält einen Tippfehler. Wählen Sie eine der meistgesuchten Seiten.', home: 'Zur Startseite', quote: 'Angebot anfordern', listHeading: 'Häufig gesuchte Seiten', services: 'Fertigungsleistungen', cnc: 'CNC-Bearbeitung', industries: 'Branchen', blog: 'Technische Ratgeber', contact: 'Kontakt' },
  fr: { title: 'Page introuvable', h1: 'Cette page n’existe pas', text: 'Le lien est peut-être ancien, ou l’adresse contient une faute de frappe. Choisissez l’une des pages les plus consultées.', home: 'Aller à la page d’accueil', quote: 'Demander un devis', listHeading: 'Pages les plus consultées', services: 'Services de fabrication', cnc: 'Usinage CNC', industries: 'Secteurs', blog: 'Guides techniques', contact: 'Contact' },
  es: { title: 'Página no encontrada', h1: 'Esta página no existe', text: 'Puede que el enlace sea antiguo o que la dirección tenga una errata. Elija una de las páginas más visitadas.', home: 'Ir a la página de inicio', quote: 'Solicitar presupuesto', listHeading: 'Páginas más visitadas', services: 'Servicios de fabricación', cnc: 'Mecanizado CNC', industries: 'Sectores', blog: 'Guías técnicas', contact: 'Contacto' },
  it: { title: 'Pagina non trovata', h1: 'Questa pagina non esiste', text: 'Il link potrebbe essere vecchio, oppure l’indirizzo contiene un errore di battitura. Scegli una delle pagine più cercate.', home: 'Vai alla pagina iniziale', quote: 'Richiedi un preventivo', listHeading: 'Pagine più cercate', services: 'Servizi di produzione', cnc: 'Lavorazione CNC', industries: 'Settori', blog: 'Guide tecniche', contact: 'Contatti' },
  nl: { title: 'Pagina niet gevonden', h1: 'Deze pagina bestaat niet', text: 'De link is misschien verouderd, of het adres bevat een typefout. Kies een van de meest gezochte pagina’s.', home: 'Naar de startpagina', quote: 'Offerte aanvragen', listHeading: 'Veelgezochte pagina’s', services: 'Productiediensten', cnc: 'CNC-bewerking', industries: 'Sectoren', blog: 'Technische gidsen', contact: 'Contact' },
  pl: { title: 'Nie znaleziono strony', h1: 'Ta strona nie istnieje', text: 'Link może być nieaktualny albo adres zawiera literówkę. Wybierz jedną z najczęściej odwiedzanych stron.', home: 'Przejdź do strony głównej', quote: 'Poproś o wycenę', listHeading: 'Najczęściej odwiedzane strony', services: 'Usługi produkcyjne', cnc: 'Obróbka CNC', industries: 'Branże', blog: 'Poradniki techniczne', contact: 'Kontakt' },
  pt: { title: 'Página não encontrada', h1: 'Esta página não existe', text: 'A ligação pode estar desatualizada, ou o endereço pode ter um erro de escrita. Escolha uma das páginas mais procuradas.', home: 'Ir para a página inicial', quote: 'Pedir orçamento', listHeading: 'Páginas mais procuradas', services: 'Serviços de fabrico', cnc: 'Maquinação CNC', industries: 'Setores', blog: 'Guias técnicos', contact: 'Contacto' },
  sv: { title: 'Sidan hittades inte', h1: 'Den här sidan finns inte', text: 'Länken kan vara gammal, eller så innehåller adressen ett skrivfel. Välj en av de mest besökta sidorna.', home: 'Till startsidan', quote: 'Begär offert', listHeading: 'Mest besökta sidor', services: 'Tillverkningstjänster', cnc: 'CNC-bearbetning', industries: 'Branscher', blog: 'Tekniska guider', contact: 'Kontakt' },
  da: { title: 'Siden blev ikke fundet', h1: 'Denne side findes ikke', text: 'Linket kan være forældet, eller adressen kan indeholde en tastefejl. Vælg en af de mest besøgte sider.', home: 'Gå til forsiden', quote: 'Få et tilbud', listHeading: 'Mest besøgte sider', services: 'Produktionsydelser', cnc: 'CNC-bearbejdning', industries: 'Brancher', blog: 'Tekniske guider', contact: 'Kontakt' },
  fi: { title: 'Sivua ei löytynyt', h1: 'Tätä sivua ei ole olemassa', text: 'Linkki voi olla vanhentunut, tai osoitteessa voi olla kirjoitusvirhe. Valitse jokin suosituimmista sivuista.', home: 'Siirry etusivulle', quote: 'Pyydä tarjous', listHeading: 'Suosituimmat sivut', services: 'Valmistuspalvelut', cnc: 'CNC-koneistus', industries: 'Toimialat', blog: 'Tekniset oppaat', contact: 'Yhteystiedot' },
  nb: { title: 'Fant ikke siden', h1: 'Denne siden finnes ikke', text: 'Lenken kan være gammel, eller adressen kan inneholde en skrivefeil. Velg en av de mest besøkte sidene.', home: 'Gå til forsiden', quote: 'Be om tilbud', listHeading: 'Mest besøkte sider', services: 'Produksjonstjenester', cnc: 'CNC-maskinering', industries: 'Bransjer', blog: 'Tekniske veiledninger', contact: 'Kontakt' },
  hu: { title: 'Az oldal nem található', h1: 'Ez az oldal nem létezik', text: 'Lehet, hogy a hivatkozás elavult, vagy elírás van a címben. Válasszon a leggyakrabban keresett oldalak közül.', home: 'Ugrás a kezdőlapra', quote: 'Árajánlatkérés', listHeading: 'Gyakran keresett oldalak', services: 'Gyártási szolgáltatások', cnc: 'CNC megmunkálás', industries: 'Iparágak', blog: 'Műszaki útmutatók', contact: 'Kapcsolat' },
  cs: { title: 'Stránka nenalezena', h1: 'Tato stránka neexistuje', text: 'Odkaz může být zastaralý, nebo adresa obsahuje překlep. Vyberte některou z nejhledanějších stránek.', home: 'Přejít na úvodní stránku', quote: 'Vyžádat nabídku', listHeading: 'Nejhledanější stránky', services: 'Výrobní služby', cnc: 'CNC obrábění', industries: 'Odvětví', blog: 'Technické průvodce', contact: 'Kontakt' },
};

export function notFoundCopy(lang: string): NotFoundCopy {
  return NOT_FOUND_COPY[lang as Lang] ?? NOT_FOUND_COPY.en;
}
