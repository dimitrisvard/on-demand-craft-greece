// What the page Radar and the job lead-radar call things (roadmap WP 10.2, 10.3 and 10.8). Pure and without imports.

/** The sources of the radar: one entry here for the page, one in workers/ops/src/radar/sources.ts for the job. */
export const RADAR_SOURCES = {
  ted_awards: {
    label: 'Public contracts won',
    link: 'Open the notice',
    credit: 'Source: TED (Tenders Electronic Daily), European Union. Shortened and selected by us.',
  },
  grants: {
    label: 'EU research grants',
    link: 'Open the project',
    credit: 'Source: European Union, CORDIS, https://cordis.europa.eu, CC BY 4.0. Shortened and selected by us.',
  },
  fairs: {
    label: 'Trade fairs',
    link: 'Open the source',
    credit: 'Exhibitors: from the lists you imported.',
  },
  design_offices: {
    label: 'Design offices',
    link: 'Open the source',
    credit: 'Design offices: from the company data service (Apollo).',
  },
} as const satisfies Record<string, { label: string; link: string; credit: string }>;

export type RadarSourceKey = keyof typeof RADAR_SOURCES;
export const RADAR_SOURCE_KEYS = Object.keys(RADAR_SOURCES) as RadarSourceKey[];
export const isRadarSource = (v: unknown): v is RadarSourceKey => (RADAR_SOURCE_KEYS as readonly unknown[]).includes(v);

/** What is known of an exhibitor (is_builder), for the list of a fair. */
export const builderText = (v: unknown): string => (v === true || v === 1 ? 'Builds machines or equipment' : v === false || v === 0 ? 'No builder of machines' : 'Not known whether it builds machines');

export type RadarStatus = 'new' | 'filtered' | 'shortlisted' | 'drafted' | 'dropped';
export const RADAR_STATUS: Readonly<Record<RadarStatus, string>> = {
  new: 'Found',
  filtered: 'Left out',
  shortlisted: 'On the shortlist',
  drafted: 'Draft in Gmail',
  dropped: 'No draft',
};

/** Why a company was left out, waits or got no draft. */
const REASONS: Readonly<Record<string, string>> = {
  not_goods: 'the contract is not for goods',
  trader: 'sells, rents or services goods of others',
  branch: 'sales branch of a group',
  competitor: 'competitor, does our own trade for others',
  not_builder: 'no sign that it builds machines or equipment',
  fair_late: 'less than four weeks to the fair',
  size_open: 'waits, nobody knows its headcount yet',
  size_unknown: 'its headcount is not known',
  size: 'outside the size limits',
  industry: 'industry that buys no parts',
  country: 'country is not on the list',
  no_website: 'no website found',
  too_old: 'not picked within 30 days',
  expired: 'no draft was made within 30 days',
  on_shortlist: 'is on the shortlist already',
  customer: 'is a customer',
  request: 'has sent us a request',
  partner: 'is a production partner',
  contact: 'is in contact with us',
  unsubscribed: 'does not want mail',
  said_no: 'does not want mail',
  lead_closed: 'closed in the lead list',
  lead_contacted: 'already contacted',
  written_before: 'already written to',
  known: 'already written to, or tried before',
  no_name: 'the name cannot be used in a mail',
  no_page: 'its website could not be read',
  robots: 'its website does not allow reading',
  refused_us: 'its website refused us',
  no_text: 'its website says too little',
  no_address: 'no general address on its website',
  not_usable: 'nothing fitting to write about on its website',
  draft_refused: 'Gmail refused the draft',
};
export const radarReasonText = (code: string | null | undefined): string => (code && Object.keys(REASONS).includes(code) ? REASONS[code] : '');
