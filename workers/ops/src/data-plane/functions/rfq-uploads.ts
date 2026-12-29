// POST /functions/v1/rfq-uploads {rfq_id}: the upload page of a new request says that no more files follow, because the visitor
// goes on without those that failed. The mails of the request then go out at once and name what is missing, instead of
// after the wait of rfq-notify-wait.ts.
//
// Rules
//   - Open to everybody, like the form: it only brings forward mails that go out anyway, once per request. A request that does
//     not wait for files is not touched.
//   - The same answer for every id, before anything is looked up. The id is random and known to the sender of the request.

import { jsonResponse } from '../../../../shared/src/http/json';
import { resendMailer } from '../../mail-out/resend';
import { uploadsEnded } from '../rfq-notify-wait';
import { callDb, readJsonObject, UUID_PATTERN } from './auth-gate';
import type { FnContext } from './registry';

export async function rfqUploads(request: Request, rest: string, fc: FnContext): Promise<Response> {
  if (rest) return jsonResponse(404, { error: 'not_found' });
  if (request.method !== 'POST') return jsonResponse(405, { error: 'method_not_allowed' });
  const body = await readJsonObject(request, 1024);
  const id = body.ok ? body.value.rfq_id : null;
  if (typeof id !== 'string' || !UUID_PATTERN.test(id)) return jsonResponse(400, { error: 'invalid_request' });
  const mailer = resendMailer({ apiKey: fc.env.RESEND_API_KEY, baseUrl: fc.env.RESEND_API_BASE });
  fc.ctx.waitUntil(uploadsEnded({ env: fc.env, driver: fc.driver, db: callDb(fc), mailer, now: fc.now }, id.toLowerCase()));
  return jsonResponse(202, {});
}
