// The one list of feature flags (roadmap WP 1.3). A new flag is ONE entry here plus one seed row (switched off) in a
// migration; everything else reads this list: the key type FlagKey, the server that changes a flag
// (microns-ops, src/routes/agent-admin.ts, and the site gate in front of it), the monthly AI cost cap
// (src/agents/monthly-cap.ts), the public flag state for pages (workers/site/src/site-flags.ts, src/lib/siteFlags.ts)
// and the dashboard page "Agent switches".
//
// Rules
//   - No imports and no side effects: Workers and the dashboard load this file. Public pages import only its types
//     (the plain sentences are for staff and do not belong in the bundle of a visitor).
//   - A key is editable only when its entry says `edit: true`. There is no rule by prefix: an unknown quote.*, site.*
//     or portal.* key is refused. seo.* and api.* entries are always `edit: false`.
//   - summary is one plain sentence: what a customer or the owner notices when the flag is on. No jargon.
//   - needs: what must be there before the flag may be switched on. microns-ops checks every need when the flag goes
//     from off to on, and answers 409 needs_first with the `first` sentences of those that are missing. While the flag
//     stays on, an edit may not remove a value it needs. `first` says what to do, and never contains a secret value.
//   - cost: only for flags whose agent makes paid AI calls. `agents` are the agent_runs.agent values that are added
//     up. default_cap_cents applies while the row has no value.max_cost_cents_per_month; null = no cap. The defaults
//     are technical safety limits (US cents a month at AI list prices), not business numbers. Seed rows of public
//     agents (chat, voice) carry the cap in their value as well.
//   - settings: fields of `value` an admin may change on the dashboard. Everything else in `value` stays as it is.
//   - public_values: fields of `value` that anybody may read through GET /api/site-flags. Only for quote.*, site.* and
//     portal.* keys, and for an agent whose entry says public_state: true (its box stands on public pages, so a page has
//     to know whether it is on). Never name a field here that holds a cap, a cost, a price rule, an address or an
//     internal note.
//   - internal: the flag is about our own work, so GET /api/site-flags never names it, whatever its key.

/** Flags of one dashboard section, in this order. */
export const FLAG_GROUPS = {
  quotes: 'Quote requests on the website',
  website: 'Website pages',
  portal: 'Customer portal',
  sales: 'Quotes, orders and mail',
  leads: 'Finding new customers',
  content: 'Articles',
  reports: 'Reports and tools',
  infrastructure: 'Infrastructure (changed by the owner, not here)',
} as const;

export type FlagGroup = keyof typeof FLAG_GROUPS;

export type FlagNeed = FlagNeedKind & {
  /** Only when the list `field` of the flag's value names `includes` (for example one tool of several), or the choice
   *  `field` is `includes`. */
  when?: { field: string; includes: string };
};

type FlagNeedKind =
  /** A secret, variable or binding. Several names: all of them, or one of them with any: true. worker 'site' = the
   *  name is set on microns-site only (for example the Turnstile secret); the default is microns-ops.
   *  setting: a value stored under this key in app_settings (Settings, Integrations) will do instead. */
  | { kind: 'env'; names: readonly string[]; any?: true; worker?: 'ops' | 'site'; setting?: string; first: string }
  /** A field of the flag's own value: a non-empty text or list, a number, or true. */
  | { kind: 'value'; field: string; first: string }
  /** The text in `field` of the flag's value has this form. An empty field is met: add a need 'value' for it. */
  | { kind: 'value_format'; field: string; pattern: RegExp; first: string }
  /** A table with at least one row, or one row that matches `where`. `usable`: the row must also pass this check
   *  (ROW_CHECKS in workers/ops/src/flags/needs.ts). */
  | { kind: 'table'; table: string; where?: Readonly<Record<string, string | boolean>>; usable?: 'laser_rate' | 'price_rate'; first: string }
  /** A row whose `column` is the text in `field` of the flag's value, and that also matches `where`. */
  | { kind: 'value_row'; field: string; table: string; column: string; where?: Readonly<Record<string, string | boolean>>; first: string }
  /** A data file of the repository that is not marked "status": "example" (loader: workers/ops/src/flags/data-files.ts). */
  | { kind: 'data_file'; file: string; first: string };

/** Id of the opening sentence of the telephone assistant (workers/ops/src/phone/texts.ts `opening`): a person approves
 *  this wording by entering the id. A changed sentence needs a new id. */
export const VOICE_OPENING = 'opening_v1';

export interface FlagSetting {
  field: string;
  label: string;
  type: 'text' | 'email' | 'url' | 'number' | 'boolean' | 'list' | 'choice';
  /** Allowed values of a choice, or of the entries of a list. */
  options?: readonly string[];
  min?: number;
  max?: number;
  help?: string;
}

export interface FlagCost {
  agents: readonly string[];
  default_cap_cents: number | null;
}

export interface FlagSpec {
  group: FlagGroup;
  /** Short name on the dashboard. */
  label: string;
  /** One plain sentence. */
  summary: string;
  edit: boolean;
  needs?: readonly FlagNeed[];
  cost?: FlagCost;
  settings?: readonly FlagSetting[];
  /** An agent.* flag whose state (on or not, and public_values) a public page may read. */
  public_state?: true;
  public_values?: readonly string[];
  internal?: true;
}

export type FlagRegistry = Readonly<Record<string, FlagSpec>>;

/** What every agent that calls a model needs. */
/** Countries of the site languages (roadmap decision D-8 chooses among them). */
const DIRECTORY_COUNTRIES = ['AT', 'BE', 'CH', 'CZ', 'DE', 'DK', 'ES', 'FI', 'FR', 'GB', 'HU', 'IE', 'IT', 'LU', 'NL', 'NO', 'PL', 'PT', 'SE'] as const;

const AI_ACCESS: FlagNeed = { kind: 'env', names: ['AI', 'AI_GATEWAY_ID', 'AI_GATEWAY_TOKEN'], first: 'Set up the AI gateway for the background worker (AI_GATEWAY_TOKEN).' };

/** The sources of business/radar.ts (RADAR_SOURCE_KEYS; a test compares them: this file has no imports). */
const RADAR_SOURCES = ['ted_awards', 'grants', 'fairs', 'design_offices'] as const;
/** The calculators of middleware/tools/slugs.ts (CALCULATOR_IDS; a test compares them: this file has no imports). */
const CALCULATORS = [
  'bend-allowance', 'sheet-weight', 'laser-cutting-cost', 'fits-tolerances', 'thread-chart',
  'general-tolerances', 'press-brake-force', 'minimum-bend-radius', 'gauge-inch-converter',
  'surface-roughness', 'cutting-speed', 'hardness-conversion', 'screw-holes',
  'tightening-torque', 'thermal-expansion', 'bar-tube-weight', 'pipe-threads',
  'surface-area', 'din-iso-fasteners', 'price-break',
] as const;

/** QUALITY_DOCS of business/quality-docs.ts (a test compares them: this file has no imports). */
const QUALITY_DOCUMENTS = ['dimensional_report', 'material_certificate', 'certificate_of_conformance', 'first_article_inspection'] as const;

/** '00:00' to '23:00'. */
const FULL_HOURS: readonly string[] = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`);

export const FLAG_REGISTRY = {
  'agent.rfq_intake': {
    group: 'sales',
    label: 'Read quote requests from e-mail',
    summary: 'Turns a quote request that arrives by e-mail into a request in the dashboard and asks you to confirm it.',
    edit: true,
    needs: [AI_ACCESS, { kind: 'env', names: ['PRIVATE_FILES'], first: 'Connect the private file storage.' }],
    settings: [
      { field: 'routes', label: 'Sort platform mails and alerts', type: 'boolean', help: 'Techpilot, tender and Reddit alerts, directory enquiries and forwarding confirmations each take their own way.' },
      { field: 'ack', label: 'Send the customer a confirmation mail', type: 'boolean', help: 'Only in assist mode and only after you confirmed the request; in the language of the mail, never to platforms or no-reply addresses.' },
    ],
    cost: { agents: ['rfq_intake'], default_cap_cents: 2000 },
  },
  'agent.rfq_suggest': {
    group: 'sales',
    label: 'Read drawings of web requests',
    summary: 'When a customer leaves material, quantity or tolerance open on the website, the AI reads the attached drawing or photo and shows you a suggestion on the request page.',
    edit: true,
    needs: [AI_ACCESS, { kind: 'env', names: ['PRIVATE_FILES'], first: 'Connect the private file storage.' }],
    cost: { agents: ['rfq_suggest'], default_cap_cents: 1000 },
  },
  'agent.quote': {
    group: 'sales',
    label: 'Prepare quotes',
    summary: 'Drafts a quote with prices, PDF and e-mail for each request; the customer gets it only after you approve it.',
    edit: true,
    needs: [
      AI_ACCESS,
      { kind: 'table', table: 'pricing_rules', where: { is_active: true }, first: 'Enter your price rules; without them a quote has no prices.' },
      { kind: 'env', names: ['QUOTE_FROM', 'QUOTE_REPLY_TO', 'MESSAGE_ID_DOMAIN'], first: 'Set the sender and reply address of quote e-mails.' },
    ],
    cost: { agents: ['quote'], default_cap_cents: 2000 },
    settings: [{ field: 'follow_up_confirm', label: 'Ask before each follow-up', type: 'boolean', help: 'No: the three follow-ups and the closing question go out by themselves once you have approved the quote. Yes: each one waits for your tap.' }],
  },
  'quote.partner_cost_link': {
    group: 'sales',
    label: 'Ask partners for cost',
    summary: 'You can send a production partner a link where he enters his cost and lead time; nothing goes out until you press "Send".',
    edit: true,
    internal: true,
    needs: [
      { kind: 'env', names: ['AGENT_APPROVAL_SECRET', 'RESEND_API_KEY', 'QUOTE_FROM'], first: 'Set up the sending of quote e-mails.' },
      { kind: 'table', table: 'production_partners', where: { active: true, status: 'partner' }, first: 'Add a production partner with an e-mail address.' },
    ],
  },
  // Its settings are also the confirmed limits of the fit score (business/fit-score.ts), whether the switch is on or off.
  'agent.missing_info': {
    group: 'sales',
    label: 'Ask for missing information',
    summary: 'Drafts an e-mail that asks the customer for what is missing in a new request; it is sent only after you approve it.',
    edit: true,
    needs: [{ kind: 'env', names: ['RESEND_API_KEY'], first: 'Connect the e-mail service of the background worker.' }, AI_ACCESS],
    settings: [
      { field: 'max_size_sheet_mm', label: 'Largest sheet metal part (longest side, mm)', type: 'number', min: 1, max: 100_000, help: 'These limits are used by the fit score, also while the switch is off. Empty = not checked.' },
      { field: 'max_size_cnc_mm', label: 'Largest machined part (longest side, mm)', type: 'number', min: 1, max: 100_000 },
      { field: 'min_quantity', label: 'Smallest quantity', type: 'number', min: 1, max: 10_000_000 },
      { field: 'max_quantity', label: 'Largest quantity', type: 'number', min: 1, max: 10_000_000 },
      { field: 'min_tolerance_mm', label: 'Tightest tolerance (plus/minus mm)', type: 'number', min: 0.0001, max: 10 },
      { field: 'countries', label: 'Countries you deliver to', type: 'list', help: 'One per line: two-letter codes such as DE, or English names.' },
    ],
    cost: { agents: ['missing_info'], default_cap_cents: 200 },
  },
  'quote.options': {
    group: 'sales',
    label: 'Quotes with choices',
    summary: 'A quote also gives prices for larger quantities and, with an express rule or your own price, express delivery; the customer picks on the portal.',
    edit: true,
    internal: true,
  },
  'agent.post_order': {
    group: 'sales',
    label: 'Prepare the work after an order',
    summary: 'Prepares the production papers and the message to your partner after an order; nothing is sent before you approve it.',
    edit: true,
    needs: [AI_ACCESS, { kind: 'env', names: ['AGENT_APPROVAL_SECRET'], first: 'Set the secret that protects the file links for partners (AGENT_APPROVAL_SECRET).' }],
    cost: { agents: ['post_order'], default_cap_cents: 1000 },
  },
  'agent.order_updates': {
    group: 'sales',
    label: 'Order status mails and ratings',
    summary: 'Writes to the customer when an order is confirmed, in production, shipped or delivered, and asks once for a rating afterwards.',
    edit: true,
    needs: [
      { kind: 'env', names: ['RESEND_API_KEY'], first: 'Connect the service that sends your e-mails.' },
      { kind: 'env', names: ['AGENT_APPROVAL_SECRET'], first: 'Set the secret that protects the rating links (AGENT_APPROVAL_SECRET).' },
      { kind: 'env', names: ['PRIVATE_FILES'], first: 'Connect the private file storage.' },
    ],
    settings: [
      { field: 'confirm', label: 'Show me every mail before it goes out', type: 'boolean', help: 'When this is off, the mails go out at once; an order without an accepted quote still waits for you.' },
      { field: 'review_after_days', label: 'Ask for a rating after this many days', type: 'number', min: 1, max: 60, help: 'Empty: no request is sent.' },
      { field: 'google_review_url', label: 'Link to your Google reviews', type: 'url', help: 'Every customer sees the same links, whatever the rating. Without a link the line is left out.' },
      { field: 'trustpilot_review_url', label: 'Link to your Trustpilot page', type: 'url' },
      { field: 'reorder_after_months', label: 'Remind of an order after this many months', type: 'number', min: 1, max: 36, help: 'The reminder is only prepared for now; it is sent once the reorder page exists.' },
    ],
  },
  'agent.case_studies': {
    group: 'content',
    label: 'Case studies',
    summary: 'Some days after a delivery it asks you whether to ask the customer for a case study; with his written yes and his photos it drafts the article, which you publish or not.',
    edit: true,
    needs: [
      AI_ACCESS,
      { kind: 'env', names: ['RESEND_API_KEY'], first: 'Connect the service that sends your e-mails.' },
      { kind: 'env', names: ['AGENT_APPROVAL_SECRET'], first: 'Set the secret that protects the answer links (AGENT_APPROVAL_SECRET).' },
      { kind: 'env', names: ['PRIVATE_FILES'], first: 'Connect the private file storage.' },
      { kind: 'value', field: 'days', first: 'Enter after how many days the customer may be asked.' },
      { kind: 'value', field: 'text_id', first: 'Approve the consent text for case studies and enter its id.' },
      // The same form as CASE_STUDY_TEXT_ID_RE (business/case-studies.ts).
      { kind: 'value_format', field: 'text_id', pattern: /^[a-z0-9][a-z0-9_-]{0,55}$/, first: 'The id may have only small letters, digits, _ and - (for example case_study_v1). Ask for the text to be stored under such an id.' },
      { kind: 'value_row', field: 'text_id', table: 'case_study_texts', column: 'text_id', where: { language: 'en' }, first: 'The approved consent text with this id is not stored yet.' },
    ],
    settings: [
      { field: 'days', label: 'Ask this many days after the delivery', type: 'number', min: 2, max: 180, help: 'The request for a rating always goes first; the two never go out on the same day.' },
      { field: 'text_id', label: 'Id of the approved consent text', type: 'text', help: 'You get the id when your approved text has been stored, for example case_study_v1. A new wording gets a new id; earlier answers keep their text.' },
    ],
    cost: { agents: ['case_studies'], default_cap_cents: 500 },
  },
  'agent.growth.reddit': {
    group: 'leads',
    label: 'Watch Reddit',
    summary: 'Lists Reddit posts from people who look for parts or a manufacturer and can draft replies for you; it never posts anything.',
    edit: true,
    settings: [
      { field: 'collector', label: 'Search the Reddit archive', type: 'boolean', help: 'Looks for new posts in the listed subreddits several times an hour. Clear it when you only want your alert mails.' },
      { field: 'alert_mail', label: 'Use keyword alert mails and draft replies', type: 'boolean', help: 'Posts of your alert mails join the lead list, and every lead scored medium or high gets a drafted reply as a card. You post it yourself. Needs "Read quote requests from e-mail" with "Sort platform mails and alerts".' },
    ],
    cost: { agents: ['growth.reddit_reply'], default_cap_cents: 500 },
  },
  'agent.growth.hn': {
    group: 'leads',
    label: 'Watch Hacker News',
    summary: 'Collects Hacker News posts from people who look for parts or a manufacturer; it never posts anything.',
    edit: true,
  },
  'agent.growth.tenders': {
    group: 'leads',
    label: 'Watch public tenders',
    summary: 'Collects new public tenders for metal and plastic parts and lists them in the dashboard.',
    edit: true,
  },
  'agent.growth.scrapers': {
    group: 'leads',
    label: 'Read company directories',
    summary: 'Reads company directories that gave permission and lists the companies in the dashboard.',
    edit: true,
    needs: [
      { kind: 'env', names: ['BROWSER'], first: 'Connect the browser service of the background worker.' },
      { kind: 'env', names: ['SCRAPER_PERMITTED_HOSTS'], first: 'Record which directories gave permission (SCRAPER_PERMITTED_HOSTS).' },
    ],
  },
  'agent.growth.xometry': {
    group: 'leads',
    label: 'Watch Xometry jobs',
    summary: 'Collects open jobs from your Xometry partner account and lists the ones that fit.',
    edit: true,
    needs: [{ kind: 'env', names: ['XOMETRY_TOKEN', 'XOMETRY_COOKIE'], any: true, first: 'Store the access of your Xometry partner account.' }],
  },
  'agent.techpilot': {
    group: 'leads',
    label: 'Techpilot shortlist',
    summary: 'Reads the notification mails of Techpilot and sends you the best three open requests each morning; it never submits an offer.',
    edit: true,
    needs: [
      { kind: 'env', names: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'], first: 'Connect the Telegram bot that sends you messages.' },
      { kind: 'table', table: 'intake_routes', where: { route: 'techpilot', enabled: true }, first: 'Add an intake route "Techpilot" for the sender of its notification mails.' },
    ],
  },
  'agent.directories': {
    group: 'leads',
    label: 'Supplier directories',
    summary: 'Sends you a few cards a week with a supplier directory and a ready text for our entry; you register and submit it yourself.',
    edit: true,
    needs: [
      AI_ACCESS,
      { kind: 'env', names: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'], first: 'Connect the Telegram bot that sends you messages.' },
      { kind: 'value', field: 'countries', first: 'Choose at least one country.' },
    ],
    settings: [
      { field: 'countries', label: 'Countries whose buyers should find us', type: 'list', options: DIRECTORY_COUNTRIES, help: 'International directories are proposed once, as soon as any country is chosen.' },
      { field: 'per_week', label: 'Cards a week at most', type: 'number', min: 0, max: 5, help: 'Without an entry: 3.' },
      { field: 'paid', label: 'Propose directories that cost money as well', type: 'boolean', help: 'The card says so. Without it only free entries come, and those whose pages name no price.' },
      { field: 'check_links', label: 'Look once a week whether our listed entries are still there', type: 'boolean', help: 'Only pages whose address you entered, one request each.' },
    ],
    cost: { agents: ['directories'], default_cap_cents: 100 },
  },
  'agent.enrichment': {
    group: 'leads',
    label: 'Look up companies and score leads',
    summary: 'Looks up size and industry of the company behind a new request by its e-mail domain, scores the request and tells you at once about a hot one.',
    edit: true,
    needs: [{ kind: 'env', names: ['APOLLO_API_KEY'], setting: 'apollo_api_key', first: 'Store the access key of the company data service (Settings, Integrations, or the secret APOLLO_API_KEY).' }],
    settings: [
      { field: 'max_per_day', label: 'Look-ups a day at most', type: 'number', min: 0, max: 900, help: 'Only the domain is sent, never a name or an address. A company is looked up once in 90 days; each one found costs one credit.' },
      { field: 'max_per_month', label: 'Look-ups a month at most', type: 'number', min: 0, max: 900 },
    ],
  },
  'agent.outreach': {
    group: 'leads',
    label: 'Drafts to new companies',
    summary: 'Looks every weekday morning for companies that could need our parts and puts a short personal mail for each into the drafts of your Gmail; only you can send it.',
    edit: true,
    needs: [
      AI_ACCESS,
      { kind: 'value', field: 'countries', first: 'Enter the countries you want to sell to.' },
      { kind: 'value', field: 'sender_name', first: 'Enter the name of the person who writes.' },
      { kind: 'value', field: 'mailbox', first: 'Enter the Gmail address whose drafts are used.' },
      { kind: 'value', field: 'privacy_published', first: 'Publish the privacy note for new contacts (docs/roadmap/drafts/outreach.md) and say so here.' },
    ],
    settings: [
      { field: 'countries', label: 'Countries', type: 'list', help: 'Two letters each, for example FR. Countries where companies must agree to such a mail beforehand (Germany, Austria, Italy, Spain and others) and countries nobody checked are left out by the program.' },
      { field: 'sender_name', label: 'Who writes', type: 'text', help: 'First and last name, as it stands under the mail.' },
      { field: 'mailbox', label: 'Gmail address', type: 'email', help: 'It must be connected in Settings, Integrations, with the permission to write drafts.' },
      { field: 'privacy_published', label: 'The privacy note for new contacts is on the website', type: 'boolean', help: 'Every mail links to the privacy policy for it.' },
      { field: 'max_per_day', label: 'New drafts a day at most', type: 'number', min: 0, max: 10, help: 'Without an entry: 5. More than 10 is not possible.' },
      { field: 'employees_min', label: 'Employees from', type: 'number', min: 0, max: 100000, help: 'Without an entry: 10.' },
      { field: 'employees_max', label: 'Employees to', type: 'number', min: 1, max: 100000, help: 'Without an entry: 1,000.' },
      { field: 'max_lookups_per_day', label: 'Company look-ups a day at most', type: 'number', min: 0, max: 20, help: 'Without an entry: 10. They also count on the limits of "Look up companies and score leads".' },
    ],
    cost: { agents: ['outreach'], default_cap_cents: 500 },
  },
  'agent.lead_radar': {
    group: 'leads',
    label: 'Radar for new companies',
    summary: 'Looks every Monday in public sources for companies with a reason to need parts now, such as a contract they won, and puts the best five on the list of "Drafts to new companies"; it writes to nobody.',
    edit: true,
    needs: [{ kind: 'value', field: 'sources', first: 'Choose at least one source.' }],
    settings: [
      { field: 'sources', label: 'Sources', type: 'list', options: RADAR_SOURCES, help: 'ted_awards: winners of public contracts in the EU tender portal TED. grants: small companies and universities in new EU research projects that build something. fairs: exhibitors of the fairs you entered on the page Radar, proposed eight to four weeks before. design_offices: engineering offices from the company data service, by its industry filter; at most three searches a week, each one credit, and they count on the limits of "Look up companies and score leads"; without the access key nothing is searched and the run says so. Countries and company sizes are those of "Drafts to new companies"; without a country there nothing is found. Only companies whose headcount is known are picked (universities need none), so "Look up companies and score leads" must be on as well.' },
    ],
  },
  'agent.content_daily': {
    group: 'content',
    label: 'Daily article',
    summary: 'Publishes one new English article a day, translates it into the other languages and keeps links and sitemap up to date.',
    edit: true,
    needs: [AI_ACCESS],
    // Roadmap WP 7.1. Both are off without an entry; what they spend has its own limit, because the flag itself has none.
    settings: [
      { field: 'topics', label: 'Propose topics from real questions', type: 'boolean', help: 'Once a week: up to five article titles from Google searches, questions in the website chat and questions in requests, each as an approval; once a month: pairs of articles that could become one. While this is on, new articles are drafts until you publish them.' },
      { field: 'fact_check', label: 'Check facts before publishing', type: 'boolean', help: 'A second AI step compares every number, standard and claim of a new article with the confirmed facts and the named sources. New articles are drafts; what has no source is marked and must be changed or confirmed before you can publish.' },
      { field: 'engine_cost_cents_per_month', label: 'Highest AI cost a month for topics and fact check (US cents)', type: 'number', min: 0, max: 100_000, help: 'Without an entry: 1000. When it is reached no topics are proposed, and new articles stay drafts until you have read them yourself.' },
    ],
    // Runs in production already: no cap unless an admin enters one.
    cost: { agents: ['content_daily', 'content_daily.translate', 'content_daily.links', 'content_daily.topics', 'content_daily.fact_check'], default_cap_cents: null },
  },
  'agent.social_drafts': {
    group: 'content',
    label: 'Drafts for social media',
    summary: 'Turns one published article a day into drafted posts for LinkedIn, Facebook, Instagram, TikTok and YouTube; nothing is posted before you approve it.',
    edit: true,
    needs: [AI_ACCESS],
    settings: [{ field: 'per_week', label: 'Articles a week', type: 'number', min: 1, max: 7, help: 'Empty: 7, one a day. Each article gives a LinkedIn post, a video script and a carousel text.' }],
    cost: { agents: ['social_drafts'], default_cap_cents: 500 },
  },
  'agent.ai_visibility': {
    group: 'content',
    label: 'Do AI assistants name us?',
    summary: 'Asks an AI model a fixed list of buyer questions once a week and counts how often it names Microns Hub; the weekly report shows the share.',
    edit: true,
    needs: [AI_ACCESS],
    settings: [{ field: 'tries', label: 'Times each question is asked', type: 'number', min: 1, max: 5, help: 'Empty: 2, about 24 AI calls a week. Answers vary, so more tries give a steadier share and cost more. It shows what the model knows, not what ChatGPT shows today.' }],
    cost: { agents: ['ai_visibility'], default_cap_cents: 100 },
  },
  // Its paid part, a missing translation, is work of the translation queue and counts on the cap of 'agent.content_daily'.
  'agent.site_repair': {
    group: 'content',
    label: 'Repair site errors at night',
    summary: 'Repairs simple errors the nightly site check found: broken links in articles, stale pages, missing translations and a stale sitemap.',
    edit: true,
    needs: [{ kind: 'env', names: ['SEO_CACHE', 'SITEMAP'], first: 'Connect the page cache and the sitemap job to the background worker.' }],
    settings: [{ field: 'max_per_night', label: 'Repairs a night at most', type: 'number', min: 1, max: 50, help: 'Each missing translation counts as one repair and costs one AI call. Links, translations and sitemap also need "Daily article" to be on.' }],
  },
  'agent.site_index': {
    group: 'content',
    label: 'Search index of the website',
    summary: 'Keeps an AI search index of all published pages up to date, which the website assistant answers from.',
    edit: true,
    needs: [
      { kind: 'env', names: ['AI', 'AI_GATEWAY_ID'], first: 'Set up the AI gateway for the background worker.' },
      { kind: 'env', names: ['SITE_INDEX'], first: 'Run the GitHub workflow "Site index setup" and then deploy the background worker once.' },
    ],
    cost: { agents: ['site_index'], default_cap_cents: 200 },
  },
  'agent.chat': {
    group: 'website',
    label: 'Website assistant',
    summary: 'Answers questions of visitors from the pages of the website and never names a price or a delivery date.',
    edit: true,
    needs: [
      AI_ACCESS,
      { kind: 'env', names: ['SITE_INDEX'], first: 'Fill the search index of the website first (switch "Search index of the website").' },
      { kind: 'table', table: 'site_index_pages', first: 'Fill the search index of the website first (switch "Search index of the website").' },
      { kind: 'env', names: ['TURNSTILE_SECRET_KEY'], worker: 'site', first: 'Set up the check against robots for the website (Turnstile).' },
    ],
    settings: [
      { field: 'pages', label: 'Pages with the assistant', type: 'choice', options: ['articles', 'services', 'all'], help: 'On other pages it does not answer.' },
      { field: 'max_cost_cents_per_day', label: 'Highest AI cost per day (US cents)', type: 'number', min: 0, max: 10_000, help: 'The assistant stops until the next day (UTC) when it is reached.' },
      { field: 'min_score', label: 'How well a page must fit a question (0 to 1)', type: 'number', min: 0, max: 1, help: 'Higher = fewer answers, but closer to the page.' },
      { field: 'contact_text', label: 'Approved consent text for the e-mail step', type: 'choice', options: ['chat_contact_v1'], help: 'Choose it only after the wording and the privacy page are approved. Without a choice visitors are never asked for an e-mail address.' },
    ],
    cost: { agents: ['chat'], default_cap_cents: 2000 },
    public_state: true,
    public_values: ['pages', 'contact_text'],
  },
  'agent.chat_questions': {
    group: 'content',
    label: 'Suggested questions under articles',
    summary: 'Writes three questions per article that visitors can put to the website assistant with one click, in every language.',
    edit: true,
    needs: [AI_ACCESS, { kind: 'env', names: ['TRANSLATIONS'], first: 'Connect the translation queue to the background worker.' }],
    settings: [{ field: 'per_day', label: 'English articles a day', type: 'number', min: 1, max: 100, help: 'The newest articles come first; each is done once.' }],
    cost: { agents: ['chat_questions'], default_cap_cents: 200 },
  },
  // What the field means: workers/shared/src/business/whatsapp.ts. The number is public (the page carries it); a visit that began on a
  // page without it asks GET /api/site-flags (src/lib/whatsapp.ts).
  'site.whatsapp_link': {
    group: 'website',
    label: 'WhatsApp link',
    summary: 'Shows "Chat on WhatsApp" in the header and on the contact page; a click opens WhatsApp with a first line in the language of the page.',
    edit: true,
    needs: [
      { kind: 'value', field: 'number', first: 'Enter the WhatsApp number of the business.' },
      { kind: 'value_format', field: 'number', pattern: /^\+[1-9](?:[\s()/.-]*\d){6,14}$/, first: 'Enter the number with + and the country code, for example +30 and then the number.' },
      { kind: 'value_format', field: 'number', pattern: /^(?!.*\(\s*0\s*\))/, first: 'Enter the number as it is dialled from abroad, without "(0)".' },
    ],
    public_values: ['number'],
    settings: [{ field: 'number', label: 'WhatsApp number (with + and country code)', type: 'text', help: 'It must be registered in the free WhatsApp Business app. Set the greeting and the away message there first. Visitors can see the number.' }],
  },
  'agent.voice': {
    group: 'website',
    label: 'Telephone assistant',
    summary: 'Answers incoming calls, notes quote requests, sends the upload link by e-mail and never names a price or a date or calls anybody.',
    edit: true,
    needs: [
      AI_ACCESS,
      { kind: 'env', names: ['SITE_INDEX'], first: 'Fill the search index of the website first (switch "Search index of the website").' },
      { kind: 'table', table: 'site_index_pages', first: 'Fill the search index of the website first (switch "Search index of the website").' },
      { kind: 'env', names: ['VOICE_HOSTNAME'], first: 'Connect the web address of the telephone service.' },
      { kind: 'env', names: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN'], first: 'Store the access of the telephone account.' },
      { kind: 'env', names: ['RESEND_API_KEY'], first: 'Connect the service that sends your e-mails.' },
      { kind: 'env', names: ['PRIVATE_FILES'], first: 'Connect the private file storage.' },
      { kind: 'value', field: 'number', first: 'Enter the telephone number of the assistant.' },
      { kind: 'value', field: 'opening_text', first: 'Have the opening sentence checked by a lawyer and enter its id.' },
      { kind: 'value_format', field: 'opening_text', pattern: new RegExp(`^${VOICE_OPENING}$`), first: `The id of the opening sentence in use is ${VOICE_OPENING}.` },
    ],
    settings: [
      { field: 'number', label: 'Telephone number (with +30)', type: 'text', help: 'Calls to another number are refused.' },
      { field: 'opening_text', label: 'Id of the approved opening sentence', type: 'text', help: `The sentence that asks for permission to record. Enter ${VOICE_OPENING} after a lawyer has approved it (docs/roadmap/drafts/privacy-phone.md). A new wording gets a new id.` },
      { field: 'max_call_minutes', label: 'Longest call (minutes)', type: 'number', min: 1, max: 30, help: 'Without an entry: 10. The assistant then says goodbye.' },
      { field: 'max_calls_per_hour', label: 'Calls per hour at most', type: 'number', min: 0, max: 1000, help: 'Without an entry: 12. Further callers hear a sentence and you get a message.' },
      { field: 'max_calls_per_number_per_day', label: 'Calls per number and day at most', type: 'number', min: 0, max: 1000, help: 'Without an entry: 5. Further calls hear the busy signal.' },
      { field: 'max_cost_cents_per_day', label: 'Highest AI cost per day (US cents)', type: 'number', min: 0, max: 10_000, help: 'Without telephone charges; set a limit for those in the telephone account. When it is reached, the assistant only takes quote requests until the next day (UTC).' },
      { field: 'min_score', label: 'How well a page must fit a question (0 to 1)', type: 'number', min: 0, max: 1, help: 'Higher = fewer answers, but closer to the page.' },
    ],
    cost: { agents: ['phone'], default_cap_cents: 3000 },
  },
  // What the fields mean: workers/shared/src/business/call-button.ts.
  'site.call_button': {
    group: 'website',
    label: 'Call button',
    summary: 'Shows "Call us now" with your number in the header and on the contact page and says who answers; if you want, also a call from the browser.',
    edit: true,
    needs: [
      { kind: 'value', field: 'number', first: 'Enter the telephone number visitors should call.' },
      { kind: 'value_format', field: 'number', pattern: /^\+[1-9](?:[\s()/.-]*\d){6,14}$/, first: 'Enter the number with + and the country code, for example +30 and then the number.' },
      { kind: 'value_format', field: 'number', pattern: /^(?!.*\(\s*0\s*\))/, first: 'Enter the number as it is dialled from abroad, without "(0)".' },
      { kind: 'value', field: 'answered_by', first: 'Choose who answers the number: a person or the AI assistant.' },
      { kind: 'table', table: 'feature_flags', where: { key: 'agent.voice', enabled: true }, when: { field: 'answered_by', includes: 'assistant' }, first: 'Switch the telephone assistant on first, or choose "person".' },
      { kind: 'table', table: 'feature_flags', where: { key: 'agent.voice', enabled: true }, when: { field: 'ways', includes: 'browser' }, first: 'Calls from the browser are answered by the telephone assistant: switch it on first, or take "browser" out.' },
      { kind: 'env', names: ['TWILIO_API_KEY_SID', 'TWILIO_API_KEY_SECRET', 'TWILIO_APP_SID'], when: { field: 'ways', includes: 'browser' }, first: 'Store the access for calls from the browser, or take "browser" out.' },
      { kind: 'env', names: ['TURNSTILE_SECRET_KEY'], worker: 'site', when: { field: 'ways', includes: 'browser' }, first: 'Set up the check against robots for the website (Turnstile), or take "browser" out.' },
    ],
    settings: [
      { field: 'number', label: 'Telephone number (with + and country code)', type: 'text', help: 'Shown to visitors exactly as you type it. While the button is on, it takes the place of the number in the header.' },
      { field: 'answered_by', label: 'Who answers this number', type: 'choice', options: ['person', 'assistant'], help: 'Visitors read this before they call. The number of the telephone assistant always says "AI assistant". Nothing is shown while an assistant that should answer is off.' },
      { field: 'ways', label: 'Also offer a call from', type: 'list', options: ['browser'], help: 'browser: visitors talk to the telephone assistant with the microphone of their computer or phone, after they agreed to it.' },
      { field: 'max_calls_per_visitor_per_day', label: 'Browser calls per visitor and day at most', type: 'number', min: 0, max: 1000, help: 'Without an entry: 5.' },
      { field: 'max_browser_calls_per_day', label: 'Browser calls per day at most', type: 'number', min: 0, max: 1000, help: 'Without an entry: 30. They also take at most half of the calls per hour of the telephone assistant.' },
    ],
  },
  'agent.gsc_weekly': {
    group: 'content',
    label: 'Weekly Google search report',
    summary: 'Shows once a week how our pages do in Google search and proposes changes to articles close to page one; the website changes only after you approve.',
    edit: true,
    needs: [AI_ACCESS, { kind: 'table', table: 'gsc_config', first: 'Press "Connect Google" in Settings, Integrations.' }],
    settings: [
      { field: 'min_impressions', label: 'Propose changes from this many impressions in 4 weeks', type: 'number', min: 10, max: 100000, help: 'Without an entry: 50.' },
      { field: 'max_proposals', label: 'Proposals a week at most', type: 'number', min: 0, max: 20, help: 'Without an entry: 5. Each proposal is one or two AI calls.' },
      { field: 'inspections', label: 'Pages to look up in the index each week', type: 'number', min: 0, max: 1500, help: 'Without an entry: 300. Google allows 2,000 a day.' },
    ],
    cost: { agents: ['gsc_weekly'], default_cap_cents: 200 },
  },
  'agent.ops_digest': {
    group: 'reports',
    label: 'Weekly report',
    summary: 'Sends you one e-mail a week with requests, quotes, orders and anything that is stuck.',
    edit: true,
    needs: [
      { kind: 'env', names: ['DIGEST_FROM'], first: 'Set the sender of the weekly report.' },
      { kind: 'value', field: 'recipient', first: 'Enter the e-mail address that gets the report.' },
    ],
    settings: [{ field: 'recipient', label: 'Send the report to', type: 'email' }],
    cost: { agents: ['ops_digest'], default_cap_cents: 200 },
  },
  'agent.daily_digest': {
    group: 'reports',
    label: 'Daily digest on Telegram',
    summary: 'Sends one message a day with counts and links; only requests, won orders, approvals, hot leads, missed calls and failures still come at once.',
    edit: true,
    needs: [{ kind: 'env', names: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'], first: 'Connect the Telegram bot that sends you messages.' }],
    settings: [
      { field: 'quiet_from', label: 'Quiet hours start', type: 'choice', options: FULL_HOURS },
      { field: 'quiet_to', label: 'Quiet hours end', type: 'choice', options: FULL_HOURS, help: 'Between these hours only failures come at once; the rest is named in one message afterwards.' },
      { field: 'time_zone', label: 'Time zone of the quiet hours', type: 'choice', options: ['Europe/Athens', 'Europe/Berlin', 'Europe/London', 'UTC'] },
    ],
  },
  'quote.no_account': {
    group: 'quotes',
    label: 'Quote request with an e-mail address only',
    summary: 'Customers send files with only an e-mail address and a country and open their portal with a link in the confirmation mail, without a password.',
    edit: true,
    needs: [{ kind: 'env', names: ['RESEND_API_KEY'], first: 'Connect the mail service that sends the confirmation mails.' }],
    settings: [{ field: 'marketing_box', label: 'Show the news box', type: 'boolean', help: 'An unticked box "tell me about news and offers" in the last step. Switch it on only after the owner has approved its text.' }],
    public_values: ['marketing_box'],
  },
  'quote.sketch_upload': {
    group: 'quotes',
    label: 'Sketches and photos in quote requests',
    summary: 'The quote form and the service pages invite customers to send a sketch or a photo; photos are checked, cleaned of position data and shown as pictures.',
    edit: true,
  },
  'quote.turnstile_enforce': {
    group: 'quotes',
    label: 'Security check for quote requests',
    summary: 'A visitor who is not signed in can send a quote request only after the security check of the page has passed.',
    edit: true,
    needs: [
      { kind: 'env', names: ['TURNSTILE_SECRET_KEY'], worker: 'site', first: 'Set up the security check for the website.' },
      { kind: 'value', field: 'widget_seen', first: 'Check on the live contact page that the security check appears there, then tick the box.' },
    ],
    settings: [{ field: 'widget_seen', label: 'The security check appears on the contact page', type: 'boolean' }],
  },
  'agent.translation_check': {
    group: 'reports',
    label: 'Translation check',
    summary: 'Reads some pages of every language once a week and lists English leftovers, wrong decimal signs and units, and broken links.',
    edit: true,
  },
  'site.calculators': {
    group: 'website',
    label: 'Calculators',
    summary: 'Shows free calculators for metal parts on the website, each with a button that takes the values into the quote form.',
    edit: true,
    needs: [
      { kind: 'value', field: 'live', first: 'Choose at least one calculator that visitors may use.' },
      {
        kind: 'table', table: 'public_estimate_rules', where: { tool: 'laser-cutting-cost', unit: 'm2', is_active: true }, usable: 'laser_rate', when: { field: 'live', includes: 'laser-cutting-cost' },
        first: 'Enter the rates for the laser cutting estimate, or leave that calculator out.',
      },
    ],
    settings: [{ field: 'live', label: 'Calculators visitors can use', type: 'list', options: CALCULATORS, help: 'The laser cutting estimate also needs your rates per square metre. Add about five calculators a month.' }],
    public_values: ['live'],
  },
  'site.materials': {
    group: 'website',
    label: 'Materials table',
    summary: 'Shows a page with common materials, their names in EN, DIN, AISI and JIS, density and typical use; your own price bands appear with their date.',
    edit: true,
  },
  'site.price_range': {
    group: 'website',
    label: 'Price range',
    summary: 'Shows visitors a rough price range for a part from your own rates, marked as not an offer, with a button to the exact quote.',
    edit: true,
    needs: [{ kind: 'table', table: 'public_estimate_rules', where: { unit: 'kg', is_active: true }, usable: 'price_rate', first: 'Enter your rates for the price range: at least one process with one material.' }],
  },
  'site.drawing_check': {
    group: 'website',
    label: 'Free drawing check',
    summary: 'Shows a page where visitors drop a part drawing and see at once what is missing on it and what may raise the price; from there they can ask for a quote.',
    edit: true,
    needs: [
      AI_ACCESS,
      { kind: 'env', names: ['PRIVATE_FILES'], first: 'Connect the private file storage.' },
      { kind: 'env', names: ['RESEND_API_KEY'], first: 'Connect the mail service that sends the result as a PDF.' },
      { kind: 'env', names: ['TURNSTILE_SECRET_KEY'], worker: 'site', first: 'Set up the check against robots for the website (Turnstile).' },
    ],
    settings: [
      { field: 'max_checks_per_ip_day', label: 'Checks per visitor and day', type: 'number', min: 0, max: 100, help: 'Counted per internet connection; a company often shares one. Without an entry: 5.' },
      { field: 'max_checks_per_day', label: 'Checks per day, all visitors', type: 'number', min: 0, max: 10_000, help: 'After that the page offers the normal quote form until midnight UTC. Without an entry: 100.' },
    ],
    cost: { agents: ['drawing_check'], default_cap_cents: 2000 },
  },
  'site.bend_data': {
    group: 'website',
    label: 'Bend data for CAD programs',
    summary: 'Shows a page with your own bending values and free downloads for SolidWorks, Inventor and FreeCAD, as a table and as a printable chart.',
    edit: true,
    needs: [{ kind: 'data_file', file: 'data/bend-rules.json', first: 'Send the bending values of your own test bends as a table; the file still holds examples.' }],
  },
  'site.replacement_parts': {
    group: 'website',
    label: 'Part no longer available?',
    summary: 'Shows a page where maintenance staff send photos of a broken part that nobody sells any more; the request reaches you marked as urgent.',
    edit: true,
  },
  'site.addin_handover': {
    group: 'website',
    label: 'Files from the Fusion add-in',
    summary: 'The Microns Hub add-in for Autodesk Fusion can send a part to the website; the quote form opens with the file attached.',
    edit: true,
    needs: [
      { kind: 'env', names: ['PRIVATE_FILES'], first: 'Connect the private file storage.' },
      { kind: 'env', names: ['TURNSTILE_SECRET_KEY'], worker: 'site', first: 'Set up the check against robots for the website (Turnstile); its key also protects the counting of uploads.' },
    ],
    settings: [
      { field: 'max_uploads_per_ip_day', label: 'Uploads per internet connection and day', type: 'number', min: 0, max: 200, help: 'A company often shares one connection. Without an entry: 20.' },
      { field: 'max_uploads_per_day', label: 'Uploads per day, all users', type: 'number', min: 0, max: 2_000, help: 'After that the add-in offers the normal quote form until midnight UTC. Without an entry: 200.' },
    ],
  },
  'site.ai_quote_tool': {
    group: 'website',
    label: 'Quote tool for AI assistants',
    summary: 'Lets AI assistants send you a quote request for their user, when the user agrees; every request waits for you, and the address gets no automatic mail.',
    edit: true,
    needs: [
      { kind: 'env', names: ['TURNSTILE_SECRET_KEY'], worker: 'site', first: 'Set up the check against robots for the website (Turnstile); its key also protects the counter per connection.' },
    ],
    settings: [
      { field: 'max_per_day', label: 'Requests per day', type: 'number', min: 0, max: 200, help: 'All assistants together; one internet connection can use half of it, because one AI service often sends for many people. After that the assistant is told to use the quote form until midnight UTC. Without an entry: 20.' },
    ],
  },
  'site.supplier_form': {
    group: 'website',
    label: 'Supplier enquiry form',
    summary: 'Shows a page, linked at the bottom of the website only, where a company can introduce itself as a supplier; you read the enquiries under Suppliers and nobody becomes a partner by itself.',
    edit: true,
    needs: [{ kind: 'env', names: ['TURNSTILE_SECRET_KEY'], worker: 'site', first: 'Set up the check against robots for the website (Turnstile).' }],
    settings: [
      { field: 'max_per_visitor_per_day', label: 'Enquiries per visitor and day', type: 'number', min: 0, max: 100, help: 'Counted per internet connection; a company often shares one. Without an entry: 3.' },
      { field: 'max_per_day', label: 'Enquiries per day, all visitors', type: 'number', min: 0, max: 1000, help: 'After that the form asks to try again the next day. Without an entry: 50.' },
    ],
  },
  'quote.nda': {
    group: 'quotes',
    label: 'Non-disclosure agreement before the upload',
    summary: 'Visitors can accept your non-disclosure agreement before they send files; they and you get a PDF copy by e-mail, and the request shows it.',
    edit: true,
    needs: [
      { kind: 'value', field: 'text_id', first: 'Approve the text of the agreement and enter its id.' },
      // The same form as NDA_TEXT_ID_RE (business/nda.ts); another id could be shown but never accepted.
      { kind: 'value_format', field: 'text_id', pattern: /^[a-z0-9][a-z0-9_-]{0,55}$/, first: 'The id may have only small letters, digits, _ and - (for example nda_v1). Ask for the text to be stored under such an id.' },
      { kind: 'value_row', field: 'text_id', table: 'nda_texts', column: 'text_id', where: { language: 'en' }, first: 'The approved text with this id is not stored yet.' },
      { kind: 'env', names: ['RESEND_API_KEY'], first: 'Connect the mail service that sends the copies.' },
      { kind: 'env', names: ['PRIVATE_FILES'], first: 'Connect the private file storage.' },
    ],
    settings: [
      { field: 'text_id', label: 'Id of the approved text', type: 'text', help: 'You get the id when your approved text has been stored: small letters, digits, _ and - only, for example nda_v1. A new wording gets a new id; earlier acceptances keep their text.' },
      { field: 'confidential_line', label: 'Show the confidentiality sentence', type: 'boolean', help: 'A public promise under the upload box and on the success page. Switch it on only after you confirmed it (FACTS.md F-20).' },
    ],
    public_values: ['confidential_line'],
  },
  'quote.quality_docs': {
    group: 'quotes',
    label: 'Quality documents with the parts',
    summary: 'Customers can tick the quality documents they need; each one becomes a priced line on the quote, and a partner sees which ones to supply.',
    edit: true,
    needs: [{ kind: 'value', field: 'documents', first: 'Tick the documents you can really supply (decision D-9).' }],
    settings: [
      {
        field: 'documents',
        label: 'Documents you can supply',
        type: 'list',
        options: QUALITY_DOCUMENTS,
        help: 'Tick only what you really hand over with an order. Prices: a pricing rule document_<name> in EUR per order, or typed when you approve the quote.',
      },
    ],
    public_values: ['documents'],
  },
  'portal.customer_area': {
    group: 'portal',
    label: 'Order status, parts and reorder',
    summary: 'Signed-in customers see the steps of their orders, the photos you release and all their parts, and can ask for the same order again.',
    edit: true,
  },
  'portal.po_terms': {
    group: 'portal',
    label: 'Pay by invoice against a purchase order',
    summary: 'Customers you allowed on their request page can accept a quote with their own purchase order number and pay the invoice later; everybody else pays as today.',
    edit: true,
    needs: [
      { kind: 'value', field: 'payment_days', first: 'Enter the payment term in days, and ask your accountant first how these invoices are issued.' },
      { kind: 'env', names: ['PRIVATE_FILES'], first: 'Connect the private file storage.' },
    ],
    settings: [{ field: 'payment_days', label: 'Payment term in days', type: 'number', min: 1, max: 180, help: 'Days after the invoice. The customer sees it before he accepts; an accepted order keeps the term it was accepted with.' }],
  },
  'portal.vat_check': {
    group: 'portal',
    label: 'Check of EU VAT numbers',
    summary: 'When a customer accepts a quote, his VAT number is looked up in the EU register (VIES); he is asked to check a wrong one, you see the result on the order, and no price or VAT rate changes.',
    edit: true,
    needs: [{ kind: 'value_format', field: 'own_vat_number', pattern: /^[A-Z]{2}[A-Z0-9]{2,12}$/, first: 'Write your own VAT number with its two letters and without spaces (Greece: EL), or leave the field empty.' }],
    settings: [{ field: 'own_vat_number', label: 'Your own VAT number (optional)', type: 'text', help: 'With it the register gives a consultation number for every check, which proves the date of the check. Ask your accountant whether you need it.' }],
  },
  'quote.target_price': {
    group: 'quotes',
    label: 'Target price on the quote form',
    summary: 'Customers can say which price they hope for; you see it in the new-request message and on the request page, and no price is calculated from it.',
    edit: true,
  },
  'portal.quote_share': {
    group: 'portal',
    label: 'Share a quote with a colleague',
    summary: 'A customer can make a link that shows one quote with its prices to a colleague without signing in; the colleague cannot accept or change anything.',
    edit: true,
  },
  'portal.design_office': {
    group: 'portal',
    label: 'Design offices',
    summary: 'Shows a page where engineering and design offices can apply; an office you approve can group its requests by client in the portal, download a quote PDF to pass on and share a quote by link.',
    edit: true,
    settings: [
      { field: 'max_per_visitor_per_day', label: 'Applications per visitor and day', type: 'number', min: 0, max: 20, help: 'Without an entry: 3.' },
      { field: 'max_per_day', label: 'Applications a day', type: 'number', min: 0, max: 500, help: 'Without an entry: 50.' },
    ],
  },
  'mcp.remote': {
    group: 'reports',
    label: 'Access for AI assistants',
    summary: 'Lets your own AI assistant read requests, orders and stock after you sign in; "Writes" also lets it change them.',
    edit: true,
    needs: [{ kind: 'env', names: ['ACCESS_TEAM_DOMAIN', 'MCP_ACCESS_AUD', 'MCP_HOSTNAME', 'MCP_RATE_LIMIT'], first: 'Set up the sign-in in front of the assistant address.' }],
  },
  'seo.strict_404': {
    group: 'infrastructure',
    label: 'Real "page not found" answers',
    summary: 'Search engines get a real "not found" answer for addresses that do not exist.',
    edit: false,
  },
  'api.forward_to_vercel': {
    group: 'infrastructure',
    label: 'Emergency way back to the old server',
    summary: 'Sends requests of the website to the old server again if the new one fails.',
    edit: false,
  },
} as const satisfies FlagRegistry;

/** Every flag key. */
export type FlagKey = keyof typeof FLAG_REGISTRY;

/** Keys a page may ask for: quote.*, site.* and portal.* entries of the list, and agents with public_state. */
export type SiteFlagKey = Extract<FlagKey, `quote.${string}` | `site.${string}` | `portal.${string}`>
  | { [K in FlagKey]: (typeof FLAG_REGISTRY)[K] extends { public_state: true } ? K : never }[FlagKey];

/** Field of `value` that holds the cap (US cents a month). A number >= 0 is the cap, null means no cap. */
export const CAP_FIELD = 'max_cost_cents_per_month';
/** Largest cap an admin can enter (10,000 USD): a typing mistake must not switch the cap off in effect. */
export const CAP_MAX_CENTS = 1_000_000;

const PUBLIC_KEY_RE = /^(quote|site|portal)\.[a-z0-9_]+(\.[a-z0-9_]+)*$/;

/** The entry of a key, or null for a key that is not in the list. */
export function flagSpec(key: string, registry: FlagRegistry = FLAG_REGISTRY): FlagSpec | null {
  return Object.prototype.hasOwnProperty.call(registry, key) ? registry[key] : null;
}

/** True when an admin may change the flag on the dashboard. */
export function isEditableFlag(key: string, registry: FlagRegistry = FLAG_REGISTRY): boolean {
  return flagSpec(key, registry)?.edit === true && !/^(seo|api)\./.test(key);
}

/** The keys whose state a page may read (quote.*, site.* and portal.*, and agents with public_state; none with `internal`), sorted. */
export function publicFlagKeys(registry: FlagRegistry = FLAG_REGISTRY): string[] {
  return Object.keys(registry).filter((key) => !registry[key].internal && (PUBLIC_KEY_RE.test(key) || (key.startsWith('agent.') && registry[key].public_state === true))).sort();
}

/** The monthly cap in US cents, or null for no cap: the value of the row, else the default of the list. */
export function monthlyCapCents(key: string, value: Readonly<Record<string, unknown>> | null | undefined, registry: FlagRegistry = FLAG_REGISTRY): number | null {
  const cost = flagSpec(key, registry)?.cost;
  if (!cost) return null;
  const own = value?.[CAP_FIELD];
  if (own === null) return null;
  return typeof own === 'number' && Number.isFinite(own) && own >= 0 ? own : cost.default_cap_cents;
}

/** True when a field a flag needs is filled in. */
export function isFieldSet(v: unknown): boolean {
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  return v === true || (typeof v === 'number' && Number.isFinite(v));
}

/** True when a need counts for this value (FlagNeed.when). */
export function needApplies(need: FlagNeed, value: Readonly<Record<string, unknown>>): boolean {
  if (!need.when) return true;
  const list = value[need.when.field];
  return list === need.when.includes || (Array.isArray(list) && list.includes(need.when.includes));
}

const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

/** A plain https address of a named host, without a user name in it. */
export function isHttpsUrl(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 500 || !/^https:\/\/[^\s"'<>\\]+$/.test(v)) return false;
  try {
    const url = new URL(v);
    return url.username === '' && url.password === '' && url.hostname.includes('.');
  } catch {
    return false;
  }
}

/** Why a value is not allowed for a setting, or null when it is. null (remove the field) is always allowed. */
export function settingProblem(setting: FlagSetting, v: unknown): string | null {
  if (v === null) return null;
  switch (setting.type) {
    case 'text':
      return typeof v === 'string' && v.trim() !== '' && v.length <= 500 ? null : 'a text of at most 500 characters';
    case 'email':
      return typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v) ? null : 'an e-mail address';
    case 'url':
      return isHttpsUrl(v) ? null : 'a web address that starts with https://';
    case 'number':
      return typeof v === 'number' && Number.isFinite(v) && v >= (setting.min ?? -Infinity) && v <= (setting.max ?? Infinity) ? null : 'a number in the allowed range';
    case 'boolean':
      return typeof v === 'boolean' ? null : 'yes or no';
    case 'choice':
      return typeof v === 'string' && (setting.options ?? []).includes(v) ? null : 'one of the listed choices';
    case 'list':
      return Array.isArray(v) && v.length <= 200 && v.every((x) => typeof x === 'string' && x.trim() !== '' && x.length <= 200 && (!setting.options || setting.options.includes(x)))
        ? null
        : 'a list of allowed entries';
  }
}

/** The settings an admin may change: those of the entry, and the cap for an agent that makes paid AI calls. */
export function editableSettings(key: string, registry: FlagRegistry = FLAG_REGISTRY): FlagSetting[] {
  const spec = flagSpec(key, registry);
  if (!spec) return [];
  const cap: FlagSetting[] = spec.cost ? [{ field: CAP_FIELD, label: 'Monthly AI cost cap (US cents)', type: 'number', min: 0, max: CAP_MAX_CENTS }] : [];
  return [...(spec.settings ?? []), ...cap];
}
