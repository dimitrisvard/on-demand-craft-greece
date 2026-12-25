// How the notification mail of each marketplace is laid out (roadmap WP 6.1). parse.ts reads every marketplace with the
// same code; only these entries differ. A second source needs its own entry, nothing else in the parser.
//
// status 'assumed': no real mail was available and the layout is not published (searched on 24 December 2026; Techpilot
// only says that suppliers are told about matching requests by e-mail). The words below are a guess at a common form,
// one "Label: value" per line, each request starting with its number, in English or German. When the first real mail
// ends as "not readable" in the RFQ inbox, change the entry, add the mail (made anonymous) as a fixture in
// workers/ops/test/fixtures/marketplace/ and set the status to 'verified'.

import type { MarketplaceKey, PlatformFact } from '../../../shared/src/business/marketplaces';

export type LayoutField = 'number' | 'title' | PlatformFact;

export interface MailLayout {
  status: 'assumed' | 'verified';
  /** The words before the colon, lower case, without a trailing dot. 'number' starts a new request. */
  labels: Readonly<Record<LayoutField, readonly string[]>>;
}

export const LAYOUTS: Readonly<Record<MarketplaceKey, MailLayout>> = {
  techpilot: {
    status: 'assumed',
    labels: {
      number: ['request no', 'request number', 'request id', 'rfq no', 'rfq number', 'rfq', 'enquiry no', 'enquiry number', 'inquiry no', 'inquiry number', 'anfrage-nr', 'anfragenr', 'anfragenummer', 'anfrage nr'],
      title: ['title', 'subject', 'description', 'part', 'titel', 'bezeichnung', 'betreff', 'teil'],
      process: ['process', 'technology', 'manufacturing process', 'verfahren', 'fertigungsverfahren', 'technologie'],
      material: ['material', 'werkstoff'],
      quantity: ['quantity', 'qty', 'quantities', 'menge', 'stückzahl', 'losgröße'],
      dimensions: ['dimensions', 'size', 'part size', 'abmessungen', 'maße', 'größe'],
      tolerance: ['tolerance', 'tolerances', 'toleranz', 'toleranzen'],
      drawing: ['drawing', 'drawings', 'attachments', 'zeichnung', 'zeichnungen', 'anlagen'],
      country: ['country', 'buyer country', 'delivery country', 'land', 'lieferland'],
      deadline: ['deadline', 'offer deadline', 'quote by', 'closing date', 'angebotsfrist', 'abgabefrist', 'frist', 'angebot bis'],
    },
  },
};
