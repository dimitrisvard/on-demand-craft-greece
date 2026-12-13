import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { RuledLinks } from '@/design';
import { notFoundCopy } from '../../middleware/labels/notFoundLabels';
import { withBrand } from '../../middleware/titles';

/**
 * Not-found page. Copy is shared with the Worker 404 body (middleware/labels/notFoundLabels.ts), so the H1 is the
 * same in the crawler HTML and the visible page in every language.
 */
const NotFound = () => {
  const { currentLanguage, getLocalizedPath } = useLanguage();
  const location = useLocation();
  const c = notFoundCopy(currentLanguage);

  useEffect(() => {
    console.error('404 Error: User attempted to access non-existent route:', location.pathname);
  }, [location.pathname]);

  return (
    <main id="main" className="mh">
      <SEOMeta title={withBrand(c.title)} />
      <section className="mh-section">
        <div className="mh-wrap">
          <h1 className="mh-h1">{c.h1}</h1>
          <p className="mh-lead mt-6 mb-10">{c.text}</p>
          <div className="max-w-[720px]">
            <RuledLinks
              items={[
                { to: getLocalizedPath('/services'), label: c.services },
                { to: getLocalizedPath('/quote'), label: c.quote },
                { to: getLocalizedPath('/blog'), label: c.blog },
                { to: getLocalizedPath('/'), label: c.home },
              ]}
            />
          </div>
        </div>
      </section>
    </main>
  );
};

export default NotFound;
