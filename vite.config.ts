import { defineConfig, loadEnv, type Plugin } from "vite";
import type { OutputChunk } from "rollup";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// All supported languages and their URL slugs
// (from src/locales/{lang}/translation.json url_slug_* keys)
const LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs'] as const;

const SLUGS: Record<string, Record<string, string>> = {
	en: { services: 'services', about: 'about', contact: 'contact', quote: 'quote', industries: 'industries', ourWork: 'our-work', blog: 'blog', cnc: 'cnc-machining', sheetMetal: 'sheet-metal', printing: '3d-printing', injection: 'injection-molding', surface: 'surface-finishes', rapid: 'rapid-prototyping' },
	de: { services: 'dienstleistungen', about: 'ueber-uns', contact: 'kontakt', quote: 'angebot', industries: 'branchen', ourWork: 'unsere-arbeit', blog: 'blog', cnc: 'cnc-bearbeitung', sheetMetal: 'blechbearbeitung', printing: '3d-druck', injection: 'spritzguss', surface: 'oberflaechenveredelung', rapid: 'rapid-prototyping' },
	fr: { services: 'services', about: 'a-propos', contact: 'contact', quote: 'devis', industries: 'secteurs', ourWork: 'notre-travail', blog: 'blog', cnc: 'usinage-cnc', sheetMetal: 'tolerie', printing: 'impression-3d', injection: 'injection-plastique', surface: 'finition-surface', rapid: 'prototypage-rapide' },
	es: { services: 'servicios', about: 'sobre-nosotros', contact: 'contacto', quote: 'cotizacion', industries: 'industrias', ourWork: 'nuestro-trabajo', blog: 'blog', cnc: 'mecanizado-cnc', sheetMetal: 'chapa-metalica', printing: 'impresion-3d', injection: 'moldeo-por-inyeccion', surface: 'acabados-superficie', rapid: 'prototipado-rapido' },
	it: { services: 'servizi', about: 'chi-siamo', contact: 'contatto', quote: 'preventivo', industries: 'settori', ourWork: 'i-nostri-lavori', blog: 'blog', cnc: 'lavorazione-cnc', sheetMetal: 'lavorazione-lamiera', printing: 'stampa-3d', injection: 'stampaggio-iniezione', surface: 'finitura-superficie', rapid: 'prototipazione-rapida' },
	nl: { services: 'diensten', about: 'over-ons', contact: 'contact', quote: 'offerte', industries: 'branches', ourWork: 'ons-werk', blog: 'blog', cnc: 'cnc-bewerking', sheetMetal: 'plaatbewerking', printing: '3d-printen', injection: 'spuitgieten', surface: 'oppervlakteafwerking', rapid: 'rapid-prototyping' },
	pl: { services: 'uslugi', about: 'o-nas', contact: 'kontakt', quote: 'wycena', industries: 'branze', ourWork: 'nasza-praca', blog: 'blog', cnc: 'obrobka-cnc', sheetMetal: 'obrobka-blach', printing: 'druk-3d', injection: 'wtrysk-tworzywa', surface: 'wykonczenie-powierzchni', rapid: 'szybkie-prototypowanie' },
	pt: { services: 'servicos', about: 'sobre-nos', contact: 'contato', quote: 'orcamento', industries: 'industrias', ourWork: 'nosso-trabalho', blog: 'blog', cnc: 'usinagem-cnc', sheetMetal: 'chapa-metalica', printing: 'impressao-3d', injection: 'moldagem-injecao', surface: 'acabamento-superficie', rapid: 'prototipagem-rapida' },
	sv: { services: 'tjanster', about: 'om-oss', contact: 'kontakt', quote: 'offert', industries: 'branscher', ourWork: 'vart-arbete', blog: 'blogg', cnc: 'cnc-bearbetning', sheetMetal: 'platbearbetning', printing: '3d-skrivning', injection: 'formsprutning', surface: 'ytbehandling', rapid: 'snabb-prototypering' },
	da: { services: 'tjenester', about: 'om-os', contact: 'kontakt', quote: 'tilbud', industries: 'brancher', ourWork: 'vores-arbejde', blog: 'blog', cnc: 'cnc-bearbejdning', sheetMetal: 'pladearbejde', printing: '3d-printing', injection: 'sprojtestobning', surface: 'overfladebehandling', rapid: 'hurtig-prototypering' },
	fi: { services: 'palvelut', about: 'meista', contact: 'yhteys', quote: 'tarjous', industries: 'toimialat', ourWork: 'tyomme', blog: 'blogi', cnc: 'cnc-työstö', sheetMetal: 'levytyöstö', printing: '3d-tulostus', injection: 'ruiskupuristus', surface: 'pinnan-viimeistely', rapid: 'nopea-prototyyppaus' },
	nb: { services: 'tjenester', about: 'om-oss', contact: 'kontakt', quote: 'tilbud', industries: 'bransjer', ourWork: 'vart-arbeid', blog: 'blogg', cnc: 'cnc-bearbeiding', sheetMetal: 'platarbeid', printing: '3d-printing', injection: 'sproytestoping', surface: 'overflatebehandling', rapid: 'rask-prototyping' },
	hu: { services: 'szolgaltatasok', about: 'rolunk', contact: 'kapcsolat', quote: 'ajanlat', industries: 'iparagak', ourWork: 'munkaink', blog: 'blog', cnc: 'cnc-megmunkalas', sheetMetal: 'lemezfeldolgozas', printing: '3d-nyomtas', injection: 'froccsontes', surface: 'feluletkezeles', rapid: 'gyors-prototipus' },
	cs: { services: 'sluzby', about: 'o-nas', contact: 'kontakt', quote: 'nabidka', industries: 'prumysl', ourWork: 'nase-prace', blog: 'blog', cnc: 'cnc-obrabeni', sheetMetal: 'obrabeni-plechu', printing: '3d-tisk', injection: 'vstrekovani', surface: 'uprava-povrchu', rapid: 'rychle-prototypovani' },
};

// Generate all prerender routes: 14 languages × 15 page types = 210 URLs
// Uses TRANSLATED slugs (canonical URLs) so Google indexes the correct canonical pages
function buildPrerenderRoutes(): string[] {
	const routes: string[] = [];
	for (const lang of LANGUAGES) {
		const s = SLUGS[lang];
		routes.push(`/${lang}`);
		routes.push(`/${lang}/${s.services}`);
		routes.push(`/${lang}/${s.services}/${s.cnc}`);
		routes.push(`/${lang}/${s.services}/${s.sheetMetal}`);
		routes.push(`/${lang}/${s.services}/${s.printing}`);
		routes.push(`/${lang}/${s.services}/${s.injection}`);
		routes.push(`/${lang}/${s.services}/${s.surface}`);
		routes.push(`/${lang}/${s.services}/${s.rapid}`);
		routes.push(`/${lang}/${s.industries}`);
		routes.push(`/${lang}/${s.about}`);
		routes.push(`/${lang}/${s.contact}`);
		routes.push(`/${lang}/${s.ourWork}`);
		routes.push(`/${lang}/${s.blog}`);
		routes.push(`/${lang}/${s.quote}`);
		routes.push(`/${lang}/quote-request`);
	}
	return routes;
}

// Preload the two Latin font files the first screen needs (rebuild Phase 2, Lighthouse budget):
// Sofia Sans for body text and Sofia Sans Condensed for headings. @fontsource emits them as hashed
// assets, so the links are added after bundling. Other subsets (latin-ext, cyrillic, greek) load
// on demand through unicode-range as before.
const PRELOAD_FONTS = [
	/^assets\/sofia-sans-latin-wght-normal-[\w-]+\.woff2$/,
	/^assets\/sofia-sans-condensed-latin-wght-normal-[\w-]+\.woff2$/,
];
function preloadFontsPlugin(): Plugin {
	return {
		name: 'microns-preload-fonts',
		apply: 'build',
		transformIndexHtml: {
			order: 'post',
			handler(html, ctx) {
				if (!ctx.bundle) return html;
				const files = Object.keys(ctx.bundle);
				const links = PRELOAD_FONTS
					.map((re) => files.find((f) => re.test(f)))
					.filter((f): f is string => Boolean(f))
					.map((f) => `<link rel="preload" as="font" type="font/woff2" href="/${f}" crossorigin>`);
				if (links.length !== PRELOAD_FONTS.length) {
					console.warn('[vite] font preload: expected font files not found in the bundle');
				}
				return html.replace('</title>', `</title>\n    ${links.join('\n    ')}`);
			},
		},
	};
}

// Entry budget (rebuild Phase 2, item 11): the JavaScript every public page loads first (entry chunk
// plus its static imports) must not contain locale catalogues, and should stay under 250 KB gzip.
// A catalogue in the entry is a build error: it means something imports src/locales/*.json or
// middleware/i18n.ts (all 14 languages) from code that the shell loads eagerly.
const ENTRY_BUDGET_GZIP = 250 * 1024;
function entryBudgetPlugin(): Plugin {
	return {
		name: 'microns-entry-budget',
		apply: 'build',
		async generateBundle(_options, bundle) {
			const { gzipSync } = await import('node:zlib');
			const chunks = Object.values(bundle).filter((c): c is OutputChunk => c.type === 'chunk');
			const byName = new Map(chunks.map((c) => [c.fileName, c]));
			const entry = chunks.find((c) => c.isEntry);
			if (!entry) return;
			const seen = new Set<string>();
			const stack = [entry.fileName];
			while (stack.length) {
				const name = stack.pop()!;
				if (seen.has(name)) continue;
				seen.add(name);
				for (const i of byName.get(name)?.imports ?? []) stack.push(i);
			}
			let gzip = 0;
			const locales: string[] = [];
			for (const name of seen) {
				const c = byName.get(name);
				if (!c) continue;
				gzip += gzipSync(c.code).length;
				locales.push(...Object.keys(c.modules).filter((id) => /[\\/]src[\\/]locales[\\/]/.test(id)));
			}
			const kb = (gzip / 1024).toFixed(1);
			if (locales.length > 0) {
				this.error(`Entry JavaScript contains ${locales.length} locale catalogue(s), e.g. ${locales[0]}. Load locales through src/i18n.ts only.`);
			}
			if (gzip > ENTRY_BUDGET_GZIP) this.warn(`Entry JavaScript is ${kb} KB gzip, over the 250 KB budget.`);
			else console.log(`[entry budget] entry JavaScript ${kb} KB gzip (budget 250 KB)`);
		},
	};
}

// https://vitejs.dev/config/
export default defineConfig(async ({ mode }) => {
	// Load env file based on `mode` in the current working directory.
	// Set the third parameter to '' to load all env regardless of the `VITE_` prefix.
	const env = loadEnv(mode, process.cwd(), '');

	// SECURITY: only a vetted subset of env vars may be inlined into the client
	// bundle. The `define` block at the bottom statically replaces every
	// occurrence of `process.env` / `import.meta.env` with the object below, so
	// anything included here ends up in public JavaScript. Previously the *entire*
	// env (VITE_ and non-VITE alike) was injected, which leaked
	// SUPABASE_SERVICE_ROLE_KEY, AWS secret keys and other server-only secrets to
	// every visitor. We now expose only VITE_-prefixed vars and explicitly drop
	// the ones that must never reach the browser. AWS access runs server-side via
	// /api/s3 instead of from the client.
	const CLIENT_SECRET_DENYLIST = new Set([
		'VITE_AWS_ACCESS_KEY_ID',
		'VITE_AWS_SECRET_ACCESS_KEY',
		'VITE_AWS_ARTICLES_ACCESS_KEY_ID',
		'VITE_AWS_ARTICLES_SECRET_ACCESS_KEY',
		'VITE_ADMIN_PASSWORD_UPDATE_SECRET',
	]);
	const clientEnv: Record<string, unknown> = Object.fromEntries(
		Object.entries(env).filter(
			([key]) => key.startsWith('VITE_') && !CLIENT_SECRET_DENYLIST.has(key)
		)
	);
	// Preserve the standard Vite fields and the one non-VITE value the client
	// legitimately reads (process.env.NODE_ENV).
	clientEnv.MODE = mode;
	clientEnv.DEV = mode !== 'production';
	clientEnv.PROD = mode === 'production';
	clientEnv.BASE_URL = '/';
	clientEnv.NODE_ENV = mode === 'production' ? 'production' : (env.NODE_ENV || 'development');

	// Load prerender plugin only for production builds (not dev/preview)
	// Requires Chromium to be available (set PUPPETEER_SKIP_DOWNLOAD=false on Vercel)
	const prerenderPlugin = await (async () => {
		if (mode !== 'production') return null;
		try {
			const [{ default: PrerenderPlugin }, { default: JSDomRenderer }] = await Promise.all([
				import('@prerenderer/rollup-plugin'),
				import('@prerenderer/renderer-jsdom'),
			]);
			return PrerenderPlugin({
				routes: buildPrerenderRoutes(),
				renderer: new JSDomRenderer({
					renderAfterTime: 5000,
				}),
				server: {
					port: 19001,
				},
			});
		} catch (e) {
			console.warn('[vite] Prerendering skipped — @prerenderer/rollup-plugin or jsdom not available:', (e as Error).message ?? e);
			return null;
		}
	})();

	return {
		server: {
			host: "::",
			port: 8080,
		},
		preview: {
			port: 8080,
		},
		build: {
			target: 'es2020',
			sourcemap: false,
			minify: 'esbuild',
			cssCodeSplit: true,
			rollupOptions: {
				output: {
					// Conservative splitting: only break out packages that are fully self-
					// contained (no cross-package implementation dependencies). Splitting
					// @aws-sdk / @supabase by name is unsafe because they share runtime
					// helpers (@smithy/*, etc.) which then end up in a different chunk and
					// produce TDZ errors like "can't access lexical declaration before
					// initialization". Let Rollup auto-chunk those via dynamic imports.
					// vendor-radix and vendor-icons were removed (rebuild Phase 2, item 11): grouping
					// every Radix primitive and every lucide icon into one chunk made public pages
					// download the dialogs, selects and icons of the dashboard. Rollup now places them
					// with the lazy routes that use them.
					manualChunks: {
						'vendor-react': ['react', 'react-dom', 'react-router-dom'],
						'vendor-i18n': ['i18next', 'react-i18next'],
					},
				},
			},
		},
		plugins: [
			react(),
			mode === 'development' && componentTagger(),
			preloadFontsPlugin(),
			entryBudgetPlugin(),
			// Prerender plugin: generates static HTML for all 210 routes at build time
			// so crawlers (Googlebot, Bing, social preview fetchers) see full page content
			// without needing to execute JavaScript.
			...(prerenderPlugin ? [prerenderPlugin] : []),
		],
		resolve: {
			alias: {
				"@": path.resolve(__dirname, "./src"),
			},
		},
		define: {
			'process.env': clientEnv,
			'import.meta.env': clientEnv
		}
	};
});
