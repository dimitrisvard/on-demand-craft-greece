// Positioning edits in content_pages / service_pages rows (rebuild Phase 2, step p2-seo-meta).
// Microns Hub is a direct manufacturer (owner, 13 Dec 2026): remove "supplier network", "marketplace",
// "partner shop", "ISO ... across the network", response-time promises, lead times (M-09 open) and certifications
// (not confirmed). docs/rebuild/FACTS.md rule 8.
//
// Ops (path is a SQLite JSON path inside the column; '$' for plain text columns such as tagline):
//   set        replace the string with T[key][lang]
//   sentences  drop sentences whose English text starts with one of `drop` and/or replace the sentence whose English
//              text starts with a key of `replace`; the same sentence positions are changed in every language, and the
//              generator refuses a language whose sentence count differs from English.
//   cut        keep the text before the first `sep` (taglines: "<processes> — <lead time>")
//   remove     delete the array element; `guard` is the sub-path whose current English value identifies it
//   clear      set the whole column to '[]' (service_pages.lead_times, F-05)
// `langs` limits an edit to some languages (the blog row is rendered in English only).
// `byLang` (sentences only) gives explicit sentence positions for a language whose translation is structured
// differently from English: { lang: { count, drop: [index], replace: { index: text } } }; count is checked.
import { T, LOCAL } from './texts.mjs';
import { R } from './texts-review.mjs';

const ALL_SERVICES = ['index', 'cnc-machining', 'sheet-metal', '3d-printing', 'injection-molding', 'rapid-prototyping', 'surface-finishes'];

export const EDITS = [
  // ---------- content_pages: industries
  { table: 'content_pages', slug: 'industries', field: 'lead_paragraph', path: '$', op: 'sentences', replace: { 'We match every project': T.IND_LEAD } },
  { table: 'content_pages', slug: 'industries', field: 'sections', path: '$[0].paragraphs[0]', op: 'sentences', drop: ['Partners holding AS9100D'] },
  { table: 'content_pages', slug: 'industries', field: 'sections', path: '$[1].paragraphs[0]', op: 'sentences', drop: ['IATF 16949-certified partners', 'Motorsport teams typically'] },
  { table: 'content_pages', slug: 'industries', field: 'sections', path: '$[2].paragraphs[0]', op: 'sentences', drop: ['We work with ISO 13485-certified'] },
  { table: 'content_pages', slug: 'industries', field: 'sections', path: '$[8].paragraphs[0]', op: 'sentences', drop: ['We provide free DFM feedback on student'] },
  { table: 'content_pages', slug: 'industries', field: 'sections', path: '$[10].intro', op: 'set', text: T.IND_CERT_INTRO },
  { table: 'content_pages', slug: 'industries', field: 'sections', path: '$[12].body', op: 'set', text: T.IND_CTA },
  { table: 'content_pages', slug: 'industries', field: 'faq', path: '$[0]', op: 'remove', guard: '.q' },
  { table: 'content_pages', slug: 'industries', field: 'faq', path: '$[1]', op: 'remove', guard: '.q' },
  { table: 'content_pages', slug: 'industries', field: 'faq', path: '$[2]', op: 'remove', guard: '.q' },

  // ---------- content_pages: our-work
  { table: 'content_pages', slug: 'our-work', field: 'lead_paragraph', path: '$', op: 'sentences', replace: { 'A curated sample': T.OW_LEAD0 },
    byLang: { sv: { count: 5, replace: { 0: T.OW_LEAD0.sv } }, hu: { count: 2, replace: { 0: T.OW_LEAD0.hu } } } },
  { table: 'content_pages', slug: 'our-work', field: 'sections', path: '$[1].rows[6]', op: 'remove', guard: '[0]' },
  { table: 'content_pages', slug: 'our-work', field: 'sections', path: '$[2].items[0].description', op: 'set', text: T.OW_DFM },
  { table: 'content_pages', slug: 'our-work', field: 'sections', path: '$[3].body', op: 'sentences', replace: { 'We return a quote': T.OW_CTA1 } },

  // ---------- content_pages: education
  { table: 'content_pages', slug: 'education', field: 'sections', path: '$[2].paragraphs[0]', op: 'sentences', drop: ['We work with partners capable'],
    byLang: { nb: { count: 4 }, hu: { count: 4 }, cs: { count: 4 } } }, // nb/hu/cs: other wording, no partner claim
  { table: 'content_pages', slug: 'education', field: 'sections', path: '$[6].rows[2][1]', op: 'set', text: T.EDU_DFM },
  { table: 'content_pages', slug: 'education', field: 'sections', path: '$[7].items[2].description', op: 'sentences', replace: { 'We return a free DFM review': T.EDU_RET },
    byLang: { nb: { count: 1 }, hu: { count: 1 }, cs: { count: 1 } } },
  { table: 'content_pages', slug: 'education', field: 'sections', path: '$[8].body', op: 'sentences', replace: { 'We set up your account': T.EDU_SETUP },
    byLang: { nb: { count: 1, replace: { 0: LOCAL.EDU_MAIL.nb } }, hu: { count: 1, replace: { 0: LOCAL.EDU_MAIL.hu } }, cs: { count: 1, replace: { 0: LOCAL.EDU_MAIL.cs } } } },
  { table: 'content_pages', slug: 'education', field: 'faq', path: '$[4].a', op: 'sentences', drop: ['Standard lead times are', 'For pre-competition rushes'],
    byLang: { nb: { count: 3 }, hu: { count: 3 }, cs: { count: 3 } } },

  // ---------- content_pages: about
  { table: 'content_pages', slug: 'about', field: 'tagline', path: '$', op: 'set', text: T.AB_TAG },
  { table: 'content_pages', slug: 'about', field: 'lead_paragraph', path: '$', op: 'sentences',
    replace: { 'Microns Hub is a European on-demand': T.AB_L0, 'We connect engineers': T.AB_L1 }, drop: ['We run a single integrated platform'],
    byLang: { hu: { count: 2, replace: { 0: `${T.AB_L0.hu} ${LOCAL.AB_HU1}` } } } },
  { table: 'content_pages', slug: 'about', field: 'sections', path: '$[0].paragraphs[1]', op: 'set', text: T.AB_DIFF },
  { table: 'content_pages', slug: 'about', field: 'sections', path: '$[1].paragraphs[1]', op: 'set', text: T.AB_LANG },
  { table: 'content_pages', slug: 'about', field: 'sections', path: '$[2].paragraphs[0]', op: 'set', text: T.AB_OPS },
  { table: 'content_pages', slug: 'about', field: 'sections', path: '$[4].items[3].description', op: 'sentences', drop: ['Platform infrastructure runs on'] },
  { table: 'content_pages', slug: 'about', field: 'sections', path: '$[6].body', op: 'sentences', replace: { 'No minimum order, same-day': T.NOMIN } },
  { table: 'content_pages', slug: 'about', field: 'sections', path: '$[3].rows[8]', op: 'remove', guard: '[0]' },
  { table: 'content_pages', slug: 'about', field: 'sections', path: '$[5]', op: 'remove', guard: '.h2' },
  { table: 'content_pages', slug: 'about', field: 'faq', path: '$[0].a', op: 'set', text: T.AB_F0 },
  { table: 'content_pages', slug: 'about', field: 'faq', path: '$[1].a', op: 'set', text: T.AB_F1 },
  { table: 'content_pages', slug: 'about', field: 'faq', path: '$[2].a', op: 'set', text: T.AB_F2 },
  { table: 'content_pages', slug: 'about', field: 'faq', path: '$[5].a', op: 'set', text: T.AB_F5 },
  { table: 'content_pages', slug: 'about', field: 'faq', path: '$[3]', op: 'remove', guard: '.q' },
  { table: 'content_pages', slug: 'about', field: 'faq', path: '$[4]', op: 'remove', guard: '.q' },

  // ---------- content_pages: contact
  { table: 'content_pages', slug: 'contact', field: 'tagline', path: '$', op: 'set', text: T.CT_TAG },
  { table: 'content_pages', slug: 'contact', field: 'lead_paragraph', path: '$', op: 'sentences',
    replace: { 'The fastest way to get manufacturing pricing': T.CT_L0 }, drop: ['Standard response time is'],
    byLang: { hu: { count: 2, replace: { 0: LOCAL.CT_HU0, 1: T.CT_L0.hu } } } },
  { table: 'content_pages', slug: 'contact', field: 'sections', path: '$[0].items[0].description', op: 'sentences', replace: { 'We return a priced quote': T.CT_ITEM } },
  { table: 'content_pages', slug: 'contact', field: 'sections', path: '$[4].body', op: 'set', text: T.CT_CTA },
  { table: 'content_pages', slug: 'contact', field: 'sections', path: '$[1].rows[9]', op: 'remove', guard: '[0]' },
  { table: 'content_pages', slug: 'contact', field: 'sections', path: '$[2]', op: 'remove', guard: '.h2' },
  { table: 'content_pages', slug: 'contact', field: 'faq', path: '$[2]', op: 'remove', guard: '.q' },
  { table: 'content_pages', slug: 'contact', field: 'faq', path: '$[3]', op: 'remove', guard: '.q' },
  { table: 'content_pages', slug: 'contact', field: 'faq', path: '$[4]', op: 'remove', guard: '.q' },

  // ---------- content_pages: legal-notice (owner to review the legal wording)
  { table: 'content_pages', slug: 'legal-notice', field: 'sections', path: '$[1].paragraphs[0]', op: 'set', text: T.LN_P0 },
  { table: 'content_pages', slug: 'legal-notice', field: 'sections', path: '$[1].paragraphs[1]', op: 'sentences', replace: { 'Contracts for the production of parts': T.LN_P1 } },

  // ---------- content_pages: privacy-policy (owner to review)
  { table: 'content_pages', slug: 'privacy-policy', field: 'sections', path: '$[4].paragraphs[1]', op: 'set', text: T.PP_SUB },

  // ---------- content_pages: blog (body rendered in English only, BlogIndex.tsx)
  { table: 'content_pages', slug: 'blog', field: 'sections', path: '$[1].cards[0].meta', op: 'set', text: T.BLOG_META, langs: ['en'] },
  { table: 'content_pages', slug: 'blog', field: 'sections', path: '$[3].paragraphs[0]', op: 'sentences', drop: ['Translation quality is reviewed'], langs: ['en'] },

  // ---------- service_pages: index
  { table: 'service_pages', slug: 'index', field: 'lead_paragraph', path: '$', op: 'set', text: T.SI_LEAD },
  { table: 'service_pages', slug: 'index', field: 'faq', path: '$[3].answer', op: 'sentences', replace: { 'CAD files uploaded': T.SI_NDA } },
  { table: 'service_pages', slug: 'index', field: 'faq', path: '$[1]', op: 'remove', guard: '.question' },
  { table: 'service_pages', slug: 'index', field: 'faq', path: '$[4]', op: 'remove', guard: '.question' },
  { table: 'service_pages', slug: 'index', field: 'applications', path: '$[2].description', op: 'set', text: T.APP_MED },
  { table: 'service_pages', slug: 'index', field: 'applications', path: '$[3].description', op: 'set', text: T.APP_AERO },
  { table: 'service_pages', slug: 'index', field: 'applications', path: '$[4].description', op: 'set', text: T.APP_AUTO },
  { table: 'service_pages', slug: 'index', field: 'process_steps', path: '$[0].description', op: 'sentences', replace: { 'Your files are confidential': T.PS_CONF } },
  { table: 'service_pages', slug: 'index', field: 'process_steps', path: '$[3].title', op: 'set', text: T.PS_TITLE },
  { table: 'service_pages', slug: 'index', field: 'process_steps', path: '$[3].description', op: 'set', text: T.PS_DESC },
  { table: 'service_pages', slug: 'index', field: 'differentiators', path: '$[0].title', op: 'set', text: T.DIFF_IDX_TITLE },
  { table: 'service_pages', slug: 'index', field: 'differentiators', path: '$[0].description', op: 'set', text: T.DIFF_IDX },

  // ---------- service_pages: cnc-machining
  { table: 'service_pages', slug: 'cnc-machining', field: 'lead_paragraph', path: '$', op: 'sentences', drop: ['Prototype parts ship in'] },
  { table: 'service_pages', slug: 'cnc-machining', field: 'faq', path: '$[2].answer', op: 'sentences', replace: { 'We run 5-axis': T.CNC_5AX } },
  { table: 'service_pages', slug: 'cnc-machining', field: 'faq', path: '$[1]', op: 'remove', guard: '.question' },
  { table: 'service_pages', slug: 'cnc-machining', field: 'faq', path: '$[6]', op: 'remove', guard: '.question' },
  { table: 'service_pages', slug: 'cnc-machining', field: 'capabilities', path: '$[4]', op: 'remove', guard: '.label' },
  { table: 'service_pages', slug: 'cnc-machining', field: 'capabilities', path: '$[5]', op: 'remove', guard: '.label' },
  { table: 'service_pages', slug: 'cnc-machining', field: 'applications', path: '$[3].description', op: 'set', text: T.CNC_MED },
  { table: 'service_pages', slug: 'cnc-machining', field: 'applications', path: '$[4].description', op: 'set', text: T.CNC_AERO },
  { table: 'service_pages', slug: 'cnc-machining', field: 'process_steps', path: '$[3].description', op: 'set', text: T.CNC_PS },
  { table: 'service_pages', slug: 'cnc-machining', field: 'differentiators', path: '$[0].title', op: 'set', text: T.CNC_DIFF_TITLE },
  { table: 'service_pages', slug: 'cnc-machining', field: 'differentiators', path: '$[0].description', op: 'set', text: T.CNC_DIFF },
  { table: 'service_pages', slug: 'cnc-machining', field: 'differentiators', path: '$[2].description', op: 'sentences', drop: ['Most marketplace competitors'] },

  // ---------- service_pages: sheet-metal
  { table: 'service_pages', slug: 'sheet-metal', field: 'lead_paragraph', path: '$', op: 'sentences', drop: ['Prototypes ship in 3 working days'] },
  { table: 'service_pages', slug: 'sheet-metal', field: 'faq', path: '$[2]', op: 'remove', guard: '.question' },
  { table: 'service_pages', slug: 'sheet-metal', field: 'applications', path: '$[5].description', op: 'set', text: T.SM_MED },

  // ---------- service_pages: 3d-printing
  { table: 'service_pages', slug: '3d-printing', field: 'lead_paragraph', path: '$', op: 'sentences', drop: ['Functional prototypes and end-use parts ship'] },
  { table: 'service_pages', slug: '3d-printing', field: 'faq', path: '$[3]', op: 'remove', guard: '.question' },
  { table: 'service_pages', slug: '3d-printing', field: 'process_steps', path: '$[3].description', op: 'set', text: T.P3D_PS },
  { table: 'service_pages', slug: '3d-printing', field: 'differentiators', path: '$[0].description', op: 'set', text: T.P3D_DIFF },

  // ---------- service_pages: injection-molding
  { table: 'service_pages', slug: 'injection-molding', field: 'lead_paragraph', path: '$', op: 'sentences', drop: ['First articles ship 10 weeks'] },
  { table: 'service_pages', slug: 'injection-molding', field: 'faq', path: '$[1]', op: 'remove', guard: '.question' },
  { table: 'service_pages', slug: 'injection-molding', field: 'faq', path: '$[6]', op: 'remove', guard: '.question' },
  { table: 'service_pages', slug: 'injection-molding', field: 'applications', path: '$[2].description', op: 'set', text: T.IM_MED },

  // ---------- service_pages: rapid-prototyping
  { table: 'service_pages', slug: 'rapid-prototyping', field: 'lead_paragraph', path: '$', op: 'sentences', drop: ['Prototypes ship in 3–5 working days'] },
  { table: 'service_pages', slug: 'rapid-prototyping', field: 'faq', path: '$[1]', op: 'remove', guard: '.question' },
  { table: 'service_pages', slug: 'rapid-prototyping', field: 'process_steps', path: '$[3].description', op: 'sentences', replace: { 'Parts run in qualified EU partner shops': T.RP_PS } },

  // ---------- service_pages: surface-finishes
  { table: 'service_pages', slug: 'surface-finishes', field: 'lead_paragraph', path: '$', op: 'sentences', drop: ['All common finishes add about 4'] },
  { table: 'service_pages', slug: 'surface-finishes', field: 'faq', path: '$[6].answer', op: 'sentences', drop: ['Lead time is typically'],
    byLang: { nl: { count: 5, drop: [2] } } },
  { table: 'service_pages', slug: 'surface-finishes', field: 'faq', path: '$[4]', op: 'remove', guard: '.question' },
  { table: 'service_pages', slug: 'surface-finishes', field: 'process_steps', path: '$[3].description', op: 'sentences', drop: ['Process controlled by qualified finishing partners'] },

  // ---------- service_pages: every row
  // ---------- lead-time and response-time sentences in longer texts (M-09 open): dropped, no new copy needed
  ...[
    ['content_pages', 'industries', 'sections', '$[3].paragraphs[0]', 'We deliver standard parts in 3–7'],
    ['content_pages', 'industries', 'sections', '$[4].paragraphs[0]', 'Minimum quantity is 1 for CNC'],
    ['content_pages', 'industries', 'sections', '$[5].paragraphs[0]', 'Lead time 3–9 working days'],
    ['content_pages', 'industries', 'sections', '$[7].paragraphs[0]', 'Standard lead time 5–9'],
    ['content_pages', 'industries', 'sections', '$[9].paragraphs[0]', 'Specialty materials like titanium'],
    ['content_pages', 'education', 'sections', '$[0].paragraphs[0]', 'Lead times for standard parts run'],
    ['content_pages', 'about', 'sections', '$[0].paragraphs[0]', 'For standard geometry in common materials', 'Parts ship across the EU'],
    ['content_pages', 'contact', 'faq', '$[0].a', 'For standard geometry in common materials'],
    ['service_pages', 'index', 'process_steps', '$[1].description', 'Complex assemblies, tight tolerances'],
    ['service_pages', 'index', 'process_steps', '$[4].description', 'Pan-European delivery'],
    ['service_pages', 'index', 'faq', '$[0].answer', 'For complex assemblies, certification-driven work'],
    ['service_pages', 'cnc-machining', 'process_steps', '$[1].description', 'Complex 5-axis parts'],
    ['service_pages', 'cnc-machining', 'process_steps', '$[4].description', 'Pan-EU transit'],
    ['service_pages', 'sheet-metal', 'process_steps', '$[1].description', 'Complex weldments'],
    ['service_pages', 'sheet-metal', 'process_steps', '$[4].description', 'Pan-EU transit'],
    ['service_pages', 'sheet-metal', 'faq', '$[5].answer', 'All finishes are added to the same quote'],
    ['service_pages', '3d-printing', 'process_steps', '$[1].description', 'Parts with undercuts'],
    ['service_pages', '3d-printing', 'process_steps', '$[4].description', 'Pan-EU transit'],
    ['service_pages', 'injection-molding', 'faq', '$[5].answer', 'DFM feedback is returned within'],
    ['service_pages', 'rapid-prototyping', 'process_steps', '$[2].description', 'Multi-process assemblies get'],
    ['service_pages', 'rapid-prototyping', 'faq', '$[3].answer', 'Feedback is returned within'],
    ['service_pages', 'rapid-prototyping', 'faq', '$[6].answer', 'We support rapid iteration', 'A typical iteration cycle'],
    ['service_pages', 'surface-finishes', 'faq', '$[2].answer', 'Custom RAL on anodize'],
  ].map(([table, slug, field, path, ...drop]) => ({ table, slug, field, path, op: 'sentences', drop })),

  // ---------- review of p2-seo-meta: lead-time and response-time promises the step left in rendered copy (M-09 open,
  // FACTS.md F-04/F-05/F-13). Whole elements that only state a lead time are removed; sentences are dropped; single
  // sentences are rewritten without a time (texts-review.mjs).
  { table: 'service_pages', slug: 'index', field: 'differentiators', path: '$[1]', op: 'remove', guard: '.title' },
  { table: 'service_pages', slug: 'cnc-machining', field: 'differentiators', path: '$[1]', op: 'remove', guard: '.title' },
  { table: 'service_pages', slug: 'sheet-metal', field: 'differentiators', path: '$[1]', op: 'remove', guard: '.title' },
  { table: 'service_pages', slug: '3d-printing', field: 'differentiators', path: '$[2]', op: 'remove', guard: '.title' },
  { table: 'service_pages', slug: 'rapid-prototyping', field: 'differentiators', path: '$[2]', op: 'remove', guard: '.title' },
  { table: 'service_pages', slug: '3d-printing', field: 'capabilities', path: '$[12]', op: 'remove', guard: '.label' },
  { table: 'content_pages', slug: 'about', field: 'sections', path: '$[3].rows[9]', op: 'remove', guard: '[0]' },
  { table: 'content_pages', slug: 'about', field: 'sections', path: '$[4].items[2]', op: 'remove', guard: '.term' },
  { table: 'content_pages', slug: 'our-work', field: 'sections', path: '$[1].rows[1]', op: 'remove', guard: '[0]' },
  { table: 'content_pages', slug: 'our-work', field: 'sections', path: '$[1].rows[2]', op: 'remove', guard: '[0]' },
  { table: 'content_pages', slug: 'industries', field: 'tagline', path: '$', op: 'cut', sep: ' — ' },
  { table: 'service_pages', slug: 'index', field: 'cross_links', path: '$[4].description', op: 'cut', sep: ' — ' },
  { table: 'service_pages', slug: 'cnc-machining', field: 'cross_links', path: '$[2].description', op: 'cut', sep: ' — ' },
  { table: 'service_pages', slug: 'sheet-metal', field: 'cross_links', path: '$[1].description', op: 'cut', sep: ' — ' },
  { table: 'service_pages', slug: 'cnc-machining', field: 'cross_links', path: '$[1].description', op: 'set', text: R.CNC_XL_3D },
  { table: 'service_pages', slug: 'sheet-metal', field: 'cross_links', path: '$[2].description', op: 'set', text: R.SM_XL_RP },
  { table: 'service_pages', slug: '3d-printing', field: 'applications', path: '$[0].description', op: 'set', text: R.P3D_APP0 },
  { table: 'service_pages', slug: 'sheet-metal', field: 'process_steps', path: '$[4].title', op: 'set', text: R.SM_PS4_TITLE },
  { table: 'service_pages', slug: 'rapid-prototyping', field: 'process_steps', path: '$[1].description', op: 'set', text: R.RP_PS1 },
  { table: 'service_pages', slug: 'rapid-prototyping', field: 'capabilities', path: '$[1].detail', op: 'set', text: R.RP_CAP1 },
  { table: 'service_pages', slug: 'rapid-prototyping', field: 'capabilities', path: '$[2].detail', op: 'set', text: R.RP_CAP2 },
  { table: 'service_pages', slug: 'rapid-prototyping', field: 'capabilities', path: '$[3].detail', op: 'set', text: R.RP_CAP3 },
  { table: 'service_pages', slug: 'rapid-prototyping', field: 'capabilities', path: '$[6].detail', op: 'set', text: R.RP_CAP6 },
  { table: 'service_pages', slug: 'injection-molding', field: 'process_steps', path: '$[2].description', op: 'set', text: R.IM_PS2 },
  { table: 'service_pages', slug: 'injection-molding', field: 'process_steps', path: '$[4].description', op: 'set', text: R.IM_PS4 },
  { table: 'service_pages', slug: 'injection-molding', field: 'process_steps', path: '$[0].description', op: 'sentences', replace: { 'Your assigned engineer analyzes': R.IM_PS0 } },
  { table: 'content_pages', slug: 'education', field: 'sections', path: '$[7].items[1].description', op: 'sentences', replace: { 'We confirm the educational context': R.EDU_ACT },
    byLang: { nb: { count: 2, drop: [1] }, hu: { count: 2, drop: [1] }, cs: { count: 2, drop: [1] } } }, // nb/hu/cs: other wording, drop "typical processing time: 1-2 working days"
  { table: 'content_pages', slug: 'education', field: 'sections', path: '$[5].cards[3].description', op: 'sentences', replace: { 'Aluminum 6061 CNC and sheet metal': R.EDU_CARD3 },
    byLang: { nb: { count: 3, drop: [2] }, hu: { count: 3, drop: [2] }, cs: { count: 3, drop: [2] } } }, // nb/hu/cs: other card text, drop "typical lead time 5 days"
  ...[
    ['service_pages', 'index', 'cross_links', '$[2].description', 'Parts shipping in 5'],
    ['service_pages', 'index', 'cross_links', '$[5].description', 'Added to any part for about 4'],
    ['service_pages', 'cnc-machining', 'faq', '$[5].answer', 'Your engineer reviews the part'],
    ['service_pages', '3d-printing', 'faq', '$[6].answer', 'Your assigned engineer reviews your file'],
    ['service_pages', 'injection-molding', 'faq', '$[0].answer', 'Exact pricing depends'],
    ['service_pages', 'rapid-prototyping', 'faq', '$[0].answer', 'Form and fit', 'Ergonomics and appearance', 'Functional mechanical testing', 'Small production-like batch', 'Sheet metal enclosures or chassis'],
    ['service_pages', 'rapid-prototyping', 'process_steps', '$[4].description', 'Sheet metal in 3 days'],
    ['service_pages', 'rapid-prototyping', 'capabilities', '$[4].detail', '10 working days.'],
    ['service_pages', 'rapid-prototyping', 'applications', '$[1].description', 'Typically 1–3 days'],
    ['content_pages', 'education', 'sections', '$[1].paragraphs[0]', 'For RoboCup and Eurobot teams approaching'],
  ].map(([table, slug, field, path, ...drop]) => ({ table, slug, field, path, op: 'sentences', drop })),

  ...ALL_SERVICES.map((slug) => ({ table: 'service_pages', slug, field: 'tagline', path: '$', op: 'cut', sep: ' — ' })),
  ...ALL_SERVICES.filter((s) => s !== 'index').map((slug) => ({ table: 'service_pages', slug, field: 'lead_times', path: '$', op: 'clear' })),
];
