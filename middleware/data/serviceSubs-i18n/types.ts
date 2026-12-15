import type { ServiceSubId } from '../serviceSubs';

export type ServiceSubSectionKey = 'what' | 'make' | 'design' | 'materials' | 'tolerances';

export interface ServiceSubSection {
  key: ServiceSubSectionKey;
  h2: string;
  paragraphs: string[];
  bullets?: string[];
  table?: { caption: string; head: string[]; rows: string[][] };
}

/** The words of one sub-page in one language (numbers, links and slugs of other pages live in serviceSubs.ts). */
export interface ServiceSubText {
  slug: string;
  name: string;
  h1: string;
  metaTitle: string;
  metaDescription: string;
  lead: string;
  sections: ServiceSubSection[];
  faq: Array<{ q: string; a: string }>;
}

export type ServiceSubsText = Record<ServiceSubId, ServiceSubText>;
