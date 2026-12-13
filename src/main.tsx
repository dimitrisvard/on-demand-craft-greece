import { i18nReady } from './i18n';
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import '@fontsource-variable/sofia-sans';
import '@fontsource-variable/sofia-sans-condensed';
import './index.css'
import './design/design.css'
import './styles/blog-content.css'

// Wait for the active locale (and the English fallback) before the first render, so no raw
// keys or wrong-language text are painted while the catalogue chunk loads.
i18nReady.finally(() => {
  createRoot(document.getElementById("root")!).render(<App />);
});
