// Passwords: bcrypt verification and hashing, the policy, and the dummy compare (PHASE7_SPEC.md §4.9.4, F7-30).
//
// Rules
//   - Verification with bcryptjs `compare` (accepts `$2a$` and `$2b$` hashes); a stored value that is not a bcrypt
//     hash never matches. New hashes use cost 10 (`$2b$10$`); a successful login rehashes a hash of lower cost.
//   - Hashing runs only inside handlers, never at module scope (Workers refuse random values at start-up).
//   - The unknown-e-mail path of the password grant compares against a cost-10 dummy hash, computed once per
//     isolate on first use from 16 random bytes, so known and unknown addresses take one bcrypt compare each and no
//     hash literal exists in the repository.
//   - Policy: 6 to 72 bytes of UTF-8 (the bcrypt input limit); nothing else (the GoTrue default).

import bcrypt from 'bcryptjs';
import { BCRYPT_COST, PASSWORD_MAX_BYTES, PASSWORD_MIN_BYTES } from '../../../../shared/src/data/constants';
import { MSG } from './errors';

const BCRYPT_HASH_RE = /^\$2[aby]\$(\d{2})\$[./A-Za-z0-9]{53}$/;
const encoder = new TextEncoder();

export interface PasswordProblem {
  code: 'weak_password' | 'validation_failed';
  message: string;
  /** GoTrue's `weak_password.reasons` (sign-up and user update answers). */
  reasons?: string[];
}

/** The policy failure of a new password, or null when it is acceptable. */
export function passwordProblem(password: unknown): PasswordProblem | null {
  const bytes = typeof password === 'string' ? encoder.encode(password).length : 0;
  if (bytes < PASSWORD_MIN_BYTES) return { code: 'weak_password', message: MSG.weakPassword, reasons: ['length'] };
  if (bytes > PASSWORD_MAX_BYTES) return { code: 'validation_failed', message: MSG.passwordTooLong };
  return null;
}

/** The cost of a bcrypt hash, or null when the value is not one. */
export function hashCost(hash: unknown): number | null {
  if (typeof hash !== 'string') return null;
  const match = BCRYPT_HASH_RE.exec(hash);
  return match ? Number(match[1]) : null;
}

/** True for a bcrypt hash whose cost is below the current one (rehashed on the next successful login). */
export function needsRehash(hash: string): boolean {
  const cost = hashCost(hash);
  return cost !== null && cost < BCRYPT_COST;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

let dummyHash: Promise<string> | null = null;

function randomHex(byteLength: number): string {
  let hex = '';
  for (const byte of crypto.getRandomValues(new Uint8Array(byteLength))) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

/** One bcrypt compare against the per-isolate dummy hash; always false (F7-30). */
export async function dummyCompare(password: string): Promise<false> {
  if (!dummyHash) {
    const pending = bcrypt.hash(randomHex(16), BCRYPT_COST);
    dummyHash = pending;
    pending.catch(() => {
      if (dummyHash === pending) dummyHash = null;
    });
  }
  await bcrypt.compare(password, await dummyHash);
  return false;
}

/**
 * A stored password value that no password matches: random and not a bcrypt hash, so verifyPassword takes the
 * dummy compare (same timing as any other refusal) and answers false. Used when an account's password must be
 * chosen again by the holder of its mailbox (the `link` confirmation, link.ts).
 */
export function unusablePasswordHash(): string {
  return `!${randomHex(32)}`;
}

/** bcrypt compare; a stored value that is not a bcrypt hash takes the dummy compare and never matches. */
export async function verifyPassword(password: string, hash: unknown): Promise<boolean> {
  if (hashCost(hash) === null) return dummyCompare(password);
  try {
    return await bcrypt.compare(password, hash as string);
  } catch {
    return false;
  }
}

/** Drops the dummy hash of this isolate (tests). */
export function resetDummyHash(): void {
  dummyHash = null;
}
