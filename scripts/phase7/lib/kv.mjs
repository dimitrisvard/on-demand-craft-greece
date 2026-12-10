// KV purge plan of purge-kv.mjs (PHASE7_SPEC.md §4.18): the namespace id comes from the site's wrangler.jsonc
// (`env.production`), the keys from `wrangler kv key list`, the deletion from `wrangler kv bulk delete`.
import { EXIT, ToolError } from './cli.mjs';

/** JSONC → JSON value: line and block comments outside strings and trailing commas removed. */
export function parseJsonc(text) {
  let out = '';
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += text[i + 1] ?? '';
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else {
      out += ch;
      i += 1;
    }
  }
  // Trailing commas (outside strings) before a closing bracket.
  let clean = '';
  inString = false;
  for (let j = 0; j < out.length; j++) {
    const ch = out[j];
    if (inString) {
      clean += ch;
      if (ch === '\\') clean += out[++j] ?? '';
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    if (ch === ',' && /^\s*[\]}]/.test(out.slice(j + 1, j + 200))) continue;
    clean += ch;
  }
  return JSON.parse(clean);
}

/**
 * The id of the KV namespace bound as `binding` in `env.<envName>` of a wrangler configuration. A placeholder such
 * as `<KV_ID_SEO_CACHE>` is refused for a remote run; a local run accepts it (local namespaces are keyed by the
 * configured string).
 */
export function namespaceIdOf(config, binding, envName = 'production', { local = false } = {}) {
  const scope = envName ? config.env?.[envName] : config;
  if (!scope) throw new ToolError(EXIT.FAILED, `the site configuration has no env.${envName}`);
  const ns = (scope.kv_namespaces ?? []).find((n) => n.binding === binding);
  if (!ns) throw new ToolError(EXIT.FAILED, `binding ${binding} is not a KV namespace of env.${envName}`);
  if (typeof ns.id === 'string' && /^[0-9a-f]{32}$/.test(ns.id)) return ns.id;
  if (local && typeof ns.id === 'string' && /^<?[A-Za-z0-9_-]{1,64}>?$/.test(ns.id)) return ns.id;
  throw new ToolError(EXIT.FAILED, `the namespace id of ${binding} is still a placeholder in the site configuration`);
}

/** Key names of a `wrangler kv key list` JSON document, all starting with `prefix`. */
export function keyNames(doc, prefix) {
  if (!Array.isArray(doc)) throw new ToolError(EXIT.FAILED, 'kv key list returned no list');
  const names = doc.map((k) => (typeof k === 'string' ? k : k?.name)).filter((n) => typeof n === 'string');
  if (names.some((n) => !n.startsWith(prefix))) throw new ToolError(EXIT.FAILED, 'kv key list returned a key outside the prefix');
  return names;
}

/** Batches of at most `size` keys for `kv bulk delete` (its limit is 10,000 per request). */
export function batches(names, size = 10_000) {
  const out = [];
  for (let i = 0; i < names.length; i += size) out.push(names.slice(i, i + size));
  return out;
}
