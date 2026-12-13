// Not-found page copy, shared by the Worker 404 body (middleware/renderers/notFound.ts, seo.strict_404 on) and
// the React page (src/pages/NotFound.tsx), so the H1 matches in every language. Per-language table, no i18n keys:
// the Worker renders it without the translation files.
import type { Lang } from '../types';

export interface NotFoundCopy {
  title: string;      // document title, without the brand
  h1: string;
  text: string;
  services: string;
  quote: string;
  blog: string;
  home: string;
}

export const NOT_FOUND_COPY: Record<Lang, NotFoundCopy> = {
  en: { title: 'Page not found', h1: 'Page not found', text: 'The page you asked for does not exist or has moved. These pages may help.', services: 'Manufacturing services', quote: 'Get a quote', blog: 'Engineering guides', home: 'Home page' },
  de: { title: 'Seite nicht gefunden', h1: 'Seite nicht gefunden', text: 'Die angeforderte Seite existiert nicht oder wurde verschoben. Diese Seiten helfen vielleicht weiter.', services: 'Fertigungsleistungen', quote: 'Angebot anfordern', blog: 'Technische Ratgeber', home: 'Startseite' },
  fr: { title: 'Page introuvable', h1: 'Page introuvable', text: 'La page demandée n’existe pas ou a été déplacée. Ces pages peuvent vous aider.', services: 'Services de fabrication', quote: 'Demander un devis', blog: 'Guides techniques', home: 'Page d’accueil' },
  es: { title: 'Página no encontrada', h1: 'Página no encontrada', text: 'La página solicitada no existe o se ha trasladado. Estas páginas pueden ayudarle.', services: 'Servicios de fabricación', quote: 'Solicitar presupuesto', blog: 'Guías técnicas', home: 'Página de inicio' },
  it: { title: 'Pagina non trovata', h1: 'Pagina non trovata', text: 'La pagina richiesta non esiste o è stata spostata. Queste pagine possono esserti utili.', services: 'Servizi di produzione', quote: 'Richiedi un preventivo', blog: 'Guide tecniche', home: 'Pagina iniziale' },
  nl: { title: 'Pagina niet gevonden', h1: 'Pagina niet gevonden', text: 'De gevraagde pagina bestaat niet of is verplaatst. Deze pagina’s kunnen helpen.', services: 'Productiediensten', quote: 'Offerte aanvragen', blog: 'Technische gidsen', home: 'Startpagina' },
  pl: { title: 'Nie znaleziono strony', h1: 'Nie znaleziono strony', text: 'Żądana strona nie istnieje lub została przeniesiona. Te strony mogą pomóc.', services: 'Usługi produkcyjne', quote: 'Poproś o wycenę', blog: 'Poradniki techniczne', home: 'Strona główna' },
  pt: { title: 'Página não encontrada', h1: 'Página não encontrada', text: 'A página solicitada não existe ou foi movida. Estas páginas podem ajudar.', services: 'Serviços de fabrico', quote: 'Pedir orçamento', blog: 'Guias técnicos', home: 'Página inicial' },
  sv: { title: 'Sidan hittades inte', h1: 'Sidan hittades inte', text: 'Sidan du söker finns inte eller har flyttats. De här sidorna kan hjälpa dig.', services: 'Tillverkningstjänster', quote: 'Begär offert', blog: 'Tekniska guider', home: 'Startsida' },
  da: { title: 'Siden blev ikke fundet', h1: 'Siden blev ikke fundet', text: 'Den ønskede side findes ikke eller er flyttet. Disse sider kan måske hjælpe.', services: 'Produktionsydelser', quote: 'Få et tilbud', blog: 'Tekniske guider', home: 'Forside' },
  fi: { title: 'Sivua ei löytynyt', h1: 'Sivua ei löytynyt', text: 'Hakemaasi sivua ei ole olemassa tai se on siirretty. Näistä sivuista voi olla apua.', services: 'Valmistuspalvelut', quote: 'Pyydä tarjous', blog: 'Tekniset oppaat', home: 'Etusivu' },
  nb: { title: 'Fant ikke siden', h1: 'Fant ikke siden', text: 'Siden du ba om finnes ikke eller er flyttet. Disse sidene kan hjelpe.', services: 'Produksjonstjenester', quote: 'Be om tilbud', blog: 'Tekniske veiledninger', home: 'Forside' },
  hu: { title: 'Az oldal nem található', h1: 'Az oldal nem található', text: 'A keresett oldal nem létezik, vagy áthelyezték. Ezek az oldalak segíthetnek.', services: 'Gyártási szolgáltatások', quote: 'Árajánlatkérés', blog: 'Műszaki útmutatók', home: 'Kezdőlap' },
  cs: { title: 'Stránka nenalezena', h1: 'Stránka nenalezena', text: 'Požadovaná stránka neexistuje nebo byla přesunuta. Tyto stránky vám mohou pomoci.', services: 'Výrobní služby', quote: 'Vyžádat nabídku', blog: 'Technické průvodce', home: 'Úvodní stránka' },
};

export function notFoundCopy(lang: string): NotFoundCopy {
  return NOT_FOUND_COPY[lang as Lang] ?? NOT_FOUND_COPY.en;
}
