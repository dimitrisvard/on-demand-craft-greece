#!/usr/bin/env node
// Findings of the nightly full audit as SQL for table site_findings of D1 (roadmap WP 1.6).
//
//   node scripts/seo-audit/findings.ts seo-audit-out/findings.json > findings.sql      (statements, each ended by a NUL)
//   npx wrangler d1 execute microns-db --remote --command <one statement>   (.github/workflows/seo-audit.yml, job record)
//
// Rules
//   - Never `d1 execute --file` here: with --remote it is an import, during which the live database answers no query.
//     One statement is one --command, at most STATEMENT_BYTES long (limits: 100 KB per statement in D1, 128 KB per argument
//     in Linux). They run in order and stop at the first failure: fixed_at comes after every insert.
//   - Only check names and addresses are written, never a title, a link text or a page body.
//   - The weekly translation check of microns-ops writes findings of its own checks into the same table
//     (workers/ops/src/site-findings/record.ts). The two lists share no name, so neither closes a finding of the other.
//   - Every value is untrusted: check names must match CHECK_RE, addresses pass address() and are written as quoted
//     SQL text. A row that does not pass is left out, and then nothing of its check is marked as fixed.
//   - A finding seen again keeps first_seen_at. One that comes back after it was fixed starts anew.
//   - fixed_at is set only for a check that this run measured completely (`complete`), on findings it did not see.
//     A run that could not read the whole site has no complete check.
//   - A run older than the stored last_seen_at changes nothing, so a rerun of an old job is harmless.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export interface Finding {
  check: string;
  /** The page with the problem: path on the site, or a full address for an outside source. */
  url: string;
  /** The address the problem points at (link target), or ''. */
  target: string;
}

export interface FindingsFile {
  finished: string;
  /** Checks measured completely in this run. */
  complete: string[];
  findings: Finding[];
}

/** Findings stored per check and night; a check with more is not complete. */
export const MAX_PER_CHECK = 200;
export const ADDRESS_MAX = 600;
export const STATEMENT_BYTES = 60_000;
const KEEP_FIXED_DAYS = 180;
export const CHECK_RE = /^[a-z][a-z0-9_]{1,39}$/;

/** A path of the site or an https address without control characters, blanks or user info; null otherwise. */
export function address(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > ADDRESS_MAX) return null;
  if (/[\u0000-\u0020\u007f-\u009f\u2028\u2029]/.test(v)) return null;
  if (/^\/(?!\/)/.test(v)) return v;
  return /^https?:\/\/[^/@?#]+(?:[/?#]|$)/i.test(v) ? v : null;
}

/** SQL text literal. SQLite knows no backslash escapes, so doubling the quote is the whole rule. */
export function sqlText(v: string): string {
  return `'${v.replace(/'/g, "''")}'`;
}

/** 'YYYY-MM-DDTHH:MM:SS+00:00', which sorts together with the times the database writes itself. */
export function sqlTime(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) throw new Error('findings: finished is not a time');
  return `${new Date(t).toISOString().slice(0, 19)}+00:00`;
}

/** Deduplicated, capped findings of a run, and the checks that stay complete after the cap. */
export function packFindings(finished: string, hits: ReadonlyMap<string, ReadonlyArray<readonly [string, string]>>, measured: readonly string[]): FindingsFile {
  const findings: Finding[] = [];
  const cut = new Set<string>();
  for (const [check, rows] of hits) {
    const seen = new Set<string>();
    for (const [url, target] of rows) {
      const key = `${url} ${target}`;
      if (seen.has(key)) continue;
      if (seen.size === MAX_PER_CHECK) {
        cut.add(check);
        break;
      }
      seen.add(key);
      findings.push({ check, url, target });
    }
  }
  return { finished, complete: measured.filter((c) => !cut.has(c)), findings };
}

/** Rows in groups that stay below STATEMENT_BYTES together with the text around them. */
function chunks(rows: readonly string[]): string[][] {
  const out: string[][] = [];
  let size = Infinity;
  for (const row of rows) {
    const bytes = Buffer.byteLength(row) + 2;
    if (size + bytes > STATEMENT_BYTES - 1_000) {
      out.push([]);
      size = 0;
    }
    out[out.length - 1].push(row);
    size += bytes;
  }
  return out;
}

/** The statements in the order in which they must run. */
export function findingsStatements(f: FindingsFile): string[] {
  const at = sqlText(sqlTime(f.finished));
  const broken = new Set<string>();
  const rows: string[] = [];
  for (const x of f.findings) {
    const url = address(x.url);
    const target = x.target === '' ? '' : address(x.target);
    if (!CHECK_RE.test(x.check) || url === null || target === null) {
      broken.add(x.check);
      continue;
    }
    rows.push(`(${sqlText(x.check)}, ${sqlText(url)}, ${sqlText(target)}, ${at}, ${at})`);
  }
  const out: string[] = [];
  for (const part of chunks(rows)) {
    out.push(
      `INSERT INTO "site_findings" ("check_name", "url", "target_url", "first_seen_at", "last_seen_at") VALUES\n${part.join(',\n')}\n` +
        'ON CONFLICT ("check_name", "url", "target_url") DO UPDATE SET\n' +
        '  "first_seen_at" = CASE WHEN "fixed_at" IS NULL THEN "first_seen_at" ELSE excluded."first_seen_at" END,\n' +
        '  "repair" = CASE WHEN "fixed_at" IS NULL THEN "repair" END,\n' +
        '  "repaired_at" = CASE WHEN "fixed_at" IS NULL THEN "repaired_at" END,\n' +
        '  "repair_attempts" = CASE WHEN "fixed_at" IS NULL THEN "repair_attempts" ELSE 0 END,\n' +
        '  "last_seen_at" = excluded."last_seen_at", "fixed_at" = NULL\n' +
        'WHERE excluded."last_seen_at" >= "last_seen_at";',
    );
  }
  const complete = [...new Set(f.complete)].filter((c) => CHECK_RE.test(c) && !broken.has(c));
  if (complete.length > 0) {
    out.push(`UPDATE "site_findings" SET "fixed_at" = ${at} WHERE "fixed_at" IS NULL AND "last_seen_at" < ${at} AND "check_name" IN (${complete.map(sqlText).join(', ')});`);
  }
  const keep = sqlText(sqlTime(new Date(Date.parse(f.finished) - KEEP_FIXED_DAYS * 86_400_000).toISOString()));
  out.push(`DELETE FROM "site_findings" WHERE "fixed_at" < ${keep};`);
  return out;
}

export function findingsSql(f: FindingsFile): string {
  return `${findingsStatements(f).join('\n\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const statements = findingsStatements(JSON.parse(readFileSync(process.argv[2], 'utf8')) as FindingsFile);
  process.stdout.write(statements.map((s) => `${s}\0`).join(''));
}
