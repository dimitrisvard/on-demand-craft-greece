#!/usr/bin/env node
// Refreshes the committed live structure snapshot (PHASE7_SPEC.md §4.3.5, §4.3.7).
//
//   node scripts/phase7/schema/snapshot.mjs --dsn-env P7_SOURCE_DSN --out scripts/phase7/schema/live-structure.json
//       Reads the catalog of the public schema in one READ ONLY transaction (owner or Claude, read-only session).
//       The connection string comes only from the environment variable named by --dsn-env, the CA certificate from
//       P7_SOURCE_CA; TLS is verified against that certificate, so a connection string that carries TLS parameters
//       (sslmode, ssl, sslrootcert, …, which pg would apply over the verified settings) is refused, as is the
//       transaction pooler port 6543 (exit 2, before any connection). Needs `pg` from scripts/phase7
//       (npm --prefix scripts/phase7 ci).
//   node scripts/phase7/schema/snapshot.mjs --from-json <catalog dump> --out <file>
//       Strips an existing catalog dump of the same shape (no network).
//
// Output: structure only (tables, columns, types, defaults, keys, CHECKs, indexes, enums, sequences without their
// value, the view definition). The tool prints counts only.
import { readFileSync, writeFileSync } from 'node:fs';
import { CATALOG_QUERIES, assembleCatalog, credentialShaped, dsnRefusal, snapshotViolations, stripStructure } from './lib/catalog.mjs';
import { isMainModule } from './lib/util.mjs';

const USAGE = `usage:
  node scripts/phase7/schema/snapshot.mjs --dsn-env <ENV NAME> --out <file>
  node scripts/phase7/schema/snapshot.mjs --from-json <catalog dump> --out <file>`;

/** Pretty JSON that keeps flat records (a column, a key, an index) on one line. */
export function formatStructure(value, indent = '') {
  const flat = (v) => v === null || typeof v !== 'object' || (Array.isArray(v) ? v.every((x) => x === null || typeof x !== 'object') : Object.values(v).every((x) => x === null || typeof x !== 'object' || (Array.isArray(x) && x.every((y) => y === null || typeof y !== 'object'))));
  if (flat(value)) return JSON.stringify(value);
  const next = `${indent}  `;
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    return `[\n${value.map((v) => `${next}${formatStructure(v, next)}`).join(',\n')}\n${indent}]`;
  }
  const keys = Object.keys(value);
  if (!keys.length) return '{}';
  return `{\n${keys.map((k) => `${next}${JSON.stringify(k)}: ${formatStructure(value[k], next)}`).join(',\n')}\n${indent}}`;
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dsn-env' || a === '--out' || a === '--from-json' || a === '--schema') {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      o[a.slice(2)] = v;
    } else if (a === '--help' || a === '-h') o.help = true;
    else throw new Error(`unknown argument ${a.startsWith('--') ? a.split('=')[0] : '(value)'}`);
  }
  return o;
}

/** The source DSN from the environment, or the reason it is refused before any connection (exit 2). */
function sourceDsn(dsnEnv) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(dsnEnv)) return { refused: '--dsn-env names an environment variable (upper case)' };
  const dsn = process.env[dsnEnv];
  if (!dsn) return { refused: `environment variable ${dsnEnv} is not set` };
  const refused = dsnRefusal(dsn);
  return refused ? { refused } : { dsn };
}

async function readCatalog(dsn, schema) {
  const caFile = process.env.P7_SOURCE_CA;
  if (!caFile) throw new Error('P7_SOURCE_CA (the CA certificate file of the database) is not set');
  let pg;
  try {
    pg = (await import('pg')).default;
  } catch {
    throw new Error('the pg package is not installed: npm --prefix scripts/phase7 ci');
  }
  const client = new pg.Client({ connectionString: dsn, ssl: { rejectUnauthorized: true, ca: readFileSync(caFile, 'utf8') } });
  await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout = '60s'");
    const rows = {};
    for (const [k, sql] of Object.entries(CATALOG_QUERIES)) rows[k] = (await client.query(sql, [schema])).rows;
    await client.query('COMMIT');
    return assembleCatalog(rows, { schema, capturedAt: new Date().toISOString().slice(0, 16) + 'Z' });
  } finally {
    await client.end().catch(() => {});
  }
}

export async function main(argv) {
  for (const a of argv) {
    if (credentialShaped(a)) {
      process.stderr.write('refused: an argument looks like a credential or a connection string; pass it in the environment\n');
      return 2;
    }
  }
  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    process.stderr.write(`${e.message}\n${USAGE}\n`);
    return 2;
  }
  if (o.help) { process.stdout.write(`${USAGE}\n`); return 0; }
  if (!o.out || (!o['dsn-env'] === !o['from-json'])) { process.stderr.write(`${USAGE}\n`); return 2; }
  let dsn = null;
  if (o['dsn-env']) {
    const src = sourceDsn(o['dsn-env']);
    if (src.refused) { process.stderr.write(`refused: ${src.refused}\n`); return 2; }
    dsn = src.dsn;
  }
  let raw;
  try {
    raw = o['from-json'] ? JSON.parse(readFileSync(o['from-json'], 'utf8')) : await readCatalog(dsn, o.schema ?? 'public');
  } catch (e) {
    process.stderr.write(`snapshot failed: ${e.message}\n`);
    return 1;
  }
  const structure = stripStructure(raw);
  const violations = snapshotViolations(structure);
  if (violations.length) {
    process.stderr.write(`snapshot refused (${violations.length} findings, first: ${violations[0]})\n`);
    return 1;
  }
  writeFileSync(o.out, `${formatStructure(structure)}\n`);
  const columns = Object.values(structure.tables).reduce((n, t) => n + t.columns.length, 0);
  process.stdout.write(`tables ${Object.keys(structure.tables).length} columns ${columns} views ${Object.keys(structure.views).length} enums ${Object.keys(structure.enums).length} sequences ${structure.sequences.length}\n`);
  return 0;
}

if (isMainModule(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
