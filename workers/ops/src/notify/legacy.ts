// The alerts of the api/*.js handlers that run in-process (tenders, funded startups), through notify(). lib/notice.js
// calls the router; the env is read lazily, as in data-plane/inprocess.ts, because the handlers hold none.

import { env as runtimeEnv } from 'cloudflare:workers';
import { setNoticeRouter } from '../../../../lib/notice.js';
import { dbFromEnv } from '../db/factory';
import type { OpsEnv } from '../env';
import { makeP5Ports } from '../ports/p5';
import { notifyText } from './index';
import type { NotifyType } from './rules';

/** One alert of a handler. Exported for the tests. */
export async function routeLegacyNotice(env: OpsEnv, type: string, text: string): Promise<void> {
  await notifyText(env, dbFromEnv(env), makeP5Ports(env).telegramText, type as NotifyType, text, { preview_off: true });
}

/** Module scope of src/index.ts. */
export function installLegacyNotices(): void {
  setNoticeRouter((type: string, text: string) => routeLegacyNotice(runtimeEnv as unknown as OpsEnv, type, text));
}
