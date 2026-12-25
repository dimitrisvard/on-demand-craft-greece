// Writers of lead_attribution and consents (roadmap WP 1.1). The rules of the values are in
// workers/shared/src/business/{attribution,consent}.ts.
//
//   recordAttribution(db, a)         where a request, lead or customer came from; the first row of a subject wins
//   ensureRfqAttribution(db, id)     a row for a request that has none (older requests, typed in by staff)
//   recordConsent(db, c)             one consent or withdrawal; append-only
//   hasConsent(db, email, purpose)   the newest row says yes; false when it cannot read
//   readConsent(db, email, purpose)  the same, but a failed read throws: for work that is repeated later
//
// Rules
//   - No writer throws. Attribution is a statistic: its result may be ignored. Consent is evidence: a caller acts on a
//     consent only when recordConsent() answered true, and hasConsent() is false whenever it cannot read.
//   - Log lines carry the subject type and the error code only, never a value.

import {
  channelOfRequest, cleanGclid, cleanHost, cleanLanguage, cleanPath, cleanUtm, isLeadChannel, type Attribution,
} from '../../../shared/src/business/attribution';
import { consentEmail, consentRow, type ConsentInput, type ConsentPurpose } from '../../../shared/src/business/consent';
import { formatLogLine } from '../../../shared/src/http/log';
import { DbError, type Db } from '../db/postgrest';
import { LOG_PREFIX } from '../env';

/** 'recorded' = this call wrote the row; 'exists' = the subject already had one. */
export type AttributionResult = 'recorded' | 'exists' | 'failed';

export function logWriteFailure(what: string, subject: string, error: unknown): void {
  const code = error instanceof DbError ? (error.code ?? String(error.status)) : 'error';
  console.error(formatLogLine(LOG_PREFIX, 'business write failed', { what, subject, code }));
}

export async function recordAttribution(db: Db, a: Attribution): Promise<AttributionResult> {
  try {
    if (!isLeadChannel(a.channel) || !a.subject_id) {
      logWriteFailure('attribution', 'invalid', null);
      return 'failed';
    }
    // Cleaned here as well, so a channel that passes raw values cannot store them. No key is undefined.
    const row = {
      subject_type: a.subject_type,
      subject_id: a.subject_id,
      channel: a.channel,
      language: cleanLanguage(a.language),
      landing_path: cleanPath(a.landing_path),
      referrer_host: cleanHost(a.referrer_host),
      utm_source: cleanUtm(a.utm_source),
      utm_medium: cleanUtm(a.utm_medium),
      utm_campaign: cleanUtm(a.utm_campaign),
      gclid: cleanGclid(a.gclid),
      first_seen_at: a.first_seen_at ?? null,
    };
    const written = await db.insert('lead_attribution', row, { onConflict: ['subject_type', 'subject_id'], ignoreDuplicates: true, returning: 'id' });
    return written.length > 0 ? 'recorded' : 'exists';
  } catch (error) {
    logWriteFailure('attribution', a.subject_type, error);
    return 'failed';
  }
}

export async function ensureRfqAttribution(db: Db, rfqId: string): Promise<AttributionResult> {
  try {
    const known = await db.select('lead_attribution', { columns: 'id', filters: [['subject_type', 'eq', 'rfq'], ['subject_id', 'eq', rfqId]], limit: 1 });
    if (known.length > 0) return 'exists';
    const rfq = (await db.select('rfqs', { columns: 'source,parts_details', filters: [['id', 'eq', rfqId]], limit: 1 }))[0];
    if (!rfq) return 'failed';
    return await recordAttribution(db, { subject_type: 'rfq', subject_id: rfqId, channel: channelOfRequest(rfq.source, rfq.parts_details) });
  } catch (error) {
    logWriteFailure('attribution', 'rfq', error);
    return 'failed';
  }
}

export async function recordConsent(db: Db, c: ConsentInput): Promise<boolean> {
  try {
    const row = consentRow(c);
    if (!row) {
      logWriteFailure('consent', 'invalid', null);
      return false;
    }
    await db.insert('consents', { ...row });
    return true;
  } catch (error) {
    logWriteFailure('consent', 'consent', error);
    return false;
  }
}

/** A yes and a no of the same instant count as no. */
export async function readConsent(db: Db, email: string, purpose: ConsentPurpose): Promise<boolean> {
  const address = consentEmail(email);
  if (!address) return false;
  const rows = await db.select<{ granted: boolean; created_at: string }>('consents', {
    columns: 'granted,created_at',
    filters: [['email', 'eq', address], ['purpose', 'eq', purpose]],
    order: [{ column: 'created_at', ascending: false }],
    limit: 5,
  });
  const newest = rows.filter((r) => r.created_at === rows[0].created_at);
  return newest.length > 0 && newest.every((r) => r.granted === true);
}

export async function hasConsent(db: Db, email: string, purpose: ConsentPurpose): Promise<boolean> {
  try {
    return await readConsent(db, email, purpose);
  } catch (error) {
    logWriteFailure('consent read', 'consent', error);
    return false;
  }
}
