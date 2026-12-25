// A visitor who wants to be contacted (roadmap WP 3.2): the address of a conversation, after the visitor's yes.
// Fixed code only: the model never sees the address and cannot start this.
//
// Rules
//   - Needs a conversation with at least one message; one address per conversation.
//   - `text` names the consent text the visitor saw. It must be a version of the text the owner has chosen
//     (setting contact_text; workers/shared/src/business/chat-contact.ts). Without a choice, with another text or
//     without consent === true nothing is stored.
//   - The address is on the conversation row only (deleted with it after the retention period); the event and the
//     attribution carry the id of the row. Staff read it on the lead page (listContacts, GET /api/agent/contacts).
//   - 'stored' is answered only when attribution and event are recorded. When one of them is not ('failed'), the address
//     stays on the row, and the next attempt writes what is missing: both writers are safe to repeat.

import { isChosenContactText } from '../../../shared/src/business/chat-contact';
import { consentEmail } from '../../../shared/src/business/consent';
import { eventKey } from '../../../shared/src/business/events';
import type { ChatContact, ChatContacts } from '../../../shared/src/agent-api';
import type { Db, Row } from '../db/postgrest';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import { emitEvent } from '../business/events';
import { recordAttribution } from '../business/records';
import { SESSION_MAX_MESSAGES, SESSION_MINUTES } from './settings';

export type ContactResult = 'stored' | 'exists' | 'invalid' | 'session_expired' | 'failed';

export async function storeContact(env: OpsEnv, ports: Pick<Ports, 'db' | 'clock'>, tokenSha256: string, contact: unknown, chosenText: string | null): Promise<ContactResult> {
  const c = (typeof contact === 'object' && contact !== null ? contact : {}) as Record<string, unknown>;
  const email = consentEmail(c.email);
  if (!email || c.consent !== true || typeof c.text !== 'string' || !isChosenContactText(chosenText, c.text)) return 'invalid';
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
  const attribution = await recordAttribution(db, { subject_type: 'lead', subject_id: session.id, channel: 'chat', language: session.language, landing_path: session.page_path });
  if (attribution === 'failed') return 'failed';
  const event = await emitEvent(env, db, { type: 'chat_lead', subject_type: 'lead', subject_id: session.id, payload: { language: session.language }, key: eventKey('chat_lead', session.id) });
  if (event === 'failed' || event === 'late') return 'failed';
  // 'recorded' without a new address: an earlier attempt had stored the address and stopped before the event.
  return written.length > 0 || event === 'recorded' ? 'stored' : 'exists';
}

/** More are not shown; the newest are the ones still to be answered. */
export const CONTACTS_SHOWN = 50;

/** The visitors who asked to be contacted, newest first, with their questions. For staff only. */
export async function listContacts(db: Db): Promise<ChatContacts> {
  const rows = await db.select<Row & { id: string; contact_email: string; contact_at: string; language: string; page_path: string | null }>('chat_sessions', {
    columns: 'id,contact_email,contact_at,language,page_path',
    filters: [['contact_at', 'gte', '2000-01-01T00:00:00+00:00']], // null is not in it
    order: [{ column: 'contact_at', ascending: false }],
    limit: CONTACTS_SHOWN + 1,
  });
  const shown = rows.slice(0, CONTACTS_SHOWN);
  const messages = shown.length === 0 ? [] : await db.select<Row & { session_id: string; content: string }>('chat_messages', {
    columns: 'session_id,content,turn',
    filters: [['session_id', 'in', shown.map((r) => r.id)], ['role', 'eq', 'user']],
    order: [{ column: 'turn', ascending: true }],
    limit: CONTACTS_SHOWN * SESSION_MAX_MESSAGES,
  });
  const contacts = shown.map((r): ChatContact => ({
    id: r.id, email: r.contact_email, at: r.contact_at, language: r.language, page: r.page_path,
    questions: messages.filter((m) => m.session_id === r.id).map((m) => m.content),
  }));
  return { v: 1, ok: true, contacts, more: rows.length > shown.length };
}
