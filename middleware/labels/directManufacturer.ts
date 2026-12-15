// The one "direct manufacturer" statement of the site (owner, 15 Dec 2026: parts are made in Heraklion; work order
// Phase 6.2 "About"): the About page, the home page, the Organization description and llms.txt all print this text,
// so the wording cannot drift between them.
import type { Lang } from '../types.js';

export const DIRECT_MANUFACTURER_TEXT: Record<Lang, string> = {
  en: 'Microns Hub is a direct manufacturer. We make your parts ourselves in Heraklion, Crete, Greece, with no middlemen between your drawing and the machine.',
  de: 'Microns Hub ist ein direkter Hersteller. Wir fertigen Ihre Teile selbst in Heraklion, Kreta, Griechenland, ohne Zwischenhändler zwischen Ihrer Zeichnung und der Maschine.',
  fr: 'Microns Hub est un fabricant direct. Nous fabriquons vos pièces nous-mêmes à Héraklion, en Crète (Grèce), sans intermédiaire entre votre plan et la machine.',
  es: 'Microns Hub es un fabricante directo. Fabricamos sus piezas nosotros mismos en Heraklion, Creta (Grecia), sin intermediarios entre su plano y la máquina.',
  it: 'Microns Hub è un produttore diretto. Produciamo noi stessi le vostre parti a Heraklion, Creta (Grecia), senza intermediari tra il vostro disegno e la macchina.',
  nl: 'Microns Hub is een directe fabrikant. Wij maken uw onderdelen zelf in Heraklion, Kreta, Griekenland, zonder tussenpersonen tussen uw tekening en de machine.',
  pl: 'Microns Hub jest bezpośrednim producentem. Twoje części wykonujemy sami w Heraklionie na Krecie (Grecja), bez pośredników między rysunkiem a maszyną.',
  pt: 'A Microns Hub é um fabricante direto. Fabricamos as suas peças nós mesmos em Heraklion, Creta (Grécia), sem intermediários entre o seu desenho e a máquina.',
  sv: 'Microns Hub är en direkt tillverkare. Vi tillverkar dina detaljer själva i Heraklion på Kreta, Grekland, utan mellanhänder mellan din ritning och maskinen.',
  da: 'Microns Hub er en direkte producent. Vi fremstiller selv dine dele i Heraklion på Kreta, Grækenland, uden mellemled mellem din tegning og maskinen.',
  fi: 'Microns Hub on suora valmistaja. Valmistamme osasi itse Heraklionissa Kreetalla, Kreikassa, ilman välikäsiä piirustuksesi ja koneen välillä.',
  nb: 'Microns Hub er en direkte produsent. Vi lager delene dine selv i Heraklion på Kreta, Hellas, uten mellomledd mellom tegningen din og maskinen.',
  hu: 'A Microns Hub közvetlen gyártó. Az alkatrészeit mi magunk gyártjuk Héraklionban, Krétán (Görögország), közvetítő nélkül a rajza és a gép között.',
  cs: 'Microns Hub je přímý výrobce. Vaše díly vyrábíme sami v Heraklionu na Krétě (Řecko), bez prostředníků mezi vaším výkresem a strojem.',
};
