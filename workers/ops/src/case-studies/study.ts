// The article of a case study (roadmap WP 7.4): the text the owner approves, its HTML and its meta data. Pure.
//
// The draft is plain text, so the owner can edit it on the card: paragraphs, '## ' for a heading, '- ' for a line of a
// list. Everything is escaped when it becomes HTML; the draft cannot carry markup or a link.

import { CASE_STUDY_PHOTO_PATH } from '../../../shared/src/business/case-studies';
import { fitMetaTitle, metaDescriptionOk } from '../content/meta-rules';
import { generateSlug } from '../content/generate-en';
import { escapeHtml } from '../data-plane/rfq-notify';
import type { StudyFacts } from './facts';

export const FACTS_HEADING = '## The order in brief';

export const studyBody = (text: string, facts: readonly string[]): string => [text, FACTS_HEADING, facts.join('\n')].join('\n\n');

export const photoPath = (id: string): string => `${CASE_STUDY_PHOTO_PATH}${id}`;

export function studyHtml(body: string, secondPhoto: string | null): string {
  const out: string[] = [];
  let list: string[] = [];
  const flush = (): void => {
    if (list.length > 0) out.push(`<ul>${list.map((l) => `<li>${l}</li>`).join('')}</ul>`);
    list = [];
  };
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('- ')) {
      list.push(escapeHtml(line.slice(2).trim()));
      continue;
    }
    flush();
    if (line.startsWith('## ')) out.push(`<h2>${escapeHtml(line.slice(3).trim())}</h2>`);
    else if (line) out.push(`<p>${escapeHtml(line)}</p>`);
  }
  flush();
  if (secondPhoto) out.push(`<figure><img src="${escapeHtml(photoPath(secondPhoto))}" alt="Parts of this order" loading="lazy"><figcaption>Photo: provided by the customer</figcaption></figure>`);
  return out.join('\n');
}

const firstParagraph = (body: string): string => body.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('## ') && !l.startsWith('- ')) ?? '';

/** 130 to 160 characters from the facts, by fixed sentences. */
export function metaDescription(f: StudyFacts): string | null {
  const heads = [
    `Parts in ${f.materials[0] ?? 'the ordered material'}, made by ${f.processes[0] ?? 'Microns Hub'}: a case study from Microns Hub.`,
    `A case study about ${f.materials[0] ?? f.processes[0] ?? 'manufactured'} parts from Microns Hub.`,
    'A case study about manufactured parts from Microns Hub.',
  ];
  const tails = ['What was ordered, which material was used and how the parts were made.', 'Read what was made, from which material and how.', 'The facts of the order in brief.', 'What was made and how.', 'With photos where the customer sent them.'];
  for (const head of heads) {
    for (let mask = 1; mask < 1 << tails.length; mask++) {
      const text = [head, ...tails.filter((_, i) => mask & (1 << i))].join(' ');
      if (metaDescriptionOk(text)) return text;
    }
  }
  return null;
}

export interface StudyArticle {
  title: string;
  slug: string;
  content: string;
  excerpt: string;
  meta_title: string;
  meta_description: string | null;
  featured_image: string | null;
  featured_image_alt: string | null;
}

export function studyArticle(title: string, body: string, f: StudyFacts, photoIds: readonly string[]): StudyArticle {
  const clean = title.trim();
  const slug = generateSlug(clean);
  return {
    title: clean,
    slug: slug.startsWith('case-study') ? slug : `case-study-${slug}`,
    content: studyHtml(body, photoIds[1] ?? null),
    excerpt: firstParagraph(body).slice(0, 300),
    meta_title: fitMetaTitle(clean) ?? fitMetaTitle('Case study') ?? clean,
    meta_description: metaDescription(f),
    featured_image: photoIds[0] ? photoPath(photoIds[0]) : null,
    featured_image_alt: photoIds[0] ? `${[f.materials[0], 'parts of this order'].filter(Boolean).join(' ')}` : null,
  };
}
