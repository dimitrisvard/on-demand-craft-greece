// microns-site router (PLAN.md P1-3; ARCHITECTURE.md §6.2). Every method takes the same path, as Vercel runs the
// vercel.json redirects, middleware and rewrites for every method.
//
//   1 redirect table (src/redirects.ts)            vercel.json redirects run before middleware and filesystem
//   1b canonical addresses (src/seo-routing.ts)    SEO work order 2026-12-15 Phase 3: / -> /en, case, trailing slash,
//                                                  /{lang}/home, wrong blog folders, dead service and language-less
//                                                  main addresses; 301, GET and HEAD only
//   2 sitemap routes (src/sitemap.ts)              vercel.json rewrites to api/sitemap.js, and /api/sitemap
//   3 /api/* (src/api/forward.ts)                  Phase 1: forwarded to Vercel production
//   3a /api/site-flags (src/site-flags.ts)         state of the quote.*, site.* and portal.* flags that are on
//      /api/visitor-country (src/visitor-country.ts)   country for the quote form, while quote.no_account is on
//   3a /api/quote-reason/* (src/api/quote-reason.ts) answer links of a quote's closing question, from ops over OPS
//      /api/case-study/* (src/api/case-study.ts)   answer page of a case study, from ops over OPS
//      /case-study-photos/* (src/api/case-study.ts)   photos of a published case study
//      /api/drawing-check (src/api/drawing-check.ts) free drawing check, while site.drawing_check is on
//      /api/design-office (src/api/design-office.ts)  application form for design offices, while portal.design_office is on
//      /api/addin-handover (src/api/addin-handover.ts) files of the Fusion add-in, while site.addin_handover is on
//      /api/bend-data/<file> (src/bend-data.ts) downloads of the bend data page, 404 while it is not live
//      /api/assistants/mcp (src/api/assistant-mcp.ts) public quote tool for AI assistants, with /capabilities.json and a
//                                                  longer /llms.txt, while site.ai_quote_tool is on
//      /api/nda (src/nda.ts)                       non-disclosure agreement of the quote form, while quote.nda is on
//      /api/call (src/api/call.ts)                 token for a call from the browser, while site.call_button offers it
//      /api/supplier-enquiry (src/api/supplier-enquiry.ts)  supplier enquiry form, while site.supplier_form is on
//      /api/picture/<token> (src/api/checked-upload.ts)   an uploaded sketch or photo behind a signed link
//      /api/file/<token> (src/api/file-view.ts)    a stored file of a request behind a signed link
//   3b data plane (src/data/route.ts)              Phase 7: /rest/v1, /auth/v1, /storage/v1, /functions/v1 to ops
//                                                  over OPS; /realtime/v1/websocket served here; own 503 answers
//   3d partner cost page (src/partner-cost.ts)     /partner/cost/<signed token>, rendered by ops over OPS; null for a
//                                                  wrong token, which goes on as before
//   3e add-in page (src/addin-page.ts)             /{lang}/addin-handover, only while site.addin_handover is on
//   3f shared quote (src/quote-share.ts)           /quote/shared, rendered by ops over OPS; 404 while its flag is off
//   4 SEO handler (src/seo/handler.ts)             /{lang} and /{lang}/*; null where middleware.ts returns undefined
//   5 directory index (src/static.ts)              only when DIRECTORY_INDEX_EMULATION is "true"
//   5b unknown language-less path (seo.strict_404 on): 404 with the English not-found page, unless a file exists
//   6 env.ASSETS.fetch(request)                    file, or the SPA shell with 200 (not_found_handling); app routes
//                                                  (login, dashboards) get X-Robots-Tag: noindex
//     HEAD in steps 5-6 reads the asset as GET to set Content-Length (headFromAssets; SEO_PARITY.md G8 #10)
//
// Every response passes through finalise() (src/preview.ts) exactly once, here, except a 101 (the Realtime stub's
// WebSocket upgrade), which is returned as it is. installSiteData(env) is the first statement of fetch() (Phase 7:
// the in-process data interceptor, a no-op outside workerd).
// Errors (every one is logged with LOG_PREFIX, the step and the path, a signed token in it left out):
//   - step 2 on a public sitemap URL (/sitemap*.xml): 500. On Vercel these are Function rewrites, and a crashing
//     Function answers 5xx (FUNCTION_INVOCATION_FAILED), never the SPA shell with 200 (SEO_PARITY.md section 10.3
//     treats a non-XML /sitemap*.xml answer as a rollback trigger);
//   - step 2 on /api/sitemap: falls through to step 3, the Phase 1 forward to Vercel, which answers it;
//   - step 4: 500. A throw is an uncaught exception in middleware.ts, which Vercel answers with 500
//     (MIDDLEWARE_INVOCATION_FAILED); only a *returned* undefined (null here) continues to the filesystem. Falling
//     through would serve the prerendered Helmet file of a language route, which H-8 forbids;
//   - steps 1, 3 and 5-6: 500.
// Every 500 is text/plain "Internal Server Error". (The task text asked for a fall-through in steps 2 and 4;
// changed to the Vercel behaviour above, hard rule 6, and reported.)

import { REASON_PATH } from '../../shared/src/business/quote-outcomes';
import { CALL_PATH } from '../../shared/src/business/call-button';
import { handleCall } from './api/call';
import { handleSupplierEnquiry } from './api/supplier-enquiry';
import { SUPPLIER_PATH } from '../../shared/src/business/supplier-enquiry';
import { CHAT_PATH, chatEnabled, handleChat } from './api/chat';
import { BEND_DATA_FILES_PATH } from '../../../middleware/bend-data/slugs';
import { DESIGN_OFFICE_PATH } from '../../shared/src/business/design-office';
import { handleDesignOffice } from './api/design-office';
import { handleBendData } from './bend-data';
import { handleAddinPage } from './addin-page';
import { addinHandoverEnabled, handleAddinHandover, isAddinHandoverPath } from './api/addin-handover';
import { assistantToolEnabled, handleAssistant, isAssistantPath } from './api/assistant-mcp';
import { drawingCheckEnabled, handleDrawingCheck, isDrawingCheckPath } from './api/drawing-check';
import { handlePicture, PICTURE_PATH } from './api/checked-upload';
import { DIRECT_UPLOAD_PREFIX, handleDirectUpload } from './api/direct-upload';
import { FILE_PATH, handleFileView } from './api/file-view';
import { handleApi } from './api/forward';
import { CASE_STUDY_PATH, CASE_STUDY_PHOTO_PATH, handleCaseStudyPage, handleCaseStudyPhoto } from './api/case-study';
import { handleQuoteReason } from './api/quote-reason';
import { pathForLog } from './api/signed-claim';
import { handleDataPlane, isDataPlanePath, isT2DataPath } from './data/route';
import { installSiteData } from './data/inprocess';
import type { Env } from './env';
import { LOG_PREFIX } from './env';
import { handleNda, NDA_PATH } from './nda';
import { handlePartnerCostPage } from './partner-cost';
import { finalise } from './preview';
import { handleQuoteShare, QUOTE_SHARE_PATH } from './quote-share';
import { matchRedirect } from './redirects';
import { handleSeo } from './seo/handler';
import { handleCard, isCardPath } from './og/route';
import { fetchShell, notFoundResponse, strict404Enabled } from './seo/not-found';
import { canonicalRedirect, isAppPath, isLanguageLessUnknown } from './seo-routing';
import { handleSitemap, isPublicSitemapPath } from './sitemap';
import { handleSiteFlags, SITE_FLAGS_PATH } from './site-flags';
import { handleVisitorCountry, VISITOR_COUNTRY_PATH } from './visitor-country';
import { hasStaticFile, serveStatic } from './static';
import { handleTools, TOOLS_PATH } from './tools';

type Step = 'redirect' | 'sitemap' | 'api' | 'data' | 'og-card' | 'seo' | 'static';

function logStepError(step: Step, request: Request, url: URL, err: unknown): void {
  console.error(`${LOG_PREFIX} router step ${step} failed: ${request.method} ${pathForLog(url.pathname)}`, err);
}

function internalError(): Response {
  return new Response('Internal Server Error', {
    status: 500,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

// Steps 5-6. static.ts always emulates directory indexes, so the variable is honoured here.
function serveFromAssets(request: Request, env: Env): Promise<Response> {
  if (env.DIRECTORY_INDEX_EMULATION === 'true') return serveStatic(request, env);
  return env.ASSETS.fetch(request);
}

// HEAD in steps 5-6. workerd writes no Content-Length for a response without a body, not even for env.ASSETS'
// own HEAD answer (seen with wrangler dev 4.145.0), while Vercel's CDN sends the file size on HEAD, and the
// parity tool compares it on HEAD-only entries (SEO_PARITY.md G8 #10, /occt-import-js.wasm). So the asset is
// read as GET, its bytes are counted as they stream (not buffered), and the length is set explicitly;
// finalise() then sends the headers without a body. A body-less answer (e.g. 304) or one that already has a
// Content-Length is returned unchanged. (Integration fix; to re-check on the workers.dev preview.)
async function headFromAssets(request: Request, env: Env): Promise<Response> {
  const res = await serveFromAssets(new Request(request, { method: 'GET' }), env);
  if (!res.body || res.headers.has('Content-Length')) return res;
  let length = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
  }
  const out = new Response(null, res);
  out.headers.set('Content-Length', String(length));
  return out;
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  let step: Step = 'redirect';
  try {
    // 1. Redirect table: before the SEO handler, because sources such as /en/dawycena sit inside /{lang}/*.
    const redirect = matchRedirect(url);
    if (redirect) return redirect;
    // 1b. Canonical addresses (Phase 3.1).
    if (request.method === 'GET' || request.method === 'HEAD') {
      const canonical = canonicalRedirect(url);
      if (canonical) return canonical;
    }

    // 2. Sitemap routes, before /api/* so /api/sitemap is answered locally.
    step = 'sitemap';
    try {
      const sitemap = await handleSitemap(request, env, ctx);
      if (sitemap) return sitemap;
    } catch (err) {
      if (isPublicSitemapPath(url)) throw err; // 500 below
      logStepError('sitemap', request, url, err);
    }

    // 3. /api/*.
    step = 'api';
    // 3a. Same-origin RFQ upload fallback (src/api/direct-upload.ts): streamed, never buffered by the API router.
    if (url.pathname.startsWith(DIRECT_UPLOAD_PREFIX)) return await handleDirectUpload(request, env);
    // 3a1. An uploaded sketch or photo behind a signed link (src/api/checked-upload.ts); any other token continues below.
    if (url.pathname.startsWith(PICTURE_PATH)) {
      const picture = await handlePicture(request, env);
      if (picture) return picture;
    }
    if (url.pathname.startsWith(FILE_PATH)) {
      const file = await handleFileView(request, env);
      if (file) return file;
    }
    // 3a2. State of the public page flags for the React pages (src/site-flags.ts).
    if (url.pathname === SITE_FLAGS_PATH) return await handleSiteFlags(request, env);
    // 3a3. Country for the quote form (src/visitor-country.ts); the path continues below while its flag is off.
    if (url.pathname === VISITOR_COUNTRY_PATH) {
      const country = await handleVisitorCountry(request, env);
      if (country) return country;
    }
    // 3a4. Live calculators and the rates of the cost estimate for the React pages (src/tools.ts).
    if (url.pathname === TOOLS_PATH) return await handleTools(request, env);
    // 3a5. Website assistant (src/api/chat.ts); with the flag off the path is an unknown /api path like any other.
    if (url.pathname === CHAT_PATH && (await chatEnabled(env))) return await handleChat(request, env);
    // 3a5b. Free drawing check (src/api/drawing-check.ts); with the flag off an unknown /api path as well.
    if (isDrawingCheckPath(url.pathname) && (await drawingCheckEnabled(env))) return await handleDrawingCheck(request, env);
    // 3a5c. Downloads of the bend data page (src/bend-data.ts); 404 while it is not live.
    if (url.pathname.startsWith(BEND_DATA_FILES_PATH)) return await handleBendData(request, url, env, ctx);
    // 3a5d. Files of the Fusion add-in (src/api/addin-handover.ts); with the flag off an unknown /api path as well.
    if (isAddinHandoverPath(url.pathname) && (await addinHandoverEnabled(env))) return await handleAddinHandover(request, env);
    // 3a5e. Quote tool for AI assistants, /capabilities.json and the longer /llms.txt (src/api/assistant-mcp.ts); with the
    //       flag off the paths continue below: two unknown addresses and the file.
    if (isAssistantPath(request.method, url.pathname) && (await assistantToolEnabled(env))) return await handleAssistant(request, url, env);
    // 3a6. Answer links of a quote's closing question (src/api/quote-reason.ts).
    if (url.pathname.startsWith(REASON_PATH)) return await handleQuoteReason(request, env);
    // 3a6b. The answer page of a case study; its photos once it is published, else the path continues below.
    if (url.pathname.startsWith(CASE_STUDY_PATH)) return await handleCaseStudyPage(request, env);
    if (url.pathname.startsWith(CASE_STUDY_PHOTO_PATH)) {
      const photo = await handleCaseStudyPhoto(request, url, env);
      if (photo) return photo;
    }
    // 3a7. The non-disclosure agreement of the quote form (src/nda.ts); the path continues below while its flag is off.
    if (url.pathname === NDA_PATH) {
      const nda = await handleNda(request, url, env);
      if (nda) return nda;
    }
    // 3a8. Token of the call button (src/api/call.ts); the path continues below while no call from the browser is offered.
    if (url.pathname === CALL_PATH) {
      const token = await handleCall(request, url, env);
      if (token) return token;
    }
    // 3a9. Supplier enquiry form (src/api/supplier-enquiry.ts); the path continues below while the form is off.
    if (url.pathname === SUPPLIER_PATH) {
      const enquiry = await handleSupplierEnquiry(request, url, env);
      if (enquiry) return enquiry;
    }
    // 3a10. Application of a design office (src/api/design-office.ts); the path continues below while the form is off.
    if (url.pathname === DESIGN_OFFICE_PATH) {
      const application = await handleDesignOffice(request, url, env);
      if (application) return application;
    }
    if (url.pathname.startsWith('/api/')) return await handleApi(request, env, ctx);

    // 3b. Data plane (Phase 7): every host; handleDataPlane answers its own failures (503 per surface). /__t2/ only
    //     under the T2 runtime guard; otherwise it continues to steps 4-6 as before.
    step = 'data';
    if (isDataPlanePath(url.pathname) || isT2DataPath(url, env)) return await handleDataPlane(request, env, ctx);

    // 3c. Preview cards (SEO audit Phase 5.3): /og/v1/<page path>.png, rendered from the page itself.
    step = 'og-card';
    if (isCardPath(url.pathname)) {
      const card = await handleCard(request, env, ctx);
      if (card) return card;
    }

    // 3d. Partner cost page (roadmap WP 4.1): only a path with the shape of a signed token asks ops.
    const partnerCost = await handlePartnerCostPage(request, url, env);
    if (partnerCost) return partnerCost;

    // 3e. The address the Fusion add-in opens (src/addin-page.ts); with the flag off an unknown address.
    const addinPage = await handleAddinPage(request, url, env);
    if (addinPage) return addinPage;

    // 3f. A quote shared with a colleague (roadmap WP 9.4).
    if (url.pathname === QUOTE_SHARE_PATH) return await handleQuoteShare(request, url, env);

    // 4. SEO handler; null for every non-language path and wherever middleware.ts returns undefined. A throw
    //    answers 500 (outer catch), never the prerendered file.
    step = 'seo';
    const seo = await handleSeo(request, env, ctx);
    if (seo) return seo;

    // 5-6. Static assets.
    step = 'static';
    // 5b. A language-less path nothing serves: a real 404 (the SPA shell with 200 was a soft 404).
    if ((request.method === 'GET' || request.method === 'HEAD') && isLanguageLessUnknown(url.pathname)
      && (await strict404Enabled(env, url.pathname)) && !(await hasStaticFile(url, env))) {
      const shell = await fetchShell(env, url);
      if (shell) return notFoundResponse(shell, 'en');
    }
    const res = request.method === 'HEAD' ? await headFromAssets(request, env) : await serveFromAssets(request, env);
    if (!isAppPath(url.pathname)) return res;
    const out = new Response(res.body, res);
    out.headers.set('X-Robots-Tag', 'noindex');
    return out;
  } catch (err) {
    logStepError(step, request, url, err);
    return internalError();
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    installSiteData(env);
    const response = await route(request, env, ctx);
    if (response.status === 101) return response;
    return finalise(response, request, env);
  },
} satisfies ExportedHandler<Env>;
