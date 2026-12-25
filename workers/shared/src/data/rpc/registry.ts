// Registry of the SQL functions re-implemented on D1 (PHASE7_SPEC.md §4.7, D7-8).
//
// Every live public function and every agent-layer function is either registered here or handled elsewhere: the
// policy helpers live in the policy context (§4.5), the trigger functions are hooks (hooks.ts), the auth.users trigger
// functions are sign-up hook S1 (auth/signup.ts), create_customer_from_rfq and handle_new_user are dropped, and
// increment_keyword_match_count / increment_analytics_opens are not registered (§4.7.2). Only the functions whose
// `callers` is not empty are callable through /rest/v1/rpc (§4.7.1); the others are service only.
//
// RPC bodies run with the service driver and enforce their own rules (§4.6.4); they read the caller from rc.ctx.

import type { DataEngine } from '../engine';
import type { AuthContext, ColumnKind, SqlDriver } from '../types';
import type { RpcEffect } from '../../business/events';
import { agentCostsSince } from './agent-costs';
import { agentRunBegin, agentRunClaimApproval } from './agent-runs';
import { enqueueNextArticle, getNextQueueJob, markQueueJobCompleted, markQueueJobFailed } from './article-queue';
import { addinHandoverBegin, addinHandoverCleanup, addinHandoverOpen } from './addin-handover';
import { chatCleanup, chatTurnBegin } from './chat';
import { createReorderRfq, partFilesUnhashed } from './customer-area';
import { phoneCallBegin, phoneCleanup, phoneLinkClaim } from './phone';
import { phoneWebClaim, phoneWebGrant } from './phone-web';
import { drawingCheckBegin, drawingCheckCleanup, drawingCheckMailBegin } from './drawing-check';
import { createEmailRfq } from './email-rfq';
import {
  featureFlagsKvKey,
  featureFlagsKvValue,
  featureFlagsMarkSynced,
  featureFlagsSeedFromKv,
  featureFlagsSyncBatch,
} from './feature-flags';
import { myRfqIds } from './my-rfq-ids';
import { completeNestingSession } from './nesting';
import { createOrderFromQuote } from './order-from-quote';
import { nextPoNumber } from './po-number';
import { createPublicRfq } from './public-rfq';
import { purchaseCleanup } from './purchase-terms';
import { orderCreateFromRfq, quoteAccept } from './quote-accept';
import { myQuoteOffer, quoteDecline } from './portal-quote';
import { designOfficeApply, designOfficeCleanup, designOfficeConnect, designOfficeQuote } from './design-office';
import { quoteShareCreate, quoteShareOpen, quoteShareRevoke, quoteShareState } from './quote-share';
import { agentRetentionPurge } from './retention';
import { agentStaffForEmail } from './staff-for-email';
import { stockCommit, stockHold, stockRelease } from './stock-holds';
import { supplierApply, supplierCleanup, supplierMakePartner } from './supplier-enquiry';
import { getStockSummary, selectStockForSession } from './stock-summary';

export type RpcResultKind = 'rows' | 'scalar' | 'scalars' | 'json' | 'void';

export interface RpcContext {
  driver: SqlDriver;
  engine: DataEngine;
  ctx: AuthContext;
  now: Date;
  uuid(): string;
  /** Reports something the host stores after the call succeeded (attribution, business event). Call it after the
   *  write is committed, with plain data; it never throws and a call that fails reports nothing. */
  effect?(e: RpcEffect): void;
}

export interface RpcSpec {
  name: string;
  args: Readonly<Record<string, { kind: ColumnKind | 'json_object'; required: boolean }>>;
  result: RpcResultKind;
  /** Who may call it through /rest/v1/rpc; [] = service only. */
  callers: ReadonlyArray<'anon' | 'signed_in'>;
  run(args: Record<string, unknown>, rc: RpcContext): Promise<unknown>;
}

/** A function's own failure (default 400 P0001-style), answered with its code, message and details. */
export { RpcError } from './util';

const ALL: readonly RpcSpec[] = [
  // §4.7.1: callable through /rest/v1/rpc
  createPublicRfq,
  nextPoNumber,
  myRfqIds,
  // Rebuild Phase 1: quote acceptance and staff order creation decided on the server
  quoteAccept,
  orderCreateFromRfq,
  // Rebuild Phase 5: customer portal (decline a quote, read the e-mailed offer's dates)
  quoteDecline,
  myQuoteOffer,
  // Roadmap WP 9.4: the read-only link to a quote (quote_share_open is service only)
  quoteShareState,
  quoteShareCreate,
  quoteShareRevoke,
  quoteShareOpen,
  // §4.7.2: live functions (service only)
  completeNestingSession,
  enqueueNextArticle,
  getNextQueueJob,
  getStockSummary,
  markQueueJobCompleted,
  markQueueJobFailed,
  selectStockForSession,
  // §4.7.2: agent-layer functions (service only)
  agentRunBegin,
  agentRunClaimApproval,
  createEmailRfq,
  createOrderFromQuote,
  stockHold,
  stockCommit,
  stockRelease,
  agentCostsSince,
  agentRetentionPurge,
  // Roadmap WP 3.2: the website assistant (service only)
  chatTurnBegin,
  chatCleanup,
  phoneCallBegin,
  phoneCleanup,
  phoneLinkClaim,
  phoneWebClaim,
  phoneWebGrant,
  drawingCheckBegin,
  drawingCheckMailBegin,
  drawingCheckCleanup,
  // Roadmap WP 10.8: design offices (service only)
  designOfficeApply,
  designOfficeConnect,
  designOfficeQuote,
  designOfficeCleanup,
  // Roadmap WP 10.6: files from the Fusion add-in (service only)
  addinHandoverBegin,
  addinHandoverOpen,
  addinHandoverCleanup,
  // Roadmap WP 8.1: customer area of the portal (service only)
  createReorderRfq,
  partFilesUnhashed,
  purchaseCleanup,
  // Roadmap WP 9.5: the supplier enquiry form (service only)
  supplierApply,
  supplierMakePartner,
  supplierCleanup,
  agentStaffForEmail,
  featureFlagsKvKey,
  featureFlagsKvValue,
  featureFlagsSyncBatch,
  featureFlagsMarkSynced,
  featureFlagsSeedFromKv,
];

/** Every registered function by name. */
export const RPCS: Readonly<Record<string, RpcSpec>> = Object.freeze(Object.fromEntries(ALL.map((s) => [s.name, Object.freeze(s)])));
