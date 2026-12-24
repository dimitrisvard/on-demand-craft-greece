// Quote page copy shared by the React page (src/pages/Quote.tsx and the first step of the quote form) and the
// Worker renderer (middleware/renderers/simplePage.ts), so the crawler HTML carries the same H1 and ordered H2s as
// the visible page in every language (rebuild Phase 5, step p5-quote-design). Every string is an i18n key with its
// English default. No unconfirmed facts (rebuild rule 8): no reply time, no lead time, no minimum-order promise.
export type Translate = (key: string, fallback: string) => string;

/** "No CAD file?" for the form, the quote page and the service pages (roadmap WP 2.6, flag quote.sketch_upload). */
export function sketchCopy(t: Translate) {
  return {
    title: t('mh_q_sketch_title', 'No CAD file? Send a sketch or a photo'),
    text: t('mh_q_sketch_text', 'Dimensions written on the sketch are enough to start.'),
    drop: t('mh_q_drop_first_photo', 'Drop your 3D models, drawings, sketches or photos here'),
  };
}

/** The translated list of formats with the ones the flag adds ("..., PNG, JPG, TIFF ..." in every language). */
export const withSketchFormats = (text: string): string => text.replace('JPG', 'JPG, WebP, HEIC');

/** `sketches`: quote.sketch_upload is on. */
export function quotePageCopy(t: Translate, sketches = false) {
  const formats = sketches ? withSketchFormats : (text: string) => text;
  return {
    seoDescription: t('mh_quote_seo_description', 'Upload STEP, STL, DXF or PDF files, choose process, material and quantity for each part, and get a quote checked by an engineer. No account needed.'),
    h1: t('mh_quote_h1', 'Get a quote for your parts'),
    lead: t('mh_quote_lead', 'Upload 3D models or drawings, set the material and quantity, and tell us where the parts go. An engineer checks every file before you get a price.'),
    /** The H2 of the first form step (StepPartDetails). */
    stepPartsTitle: t('mh_quote_step_parts_title', 'Upload your parts'),
    stepPartsIntro: t('mh_quote_step_parts_intro', 'Add one or more files, then set material, finish and quantity for each part. No account needed.'),
    faq: {
      title: t('mh_quote_faq_title', 'Questions about quotes'),
      items: [
        {
          q: t('mh_quote_faq_formats_q', 'Which files can I upload?'),
          a: formats(t('mh_quote_faq_formats_a', 'STEP, IGES, STL, OBJ, 3MF, Parasolid (X_T, X_B), SolidWorks parts, DXF, DWG, PDF, PNG, JPG, TIFF and ZIP, up to 50 MB per file. STEP is the best choice for machined and sheet-metal parts. The browser shows a 3D preview for STEP, STL and OBJ; the other formats are stored and opened by an engineer.')),
        },
        {
          q: t('mh_quote_faq_info_q', 'What do you need for an accurate quote?'),
          a: t('mh_quote_faq_info_a', 'A 3D model, the material, the quantity and the finish. Add a PDF drawing when the part has threads, fits or tolerances tighter than ISO 2768-m, the general tolerance used when nothing else is specified.'),
        },
        {
          q: t('mh_quote_faq_process_q', 'What if I do not know the process or material?'),
          a: t('mh_quote_faq_process_a', 'Choose "Not sure, recommend one". An engineer looks at the geometry, the quantity and the use of the part and suggests a process and material in the quote.'),
        },
        {
          q: t('mh_quote_faq_account_q', 'Do I need an account?'),
          a: t('mh_quote_faq_account_a', 'No. Enter your e-mail address and we send the quote there. Nothing is ordered until you accept a quote.'),
        },
        {
          q: t('mh_quote_faq_vat_q', 'Is VAT included in the price?'),
          a: t('mh_quote_faq_vat_a', 'VAT depends on the delivery country and on whether you have a valid EU VAT ID.'),
        },
      ],
    },
  };
}
