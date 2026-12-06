// The /auth/v1 surface: GoTrue subset on the D1 auth tables (PHASE7_SPEC.md §4.9, D7-9).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-5 implements the bodies.

import type { SessionChecker, SqlDriver } from '../../../../shared/src/data/types';
import type { MailerPort } from '../../ports/index';
import type { DataPlaneEnv } from '../env';

export interface AuthRouterOptions {
  env: DataPlaneEnv;
  ctx: ExecutionContext;
  driver: SqlDriver;
  sessions: SessionChecker;
  /** The existing ops mailer port (mail-out/resend.ts); §4.10.4 calls it `Mailer`, its name in ops is MailerPort (BA7-7). */
  mailer: MailerPort;
  now(): Date;
  uuid(): string;
}

/** `path` is the part after /auth/v1/ (e.g. 'token', 'user', 'admin/users'). */
export async function handleAuth(request: Request, path: string, o: AuthRouterOptions): Promise<Response> {
  throw new Error('not implemented: WP7-5');
}
