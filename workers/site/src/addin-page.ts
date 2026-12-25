// /{lang}/addin-handover#<token> (roadmap WP 10.6): the address the Fusion add-in opens. It moves the token from the
// address into the state of this one tab and goes on to the quote form.
//
// Why a page of its own: the quote form loads the site's analytics, and an address with a token must not reach them.
//   - The part after # is never sent to a server: not in a log, not to Cloudflare, not in a referrer.
//   - This page loads nothing: its policy allows its own few lines of script and style only. It asks nobody about the
//     token, so opening the address (a mail scanner, a link preview) does not use the token up.
//   - The script makes a random key, writes token.key into history.state of the address of the quote form and loads that
//     page. The state belongs to this entry of this tab: it survives a reload, is not sent anywhere and is no cookie.
//     src/components/quote-form/addinVisit.ts reads it.
//   - Without a token in the address, or without the script, the quote form opens as always.
//
// Null for every other path, another method, and while site.addin_handover is off or unreadable: the address is then unknown.

import { localizedPath } from '../../../middleware/slugs';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import { ADDIN_HEADER, ADDIN_PAGE, ADDIN_STATE } from '../../shared/src/business/addin-handover';
import { addinHandoverEnabled } from './api/addin-handover';
import type { Env } from './env';

/** [heading, link] */
export const ADDIN_PAGE_TEXT: Readonly<Record<Lang, readonly [string, string]>> = {
  en: ['Opening your quote request', 'Go to the quote form'],
  de: ['Ihre Anfrage wird geöffnet', 'Zum Anfrageformular'],
  fr: ['Ouverture de votre demande de devis', 'Aller au formulaire de devis'],
  es: ['Abriendo su solicitud de presupuesto', 'Ir al formulario de presupuesto'],
  it: ['Apertura della richiesta di preventivo', 'Vai al modulo di preventivo'],
  nl: ['Uw offerteaanvraag wordt geopend', 'Naar het offerteformulier'],
  pl: ['Otwieranie zapytania ofertowego', 'Przejdź do formularza wyceny'],
  pt: ['A abrir o seu pedido de orçamento', 'Ir para o formulário de orçamento'],
  sv: ['Din offertförfrågan öppnas', 'Till offertformuläret'],
  da: ['Din tilbudsforespørgsel åbnes', 'Gå til tilbudsformularen'],
  fi: ['Tarjouspyyntöäsi avataan', 'Siirry tarjouspyyntölomakkeeseen'],
  nb: ['Tilbudsforespørselen din åpnes', 'Gå til tilbudsskjemaet'],
  hu: ['Az ajánlatkérés megnyitása', 'Tovább az ajánlatkérő űrlapra'],
  cs: ['Otevíráme vaši poptávku', 'Přejít na poptávkový formulář'],
};

const PATHS: ReadonlyMap<string, Lang> = new Map(LANGUAGES.map((l) => [`/${l}/${ADDIN_PAGE}`, l]));

const script = (to: string): string => `(function(){var m=/^#([A-Za-z0-9_-]{43})$/.exec(location.hash),to=${JSON.stringify(to)};`
  + 'if(!m){location.replace(to);return}'
  + "var k=btoa(String.fromCharCode.apply(null,crypto.getRandomValues(new Uint8Array(32)))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=/g,'');"
  + `history.replaceState({${ADDIN_STATE}:m[1]+'.'+k},'',to);location.reload()})()`;

export async function handleAddinPage(request: Request, url: URL, env: Env): Promise<Response | null> {
  const lang = PATHS.get(url.pathname);
  if (!lang || (request.method !== 'GET' && request.method !== 'HEAD') || !(await addinHandoverEnabled(env))) return null;
  const nonce = crypto.randomUUID();
  const [title, link] = ADDIN_PAGE_TEXT[lang];
  const to = localizedPath(lang, 'quote');
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} | Microns Hub</title>`
    + `<style nonce="${nonce}">body{margin:0;min-height:100vh;display:grid;place-content:center;padding:20px;font:18px/1.5 system-ui,sans-serif;color:#1f2937;text-align:center}h1{font-size:22px}a{color:#0f766e;display:inline-block;padding:10px}</style></head>`
    + `<body><main><h1>${title}</h1><a href="${to}" rel="noreferrer">${link}</a></main><script nonce="${nonce}">${script(to)}</script></body></html>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      // The add-in asks for this page before it sends a file; an address that does not exist can answer 200 as well.
      [ADDIN_HEADER]: '1',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}
