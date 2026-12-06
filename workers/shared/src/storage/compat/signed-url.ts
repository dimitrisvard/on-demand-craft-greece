// Signed object URLs: HS256 tokens with a key derived from AUTH_JWT_SECRET (PHASE7_SPEC.md §4.10.3).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-6 implements the bodies.

export async function signObjectToken(secret: string, key: string, expiresIn: number, nowSec: number): Promise<string> {
  throw new Error('not implemented: WP7-6');
}

export async function verifyObjectToken(secret: string, token: string, key: string, nowSec: number): Promise<'ok' | 'invalid' | 'expired'> {
  throw new Error('not implemented: WP7-6');
}
