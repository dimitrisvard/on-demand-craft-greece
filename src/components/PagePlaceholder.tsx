// What stands in the page area while the code or the data of a page loads.
//
// On the page that was loaded first it is the text the server sent (src/lib/serverContent.ts), which the visitor was already
// reading: without it that text would give way to a spinner or an empty area and come back in another shape a moment later
// (browser test of 29 Dec 2026, remark 6). On every other page it is what the caller gives: a spinner, a skeleton.
//
// The look of the text is the one of #seo-content (src/design/first-paint.css), so nothing moves when React takes over.
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { serverContentFor } from '@/lib/serverContent';

export default function PagePlaceholder({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const html = serverContentFor(pathname);
  return html
    ? <main id="main" className="mh-server-copy" aria-busy="true" dangerouslySetInnerHTML={{ __html: html }} />
    : <>{children}</>;
}
