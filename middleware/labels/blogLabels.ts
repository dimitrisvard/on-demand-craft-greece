// Blog copy shared by the Worker renderers (middleware/renderers/blogIndex.ts, blogCategory.ts, blogArticle.ts) and
// the React pages (src/pages/BlogIndex.tsx, BlogCategory.tsx, BlogPost.tsx), so H1, H2s, breadcrumbs and link texts
// match in every language (rebuild Phase 2 item 8). Per-language tables, no i18n keys: the Worker renders them
// without the translation files. The category introductions are engineering descriptions of each process family;
// they carry no business claims (no lead times, tolerances as promises, certifications or customer names).
import type { Lang } from '../types';
import type { BlogCategory } from '../blog';
import { BLOG_CATEGORY_COPY } from './blogCategoryLabels';
import { BLOG_TOPIC_TITLES } from './blogTopicSeo';

export interface BlogCopy {
  blog: string;          // breadcrumb and link label of the blog index
  h1: string;            // blog index H1
  lead: string;          // blog index lead (one line)
  topics: string;        // accessible name of the topic navigation
  allTopics: string;     // topic navigation: the blog index itself
  allArticles: string;   // H2 above the article list
  latest: string;        // small label above the featured (newest) article
  read: string;          // action text in each row
  pages: string;         // accessible name of the pagination
  previous: string;
  next: string;
  page: string;          // "Page" (pagination labels, title suffix)
  inTopic: string;       // H2 of a category page above its list
  related: string;       // H2 at the end of an article
  topic: string;         // label before the category link on an article
  writtenBy: string;     // author line on an article
  empty: string;         // no articles in this language
  categoryTitle: string; // document title of a category page, {name} = category name
}

export interface BlogCategoryCopy {
  name: string;
  intro: string[];       // 150-250 words in total
  service: string;       // text of the link to the matching service page (casting: the services index)
}

export const BLOG_COPY: Record<Lang, BlogCopy> = {
  en: { blog: 'Blog', h1: 'Guides for people who design and buy parts', lead: 'Technical articles on CNC machining, sheet metal, molding, casting and materials, written to help with design decisions.', topics: 'Topics', allTopics: 'All topics', allArticles: 'All articles', latest: 'Latest article', read: 'Read the article', pages: 'Pages', previous: 'Previous page', next: 'Next page', page: 'Page', inTopic: 'Articles in this topic', related: 'Related articles', topic: 'Topic', writtenBy: 'Written by', empty: 'There are no articles in this language yet.', categoryTitle: '{name}: technical articles' },
  de: { blog: 'Blog', h1: 'Ratgeber für alle, die Teile konstruieren und einkaufen', lead: 'Fachartikel zu CNC-Bearbeitung, Blech, Spritzguss, Guss und Werkstoffen, als Hilfe für Konstruktionsentscheidungen.', topics: 'Themen', allTopics: 'Alle Themen', allArticles: 'Alle Artikel', latest: 'Neuester Artikel', read: 'Artikel lesen', pages: 'Seiten', previous: 'Vorherige Seite', next: 'Nächste Seite', page: 'Seite', inTopic: 'Artikel zu diesem Thema', related: 'Verwandte Artikel', topic: 'Thema', writtenBy: 'Verfasst von', empty: 'In dieser Sprache gibt es noch keine Artikel.', categoryTitle: '{name}: Fachartikel' },
  fr: { blog: 'Blog', h1: 'Guides pour ceux qui conçoivent et achètent des pièces', lead: 'Articles techniques sur l’usinage CNC, la tôlerie, le moulage par injection, la fonderie et les matériaux, pour aider aux choix de conception.', topics: 'Thèmes', allTopics: 'Tous les thèmes', allArticles: 'Tous les articles', latest: 'Dernier article', read: 'Lire l’article', pages: 'Pages', previous: 'Page précédente', next: 'Page suivante', page: 'Page', inTopic: 'Articles sur ce thème', related: 'Articles liés', topic: 'Thème', writtenBy: 'Rédigé par', empty: 'Il n’y a pas encore d’articles dans cette langue.', categoryTitle: '{name} : articles techniques' },
  es: { blog: 'Blog', h1: 'Guías para quienes diseñan y compran piezas', lead: 'Artículos técnicos sobre mecanizado CNC, chapa metálica, moldeo por inyección, fundición y materiales, para ayudar en las decisiones de diseño.', topics: 'Temas', allTopics: 'Todos los temas', allArticles: 'Todos los artículos', latest: 'Último artículo', read: 'Leer el artículo', pages: 'Páginas', previous: 'Página anterior', next: 'Página siguiente', page: 'Página', inTopic: 'Artículos sobre este tema', related: 'Artículos relacionados', topic: 'Tema', writtenBy: 'Escrito por', empty: 'Todavía no hay artículos en este idioma.', categoryTitle: '{name}: artículos técnicos' },
  it: { blog: 'Blog', h1: 'Guide per chi progetta e acquista componenti', lead: 'Articoli tecnici su lavorazione CNC, lamiera, stampaggio a iniezione, fonderia e materiali, per aiutare nelle scelte di progettazione.', topics: 'Argomenti', allTopics: 'Tutti gli argomenti', allArticles: 'Tutti gli articoli', latest: 'Ultimo articolo', read: 'Leggi l’articolo', pages: 'Pagine', previous: 'Pagina precedente', next: 'Pagina successiva', page: 'Pagina', inTopic: 'Articoli su questo argomento', related: 'Articoli correlati', topic: 'Argomento', writtenBy: 'Scritto da', empty: 'Non ci sono ancora articoli in questa lingua.', categoryTitle: '{name}: articoli tecnici' },
  nl: { blog: 'Blog', h1: 'Gidsen voor wie onderdelen ontwerpt en inkoopt', lead: 'Technische artikelen over CNC-bewerking, plaatwerk, spuitgieten, gieten en materialen, als hulp bij ontwerpbeslissingen.', topics: 'Onderwerpen', allTopics: 'Alle onderwerpen', allArticles: 'Alle artikelen', latest: 'Nieuwste artikel', read: 'Artikel lezen', pages: 'Pagina’s', previous: 'Vorige pagina', next: 'Volgende pagina', page: 'Pagina', inTopic: 'Artikelen over dit onderwerp', related: 'Gerelateerde artikelen', topic: 'Onderwerp', writtenBy: 'Geschreven door', empty: 'Er zijn nog geen artikelen in deze taal.', categoryTitle: '{name}: technische artikelen' },
  pl: { blog: 'Blog', h1: 'Poradniki dla osób, które projektują i kupują części', lead: 'Artykuły techniczne o obróbce CNC, blacharstwie, formowaniu wtryskowym, odlewnictwie i materiałach, pomocne przy decyzjach konstrukcyjnych.', topics: 'Tematy', allTopics: 'Wszystkie tematy', allArticles: 'Wszystkie artykuły', latest: 'Najnowszy artykuł', read: 'Przeczytaj artykuł', pages: 'Strony', previous: 'Poprzednia strona', next: 'Następna strona', page: 'Strona', inTopic: 'Artykuły w tym temacie', related: 'Powiązane artykuły', topic: 'Temat', writtenBy: 'Autor', empty: 'W tym języku nie ma jeszcze artykułów.', categoryTitle: '{name}: artykuły techniczne' },
  pt: { blog: 'Blog', h1: 'Guias para quem projeta e compra peças', lead: 'Artigos técnicos sobre maquinação CNC, chapa metálica, moldação por injeção, fundição e materiais, para apoiar as decisões de projeto.', topics: 'Temas', allTopics: 'Todos os temas', allArticles: 'Todos os artigos', latest: 'Artigo mais recente', read: 'Ler o artigo', pages: 'Páginas', previous: 'Página anterior', next: 'Página seguinte', page: 'Página', inTopic: 'Artigos sobre este tema', related: 'Artigos relacionados', topic: 'Tema', writtenBy: 'Escrito por', empty: 'Ainda não há artigos neste idioma.', categoryTitle: '{name}: artigos técnicos' },
  sv: { blog: 'Blogg', h1: 'Guider för dig som konstruerar och köper detaljer', lead: 'Tekniska artiklar om CNC-bearbetning, plåt, formsprutning, gjutning och material, som stöd för konstruktionsbeslut.', topics: 'Ämnen', allTopics: 'Alla ämnen', allArticles: 'Alla artiklar', latest: 'Senaste artikeln', read: 'Läs artikeln', pages: 'Sidor', previous: 'Föregående sida', next: 'Nästa sida', page: 'Sida', inTopic: 'Artiklar inom ämnet', related: 'Relaterade artiklar', topic: 'Ämne', writtenBy: 'Skriven av', empty: 'Det finns inga artiklar på det här språket än.', categoryTitle: '{name}: tekniska artiklar' },
  da: { blog: 'Blog', h1: 'Guider til dem, der konstruerer og køber emner', lead: 'Tekniske artikler om CNC-bearbejdning, pladearbejde, sprøjtestøbning, støbning og materialer, som hjælp til konstruktionsvalg.', topics: 'Emner', allTopics: 'Alle emner', allArticles: 'Alle artikler', latest: 'Nyeste artikel', read: 'Læs artiklen', pages: 'Sider', previous: 'Forrige side', next: 'Næste side', page: 'Side', inTopic: 'Artikler om dette emne', related: 'Relaterede artikler', topic: 'Emne', writtenBy: 'Skrevet af', empty: 'Der er endnu ingen artikler på dette sprog.', categoryTitle: '{name}: tekniske artikler' },
  fi: { blog: 'Blogi', h1: 'Oppaita osien suunnittelijoille ja ostajille', lead: 'Teknisiä artikkeleita CNC-koneistuksesta, ohutlevytyöstä, ruiskuvalusta, valamisesta ja materiaaleista suunnittelupäätösten tueksi.', topics: 'Aiheet', allTopics: 'Kaikki aiheet', allArticles: 'Kaikki artikkelit', latest: 'Uusin artikkeli', read: 'Lue artikkeli', pages: 'Sivut', previous: 'Edellinen sivu', next: 'Seuraava sivu', page: 'Sivu', inTopic: 'Aiheen artikkelit', related: 'Aiheeseen liittyvät artikkelit', topic: 'Aihe', writtenBy: 'Kirjoittaja', empty: 'Tällä kielellä ei ole vielä artikkeleita.', categoryTitle: '{name}: tekniset artikkelit' },
  nb: { blog: 'Blogg', h1: 'Veiledninger for deg som konstruerer og kjøper deler', lead: 'Tekniske artikler om CNC-maskinering, platearbeid, sprøytestøping, støping og materialer, som støtte for konstruksjonsvalg.', topics: 'Emner', allTopics: 'Alle emner', allArticles: 'Alle artikler', latest: 'Nyeste artikkel', read: 'Les artikkelen', pages: 'Sider', previous: 'Forrige side', next: 'Neste side', page: 'Side', inTopic: 'Artikler om dette emnet', related: 'Relaterte artikler', topic: 'Emne', writtenBy: 'Skrevet av', empty: 'Det finnes ingen artikler på dette språket ennå.', categoryTitle: '{name}: tekniske artikler' },
  hu: { blog: 'Blog', h1: 'Útmutatók alkatrészek tervezőinek és beszerzőinek', lead: 'Műszaki cikkek CNC megmunkálásról, lemezmegmunkálásról, fröccsöntésről, öntésről és anyagokról, a tervezési döntések segítésére.', topics: 'Témák', allTopics: 'Minden téma', allArticles: 'Összes cikk', latest: 'Legújabb cikk', read: 'Cikk elolvasása', pages: 'Oldalak', previous: 'Előző oldal', next: 'Következő oldal', page: 'Oldal', inTopic: 'Cikkek ebben a témában', related: 'Kapcsolódó cikkek', topic: 'Téma', writtenBy: 'Szerző', empty: 'Ezen a nyelven még nincsenek cikkek.', categoryTitle: '{name}: műszaki cikkek' },
  cs: { blog: 'Blog', h1: 'Průvodce pro ty, kdo navrhují a nakupují díly', lead: 'Technické články o CNC obrábění, plechu, vstřikování plastů, odlévání a materiálech, jako pomoc při konstrukčních rozhodnutích.', topics: 'Témata', allTopics: 'Všechna témata', allArticles: 'Všechny články', latest: 'Nejnovější článek', read: 'Přečíst článek', pages: 'Stránky', previous: 'Předchozí stránka', next: 'Další stránka', page: 'Stránka', inTopic: 'Články k tomuto tématu', related: 'Související články', topic: 'Téma', writtenBy: 'Autor', empty: 'V tomto jazyce zatím nejsou žádné články.', categoryTitle: '{name}: technické články' },
};

export function blogCopy(lang: string): BlogCopy {
  return BLOG_COPY[lang as Lang] ?? BLOG_COPY.en;
}

export function blogCategoryCopy(lang: string, category: BlogCategory): BlogCategoryCopy {
  return (BLOG_CATEGORY_COPY[lang as Lang] ?? BLOG_CATEGORY_COPY.en)[category];
}

/** Document title of a category page (brand appended by the caller): "<topic>: articles and guides", 60 characters
 *  at most with the brand (SEO audit Phase 5.6, ./blogTopicSeo.ts). */
export function blogCategoryTitle(lang: string, category: BlogCategory): string {
  return BLOG_TOPIC_TITLES[lang as Lang]?.[category]
    ?? blogCopy(lang).categoryTitle.replace('{name}', blogCategoryCopy(lang, category).name);
}
