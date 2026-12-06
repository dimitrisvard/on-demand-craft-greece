// Small helpers shared by the Phase 7 schema generator (PHASE7_SPEC.md §4.3.5). No dependency outside Node.
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * True when the module with this `import.meta.url` is the script Node was started with. Compares URLs built the way
 * Node builds them (percent-encoded, symbolic links resolved), so a path with a space, a non-ASCII character or a
 * symlink still runs the command instead of exiting 0 without doing anything.
 */
export function isMainModule(importMetaUrl) {
  const script = process.argv[1];
  if (!script) return false;
  let real;
  try {
    real = realpathSync(script);
  } catch {
    return false;
  }
  return importMetaUrl === pathToFileURL(real).href;
}

/** Error of the generator: the message names the input that could not be translated; nothing is silently dropped. */
export class SchemaError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SchemaError';
  }
}

export function fail(message) {
  throw new SchemaError(message);
}

export function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** SQLite identifier, always double-quoted (column names such as "trigger", "key" or "value" are keywords). */
export function qid(name) {
  if (typeof name !== 'string' || name === '' || /["\0]/.test(name)) fail(`invalid identifier ${JSON.stringify(name)}`);
  return `"${name}"`;
}

/** SQL string literal with every quote doubled. */
export function qstr(text) {
  if (typeof text !== 'string') fail(`not a string: ${JSON.stringify(text)}`);
  if (text.includes('\0')) fail('a NUL character cannot be written into a SQL literal');
  return `'${text.replaceAll("'", "''")}'`;
}

/** JSON with object keys sorted, for deterministic hashes of metadata. */
export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Byte length of a string in UTF-8 (D1 limits are in bytes). */
export function utf8Bytes(text) {
  return Buffer.byteLength(text, 'utf8');
}

export function byName(a, b) {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

export function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
