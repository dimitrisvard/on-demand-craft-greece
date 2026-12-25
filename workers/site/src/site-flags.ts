// Switches of the public pages (roadmap WP 1.3): quote.*, site.* and portal.* flags of the flag list, and the agents
// whose box stands on public pages (public_state; agent.chat),
// (workers/shared/src/flags/registry.ts) from the KV mirror FLAGS, for the page renderers of this Worker and, through
// GET /api/site-flags, for the React pages (src/lib/siteFlags.ts).
//
// Renderer:
//   const flags = await readSiteFlags(env, ['site.example']);
//   if (flags.on('site.example')) { ... flags.value('site.example').live ... }
// Read all keys a request needs in one call: it is one KV read. A page that depends on no flag calls nothing.
//
// Rules
//   - Fail closed: a key that is not in the list, a missing or malformed record, a KV error and a read slower than
//     SITE_FLAGS_TIMEOUT_MS are all "off", so a page is then exactly the page without the feature.
//   - A change reaches the pages within about a minute (KV cacheTtl), and browsers within another minute
//     (max-age of the endpoint).
//   - The endpoint names only flags that are ON, each with the fields its entry lists in public_values. Rows that are
//     off, their values and every other field stay private: a flag that is off is not mentioned at all.
//   - An answer after a failed read is empty and not cached.
//   - seo.* and api.* flags are read by src/flags.ts, the other agent.* flags by microns-ops.

import { FLAG_REGISTRY, flagSpec, publicFlagKeys, type FlagRegistry, type SiteFlagKey } from '../../shared/src/flags/registry';
import { jsonResponse } from '../../shared/src/http/json';
import type { Env } from './env';
import { LOG_PREFIX } from './env';

export const SITE_FLAGS_PATH = '/api/site-flags';
/** Longest wait for the flags; after it every flag is off. */
export const SITE_FLAGS_TIMEOUT_MS = 500;
const CACHE_TTL_S = 60;

type FlagValue = Readonly<Record<string, unknown>>;

export interface SiteFlags {
  on(key: SiteFlagKey): boolean;
  /** The flag's value; {} when the flag is off. */
  value(key: SiteFlagKey): FlagValue;
  /** True when the read failed or timed out (every flag is then off). */
  readonly failed: boolean;
}

/** Body of GET /api/site-flags: flag key -> its public fields, for flags that are on. */
export interface SiteFlagsBody {
  v: 1;
  flags: Record<string, Record<string, unknown>>;
}

const NONE: FlagValue = Object.freeze({});

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** The value of an enabled record, or null for off, missing or malformed. */
function enabledValue(text: string | null | undefined): FlagValue | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw) || raw.enabled !== true) return null;
  if (raw.value === undefined || raw.value === null) return NONE;
  return isRecord(raw.value) ? raw.value : null;
}

function flagsOf(values: ReadonlyMap<string, FlagValue>, failed: boolean): SiteFlags {
  return { on: (key) => values.has(key), value: (key) => values.get(key) ?? NONE, failed };
}

/** The asked-for flags in one KV read (rules in the header). registry is the flag list (tests pass their own). */
export async function readSiteFlags(env: Pick<Env, 'FLAGS'>, keys: readonly SiteFlagKey[], registry: FlagRegistry = FLAG_REGISTRY): Promise<SiteFlags> {
  const allowed = new Set(publicFlagKeys(registry));
  const wanted = [...new Set<string>(keys)].filter((key) => allowed.has(key));
  const values = new Map<string, FlagValue>();
  if (wanted.length === 0) return flagsOf(values, false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), SITE_FLAGS_TIMEOUT_MS);
  });
  try {
    const records = await Promise.race([env.FLAGS.get(wanted, { type: 'text', cacheTtl: CACHE_TTL_S }), deadline]);
    for (const key of wanted) {
      const value = enabledValue(records.get(key));
      if (value) values.set(key, value);
    }
    return flagsOf(values, false);
  } catch (err) {
    console.error(`${LOG_PREFIX} site flags: read failed, all off (${err instanceof Error && err.message === 'timeout' ? 'timeout' : 'kv_error'})`);
    return flagsOf(new Map(), true);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** GET /api/site-flags (rules in the header). */
export async function handleSiteFlags(request: Request, env: Pick<Env, 'FLAGS'>, registry: FlagRegistry = FLAG_REGISTRY): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return jsonResponse(405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' });
  const keys = publicFlagKeys(registry) as SiteFlagKey[];
  const read = await readSiteFlags(env, keys, registry);
  const flags: SiteFlagsBody['flags'] = {};
  for (const key of keys) {
    if (!read.on(key)) continue;
    const value = read.value(key);
    flags[key] = Object.fromEntries((flagSpec(key, registry)?.public_values ?? []).filter((field) => value[field] !== undefined).map((field) => [field, value[field]]));
  }
  const res = jsonResponse(200, { v: 1, flags } satisfies SiteFlagsBody, {
    'Cache-Control': read.failed ? 'no-store' : `public, max-age=${CACHE_TTL_S}`,
    'X-Robots-Tag': 'noindex',
  });
  return request.method === 'HEAD' ? new Response(null, res) : res;
}

/** The names the flag list looks for on this Worker (FlagNeed worker 'site') that are set here; never a value. */
export function siteNames(env: object, registry: FlagRegistry = FLAG_REGISTRY): string[] {
  const names = Object.values(registry).flatMap((spec) => (spec.needs ?? []).flatMap((need) => (need.kind === 'env' && need.worker === 'site' ? need.names : [])));
  return [...new Set(names)].filter((name) => {
    const value = (env as Record<string, unknown>)[name];
    return typeof value === 'string' ? value.trim() !== '' : value !== undefined && value !== null;
  });
}
