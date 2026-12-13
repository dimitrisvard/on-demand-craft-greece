import React from 'react';
import { useTranslation } from 'react-i18next';
import { FaqList, SectionHeading } from '@/design';

type Item = { q?: string; a?: string; question?: string; answer?: string };

interface FaqAccordionProps {
  items: Item[];
  heading?: string;
  id?: string;
}

/**
 * FAQ section in the design system: native <details> (FaqList), so every answer stays in the DOM when closed
 * and the page works without JavaScript. Accepts {q, a} and {question, answer} items.
 */
const FaqAccordion: React.FC<FaqAccordionProps> = ({ items, heading, id = 'questions' }) => {
  const { t } = useTranslation();
  const list = (items ?? [])
    .map((f) => ({ q: (f.q ?? f.question ?? '').trim(), a: (f.a ?? f.answer ?? '').trim() }))
    .filter((f) => f.q && f.a);
  if (list.length === 0) return null;
  return (
    <section id={id} aria-labelledby={`h-${id}`} className="mh-section scroll-mt-24">
      <div className="mh-wrap">
        <SectionHeading id={`h-${id}`} title={heading || (t('mh_faq_title', 'Frequently asked questions') as string)} />
        <FaqList items={list} firstOpen={false} />
      </div>
    </section>
  );
};

export default FaqAccordion;
