import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { MhButton, RuledLinks } from '@/design';
import { LANGUAGES, type Lang } from '../../middleware/types';
import { notFoundCopy } from '../../middleware/labels/notFoundLabels';
import { notFoundLinks } from '../../middleware/renderers/notFound';
import { withBrand } from '../../middleware/titles';

/**
 * Not-found page (docs/rebuild/mockups/screens/NotFound.dc.html, without the site search: there is no search
 * route). Copy and links are shared with the Worker 404 body (middleware/labels/notFoundLabels.ts,
 * middleware/renderers/notFound.ts), so H1 and H2 are the same in the crawler HTML and the visible page.
 */
const NotFound = () => {
  const { currentLanguage } = useLanguage();
  const location = useLocation();
  const lang: Lang = (LANGUAGES as readonly string[]).includes(currentLanguage) ? (currentLanguage as Lang) : 'en';
  const c = notFoundCopy(lang);
  const links = notFoundLinks(lang, c);

  useEffect(() => {
    console.error('404 Error: User attempted to access non-existent route:', location.pathname);
  }, [location.pathname]);

  return (
    <main id="main" className="mh">
      <SEOMeta title={withBrand(c.title)} noindex />
      <section className="mh-section">
        <div className="mh-wrap grid gap-12 lg:grid-cols-[minmax(0,1fr)_480px] lg:gap-20">
          <div>
            <h1 className="mh-h1">{c.h1}</h1>
            <p className="mh-lead mt-6 max-w-[600px]">{c.text}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <MhButton to={links.home} variant="outline" className="!bg-mh-graphite !text-white !border-mh-graphite hover:!bg-black">
                {c.home}
              </MhButton>
              <MhButton to={links.quote} variant="outline">{c.quote}</MhButton>
            </div>
          </div>
          <nav aria-labelledby="nf-popular">
            <h2 id="nf-popular" className="mh-h3 pb-4">{c.listHeading}</h2>
            <RuledLinks items={links.popular.map((p) => ({ to: p.href, label: p.label }))} />
          </nav>
        </div>
      </section>
    </main>
  );
};

export default NotFound;
