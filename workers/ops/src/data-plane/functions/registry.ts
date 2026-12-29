// Registry of the routed function names (PHASE7_SPEC.md §4.11, D7-11).
//
// Rules
//   - FUNCTIONS holds exactly the 17 routed names of §4.11 (WP7-8a: rows 7, 9, 11, 16, 17, 18, 22, 23, 32; WP7-8b:
//     rows 5, 6, 10, 28, 29, 30, 33, 34); telegram-leads-bot and telegram-tenders-bot share one handler (F7-25).
//   - DROPPED_FUNCTIONS lists the 17 names that are not ported; they are not in FUNCTIONS, so the router answers
//     them 404 like any unknown name (F7-23).
//   - Handlers never import a runtime value from this module (it imports every handler module).
// Wave-0 contract (WP7-0): FnContext and FnHandler are frozen (G7-10, BA7-2).

import type { DataEngine } from '../../../../shared/src/data/engine';
import type { AuthContext, DataPrincipal, SessionChecker, SqlDriver } from '../../../../shared/src/data/types';
import type { DataPlaneEnv } from '../env';
import { articleReview } from './article-review';
import { caseStudy } from './case-study';
import { extractFlatPattern, generateManufacturingPdf } from './cad';
import { sendCampaign } from './campaign';
import { hnCollector, redditCollector } from './collectors';
import { fixArticleLinks, generateDailyArticle, generateSitemap, saveArticle, translateArticle } from './content';
import { customerArea } from './customer-area';
import { designOffice } from './design-office';
import { designOfficeReview } from './design-office-review';
import { leadsApi } from './leads';
import { orderReview } from './order-review';
import { orderUpdates } from './order-updates';
import { purchaseTerms } from './purchase-terms';
import { createPartnerAuthUser, updatePartnerPassword } from './partner-auth';
import { rfqUploads } from './rfq-uploads';
import { sendUserEmail } from './send-user-email';
import { postToSocialMedia } from './social';
import { supplierEnquiries } from './supplier-enquiries';
import { telegramBot } from './telegram';
import { xometryReview } from './xometry-review';

/**
 * Built per request by the data-plane app (WP7-7). BA7-2 adds `driver`, `sessions`, `now` and `uuid` to the §4.11
 * fields: the app passes the driver its engine runs on, its one per-isolate SessionChecker (the same checker it hands
 * handleAuth and resolvePrincipal, §4.9.6) and the clock and id source it hands handleAuth. A handler that needs the
 * auth core builds it from these (`{ db: fc.driver, now: fc.now, uuid: fc.uuid, sessions: fc.sessions }`, §4.9.5),
 * so a revocation by setPassword() reaches the checker that resolves principals in this isolate at once. Handlers
 * never build a second d1SessionChecker.
 */
export interface FnContext {
  env: DataPlaneEnv;
  ctx: ExecutionContext;
  principal: DataPrincipal;
  auth: AuthContext | null;
  engine: DataEngine;
  driver: SqlDriver;
  sessions: SessionChecker;
  now(): Date;
  uuid(): string;
}

/** `rest` is the path after /functions/v1/<name> ('' or '/…'). */
export type FnHandler = (request: Request, rest: string, fc: FnContext) => Promise<Response>;

/** The 17 routed names of §4.11, plus save-article (SEO work order 2026-12-15), article-review (roadmap WP 7.1) and
 * order-updates and order-review (roadmap WP 4.4 and 7.5; 404 like an unknown name while agent.order_updates is off, except that
 * order-updates tells signed-in staff and partners that it is off) and case-study (roadmap WP 7.4, staff only)
 * and customer-area (roadmap WP 8.1; 404 while portal.customer_area is off)
 * and purchase-terms (roadmap WP 8.2), supplier-enquiries (roadmap WP 9.5, staff only), design-office (roadmap
 * WP 10.8; 404 while portal.design_office is off), design-office-review (staff only) and rfq-uploads (the upload page of the quote
 * form, open to every visitor); the 17 dropped names answer 404. */
export const FUNCTIONS: Readonly<Record<string, FnHandler>> = Object.freeze({
  'article-review': articleReview,
  'case-study': caseStudy,
  'create-partner-auth-user': createPartnerAuthUser,
  'customer-area': customerArea,
  'design-office': designOffice,
  'design-office-review': designOfficeReview,
  'extract-flat-pattern': extractFlatPattern,
  'fix-article-links': fixArticleLinks,
  'generate-daily-article': generateDailyArticle,
  'generate-manufacturing-pdf': generateManufacturingPdf,
  'generate-sitemap': generateSitemap,
  'hn-collector': hnCollector,
  'leads-api': leadsApi,
  'order-review': orderReview,
  'order-updates': orderUpdates,
  'post-to-social-media': postToSocialMedia,
  'purchase-terms': purchaseTerms,
  'reddit-collector': redditCollector,
  'rfq-uploads': rfqUploads,
  'save-article': saveArticle,
  'send-campaign': sendCampaign,
  'send-user-email': sendUserEmail,
  'supplier-enquiries': supplierEnquiries,
  'telegram-leads-bot': telegramBot,
  'telegram-tenders-bot': telegramBot,
  'translate-article': translateArticle,
  'update-partner-password': updatePartnerPassword,
  'xometry-review': xometryReview,
});

/** The 17 function names of §4.11 that are dropped (rows 1-4, 8, 12-15, 19-21, 24-27, 31); they answer 404. */
export const DROPPED_FUNCTIONS: readonly string[] = Object.freeze([
  'admin-update-partner-password',
  'auto-translate-articles',
  'auto-update-sitemap',
  'check-replies',
  'fix-broken-tables',
  'gsc-index-url',
  'gsc-inspect-url',
  'gsc-performance',
  'gsc-sitemap-sync',
  'process-article-queue',
  'process-followups',
  'process-warmup',
  'send-confirmation-email',
  'send-internal-rfq-notification-email',
  'send-notification-email',
  'send-rfq-confirmation-email',
  'tender-collector',
]);
