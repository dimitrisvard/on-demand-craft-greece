// The access key of the company data service. One order for everybody who uses or checks it (companies.ts,
// workflows/provider-check.ts; the flag's need in shared/src/flags/registry.ts names the same two places): what an admin
// stored under Settings, Integrations, as api/marketing.js reads it, else the secret APOLLO_API_KEY.

import type { Db } from '../db/postgrest';

export const APOLLO_SETTING = 'apollo_api_key';

/** '' = no key. Throws when the settings cannot be read: the secret may then be the wrong key. */
export async function apolloKey(env: { APOLLO_API_KEY?: string }, db: Db): Promise<string> {
  const [row] = await db.select('app_settings', { columns: 'value', filters: [['key', 'eq', APOLLO_SETTING]], limit: 1 });
  const own = typeof row?.value === 'string' ? row.value.trim() : '';
  return own || (env.APOLLO_API_KEY ?? '').trim();
}
