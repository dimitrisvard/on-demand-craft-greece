// Command-line rules shared by every data-move tool (PHASE7_SPEC.md §4.18, common rules).
//
// Credentials come only from environment variables. A tool refuses (exit 2) an argument that carries a connection
// string, a password, a key file or a key-shaped value, and the options --dsn, --key and --token, without echoing the
// argument. Output is counts, table names, checksum verdicts and timings only: every line goes through `io.out` or
// `io.err`, never through a child process.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

/** True when the module at `moduleUrl` is the script Node was started with. */
export function isMain(moduleUrl) {
  return Boolean(process.argv[1]) && moduleUrl === pathToFileURL(process.argv[1]).href;
}

/** Exit codes of the tools. */
export const EXIT = Object.freeze({
  OK: 0,
  FAILED: 1, // a step failed or a check found a mismatch
  REFUSED: 2, // usage error or a refused argument, connection rule or output directory
  PREFLIGHT: 3, // export pre-flight: catalog drift, duplicate groups or NULLs in an added unique key
  DIFFERENT: 4, // diff.mjs: the two exports differ
});

/** A failure that ends the tool with `code` after printing `message` (which never carries a value). */
export class ToolError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ToolError';
    this.code = code;
  }
}

const CREDENTIAL_PATTERNS = [
  /postgres(?:ql)?:\/\//i,
  /password=/i,
  /sslkey/i,
  /[A-Za-z0-9_-]{32,}/, // JWT segments and API keys: 32 or more base64url characters in a row
];
const CREDENTIAL_OPTIONS = /^--(?:dsn|key|token)(?:=|$)/i;

/** True when an argument must be refused because it is, or carries, a credential (§4.18). */
export function credentialShaped(arg) {
  const s = String(arg);
  return CREDENTIAL_OPTIONS.test(s) || CREDENTIAL_PATTERNS.some((re) => re.test(s));
}

/** Throws ToolError(2) when any argument is credential-shaped. The message names no argument. */
export function refuseCredentialArgs(argv) {
  for (const a of argv) {
    if (credentialShaped(a)) {
      throw new ToolError(EXIT.REFUSED, 'refused: an argument looks like a credential or a connection string; credentials come only from environment variables');
    }
  }
}

/**
 * Parses `argv` against `options` (node:util parseArgs, strict). Unknown options and stray positionals are usage
 * errors (exit 2); the message names the option, never a value.
 * @param {string[]} argv
 * @param {Record<string, {type: 'string'|'boolean', multiple?: boolean}>} options
 * @param {{positionals?: number}} [o] the number of positionals allowed
 */
export function parseToolArgs(argv, options, { positionals = 0 } = {}) {
  refuseCredentialArgs(argv);
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: { help: { type: 'boolean', short: 'h' }, ...options }, strict: true, allowPositionals: positionals > 0 });
  } catch (e) {
    const m = /'(--?[A-Za-z0-9-]+)'/.exec(e.message);
    const what = e.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? `unknown option ${m ? m[1] : ''}`.trim()
      : e.code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE' ? `option ${m ? m[1] : ''} needs a value`.trim()
        : e.code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL' ? 'unexpected positional argument'
          : 'invalid arguments';
    throw new ToolError(EXIT.REFUSED, what);
  }
  if (parsed.positionals.length > positionals) throw new ToolError(EXIT.REFUSED, 'unexpected positional argument');
  return { values: parsed.values, positionals: parsed.positionals };
}

/** The default io: lines to the process streams. Tests pass collecting functions. */
export function defaultIo() {
  return {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
  };
}

/** Runs `main(argv, deps)` and turns a ToolError (or any error) into an exit code and one stderr line. */
export async function runTool(prefix, usage, main, argv, deps = {}) {
  const io = deps.io ?? defaultIo();
  try {
    return await main(argv, { ...deps, io });
  } catch (e) {
    if (e instanceof ToolError) {
      io.err(`${prefix}: ${e.message}`);
      if (e.code === EXIT.REFUSED && usage && /unknown option|needs a value|positional|usage/.test(e.message)) io.err(usage);
      return e.code;
    }
    // An unexpected error: print its class only (a message could carry a value read from a row or a child).
    io.err(`${prefix}: failed (${e?.name ?? 'Error'})`);
    return EXIT.FAILED;
  }
}

/** Elapsed seconds since `t0` (performance.now() milliseconds) with one decimal. */
export function seconds(t0, now = performance.now()) {
  return `${((now - t0) / 1000).toFixed(1)} s`;
}

/** Database names the tools accept (D1 database names; never a path or a query). */
export function checkDatabaseName(name) {
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(name)) throw new ToolError(EXIT.REFUSED, '--database must be a D1 database name');
  return name;
}

/**
 * Target options of the wrangler-backed tools: exactly one of --remote and --local; --persist-to and --wrangler-config
 * only with --local (production always uses the configuration of workers/ops). Both paths are made absolute against
 * the tool's working directory, because wrangler runs in workers/ops and would read a relative path from there.
 * (files.mjs assertLocalState checks where --persist-to lies.)
 */
export function targetFrom(values) {
  const remote = values.remote === true;
  const local = values.local === true;
  if (remote === local) throw new ToolError(EXIT.REFUSED, 'usage: exactly one of --remote and --local');
  if (remote && (values['persist-to'] !== undefined || values['wrangler-config'] !== undefined)) {
    throw new ToolError(EXIT.REFUSED, '--persist-to and --wrangler-config are for --local runs only');
  }
  const absolute = (p) => (local && p !== undefined ? resolve(p) : null);
  return { remote, persistTo: absolute(values['persist-to']), config: absolute(values['wrangler-config']) };
}

/** The option set of the wrangler-backed tools. */
export const TARGET_OPTIONS = {
  remote: { type: 'boolean' },
  local: { type: 'boolean' },
  'persist-to': { type: 'string' },
  'wrangler-config': { type: 'string' },
};
