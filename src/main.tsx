import './i18n';
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import '@fontsource-variable/sofia-sans';
import '@fontsource-variable/sofia-sans-condensed';
import './index.css'
import './design/design.css'
import './styles/blog-content.css'

createRoot(document.getElementById("root")!).render(<App />);
