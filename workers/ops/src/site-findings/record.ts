// The findings of the weekly translation check in table site_findings (roadmap WP 7.6 on the table of WP 1.6). The nightly
// audit writes the same table from GitHub Actions (scripts/seo-audit/findings.ts), with the same meaning of the columns.
//
// Rules
//   - Only rows of PAGE_CHECKS are read or written; the audit closes only checks of its own list.
//   - Only check names and addresses are stored: a path of this site, never a text of the page.
//   - A finding seen again keeps first_seen_at. One that comes back after it was fixed starts anew.
//   - fixed_at is set only when this run looked for the finding: the check read the page, and for a link the run knows
//     whether it works. The check reads other pages every week, so "not found" alone means nothing.
//   - More than MAX_PER_CHECK findings of one check: the first ones are stored and nothing of that check is closed.
//   - Rows with a later time are left as they are. New and repeated findings are written before anything is closed.

import type { Db, Row } from '../db/postgrest';
import type { SiteFindings, StoredFinding } from '../content/translation-check-run';
import type { SiteCheck } from '../content/translation-check';
import { readAll } from '../digest/collect';
import { PAGE_CHECKS } from './checks';
import { FINDINGS_TABLE } from './repair';

export const MAX_PER_CHECK = 200;
const ADDRESS_MAX = 600;
/** Rows per statement (D1: 100 parameters). */
const ROWS = 15;
const IDS = 50;

interface StoredRow extends Row {
  id: string;
  check_name: string;
  url: string;
  target_url: string;
  last_seen_at: string;
  fixed_at: string | null;
}

function chunks<T>(all: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.slice(i * size, (i + 1) * size));
}

const keyOf = (check: string, url: string, target: string): string => `${check} ${url} ${target}`;

export function pageFindings(db: Db, siteOrigin: string): SiteFindings {
  const origin = siteOrigin.replace(/\/+$/, '');
  /** The path of an address of this site; null for any other text. */
  const path = (address: string): string | null => {
    const p = address.startsWith(`${origin}/`) ? address.slice(origin.length) : '';
    return p !== '' && p.length <= ADDRESS_MAX && !/^\/\/|[\p{Cc}\s]/u.test(p) ? p : null;
  };
  const rows = (): Promise<StoredRow[]> =>
    readAll<StoredRow>(db, FINDINGS_TABLE, 'id,check_name,url,target_url,last_seen_at,fixed_at', [['check_name', 'in', Object.keys(PAGE_CHECKS)]]);

  return {
    async open() {
      return (await rows())
        .filter((r) => r.fixed_at === null)
        .sort((a, b) => Date.parse(a.last_seen_at) - Date.parse(b.last_seen_at) || (a.id < b.id ? -1 : 1))
        .map((r): StoredFinding => ({ check: r.check_name as SiteCheck, url: origin + r.url, target: r.target_url === '' ? '' : origin + r.target_url }));
    },

    async record(run) {
      const at = run.at.toISOString();
      const found = new Map<string, { check_name: string; url: string; target_url: string }>();
      const perCheck = new Map<string, number>();
      for (const f of run.findings) {
        const url = path(f.url);
        const target_url = f.target === '' ? '' : path(f.target);
        if (url === null || target_url === null || found.has(keyOf(f.check, url, target_url))) continue;
        const n = (perCheck.get(f.check) ?? 0) + 1;
        perCheck.set(f.check, n);
        if (n <= MAX_PER_CHECK) found.set(keyOf(f.check, url, target_url), { check_name: f.check, url, target_url });
      }
      const read = new Set<string>();
      for (const [check, pages] of Object.entries(run.read)) {
        if ((perCheck.get(check) ?? 0) <= MAX_PER_CHECK) for (const p of pages) read.add(`${check} ${path(p)}`);
      }
      const unsure = new Set(run.unsure.map((u) => `${path(u.url)} ${path(u.target)}`));

      const again: string[] = [];
      const back: string[] = [];
      const fixed: string[] = [];
      for (const r of await rows()) {
        const seen = found.delete(keyOf(r.check_name, r.url, r.target_url));
        if (Date.parse(r.last_seen_at) > run.at.getTime()) continue;
        if (seen) (r.fixed_at === null ? again : back).push(r.id);
        else if (r.fixed_at === null && read.has(`${r.check_name} ${r.url}`) && !unsure.has(`${r.url} ${r.target_url}`)) fixed.push(r.id);
      }

      for (const part of chunks([...found.values()], ROWS)) {
        await db.insert(FINDINGS_TABLE, part.map((f) => ({ ...f, first_seen_at: at, last_seen_at: at })), { onConflict: ['check_name', 'url', 'target_url'], ignoreDuplicates: true });
      }
      const set = async (ids: readonly string[], patch: Row) => {
        for (const part of chunks(ids, IDS)) await db.update(FINDINGS_TABLE, patch, { filters: [['id', 'in', part]] });
      };
      await set(again, { last_seen_at: at });
      await set(back, { first_seen_at: at, last_seen_at: at, fixed_at: null });
      await set(fixed, { fixed_at: at });
    },
  };
}
