// User rows of the auth surface and the GoTrue user JSON (PHASE7_SPEC.md §4.9.1, §4.9.2, wire §2.2).
//
// Rules
//   - auth_users.email is stored trimmed and lower-case; look-ups compare lower(email), so a row imported with
//     another case is still found (and still blocks a second account with that address).
//   - A user with deleted_at set does not sign in and is not found by e-mail.
//   - The user JSON has the fields auth-js reads (wire §2.2) and one synthesised e-mail identity.
//   - raw_user_meta_data updates merge top-level keys; a key sent as null is removed (as GoTrue does).

import { USER_METADATA_MAX_BYTES } from '../../../../shared/src/data/constants';
import type { SqlDriver, SqlValue } from '../../../../shared/src/data/types';
import { AuthHttpError, MSG } from './errors';

export interface AuthUserRow {
  id: string;
  email: string;
  encrypted_password: string;
  email_confirmed_at: string | null;
  confirmed_at: string | null;
  last_sign_in_at: string | null;
  created_at: string | null;
  updated_at: string | null;
  raw_app_meta_data: string;
  raw_user_meta_data: string;
  deleted_at: string | null;
}

const USER_COLUMNS = 'id, email, encrypted_password, email_confirmed_at, confirmed_at, last_sign_in_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, deleted_at';

/** The default of raw_app_meta_data (§4.9.1). */
export const DEFAULT_APP_METADATA = '{"provider":"email","providers":["email"]}';

// HTML5 e-mail syntax with at least one dot in the domain.
const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/** Trimmed and lower-case; '' for anything that is not a string. */
export function normaliseEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function isValidEmail(email: string): boolean {
  return email.length > 0 && email.length <= 255 && EMAIL_RE.test(email);
}

function str(v: SqlValue | undefined): string | null {
  return typeof v === 'string' ? v : null;
}

function toRow(r: Record<string, SqlValue>): AuthUserRow {
  return {
    id: String(r.id),
    email: String(r.email),
    encrypted_password: String(r.encrypted_password ?? ''),
    email_confirmed_at: str(r.email_confirmed_at),
    confirmed_at: str(r.confirmed_at),
    last_sign_in_at: str(r.last_sign_in_at),
    created_at: str(r.created_at),
    updated_at: str(r.updated_at),
    raw_app_meta_data: str(r.raw_app_meta_data) ?? DEFAULT_APP_METADATA,
    raw_user_meta_data: str(r.raw_user_meta_data) ?? '{}',
    deleted_at: str(r.deleted_at),
  };
}

/** A user by id (deleted users included; callers check deleted_at). */
export async function userById(driver: SqlDriver, id: string): Promise<AuthUserRow | null> {
  const result = await driver.all({ sql: `SELECT ${USER_COLUMNS} FROM auth_users WHERE id = ?`, params: [id] });
  return result.rows[0] ? toRow(result.rows[0]) : null;
}

/** A user that is not deleted, by normalised e-mail. */
export async function userByEmail(driver: SqlDriver, email: string): Promise<AuthUserRow | null> {
  const result = await driver.all({
    sql: `SELECT ${USER_COLUMNS} FROM auth_users WHERE lower(email) = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 1`,
    params: [normaliseEmail(email)],
  });
  return result.rows[0] ? toRow(result.rows[0]) : null;
}

/** True when any user row (deleted or not) holds the address. */
export async function emailTaken(driver: SqlDriver, email: string): Promise<boolean> {
  const result = await driver.all({ sql: 'SELECT 1 AS taken FROM auth_users WHERE lower(email) = ? LIMIT 1', params: [normaliseEmail(email)] });
  return result.rows.length > 0;
}

/** A stored JSON object; anything else reads as {}. */
export function parseMeta(text: string | null): Record<string, unknown> {
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** The serialised metadata of a sign-up or update; 400 validation_failed when it is not an object or too large. */
export function metadataText(value: Record<string, unknown>): string {
  const text = JSON.stringify(value);
  if (new TextEncoder().encode(text).length > USER_METADATA_MAX_BYTES) throw new AuthHttpError(400, 'validation_failed', MSG.metadataTooLarge);
  return text;
}

/** `data` of a sign-up or user update: absent or null → null, an object → itself, else 400. */
export function metadataInput(value: unknown): Record<string, unknown> | null {
  if (value === undefined || value === null) return null;
  if (!isPlainObject(value)) throw new AuthHttpError(400, 'validation_failed', MSG.metadataNotObject);
  return value;
}

/** Top-level merge; a key sent as null is removed. */
export function mergeMetadata(current: Record<string, unknown>, update: Record<string, unknown>): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(update)) {
    if (value === null) delete merged[key];
    else merged[key] = value;
  }
  return merged;
}

/** GoTrue user JSON (wire §2.2). */
export function userJson(row: AuthUserRow): Record<string, unknown> {
  const identity = {
    identity_id: row.id,
    id: row.id,
    user_id: row.id,
    identity_data: { sub: row.id, email: row.email, email_verified: true, phone_verified: false },
    provider: 'email',
    last_sign_in_at: row.last_sign_in_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    email: row.email,
  };
  return {
    id: row.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: row.email,
    email_confirmed_at: row.email_confirmed_at,
    phone: '',
    confirmed_at: row.confirmed_at,
    last_sign_in_at: row.last_sign_in_at,
    app_metadata: parseMeta(row.raw_app_meta_data),
    user_metadata: parseMeta(row.raw_user_meta_data),
    identities: [identity],
    created_at: row.created_at,
    updated_at: row.updated_at,
    is_anonymous: false,
  };
}
