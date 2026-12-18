// The named author of the blog articles (owner request, 18-19 Dec 2026: "create me as author ... and put as link my
// LinkedIn profile"). One author for every article in every language; the bio and labels are per language.
// Used by the Worker article HTML (middleware/renderers/blogArticle.ts), the Article JSON-LD (middleware/schema.ts)
// and the React article page (src/pages/BlogPost.tsx), so crawlers and visitors see the same byline and author box.
import type { Lang } from './types';

export const ARTICLE_AUTHOR = {
  name: 'Dimitris Vardalachakis',
  jobTitle: 'Founder, Microns Hub',
  /** Public LinkedIn profile: the byline link, the author box link and the schema url / sameAs. */
  linkedin: 'https://www.linkedin.com/in/dimitrisvard/',
} as const;

export interface AuthorCopy {
  /** Heading of the author box under the article. */
  about: string;
  /** Short bio, plain text. */
  bio: string;
  /** Text of the profile link. */
  profile: string;
}

const COPY: Record<Lang, AuthorCopy> = {
  en: { about: 'About the author', profile: 'LinkedIn profile', bio: 'Dimitris Vardalachakis is the founder of Microns Hub. He has 13 years of experience in software and AI product engineering, is Autodesk Fusion 360 certified, and works hands-on with CAD design, CNC machining and 3D printing.' },
  de: { about: 'Über den Autor', profile: 'LinkedIn-Profil', bio: 'Dimitris Vardalachakis ist Gründer von Microns Hub. Er hat 13 Jahre Erfahrung in Software- und KI-Produktentwicklung, ist Autodesk-Fusion-360-zertifiziert und arbeitet selbst mit CAD-Konstruktion, CNC-Bearbeitung und 3D-Druck.' },
  fr: { about: "À propos de l'auteur", profile: 'Profil LinkedIn', bio: "Dimitris Vardalachakis est le fondateur de Microns Hub. Il compte 13 ans d'expérience en ingénierie logicielle et en produits d'IA, est certifié Autodesk Fusion 360 et pratique lui-même la CAO, l'usinage CNC et l'impression 3D." },
  es: { about: 'Sobre el autor', profile: 'Perfil de LinkedIn', bio: 'Dimitris Vardalachakis es el fundador de Microns Hub. Tiene 13 años de experiencia en ingeniería de software y de productos de IA, cuenta con la certificación Autodesk Fusion 360 y trabaja de primera mano con diseño CAD, mecanizado CNC e impresión 3D.' },
  it: { about: "L'autore", profile: 'Profilo LinkedIn', bio: "Dimitris Vardalachakis è il fondatore di Microns Hub. Ha 13 anni di esperienza nell'ingegneria del software e dei prodotti di IA, è certificato Autodesk Fusion 360 e lavora in prima persona con progettazione CAD, lavorazione CNC e stampa 3D." },
  nl: { about: 'Over de auteur', profile: 'LinkedIn-profiel', bio: 'Dimitris Vardalachakis is de oprichter van Microns Hub. Hij heeft 13 jaar ervaring in software- en AI-productontwikkeling, is gecertificeerd in Autodesk Fusion 360 en werkt zelf met CAD-ontwerp, CNC-bewerking en 3D-printen.' },
  pl: { about: 'O autorze', profile: 'Profil na LinkedIn', bio: 'Dimitris Vardalachakis jest założycielem Microns Hub. Ma 13 lat doświadczenia w inżynierii oprogramowania i produktów AI, posiada certyfikat Autodesk Fusion 360 i na co dzień pracuje z projektowaniem CAD, obróbką CNC i drukiem 3D.' },
  pt: { about: 'Sobre o autor', profile: 'Perfil no LinkedIn', bio: 'Dimitris Vardalachakis é o fundador da Microns Hub. Tem 13 anos de experiência em engenharia de software e de produtos de IA, é certificado em Autodesk Fusion 360 e trabalha diretamente com projeto CAD, maquinagem CNC e impressão 3D.' },
  sv: { about: 'Om författaren', profile: 'LinkedIn-profil', bio: 'Dimitris Vardalachakis är grundare av Microns Hub. Han har 13 års erfarenhet av mjukvaru- och AI-produktutveckling, är certifierad i Autodesk Fusion 360 och arbetar själv med CAD-konstruktion, CNC-bearbetning och 3D-utskrift.' },
  da: { about: 'Om forfatteren', profile: 'LinkedIn-profil', bio: 'Dimitris Vardalachakis er grundlægger af Microns Hub. Han har 13 års erfaring med software- og AI-produktudvikling, er certificeret i Autodesk Fusion 360 og arbejder selv med CAD-konstruktion, CNC-bearbejdning og 3D-print.' },
  fi: { about: 'Kirjoittajasta', profile: 'LinkedIn-profiili', bio: 'Dimitris Vardalachakis on Microns Hubin perustaja. Hänellä on 13 vuoden kokemus ohjelmisto- ja tekoälytuotekehityksestä, hänellä on Autodesk Fusion 360 -sertifiointi ja hän työskentelee itse CAD-suunnittelun, CNC-koneistuksen ja 3D-tulostuksen parissa.' },
  nb: { about: 'Om forfatteren', profile: 'LinkedIn-profil', bio: 'Dimitris Vardalachakis er grunnleggeren av Microns Hub. Han har 13 års erfaring med programvare- og AI-produktutvikling, er sertifisert i Autodesk Fusion 360 og jobber selv med CAD-konstruksjon, CNC-maskinering og 3D-printing.' },
  hu: { about: 'A szerzőről', profile: 'LinkedIn-profil', bio: 'Dimitris Vardalachakis a Microns Hub alapítója. 13 év tapasztalata van szoftver- és MI-termékfejlesztésben, Autodesk Fusion 360 minősítéssel rendelkezik, és maga is dolgozik CAD-tervezéssel, CNC-megmunkálással és 3D-nyomtatással.' },
  cs: { about: 'O autorovi', profile: 'Profil na LinkedIn', bio: 'Dimitris Vardalachakis je zakladatelem Microns Hub. Má 13 let zkušeností s vývojem softwaru a produktů AI, je certifikovaný v Autodesk Fusion 360 a sám pracuje s CAD konstrukcí, CNC obráběním a 3D tiskem.' },
};

export function authorCopy(lang: Lang): AuthorCopy {
  return COPY[lang] ?? COPY.en;
}

/** schema.org Person node for the Article author. */
export function authorPerson(): Record<string, unknown> {
  return {
    '@type': 'Person',
    name: ARTICLE_AUTHOR.name,
    jobTitle: ARTICLE_AUTHOR.jobTitle,
    url: ARTICLE_AUTHOR.linkedin,
    sameAs: [ARTICLE_AUTHOR.linkedin],
  };
}
