// Meta descriptions the Worker sends in <head> for pages without a database row (rebuild Phase 2 review).
// Replace i18n strings that carried unconfirmed claims ("quote within 24 hours", "on-demand manufacturing platform",
// docs/rebuild/FACTS.md rule 8) with neutral direct-manufacturer copy. Per-language table: the Worker renders it
// without waiting for a translation-file merge. React does not set descriptions (the Worker is the one head source).
import type { Lang } from '../types';

export const QUOTE_DESCRIPTION: Record<Lang, string> = {
  en: "Upload your CAD file or drawing and request a quote for custom parts: CNC machining, sheet metal, 3D printing and injection molding.",
  de: "Laden Sie Ihre CAD-Datei oder Zeichnung hoch und fordern Sie ein Angebot für Teile nach Maß an: CNC-Bearbeitung, Blechbearbeitung, 3D-Druck und Spritzguss.",
  fr: "Téléchargez votre fichier CAO ou votre plan et demandez un devis pour des pièces sur mesure : usinage CNC, tôlerie, impression 3D et moulage par injection.",
  es: "Suba su archivo CAD o plano y solicite un presupuesto de piezas a medida: mecanizado CNC, chapa metálica, impresión 3D y moldeo por inyección.",
  it: "Carica il tuo file CAD o disegno e richiedi un preventivo per parti su misura: lavorazione CNC, lamiera, stampa 3D e stampaggio a iniezione.",
  nl: "Upload uw CAD-bestand of tekening en vraag een offerte aan voor onderdelen op maat: CNC-bewerking, plaatbewerking, 3D-printen en spuitgieten.",
  pl: "Prześlij plik CAD lub rysunek i poproś o wycenę części na zamówienie: obróbka CNC, obróbka blach, druk 3D i formowanie wtryskowe.",
  pt: "Carregue o seu ficheiro CAD ou desenho e peça um orçamento para peças por medida: maquinação CNC, chapa metálica, impressão 3D e moldagem por injeção.",
  sv: "Ladda upp din CAD-fil eller ritning och begär offert på specialtillverkade detaljer: CNC-bearbetning, plåtbearbetning, 3D-utskrift och formsprutning.",
  da: "Upload din CAD-fil eller tegning, og bed om et tilbud på specialfremstillede dele: CNC-bearbejdning, pladearbejde, 3D-print og sprøjtestøbning.",
  fi: "Lataa CAD-tiedosto tai piirustus ja pyydä tarjous mittatilausosista: CNC-koneistus, levytyö, 3D-tulostus ja ruiskuvalu.",
  nb: "Last opp CAD-filen eller tegningen din og be om tilbud på spesialtilpassede deler: CNC-maskinering, platearbeid, 3D-printing og sprøytestøping.",
  hu: "Töltse fel CAD-fájlját vagy rajzát, és kérjen árajánlatot egyedi alkatrészekre: CNC megmunkálás, lemezmegmunkálás, 3D nyomtatás és fröccsöntés.",
  cs: "Nahrajte soubor CAD nebo výkres a vyžádejte si nabídku na díly na zakázku: CNC obrábění, zpracování plechu, 3D tisk a vstřikování plastů.",
};

export const ABOUT_DESCRIPTION: Record<Lang, string> = {
  en: "About Microns Hub, a direct manufacturer of custom parts in Heraklion, Greece: CNC machining, sheet metal, 3D printing and injection molding.",
  de: "Über Microns Hub, einen direkten Hersteller von Teilen nach Maß in Heraklion, Griechenland: CNC-Bearbeitung, Blechbearbeitung, 3D-Druck und Spritzguss.",
  fr: "À propos de Microns Hub, fabricant direct de pièces sur mesure à Héraklion, en Grèce : usinage CNC, tôlerie, impression 3D et moulage par injection.",
  es: "Acerca de Microns Hub, fabricante directo de piezas a medida en Heraklion, Grecia: mecanizado CNC, chapa metálica, impresión 3D y moldeo por inyección.",
  it: "Chi è Microns Hub, produttore diretto di parti su misura a Heraklion, in Grecia: lavorazione CNC, lamiera, stampa 3D e stampaggio a iniezione.",
  nl: "Over Microns Hub, een directe fabrikant van onderdelen op maat in Heraklion, Griekenland: CNC-bewerking, plaatbewerking, 3D-printen en spuitgieten.",
  pl: "O Microns Hub, bezpośrednim producencie części na zamówienie w Heraklionie w Grecji: obróbka CNC, obróbka blach, druk 3D i formowanie wtryskowe.",
  pt: "Sobre a Microns Hub, fabricante direto de peças por medida em Heraklion, Grécia: maquinação CNC, chapa metálica, impressão 3D e moldagem por injeção.",
  sv: "Om Microns Hub, en direkt tillverkare av specialtillverkade detaljer i Heraklion, Grekland: CNC-bearbetning, plåtbearbetning, 3D-utskrift och formsprutning.",
  da: "Om Microns Hub, en direkte producent af specialfremstillede dele i Heraklion, Grækenland: CNC-bearbejdning, pladearbejde, 3D-print og sprøjtestøbning.",
  fi: "Tietoa Microns Hubista, mittatilausosien suorasta valmistajasta Heraklionissa, Kreikassa: CNC-koneistus, levytyö, 3D-tulostus ja ruiskuvalu.",
  nb: "Om Microns Hub, en direkte produsent av spesialtilpassede deler i Heraklion, Hellas: CNC-maskinering, platearbeid, 3D-printing og sprøytestøping.",
  hu: "A Microns Hubról, az egyedi alkatrészek közvetlen gyártójáról a görögországi Heraklionban: CNC megmunkálás, lemezmegmunkálás, 3D nyomtatás és fröccsöntés.",
  cs: "O společnosti Microns Hub, přímém výrobci dílů na zakázku v Heraklionu v Řecku: CNC obrábění, zpracování plechu, 3D tisk a vstřikování plastů.",
};
