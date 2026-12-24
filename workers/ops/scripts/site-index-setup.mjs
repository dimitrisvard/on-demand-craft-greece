// Creates the Vectorize index site-v1 and its metadata indexes, or finds that they are there (roadmap WP 3.1).
//   node scripts/site-index-setup.mjs          .github/workflows/site-index-setup.yml; exit 1 when something is missing
//   node scripts/site-index-setup.mjs --bind   cf-ops.yml, right before `wrangler deploy`; always exit 0
//   (CLOUDFLARE_API_TOKEN with "Vectorize: Edit", CLOUDFLARE_ACCOUNT_ID)
//
// Why --bind: `wrangler deploy` fails when a binding names an index that does not exist. The binding SITE_INDEX is
// therefore not in wrangler.jsonc. --bind writes it into the wrangler.jsonc of the checkout, and only after the API has
// confirmed the index, its shape and every metadata index. When anything is missing or not permitted, the file stays as
// it is and the Worker is deployed without the binding: the jobs of the index answer config_missing, the flag
// agent.site_index cannot be switched on, everything else works.
//
// Rules
//   - Idempotent: what exists is never changed or deleted. An index of the same name with another shape is an error.
//   - The metadata indexes come before the first vector: Vectorize does not add older vectors to a new one. When one
//     had to be added to an index that has vectors, the output says that a rebuild run is needed.
//   - Printed are names and counts of our own resources, never a value of the environment or an API message.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const INDEX = Object.freeze({ name: 'site-v1', dimensions: 1024, metric: 'cosine' });
/** Fields a search can filter on (src/site-index/vectors.ts, SiteFilter). */
export const METADATA_INDEXES = Object.freeze(['lang', 'page', 'kind']);
const BINDING = `{ "binding": "SITE_INDEX", "index_name": "${INDEX.name}" }`;
const API = 'https://api.cloudflare.com/client/v4';

class SetupError extends Error {}

/** Pure: wrangler.jsonc with the binding added once; throws when the vectorize list is not where it was. */
export function withBinding(config) {
  if (/^\s*\{ "binding": "SITE_INDEX"/m.test(config)) return config;
  const anchor = /^([ \t]*)\{ "binding": "QUOTES_INDEX", "index_name": "quotes-v1" \}/m;
  if (!anchor.test(config)) throw new SetupError('the vectorize list of wrangler.jsonc has changed');
  return config.replace(anchor, (line, indent) => `${line},\n${indent}${BINDING}`);
}

/** Creates what is missing, then reads everything back. Throws unless index and metadata indexes are all there. */
export async function ensureIndex(env, { fetch: f = fetch, log = console.log, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!env.CLOUDFLARE_API_TOKEN || !env.CLOUDFLARE_ACCOUNT_ID) throw new SetupError('the Cloudflare credentials are not set');
  const call = async (path, body) => {
    let res;
    try {
      res = await f(`${API}/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/vectorize/v2/indexes${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new SetupError('Cloudflare API not reached');
    }
    const json = await res.json().catch(() => null);
    if (res.status === 401 || res.status === 403) throw new SetupError('not permitted: the API token needs "Vectorize: Edit"');
    if (!res.ok || !json?.success) throw new SetupError(`Cloudflare API answered HTTP ${res.status}`);
    return json.result;
  };
  const metadata = async () => ((await call(`/${INDEX.name}/metadata_index/list`))?.metadataIndexes ?? []).filter((m) => String(m.indexType).toLowerCase() === 'string').map((m) => m.propertyName);

  // The list instead of a GET of the index: a missing index is an empty answer there, not an error to interpret.
  const find = async () => ((await call('')) ?? []).find((i) => i.name === INDEX.name);
  let index = await find();
  if (!index) {
    await call('', { name: INDEX.name, description: 'Sections of the published pages (roadmap WP 3.1)', config: { dimensions: INDEX.dimensions, metric: INDEX.metric } });
    log(`index ${INDEX.name}: created`);
    index = await find();
  } else log(`index ${INDEX.name}: exists`);
  if (Number(index?.config?.dimensions) !== INDEX.dimensions || index?.config?.metric !== INDEX.metric) throw new SetupError(`index ${INDEX.name} is missing or has another shape`);

  const have = await metadata();
  const missing = METADATA_INDEXES.filter((p) => !have.includes(p));
  for (const propertyName of missing) {
    await call(`/${INDEX.name}/metadata_index/create`, { propertyName, indexType: 'string' });
    log(`metadata index ${propertyName}: created`);
  }
  for (let i = 0; missing.length > 0 && i < 20; i++) {
    const now = await metadata();
    if (METADATA_INDEXES.every((p) => now.includes(p))) break;
    if (i === 19) throw new SetupError('a metadata index does not show up yet; run this again in a few minutes');
    await sleep(3000);
  }
  log(`metadata indexes: ${METADATA_INDEXES.join(', ')}`);

  const vectors = Number((await call(`/${INDEX.name}/info`))?.vectorCount ?? 0);
  log(`vectors: ${vectors}`);
  const rebuild = missing.length > 0 && vectors > 0;
  if (rebuild) log('A metadata index was added to an index that has vectors: start the Workflow site-index once with "rebuild": true.');
  return { vectors, rebuild };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const bind = process.argv.includes('--bind');
  try {
    await ensureIndex(process.env);
    if (bind) {
      const file = new URL('../wrangler.jsonc', import.meta.url);
      writeFileSync(file, withBinding(readFileSync(file, 'utf8')));
      console.log('SITE_INDEX is part of this deploy');
    }
  } catch (e) {
    const why = e instanceof SetupError ? e.message : 'unexpected answer';
    if (bind) console.log(`::warning title=Site index not bound::${why}. microns-ops is deployed without SITE_INDEX.`);
    else {
      console.log(`::error title=Site index::${why}`);
      process.exitCode = 1;
    }
  }
}
