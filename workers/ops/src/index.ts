// microns-ops entry module.
//
//   OpsApi (named entrypoint)      RPC target of the site's service binding OPS: handle(request, call); fetch(request)
//                                  serves the Phase 7 data plane (/rest/v1, /auth/v1, /storage/v1, /functions/v1);
//                                  quoteLink(input): the portal link of a quote mail (mail-out/quote-link.ts)
//   MailIngest (named entrypoint)  RPC target of the mail Worker's service binding OPS (Phase 4)
//   Workflows                      RfqIntakeWorkflow, QuoteWorkflow, PostOrderWorkflow (Phase 4);
//                                  ContentDailyWorkflow, SitemapWorkflow, OpsDigestWorkflow (Phase 5);
//                                  GscWeeklyWorkflow (roadmap WP 7.2), OutreachWorkflow (roadmap WP 6.2),
//                                  LeadRadarWorkflow (roadmap WP 10.2);
//                                  ProviderCheckWorkflow (roadmap WP 0, started by hand),
//                                  SiteAlertWorkflow (roadmap WP 1.6, started by a deploy whose site check failed)
//   Durable Objects                RfqThread, MaterialStock, CadRouter (Phase 4, migration tag v1);
//                                  SenderLimiter, CadContainer (Phase 5, migration tag v2);
//                                  PhoneCall (roadmap WP 5.1, migration tag v3)
//   ContainerProxy                 outbound interception of CadContainer (Phase 5), re-exported from the single
//                                  '@cloudflare/containers' copy that src/cad-container/cad-container.ts imports
//   default export                 fetch: the MCP host (MCP_HOSTNAME) -> remote MCP; the host of the telephone service
//                                  (VOICE_HOSTNAME, roadmap WP 5.1) -> src/phone/handler.ts; every other request, and a call
//                                  without arguments, answers 404 with no body. queue: dispatch by queue name and
//                                  message envelope. scheduled: dispatch by cron expression.
//
// Rules for handle()
//   - The call must be a version 1 OpsCall with a function URL that is a path ("/…"), a known principal class and
//     string endpoint, action and requestId; anything else answers 500 text/plain. A breaking change of the call
//     shape adds a new version number, and this Worker accepts both versions for one release.
//   - The principal is taken from the call only; no request header can supply or change it.
//   - The request is re-addressed to the function URL (so the app routes on the function path, rewrite merged)
//     and its call is registered for the app's middleware.
//
// Rules for queue()
//   - "cad-jobs" -> cadJobsConsumer; "agent-events" -> agentEventsConsumer.
//   - Phase 5: "translations" -> translationsConsumer; "outbound-mail" -> outboundMailConsumer.
//   - "scrapes" (and any other queue): a non-empty batch whose every message has a Phase 5 kind (P5_SCRAPE_KINDS) ->
//     scrapesP5Consumer (Phase 5, checked first); else a non-empty batch whose every message is a
//     DirectoryScanMessage -> directoryScanConsumer, or a ScoreLeadMessage -> scoreLeadConsumer; otherwise the Phase 2 scrapesConsumer, unchanged (batches hold
//     one message).
//
// Rules for scheduled()
//   - '* * * * *' -> flagsSyncTick, then (Phase 5) runSchedule(env, scheduledTime), the schedule table of the
//     consolidated jobs; the 10-minute cron -> dispatcherTick. Each job runs in its own ctx.waitUntil and a failure is
//     logged with the job name; one job never stops another. An unknown expression is logged only.

import { WorkerEntrypoint } from 'cloudflare:workers';
import { describeError } from '../../shared/src/compat/vercel-node';
import type { OpsApiRpc, OpsCall, PrincipalClass, QuoteLinkInput } from '../../shared/src/http/rpc';
import { textResponse } from '../../shared/src/http/json';
import { formatLogLine } from '../../shared/src/http/log';
import { AUTH_PREFIX, FUNCTIONS_PREFIX, REST_PREFIX, STORAGE_PREFIX, T2_ADMIN_PATH } from '../../shared/src/data/constants';
import { d1Driver } from '../../shared/src/data/driver';
import { app, registerCall } from './app';
import { dispatcherTick } from './cron/dispatcher';
import { flagsSyncTick } from './cron/flags-sync';
import { runSchedule } from './cron/run-schedule';
import { LOG_PREFIX, type OpsEnv } from './env';
import { handleDataPlane } from './data-plane/app';
import { installOpsData } from './data-plane/inprocess';
import { quoteLink } from './mail-out/quote-link';
import { handleMcp } from './mcp/index';
import { handleVoice, isVoiceRequest } from './phone/handler';
import { installLegacyNotices } from './notify/legacy';
import { agentEventsConsumer } from './queues/agent-events';
import { cadJobsConsumer } from './queues/cad-jobs';
import { scoreLeadConsumer } from './enrichment/leads';
import { directoryScanConsumer } from './queues/directory-scan';
import {
  isDirectoryScanMessage,
  isScoreLeadMessage,
  P5_SCRAPE_KINDS,
  type AgentEventV1,
  type CadJobMessageV1,
  type DirectoryScanMessage,
  type OutboundMailV1,
  type ScoreLeadMessage,
  type ScrapeMessage,
  type TranslationMessageV1,
} from './queues/messages';
import { outboundMailConsumer } from './queues/outbound-mail';
import { scrapesConsumer } from './queues/scrapes';
import { scrapesP5Consumer } from './queues/scrapes-p5';
import { translationsConsumer } from './queues/translations';

export { MailIngest } from './entrypoints/mail-ingest';
export { RfqIntakeWorkflow } from './workflows/rfq-intake';
export { QuoteWorkflow } from './workflows/quote';
export { PostOrderWorkflow } from './workflows/post-order';
export { RfqThread } from './do/rfq-thread';
export { MaterialStock } from './do/material-stock';
export { CadRouter } from './do/cad-router';
// Phase 5
export { ContentDailyWorkflow } from './workflows/content-daily';
export { SitemapWorkflow } from './workflows/sitemap';
export { ContentLinksWorkflow } from './workflows/content-links';
export { SiteIndexWorkflow } from './workflows/site-index';
export { OpsDigestWorkflow } from './workflows/ops-digest';
export { GscWeeklyWorkflow } from './workflows/gsc-weekly';
export { OutreachWorkflow } from './workflows/outreach';
export { LeadRadarWorkflow } from './workflows/lead-radar';
export { ProviderCheckWorkflow } from './workflows/provider-check';
export { SiteAlertWorkflow } from './workflows/site-alert';
export { SenderLimiter } from './do/sender-limiter';
export { PhoneCall } from './do/phone-call';
export { CadContainer } from './cad-container/cad-container';
export { ContainerProxy } from '@cloudflare/containers';

const PRINCIPAL_CLASSES: ReadonlySet<PrincipalClass> = new Set(['ANON', 'CUSTOMER', 'PARTNER', 'STAFF', 'ADMIN', 'MACHINE']);

// Phase 7 (D7-5, F7-3): requests of server code to the in-process or the legacy data origin are answered in-process
// by the data-plane app (no-op outside workerd; the env is read lazily per call).
installOpsData();
// Roadmap WP 1.4: the alerts of the api/*.js handlers go through notify().
installLegacyNotices();

/** The prefixes OpsApi.fetch hands to the data-plane app (F7-1; /realtime/v1 is served by the site, F7-2). */
const OPS_DATA_PREFIXES: readonly string[] = [REST_PREFIX, AUTH_PREFIX, STORAGE_PREFIX, FUNCTIONS_PREFIX];

// Cron expressions of wrangler.jsonc triggers.crons. Not exported: the runtime accepts only classes, functions and
// handler objects as named exports of the entry module.
const CRON_EVERY_MINUTE = '* * * * *';
const CRON_EVERY_10_MINUTES = '*/10 * * * *';

/** Why `call` is not an acceptable OpsCall, or null when it is. */
export function invalidCallReason(call: unknown): string | null {
  if (typeof call !== 'object' || call === null) return 'missing call';
  const c = call as Partial<Record<keyof OpsCall, unknown>>;
  if (c.v !== 1) return 'unsupported call version';
  if (typeof c.functionUrl !== 'string' || !c.functionUrl.startsWith('/') || c.functionUrl.startsWith('//')) return 'invalid functionUrl';
  if (typeof c.endpoint !== 'string' || typeof c.action !== 'string' || typeof c.requestId !== 'string') return 'invalid call fields';
  const principal = c.principal as { class?: unknown } | null | undefined;
  if (typeof principal !== 'object' || principal === null || !PRINCIPAL_CLASSES.has(principal.class as PrincipalClass)) return 'invalid principal';
  return null;
}

export class OpsApi extends WorkerEntrypoint<OpsEnv> implements OpsApiRpc {
  /** The data plane for its prefixes (F7-1); any other request, and a call without a request, answers 404 with no body. */
  async fetch(request?: Request): Promise<Response> {
    if (request && isDataPlaneRequest(request)) return handleDataPlane(request, this.env, this.ctx);
    return new Response(null, { status: 404 });
  }

  async handle(request: Request, call: OpsCall): Promise<Response> {
    const invalid = invalidCallReason(call);
    if (invalid !== null) {
      console.error(formatLogLine(LOG_PREFIX, 'rpc call rejected', { reason: invalid }));
      return textResponse(500, 'Internal Server Error');
    }
    const inner = new Request(new URL(call.functionUrl, request.url), request);
    registerCall(inner, call);
    return app.fetch(inner, this.env, this.ctx);
  }

  async quoteLink(input: QuoteLinkInput): Promise<string | null> {
    const { DB } = this.env as { DB?: D1Database };
    return DB ? quoteLink({ env: this.env, driver: d1Driver(DB) }, input) : null;
  }
}

/** True for a request to /rest/v1, /auth/v1, /storage/v1, /functions/v1 (or the T2-only /__t2/data, guarded in the app). */
function isDataPlaneRequest(request: Request): boolean {
  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return false;
  }
  return OPS_DATA_PREFIXES.some((p) => pathname.startsWith(p)) || pathname === T2_ADMIN_PATH;
}

/** True when the request is addressed to the remote MCP host. */
function isMcpRequest(req: Request, env: OpsEnv): boolean {
  if (!env.MCP_HOSTNAME) return false;
  let hostname: string;
  try {
    hostname = new URL(req.url).hostname;
  } catch {
    return false;
  }
  return hostname === env.MCP_HOSTNAME;
}

/** Runs one scheduled job; a failure is logged with the job name and never rethrown. */
async function runJob(job: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'cron job failed', { job }), describeError(error));
  }
}

/** True when the body is an object whose kind is one of the Phase 5 scrapes kinds (validated by the consumer). */
function hasP5ScrapeKind(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) return false;
  const kind = (body as { kind?: unknown }).kind;
  return typeof kind === 'string' && (P5_SCRAPE_KINDS as readonly string[]).includes(kind);
}

async function fetchHandler(req?: Request, env?: OpsEnv, ctx?: ExecutionContext): Promise<Response> {
  if (req && env && ctx && isMcpRequest(req, env)) return handleMcp(req, env, ctx);
  if (req && env && ctx && isVoiceRequest(req, env)) return handleVoice(req, env, ctx);
  return new Response(null, { status: 404 });
}

async function queueHandler(batch: MessageBatch<unknown>, env: OpsEnv, ctx: ExecutionContext): Promise<void> {
  switch (batch.queue) {
    case 'cad-jobs':
      return cadJobsConsumer(batch as MessageBatch<CadJobMessageV1>, env, ctx);
    case 'agent-events':
      return agentEventsConsumer(batch as MessageBatch<AgentEventV1>, env, ctx);
    case 'translations':
      return translationsConsumer(batch as MessageBatch<TranslationMessageV1>, env, ctx);
    case 'outbound-mail':
      return outboundMailConsumer(batch as MessageBatch<OutboundMailV1>, env, ctx);
    default:
      if (batch.messages.length > 0 && batch.messages.every((message) => hasP5ScrapeKind(message.body))) {
        return scrapesP5Consumer(batch, env, ctx);
      }
      if (batch.messages.length > 0 && batch.messages.every((message) => isDirectoryScanMessage(message.body))) {
        return directoryScanConsumer(batch as MessageBatch<DirectoryScanMessage>, env, ctx);
      }
      if (batch.messages.length > 0 && batch.messages.every((message) => isScoreLeadMessage(message.body))) {
        return scoreLeadConsumer(batch as MessageBatch<ScoreLeadMessage>, env, ctx);
      }
      return scrapesConsumer(batch as MessageBatch<ScrapeMessage>, env, ctx);
  }
}

async function scheduledHandler(controller: ScheduledController, env: OpsEnv, ctx: ExecutionContext): Promise<void> {
  switch (controller.cron) {
    case CRON_EVERY_MINUTE:
      ctx.waitUntil(runJob('flags-sync', () => flagsSyncTick(env, controller)));
      ctx.waitUntil(runJob('schedule', () => runSchedule(env, controller.scheduledTime)));
      return;
    case CRON_EVERY_10_MINUTES:
      ctx.waitUntil(runJob('dispatcher', () => dispatcherTick(env, controller)));
      return;
    default:
      console.error(formatLogLine(LOG_PREFIX, 'cron without a handler', { cron: controller.cron }));
  }
}

export default {
  fetch: fetchHandler,
  queue: queueHandler,
  scheduled: scheduledHandler,
} satisfies ExportedHandler<OpsEnv>;
