// RPC contract between microns-site and microns-ops (service binding OPS, named entrypoint OpsApi).
// The site resolves the endpoint and action, verifies the caller and sends the result in `call`; the verified
// principal and the function URL travel only in `call`, never in request headers, so a client cannot supply them.
// A breaking change adds a new version number (`v`), and ops accepts both versions for one release.

export type EndpointId =
  | 'emails' | 's3' | 'marketing' | 'notifications' | 'gsc' | 'tenders' | 'tender-scan'
  | 'funded-startups' | 'scrape-website' | 'scrape-company-profile' | 'scan-directory'
  // Phase 4: /api/agent/* (decision, status, flag, start, file), served by microns-ops.
  | 'agent'
  // Phase 5: /api/cad/<token>/flat-pattern (CAD compat path of the untouched edge functions), served by microns-ops.
  | 'cad-compat'
  // /api/chat (roadmap WP 3.2, website assistant), sent by workers/site/src/api/chat.ts, never by the API router.
  | 'chat'
  // /api/call (roadmap WP 5.2, call button), sent by workers/site/src/api/call.ts only.
  | 'call'
  // /api/drawing-check (roadmap WP 10.1), sent by workers/site/src/api/drawing-check.ts, never by the API router.
  | 'drawing-check'
  // /api/bend-data (roadmap WP 10.5): the PDF chart, asked for by workers/site/src/bend-data.ts, never by the API router.
  | 'bend-data'
  // /api/design-office (roadmap WP 10.8), sent by workers/site/src/api/design-office.ts, never by the API router.
  | 'design-office'
  // /api/addin-handover (roadmap WP 10.6), sent by workers/site/src/api/addin-handover.ts, never by the API router.
  | 'addin-handover'
  // The public MCP endpoint (roadmap WP 9.2), sent by workers/site/src/api/assistant-mcp.ts, never by the API router.
  | 'assistant-quote'
  // /api/supplier-enquiry (roadmap WP 9.5), sent by workers/site/src/api/supplier-enquiry.ts, never by the API router.
  | 'supplier-enquiry';

/** Set by ops on the authorize answer, read by the site gate at the callback. */
export const GOOGLE_CONNECT_COOKIE = '__Host-mh-google-connect';

export type PrincipalClass = 'ANON' | 'CUSTOMER' | 'PARTNER' | 'STAFF' | 'ADMIN' | 'MACHINE';

export interface Principal {
  /** Highest class: ADMIN > STAFF > PARTNER > CUSTOMER; ADMIN implies STAFF. */
  class: PrincipalClass;
  /** Supabase user id. */
  uid?: string;
  /** Supabase user e-mail address; never logged. */
  email?: string;
  /** user_roles.role values as read (array). */
  roles?: string[];
  /** MACHINE only: the machine caller's name ('telegram' = the approval relay, Phase 4; 'cad-compat' = the CAD
   *  compat path, Phase 5). */
  machine?: 'collector' | 'mcp' | 'telegram' | 'cad-compat';
}

export interface OpsCall {
  v: 1;
  /** crypto.randomUUID(), logged by both Workers. */
  requestId: string;
  endpoint: EndpointId;
  /** Normalised action; a value starting with '#' is a sentinel that the handler answers itself, ungated. */
  action: string;
  /** Path + query the handler sees (rewrite merged). */
  functionUrl: string;
  principal: Principal;
  /** marketing google-auth authorize only: origin of the request URL, validated by the site gate. */
  openerOrigin?: string;
  /** marketing google-auth callback only: the one-time value of the browser that started the sign-in (cookie
   *  GOOGLE_CONNECT_COOKIE), as opaque text. No other cookie ever reaches ops. */
  oauthBinding?: string;
  /** agent flag and flags only: which of the names that the flag list looks for on microns-site (FlagNeed worker
   *  'site') are set there. Names only, never values. */
  siteNames?: string[];
  /** chat, call, design-office and supplier-enquiry only. ipKey: keyed hash of the visitor's network address and the day, never the address itself. verified:
   *  the Turnstile check of this request passed. */
  chat?: { ipKey: string; verified: boolean };
  /** drawing-check only. ipKey as for chat; the site has passed the Turnstile check before it calls. country: two-letter
   *  country of the visitor (request.cf.country), for a consent. */
  drawingCheck?: { ipKey: string; country: string | null };
  /** addin-handover only. ipKey as for chat. */
  addinHandover?: { ipKey: string };
  /** assistant-quote only. ipKey as for chat: of the caller, which is usually a server of the AI service. */
  assistantQuote?: { ipKey: string };
}

/** What a quote mail knows of the request (OpsApi.quoteLink). language: the stored one of the request; unknown = English. */
export interface QuoteLinkInput { rfq_number: string; email: string; language: string | null }

export interface OpsApiRpc {
  handle(request: Request, call: OpsCall): Promise<Response>;
  /**
   * The portal link for a quote mail (workers/ops/src/mail-out/quote-link.ts), or null = the mail goes out without one.
   * Called by workers/site/src/api/emails.ts only, after the gate of the action rfq-pdf. A method of its own instead of an
   * action of handle(), so that no request from outside can ever be routed to it: the answer signs a customer in.
   */
  quoteLink?(input: QuoteLinkInput): Promise<string | null>;
}
