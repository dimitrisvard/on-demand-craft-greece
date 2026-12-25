import { Toaster } from '@/components/ui/toaster';
import SEOMeta from '../components/SEOMeta';
import { staticPageTitle } from '../../middleware/titles';
import MultiStepQuoteForm from '../components/quote-form/MultiStepQuoteForm';
import { useTranslation } from 'react-i18next';
import { useTenant } from '@/contexts/TenantContext';
import { FaqList, CONTACT } from '@/design';
import { useSiteFlag } from '@/lib/siteFlags';
import { quotePageCopy } from '../../middleware/labels/quoteLabels';

/**
 * Quote page (rebuild Phase 5, mockups Quote1/Quote2/MobileQuote): page heading, the three-step form on the desk
 * ground, then the questions. H1, the first step's H2 and the FAQ H2 come from middleware/labels/quoteLabels.ts,
 * which the Worker renderer uses too. The stock hero picture and the unconfirmed "within 24 hours" and lead-time
 * answers are gone (rebuild rule 8).
 */
const Quote = () => {
  const { t, i18n } = useTranslation();
  const { tenant } = useTenant();
  const c = quotePageCopy((k, d) => t(k, d), useSiteFlag('quote.sketch_upload').on);

  return (
    <main id="main" className="mh min-h-screen bg-mh-paper">
      {/* The main site has a tenant record too ("Microns Hub"): it gets the title the Worker sends, so the tab title does
          not change after load. Another tenant gets the page heading with its own name (i18n-public-audit review). */}
      <SEOMeta title={tenant?.name && tenant.name !== 'Microns Hub' ? `${c.h1} | ${tenant.name}` : staticPageTitle('quote', i18n.language)} />

      <div className="mh-wrap pb-14 pt-8 md:pt-10">
        <header className="mb-8 flex flex-col gap-4 border-b border-mh-rule pb-6 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="mh-h1 !text-[40px] md:!text-[52px]">{c.h1}</h1>
            <p className="mh-lead mb-0 mt-3 text-mh-muted">{c.lead}</p>
          </div>
          <a href={CONTACT.phoneHref} className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-[8px] border border-mh-rule bg-white px-4 text-[15px] text-mh-slate no-underline transition-colors duration-150 hover:border-mh-teal hover:text-mh-teal">
            <span>{t('mh_q_need_help', 'Need help?')}</span>
            <strong className="font-mono font-semibold text-mh-graphite">{CONTACT.phoneDisplay}</strong>
          </a>
        </header>

        <MultiStepQuoteForm />
      </div>

      <section className="mh-section bg-white" aria-labelledby="quote-faq-title">
        <div className="mh-wrap grid gap-10 lg:grid-cols-[1fr_1.6fr]">
          <h2 id="quote-faq-title" className="mh-h2">{c.faq.title}</h2>
          <FaqList items={c.faq.items} />
        </div>
      </section>

      <Toaster />
    </main>
  );
};

export default Quote;
