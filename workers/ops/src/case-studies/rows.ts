// Rows of case_studies, case_study_photos and case_study_texts, and the settings of the flag (roadmap WP 7.4).

import { CASE_STUDY_TEXT_ID_RE, type CaseStudyPermissions, type CaseStudyStatus } from '../../../shared/src/business/case-studies';
import type { CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import type { AgentFlag } from '../agents/flags';
import type { Db, Filter } from '../db/postgrest';

export const CASE_FLAG = 'agent.case_studies' as const;
/** Everything of one study in the private store. */
export const photoFolder = (studyId: string): string => `case-studies/${studyId}/`;

export interface CaseStudyRow extends Record<string, unknown> {
  id: string;
  order_id: string | null;
  status: CaseStudyStatus;
  reason: string | null;
  email: string | null;
  customer_name: string | null;
  language: CustomerLanguage;
  text_version: string | null;
  request_draft_id: string | null;
  asked_at: string | null;
  answered_at: string | null;
  allow_name: boolean;
  allow_logo: boolean;
  allow_photos: boolean;
  allow_quantity: boolean;
  allow_lead_time: boolean;
  without_photos: boolean;
  draft_no: number;
  study_draft_id: string | null;
  translation_id: string | null;
  published_at: string | null;
  withdrawn_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CaseStudyPhoto extends Record<string, unknown> {
  id: string;
  case_study_id: string;
  file_key: string;
  content_type: string;
  created_at: string;
}

export interface CaseStudyText extends Record<string, unknown> {
  id: string;
  text_id: string;
  language: string;
  title: string;
  body: string;
  accept_label: string;
  rights_label: string;
}

/** Statuses with a yes of the customer that still counts. */
export const LIVE_STATUSES: readonly CaseStudyStatus[] = ['agreed', 'drafted', 'published'];

export interface CaseStudySettings {
  /** null: not set, so nobody is asked. */
  days: number | null;
  text_id: string | null;
}

export function caseSettings(flag: Pick<AgentFlag, 'value'>): CaseStudySettings {
  const { days, text_id } = flag.value;
  return {
    days: typeof days === 'number' && Number.isFinite(days) && days >= 2 && days <= 180 ? days : null,
    text_id: typeof text_id === 'string' && CASE_STUDY_TEXT_ID_RE.test(text_id) ? text_id : null,
  };
}

export const permissionsOf = (s: CaseStudyRow): CaseStudyPermissions => ({ name: s.allow_name, logo: s.allow_logo, photos: s.allow_photos, quantity: s.allow_quantity, lead_time: s.allow_lead_time });
export const permissionColumns = (p: CaseStudyPermissions): Record<string, boolean> => Object.fromEntries(Object.entries(p).map(([k, v]) => [`allow_${k}`, v]));

const one = async (db: Db, filters: Filter[]): Promise<CaseStudyRow | null> => (await db.select<CaseStudyRow>('case_studies', { filters, limit: 1 }))[0] ?? null;
export const studyById = (db: Db, id: string): Promise<CaseStudyRow | null> => one(db, [['id', 'eq', id]]);
export const studyOfOrder = (db: Db, orderId: string): Promise<CaseStudyRow | null> => one(db, [['order_id', 'eq', orderId]]);

/** The one row of an order, made now when there is none. */
export async function claimStudy(db: Db, orderId: string, row: Partial<CaseStudyRow> & { status: CaseStudyStatus }): Promise<{ study: CaseStudyRow; created: boolean }> {
  const made = await db.insert('case_studies', { order_id: orderId, ...row }, { onConflict: ['order_id'], ignoreDuplicates: true, returning: 'id' });
  const study = await studyOfOrder(db, orderId);
  if (!study) throw new Error('case study not stored');
  return { study, created: made.length > 0 };
}

/** Writes only while the study is in one of `from`; false when somebody else was faster. */
export async function moveStudy(db: Db, id: string, from: readonly CaseStudyStatus[], patch: Record<string, unknown>): Promise<boolean> {
  return (await db.update('case_studies', patch, { filters: [['id', 'eq', id], ['status', 'in', [...from]]], returning: 'id' })).length > 0;
}

export async function photosOf(db: Db, studyId: string): Promise<CaseStudyPhoto[]> {
  return db.select<CaseStudyPhoto>('case_study_photos', { columns: 'id,case_study_id,file_key,content_type,created_at', filters: [['case_study_id', 'eq', studyId], ['deleted_at', 'is', null]], order: [{ column: 'created_at', ascending: true }, { column: 'id', ascending: true }], limit: 10 });
}

/** The approved text in the customer's language, else in English; null: there is none, so nobody is asked. */
export async function approvedText(db: Db, textId: string | null, language: string): Promise<CaseStudyText | null> {
  if (!textId) return null;
  const rows = await db.select<CaseStudyText>('case_study_texts', { filters: [['text_id', 'eq', textId], ['language', 'in', [language, 'en']]], limit: 2 });
  return rows.find((r) => r.language === language) ?? rows[0] ?? null;
}

export const textByVersion = async (db: Db, version: string | null): Promise<CaseStudyText | null> =>
  version ? ((await db.select<CaseStudyText>('case_study_texts', { filters: [['id', 'eq', version]], limit: 1 }))[0] ?? null) : null;
