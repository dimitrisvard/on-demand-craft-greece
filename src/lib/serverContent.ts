/**
 * The article (or page) body the Worker put in <article id="seo-content"> on the first load, kept for the page that
 * was loaded. The inline script in middleware/inject.ts only hides that block once React renders; its HTML stays in
 * the DOM. A React page whose data request fails (for example a crawler that obeys robots.txt) shows this copy
 * instead of the not-found page, so a failed request never turns a real page into "not found" + noindex.
 * And while the code and the data of that page load, it stays in place of a spinner (src/components/PagePlaceholder.tsx).
 */
let captured: { path: string; html: string } | null = null;

/** Call once in main.tsx, before the first render. */
export function captureServerContent(): void {
  if (typeof document === 'undefined' || captured) return;
  const html = document.getElementById('seo-content')?.innerHTML.trim() ?? '';
  if (html) captured = { path: window.location.pathname, html };
}

/** The Worker's HTML for `pathname`, or null when the first load was another page (in-app navigation) or had none. */
export function serverContentFor(pathname: string): string | null {
  if (!captured) return null;
  const norm = (p: string) => {
    let v = p;
    try { v = decodeURIComponent(p); } catch { /* keep as is */ }
    return v.replace(/\/+$/, '') || '/';
  };
  return norm(captured.path) === norm(pathname) ? captured.html : null;
}
