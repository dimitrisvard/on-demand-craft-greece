// Creates the Vectorize index site-v1 and its metadata indexes, or finds that they are there (roadmap WP 3.1).
//   node scripts/site-index-setup.mjs          .github/workflows/site-index-setup.yml; exit 1 when something is missing
//   node scripts/site-index-setup.mjs --bind   cf-ops.yml, right before `wrangler deploy`; exit 1 only when
//                                              it cannot be found out whether the deployed Worker has the binding
//   (CLOUDFLARE_API_TOKEN with "Vectorize: Edit", CLOUDFLARE_ACCOUNT_ID)
//
// Why --bind: `wrangler deploy` fails when a binding names an index that does not exist. The binding SITE_INDEX is
// therefore not in wrangler.jsonc. --bind writes it into the wrangler.jsonc of the checkout, and only after the API has
// confirmed the index, its shape and every metadata index. When the index is missing and cannot be made, the file stays
// as it is and the Worker is deployed without the binding: the jobs of the index answer config_missing, the flag
// agent.site_index cannot be switched on, everything else works.
//
// A deploy without the binding also removes one that is live. So when the check cannot be finished (API trouble, a
// permission), the settings of the deployed Worker decide: a binding it has is kept, one it does not have is not added.
// When these cannot be read either, the job stops before the deploy; the deployed Worker stays as it is.
//
// Rules
//   - No answer, HTTP 429 and 5xx are tried again (WAITS). A creation that was answered with an error counts when the
//     thing is there afterwards.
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
const WORKER = 'microns-ops';
/** Pauses before the second, third and fourth attempt of a call. */
const WAITS = [2_000, 5_000, 15_000];

class SetupError extends Error {}
/** The API has said that there is no usable index: a binding to it would fail the deploy or be of no use. */
class NoIndexError extends SetupError {}

/** One API call below /accounts/<id>, repeated while the trouble may pass. */
function client(env, { fetch: f = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!env.CLOUDFLARE_API_TOKEN || !env.CLOUDFLARE_ACCOUNT_ID) throw new SetupError('the Cloudflare credentials are not set');
  return async (path, body) => {
    for (let attempt = 0; ; attempt++) {
      const res = await f(`${API}/accounts/${env.CLOUDFLARE_ACCOUNT_ID}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20_000),
      }).catch(() => null);
      const json = await res?.json().catch(() => null);
      if (res?.ok && json?.success) return json.result;
      const passing = !res || res.ok || res.status === 429 || res.status >= 500;
      if (passing && attempt < WAITS.length) {
        await sleep(WAITS[attempt]);
        continue;
      }
      if (!res) throw new SetupError('Cloudflare API not reached');
      if (res.status === 401 || res.status === 403) throw new SetupError('not permitted: the API token needs "Vectorize: Edit"');
      throw Object.assign(new SetupError(`Cloudflare API answered HTTP ${res.status}`), { status: res.status });
    }
  };
}

/** Pure: wrangler.jsonc with the binding added once; throws when the vectorize list is not where it was. */
export function withBinding(config) {
  if (/^\s*\{ "binding": "SITE_INDEX"/m.test(config)) return config;
  const anchor = /^([ \t]*)\{ "binding": "QUOTES_INDEX", "index_name": "quotes-v1" \}/m;
  if (!anchor.test(config)) throw new SetupError('the vectorize list of wrangler.jsonc has changed');
  return config.replace(anchor, (line, indent) => `${line},\n${indent}${BINDING}`);
}

/** Creates what is missing, then reads everything back. Throws unless index and metadata indexes are all there. */
export async function ensureIndex(env, { fetch, log = console.log, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const api = client(env, { fetch, sleep });
  const call = (path, body) => api(`/vectorize/v2/indexes${path}`, body);
  const metadata = async () => ((await call(`/${INDEX.name}/metadata_index/list`))?.metadataIndexes ?? []).filter((m) => String(m.indexType).toLowerCase() === 'string').map((m) => m.propertyName);

  // The list instead of a GET of the index: a missing index is an empty answer there, not an error to interpret.
  const find = async () => ((await call('')) ?? []).find((i) => i.name === INDEX.name);
  let index = await find();
  if (!index) {
    const failed = await call('', { name: INDEX.name, description: 'Sections of the published pages (roadmap WP 3.1)', config: { dimensions: INDEX.dimensions, metric: INDEX.metric } }).then(() => null, (e) => e);
    index = await find();
    if (!index) throw new NoIndexError(failed?.message ?? `index ${INDEX.name} does not show up yet; run this again in a few minutes`);
    log(`index ${INDEX.name}: created`);
  } else log(`index ${INDEX.name}: exists`);
  if (Number(index.config?.dimensions) !== INDEX.dimensions || index.config?.metric !== INDEX.metric) throw new NoIndexError(`index ${INDEX.name} has another shape`);

  const have = await metadata();
  const missing = METADATA_INDEXES.filter((p) => !have.includes(p));
  let failed = null;
  for (const propertyName of missing) {
    await call(`/${INDEX.name}/metadata_index/create`, { propertyName, indexType: 'string' }).then(
      () => log(`metadata index ${propertyName}: created`),
      (e) => (failed ??= e),
    );
  }
  for (let i = 0; missing.length > 0 && i < 20; i++) {
    const now = await metadata();
    if (METADATA_INDEXES.every((p) => now.includes(p))) break;
    if (failed) throw failed;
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

/** --bind: { bind } = add the binding to this deploy or not, `why` when the index could not be confirmed; throws when the
 *  deploy has to wait. */
export async function decideBinding(env, o = {}) {
  try {
    await ensureIndex(env, o);
    return { bind: true };
  } catch (e) {
    const why = e instanceof SetupError ? e.message : 'unexpected answer';
    if (e instanceof NoIndexError) return { bind: false, why };
    let settings;
    try {
      settings = await client(env, o)(`/workers/scripts/${WORKER}/settings`);
    } catch (e2) {
      if (e2.status === 404) return { bind: false, why }; // the Worker was never deployed
      throw new SetupError(`${why}. The settings of the deployed Worker cannot be read either, and a deploy now could remove its index binding. Run this job again.`);
    }
    return { bind: (settings?.bindings ?? []).some((b) => b.type === 'vectorize' && b.name === 'SITE_INDEX' && b.index_name === INDEX.name), why };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.includes('--bind')) {
      const { bind, why } = await decideBinding(process.env);
      if (bind) {
        const file = new URL('../wrangler.jsonc', import.meta.url);
        writeFileSync(file, withBinding(readFileSync(file, 'utf8')));
      }
      if (why) console.log(`::warning title=Site index not checked::${why}. ${bind ? 'The deployed microns-ops has the binding SITE_INDEX, so it is kept.' : 'microns-ops is deployed without SITE_INDEX.'}`);
      else console.log('SITE_INDEX is part of this deploy');
    } else await ensureIndex(process.env);
  } catch (e) {
    console.log(`::error title=Site index::${e instanceof SetupError ? e.message : 'unexpected answer'}`);
    process.exitCode = 1;
  }
}
