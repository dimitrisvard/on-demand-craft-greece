import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import SEOMeta from '@/components/SEOMeta';
import CTASection from '@/components/CTASection';
import FAQAccordion from '@/components/services/FAQAccordion';
import Differentiators from '@/components/services/Differentiators';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  useServicePage,
  useServicePageList,
} from '@/lib/service-pages';
import { useTranslation } from 'react-i18next';
import { rowTitle, staticPageTitle } from '../../middleware/titles';
import { SERVICE_IMAGES } from '@/lib/service-images';

const Services = () => {
  const { currentLanguage } = useLanguage();
  const { t } = useTranslation();
  const { data: indexContent, isLoading: loadingIndex } = useServicePage('index', currentLanguage);
  const { data: services, isLoading: loadingList } = useServicePageList(currentLanguage);

  if (loadingIndex || loadingList) {
    return (
      <div className="min-h-screen pt-16 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-brand-primary" />
      </div>
    );
  }

  // Head tags come from the Worker only (rebuild Phase 2 item 2); the client sets the same title the Worker sends.
  const title = indexContent?.title
    ? rowTitle(indexContent.title)
    : staticPageTitle('services-index', (k, d) => t(k, d));

  return (
    <div className="min-h-screen">
      <SEOMeta title={title} />

      {indexContent && (
        <section className="relative bg-brand-dark text-white py-20 md:py-28">
          <div className="container-custom max-w-4xl">
            <h1 className="text-4xl md:text-5xl font-bold mb-4">{indexContent.h1}</h1>
            {indexContent.tagline && (
              <p className="text-xl md:text-2xl text-white/90 mb-6">{indexContent.tagline}</p>
            )}
            {indexContent.lead_paragraph && (
              <p className="text-lg text-white/80 leading-relaxed">
                {indexContent.lead_paragraph}
              </p>
            )}
          </div>
        </section>
      )}

      <section className="py-16">
        <div className="container-custom">
          <h2 className="text-3xl md:text-4xl font-bold text-brand-dark mb-10">
            Our Services
          </h2>
          <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
            {(services ?? []).map((s) => {
              const img = SERVICE_IMAGES[s.slug];
              return (
                <Link
                  key={s.slug}
                  to={`/${currentLanguage}/services/${s.localized_slug ?? s.slug}`}
                  className="group bg-white rounded-xl border border-brand-dark/10 shadow-sm hover:shadow-xl hover:border-brand-primary transition-all overflow-hidden flex flex-col"
                >
                  {img && (
                    <div className="aspect-[16/10] overflow-hidden bg-brand-light">
                      <img
                        src={img}
                        alt={s.h1}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    </div>
                  )}
                  <div className="p-6 flex flex-col flex-1">
                    <h3 className="text-xl font-semibold text-brand-dark mb-3">{s.h1}</h3>
                    {s.tagline && (
                      <p className="text-brand-dark/70 mb-4">{s.tagline}</p>
                    )}
                    <p className="text-sm text-brand-dark/70 leading-relaxed flex-1">
                      {s.meta_description}
                    </p>
                    <span className="mt-4 inline-flex items-center text-brand-primary font-medium">
                      Learn more
                      <ArrowRight
                        size={16}
                        className="ml-2 transition-transform group-hover:translate-x-1"
                      />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {indexContent?.differentiators?.length > 0 && (
        <Differentiators
          items={indexContent.differentiators}
          heading="Why Microns Hub"
        />
      )}

      {indexContent?.faq?.length > 0 && (
        <FAQAccordion items={indexContent.faq} heading="Frequently Asked Questions" />
      )}

      <CTASection />
    </div>
  );
};

export default Services;
