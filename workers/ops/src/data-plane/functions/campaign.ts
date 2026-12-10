// send-campaign (PHASE7_SPEC.md §4.11 row 23): a one-route Hono app around the unchanged handleSendCampaign of
// routes/marketing-send.ts, so supabase.functions.invoke('send-campaign') gets the answers of
// /api/marketing?action=send-campaign (202 {queued, run_id} included; src/utils/campaignSend.ts stays as it is).
//
// Rules
//   - Staff only: 401 {"error":"unauthorized"} without a session, 403 {"error":"forbidden"} for another signed-in
//     user (the route's own 403 body).
//   - The app's one middleware sets c.var.call to the OpsCall the site gate would build for that route: v 1, a new
//     requestId, endpoint 'marketing', action 'send-campaign', functionUrl = the request path and query, principal
//     {class: 'ADMIN' when the user holds the role admin, else 'STAFF', uid, email, roles}.
//   - The request (method and body) reaches the route unchanged; a throw of the route is passed on to the function
//     router (503), never answered 500 by Hono.

import { Hono } from 'hono';
import type { OpsCall } from '../../../../shared/src/http/rpc';
import type { OpsHono } from '../../env';
import { handleSendCampaign as frozenHandleSendCampaign } from '../../routes/marketing-send';
import { roleGate, type RoleGateBodies } from './auth-gate';
import type { FnContext, FnHandler } from './registry';

export const CAMPAIGN_BODIES: RoleGateBodies = Object.freeze({ unauthenticated: { error: 'unauthorized' }, forbidden: { error: 'forbidden' } });

export interface CampaignFnDeps {
  /** The route handler (default: handleSendCampaign of routes/marketing-send.ts). */
  handler?: typeof frozenHandleSendCampaign;
}

/** The OpsCall of the marketing send-campaign route for the function's signed-in staff user. */
export function campaignCall(request: Request, fc: FnContext): OpsCall {
  const url = new URL(request.url);
  const auth = fc.auth;
  const roles = auth ? [...auth.roles] : [];
  return {
    v: 1,
    requestId: fc.uuid(),
    endpoint: 'marketing',
    action: 'send-campaign',
    functionUrl: `${url.pathname}${url.search}`,
    principal: {
      class: roles.includes('admin') ? 'ADMIN' : 'STAFF',
      ...(auth?.uid ? { uid: auth.uid } : {}),
      ...(auth?.email ? { email: auth.email } : {}),
      roles,
    },
  };
}

export function createCampaignFunction(deps: CampaignFnDeps = {}): FnHandler {
  const handler = deps.handler ?? frozenHandleSendCampaign;
  const calls = new WeakMap<Request, OpsCall>();
  const app = new Hono<OpsHono>({ strict: false });
  app.use('*', async (c, next) => {
    const call = calls.get(c.req.raw);
    if (!call) throw new Error('send-campaign call missing');
    c.set('call', call);
    await next();
  });
  app.all('*', (c) => handler(c));
  app.onError((error) => {
    throw error;
  });

  return async (request, _rest, fc) => {
    const denied = roleGate(fc, 'STAFF', CAMPAIGN_BODIES);
    if (denied) return denied;
    calls.set(request, campaignCall(request, fc));
    return await app.fetch(request, fc.env, fc.ctx);
  };
}

/** /functions/v1/send-campaign (STAFF). */
export const sendCampaign: FnHandler = createCampaignFunction();
