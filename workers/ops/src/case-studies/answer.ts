// The answer of a customer (roadmap WP 7.4): written once, whether he gave it on his page or staff recorded it from a
// mail or a call.
//
// Rules
//   - A yes counts only with its row in consents: purpose 'case_study', the exact text, and in the source who gave or
//     recorded it and what may be shown. When that row cannot be stored, the answer is taken back and the caller says so.
//   - A mail in free words is no consent by itself. Staff read it and press "Record a yes"; the source then says 'staff'.
//   - The name can be allowed only when the customer was shown one.
//   - No row is written for a no: nothing was agreed. The study keeps it, so nobody asks again.

import { consentSource, type CaseStudyPermissions } from '../../../shared/src/business/case-studies';
import { consentEmail } from '../../../shared/src/business/consent';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { formatLogLine } from '../../../shared/src/http/log';
import { recordConsent } from '../business/records';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { notifyVia } from '../notify/index';
import { orderFacts } from '../orders/facts';
import { orderPage } from '../orders/ratings';
import type { Ports } from '../ports/index';
import { moveStudy, permissionColumns, type CaseStudyRow } from './rows';

export type Answered = 'recorded' | 'already' | 'not_stored';

export async function recordYes(ports: Ports, study: CaseStudyRow, wanted: CaseStudyPermissions, by: 'page' | 'staff'): Promise<Answered> {
  const { db } = ports;
  const email = consentEmail(study.email ?? '');
  if (!email || !study.text_version) return 'not_stored';
  const p = { ...wanted, name: wanted.name && study.customer_name !== null };
  if (!(await moveStudy(db, study.id, ['asked'], { status: 'agreed', reason: null, answered_at: ports.clock.now().toISOString(), ...permissionColumns(p) }))) return 'already';
  if (await recordConsent(db, { email, purpose: 'case_study', granted: true, source: consentSource(by, p), text_version: study.text_version })) return 'recorded';
  await moveStudy(db, study.id, ['agreed'], { status: 'asked', answered_at: null, ...permissionColumns({ name: false, logo: false, photos: false, quantity: false, lead_time: false }) });
  return 'not_stored';
}

export async function recordNo(ports: Ports, study: CaseStudyRow): Promise<Answered> {
  return (await moveStudy(ports.db, study.id, ['asked'], { status: 'declined', reason: null, answered_at: ports.clock.now().toISOString() })) ? 'recorded' : 'already';
}

/** Tells the owner; the order page has the rest. Never fails the answer, which is stored by now. */
export async function tellOwner(env: OpsEnv, ports: Ports, study: CaseStudyRow, what: string, key: string): Promise<void> {
  try {
    const order = study.order_id ? await orderFacts(ports.db, study.order_id) : null;
    if (!order) return;
    await notifyVia(env, ports, {
      type: 'case_study_answer',
      content: { text: `Case study about order ${order.number}: ${what}\n${orderPage(env, order.id)}` },
      subject: { type: 'order', id: order.id },
      key: `case-study:${study.id}:${key}`,
    });
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'case study notice', { study_id: study.id }), describeError(error));
  }
}
