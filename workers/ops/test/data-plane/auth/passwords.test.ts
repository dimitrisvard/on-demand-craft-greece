import bcrypt from 'bcryptjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dummyCompare, hashCost, hashPassword, needsRehash, passwordProblem, resetDummyHash, verifyPassword } from '../../../src/data-plane/auth/passwords';

afterEach(() => {
  vi.restoreAllMocks();
  resetDummyHash();
});

describe('passwords (§4.9.4)', () => {
  it('new hashes are bcrypt cost 10 ($2b$10$) and verify', async () => {
    const hash = await hashPassword('correct horse');
    expect(hash.startsWith('$2b$10$')).toBe(true);
    expect(hashCost(hash)).toBe(10);
    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('wrong horse', hash)).toBe(false);
  });

  it('verifies $2a$ and $2b$ hashes of lower cost and marks them for rehash', async () => {
    const b = await bcrypt.hash('legacy-pass', 6);
    const a = `$2a$${b.slice(4)}`;
    for (const hash of [a, b]) {
      expect(await verifyPassword('legacy-pass', hash)).toBe(true);
      expect(await verifyPassword('legacy-pass!', hash)).toBe(false);
      expect(needsRehash(hash)).toBe(true);
    }
    expect(needsRehash(await bcrypt.hash('x', 10))).toBe(false);
  });

  it('a stored value that is not a bcrypt hash never matches and still takes one compare', async () => {
    const compare = vi.spyOn(bcrypt, 'compare');
    expect(await verifyPassword('anything', 'plain-text')).toBe(false);
    expect(await verifyPassword('anything', null)).toBe(false);
    expect(compare).toHaveBeenCalledTimes(2);
  });

  it('the dummy compare uses a cost-10 hash computed once per isolate inside the call', async () => {
    const hash = vi.spyOn(bcrypt, 'hash');
    const compare = vi.spyOn(bcrypt, 'compare');
    expect(await dummyCompare('guess-1')).toBe(false);
    expect(await dummyCompare('guess-2')).toBe(false);
    expect(hash).toHaveBeenCalledTimes(1);
    expect(hash.mock.calls[0]?.[1]).toBe(10);
    expect(compare).toHaveBeenCalledTimes(2);
    const dummy = compare.mock.calls[0]?.[1] as string;
    expect(dummy.startsWith('$2b$10$')).toBe(true);
    expect(compare.mock.calls[1]?.[1]).toBe(dummy);
  });

  it('policy: 6 to 72 bytes of UTF-8', () => {
    expect(passwordProblem('12345')).toEqual({ code: 'weak_password', message: 'Password should be at least 6 characters.', reasons: ['length'] });
    expect(passwordProblem(undefined)?.code).toBe('weak_password');
    expect(passwordProblem('123456')).toBeNull();
    expect(passwordProblem('x'.repeat(72))).toBeNull();
    expect(passwordProblem('x'.repeat(73))).toEqual({ code: 'validation_failed', message: 'Password cannot be longer than 72 characters' });
    // 36 two-byte characters are 72 bytes; 37 are 74.
    expect(passwordProblem('é'.repeat(36))).toBeNull();
    expect(passwordProblem('é'.repeat(37))?.code).toBe('validation_failed');
  });
});
