// A visitor who wants to be contacted (roadmap WP 3.2): the address of a conversation, after the visitor's yes.
// Fixed code only: the model never sees the address and cannot start this.
//
// Rules
//   - Needs a conversation with at least one message; one address per conversation.
//   - `text` names the consent text the visitor saw (drafts: docs/roadmap/drafts/privacy-chat.md); without it and
//     without consent === true nothing is stored.
//   - The address is on the conversation row only (deleted with it after the retention period); the event and the
//     attribution carry the id of the row.

import { consentEmail } from '../../../shared/src/business/consent';
import { eventKey } from '../../../shared/src/business/events';
import type { Row } from '../db/postgrest';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import { emitEvent } from '../business/events';
import { recordAttribution } from '../business/records';
import { SESSION_MINUTES } from './settings';

export type ContactResult = 'stored' | 'exists' | 'invalid' | 'session_expired';

const TEXT_VERSION = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

export async function storeContact(env: OpsEnv, ports: Pick<Ports, 'db' | 'clock'>, tokenSha256: string, contact: unknown): Promise<ContactResult> {
  const c = (typeof contact === 'object' && contact !== null ? contact : {}) as Record<string, unknown>;
  const email = consentEmail(c.email);
  if (!email || c.consent !== true || typeof c.text !== 'string' || !TEXT_VERSION.test(c.text)) return 'invalid';
  const { db } = ports;
  const now = ports.clock.now();
  const session = (await db.select<Row & { id: string; language: string; page_path: string | null; contact_at: string | null }>('chat_sessions', {
    columns: 'id,language,page_path,contact_at',
    filters: [['token_sha256', 'eq', tokenSha256], ['messages', 'gte', 1], ['last_message_at', 'gte', new Date(now.getTime() - SESSION_MINUTES * 60_000).toISOString()]],
    limit: 1,
  }))[0];
  if (!session) return 'session_expired';
  const written = await db.update('chat_sessions', { contact_email: email, contact_consent: c.text, contact_at: now.toISOString() }, {
    filters: [['id', 'eq', session.id], ['contact_at', 'is', null]],
    returning: 'id',
  });
  if (written.length === 0) return 'exists';
  await recordAttribution(db, { subject_type: 'lead', subject_id: session.id, channel: 'chat', language: session.language, landing_path: session.page_path });
  await emitEvent(env, db, { type: 'chat_lead', subject_type: 'lead', subject_id: session.id, payload: { language: session.language }, key: eventKey('chat_lead', session.id) });
  return 'stored';
}
