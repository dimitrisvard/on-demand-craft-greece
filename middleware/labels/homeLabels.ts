// Home page copy shared by the React page (src/pages/HomePage.tsx) and the Worker renderer
// (middleware/renderers/homepage.ts), so the crawler HTML and the visible page carry the same H1, H2s and
// FAQ in every language (rebuild Phase 2 item 3). Every string is an i18n key with its English default.
// No unconfirmed facts here (rebuild rule 8): lead time, tolerance and reply time come from facts only.
export type Translate = (key: string, fallback: string) => string;

export const HOME_SERVICE_SLUGS = ['cnc-machining', 'sheet-metal', '3d-printing', 'injection-molding', 'surface-finishes', 'rapid-prototyping'] as const;

export const HOME_INDUSTRY_KEYS = [
  ['aerospace', 'Aerospace & defence'],
  ['automotive', 'Automotive & motorsport'],
  ['medical', 'Medical devices'],
  ['electronics', 'Electronics'],
  ['consumer-goods', 'Consumer goods'],
  ['industrial-equipment', 'Industrial equipment'],
  ['energy', 'Energy'],
  ['robotics', 'Robotics & automation'],
] as const;

export function homeCopy(t: Translate) {
  return {
    h1: t('mh_home_h1', 'Custom parts, made to your drawing'),
    // Direct manufacturer (owner, 13 Dec 2026): "manufacturer", not "supplier". New key, see i18n fragment p2-perf-review.json.
    lead: t('mh_home_lead_maker', 'CNC machining, sheet metal, 3D printing and injection molding from one European manufacturer. Send a 3D model or a drawing. An engineer checks it and quotes it.'),
    ctaQuote: t('mh_get_quote', 'Get a quote'),
    ctaWork: t('mh_home_cta_work', 'See what we make'),
    titleBlock: {
      drawnBy: t('mh_tb_drawn_by', 'Drawn by'),
      drawnByValue: t('mh_tb_drawn_by_value', 'You, in STEP, STL, DXF or PDF'),
      checkedBy: t('mh_tb_checked_by', 'Checked by'),
      checkedByValue: t('mh_tb_checked_by_value', 'A Microns Hub engineer'),
      madeIn: t('mh_tb_made_in', 'Made in'),
      madeInValue: t('mh_tb_made_in_value', 'Europe'),
      tolerance: t('mh_tb_tolerance', 'Tolerance'),
      quantity: t('mh_tb_quantity', 'Quantity'),
      quantityValue: t('mh_tb_quantity_value', 'From 1 part'),
      deliveredIn: t('mh_tb_delivered_in', 'Delivered in'),
    },
    processes: {
      title: t('mh_home_processes_title', 'Six processes, one order'),
      intro: t('mh_home_processes_intro', 'Pick a process, or send the file and we recommend the right one for your part.'),
      compare: t('mh_home_compare', 'Compare all six'),
      details: t('mh_details', 'Details'),
    },
    parts: {
      title: t('mh_home_parts_title', 'Parts we have delivered'),
      intro: t('mh_home_parts_intro', 'Real parts from real orders, photographed before shipping.'),
      more: t('mh_home_more_work', 'See more work'),
      captions: {
        housing: t('mh_photo_housing', 'Machined housing and gear'),
        trays: t('mh_photo_trays', 'Bent sheet-metal trays'),
        shaft: t('mh_photo_shaft', 'Turned shaft assembly'),
        mould: t('mh_photo_mould', 'Mould tooling'),
        profiles: t('mh_photo_profiles', 'Laser-cut profiles'),
        flanges: t('mh_photo_flanges', 'Machined flanges'),
      },
    },
    steps: {
      title: t('mh_home_steps_title', 'From your file to finished parts'),
      items: [
        { title: t('mh_step1_title', 'Send your files'), text: t('mh_step1_text', '3D models, drawings or photos of a sample. No account and no login to start.') },
        { title: t('mh_step2_title', 'Get your quote'), text: t('mh_step2_text', 'An engineer checks the design and sends a price and a lead time.') },
        { title: t('mh_step3_title', 'We make and inspect'), text: t('mh_step3_text', 'Your parts are made and checked against the drawing.') },
        { title: t('mh_step4_title', 'Parts arrive'), text: t('mh_step4_text', 'Tracked delivery across the EU. With an account you can follow every step online.') },
      ],
      start: t('mh_home_order_confirmed', 'Order confirmed'),
      end: t('mh_home_parts_at_door', 'Parts at your door'),
    },
    industries: {
      title: t('mh_home_industries_title', 'Who we make parts for'),
      intro: t('mh_home_industries_intro', 'Each sector has its own typical parts, materials and paperwork.'),
      all: t('mh_home_all_industries', 'All industries'),
    },
    materials: {
      title: t('mh_home_materials_title', 'Materials we work with'),
      intro: t('mh_home_materials_intro', 'Metals and plastics with their own data pages: properties, machining notes and typical tolerances.'),
      all: t('mh_home_all_materials', 'All materials'),
    },
    guides: {
      title: t('mh_home_guides_title', 'Guides for designing parts'),
      all: t('mh_home_all_articles', 'All articles'),
      read: t('mh_read', 'Read'),
    },
    faq: {
      title: t('mh_home_faq_title', 'Before you send a file'),
      introBefore: t('mh_home_faq_intro_before', 'Not answered here? Write to'),
      introAfter: t('mh_home_faq_intro_after', 'and an engineer replies.'),
      items: [
        { q: t('mh_faq1_q', 'Which file formats can I send?'), a: t('mh_faq1_a', 'STEP, IGES, STL, OBJ, 3MF, Parasolid, SolidWorks, DXF and DWG files, plus PDF drawings and images (PNG, JPG, TIFF). You can add several files to one request.') },
        { q: t('mh_faq2_q', 'Do I need an account to get a quote?'), a: t('mh_faq2_a', 'No. You can send a request without an account. If you want to follow it online later, create an account with the same e-mail address.') },
        { q: t('mh_faq3_q', 'How is the price worked out?'), a: t('mh_faq3_a', 'An engineer reviews every request by hand and replies with a fixed price and a lead time for your quantity, or with questions about the drawing. There is no automatic estimate.') },
        { q: t('mh_faq4_q', 'Which countries do you deliver to?'), a: t('mh_faq4_a', 'We deliver across the European Union with tracked shipping. For other countries, ask us and we check shipping for your request.') },
        { q: t('mh_faq5_q', 'Are my designs kept confidential?'), a: t('mh_faq5_a', 'Your files are stored privately in the EU and are used only to quote and make your parts. They are never published or shared outside the order.') },
      ],
    },
    cta: {
      title: t('mh_cta_title', 'Have a drawing ready?'),
      text: t('mh_cta_text', 'Send it in. An engineer checks it and comes back with a price and a delivery date. No account needed.'),
      engineer: t('mh_cta_engineer', 'Talk to an engineer'),
    },
  };
}
