import { i18nReady } from './i18n';
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { captureServerContent } from './lib/serverContent';
import { captureFirstVisit } from './lib/attribution';
import { startGoogleTag } from './lib/googleTag';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/fira-code';
import './index.css'
import './design/design.css'
import './design/first-paint.css'
import './styles/blog-content.css'

// Wait for the active locale (and the English fallback) before the first render, so no raw
// keys or wrong-language text are painted while the catalogue chunk loads.
// Keep the Worker's server-rendered body before React renders (src/lib/serverContent.ts).
captureServerContent();
// Note where the visit began before the router changes the address (src/lib/attribution.ts; stored only after consent).
captureFirstVisit();
// Google Analytics and Google Ads: only for a visitor who accepted the cookies; otherwise their cookies are deleted.
startGoogleTag();

i18nReady.finally(() => {
  createRoot(document.getElementById("root")!).render(<App />);
});
