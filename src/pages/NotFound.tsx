import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { MhButton, RuledLinks } from '@/design';
import { LANGUAGES, type Lang } from '../../middleware/types';
import { notFoundCopy } from '../../middleware/labels/notFoundLabels';
import { notFoundLinks } from '../../middleware/renderers/notFound';
import { withBrand } from '../../middleware/titles';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';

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
      <section className={`${HERO_CLS} mh-section`}>
        <HeroGrid />
        <div className="mh-wrap relative grid gap-10 lg:grid-cols-[minmax(0,1fr)_460px] lg:gap-16 lg:items-center">
          <div>
            <h1 className="mh-h1">{c.h1}</h1>
            <p className="mh-lead mt-5 max-w-[600px]">{c.text}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <MhButton to={links.home}>{c.home}</MhButton>
              <MhButton to={links.quote} variant="outline">{c.quote}</MhButton>
            </div>
          </div>
          <nav aria-labelledby="nf-popular" className="mh-card p-6 sm:p-8">
            <h2 id="nf-popular" className="mh-h3 pb-4">{c.listHeading}</h2>
            <RuledLinks items={links.popular.map((p) => ({ to: p.href, label: p.label }))} />
          </nav>
        </div>
      </section>
    </main>
  );
};

export default NotFound;
