// i18n-public-audit: every label table in middleware/labels (the text shared by the Worker crawler HTML and the
// React pages) must hold all 14 languages, and a non-English entry must not be an English copy. A table is any
// exported object (at any depth) whose keys include 'en' and at least one more language code.
// Strings of more than three words that equal the English one fail unless they are in ALLOWED_SAME (names, grades,
// standards, file-type lists: text that is the same in every language on purpose).
import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../../../middleware/types';
import * as blogCategoryLabels from '../../../middleware/labels/blogCategoryLabels';
import * as blogLabels from '../../../middleware/labels/blogLabels';
import * as contentPageLabels from '../../../middleware/labels/contentPageLabels';
import * as homeLabels from '../../../middleware/labels/homeLabels';
import * as legalLabels from '../../../middleware/labels/legalLabels';
import * as materialLabels from '../../../middleware/labels/materialLabels';
import * as notFoundLabels from '../../../middleware/labels/notFoundLabels';
import * as pageMetaLabels from '../../../middleware/labels/pageMetaLabels';
import * as quoteLabels from '../../../middleware/labels/quoteLabels';
import * as servicePageLabels from '../../../middleware/labels/servicePageLabels';
import pageMeta from '../../../middleware/labels/page-meta.json';

const MODULES: Record<string, unknown> = {
  blogCategoryLabels, blogLabels, contentPageLabels, homeLabels, legalLabels, materialLabels, notFoundLabels,
  pageMetaLabels, quoteLabels, servicePageLabels, pageMeta,
};

const LANG_SET = new Set<string>(LANGUAGES);
// Tables that are English-only by design (the material pages exist only under /en/materials for now).
const ENGLISH_ONLY_MODULES = new Set(['materialLabels']);

/** Same text in every language on purpose. Matched against the whole string. */
const ALLOWED_SAME: RegExp[] = [
  /^[\d\s.,:;()\/+×x°µ%±<>=-]*$/,                         // numbers and symbols only
  /^(STEP|STP|IGES|IGS|STL|DXF|DWG|PDF|SLDPRT|X_T)([,\s/]+(STEP|STP|IGES|IGS|STL|DXF|DWG|PDF|SLDPRT|X_T))*\.?$/i, // file types
  /^(EN|ISO|DIN|ASTM|AISI|RAL|Ra|PA|ABS|POM|PEEK|PC|PMMA|SLS|MJF|FDM|SLA|CNC|MIG|TIG)\b[\w\s.,:;()\/+-]*$/, // grades, standards, process codes
  /^Microns Hub\b.{0,40}$/,                                 // the brand, legal name lines
  /^(_ga|_gcl_au|_ga_[A-Z0-9]+|preferred-language|cookie_consent_choice|mh_quote_popup_last_shown)$/, // storage names
];

type Leaf = { path: string; value: string };

function leaves(node: unknown, path: string, out: Leaf[]): Leaf[] {
  if (typeof node === 'string') out.push({ path, value: node });
  else if (Array.isArray(node)) node.forEach((v, i) => leaves(v, `${path}[${i}]`, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) leaves(v, `${path}.${k}`, out);
  return out;
}

function isLangTable(node: unknown): node is Record<string, unknown> {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
  const keys = Object.keys(node);
  return keys.includes('en') && keys.some((k) => k !== 'en' && LANG_SET.has(k)) && keys.every((k) => LANG_SET.has(k));
}

function findTables(node: unknown, path: string, out: Array<{ path: string; table: Record<string, unknown> }>, seen = new Set<unknown>()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return out;
  seen.add(node);
  if (isLangTable(node)) { out.push({ path, table: node }); return out; }
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) findTables(v, `${path}.${k}`, out, seen);
  return out;
}

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const allowed = (s: string) => ALLOWED_SAME.some((re) => re.test(s.trim()));

export function auditLabelTables() {
  const missing: string[] = [];
  const englishCopies: string[] = [];
  let tables = 0;
  for (const [name, mod] of Object.entries(MODULES)) {
    if (ENGLISH_ONLY_MODULES.has(name)) continue;
    for (const { path, table } of findTables(mod, name, [])) {
      tables++;
      for (const lang of LANGUAGES) if (!(lang in table)) missing.push(`${path}: no "${lang}"`);
      const en = new Map(leaves(table.en, '', []).map((l) => [l.path, l.value]));
      for (const lang of LANGUAGES) {
        if (lang === 'en' || !(lang in table)) continue;
        const own = leaves(table[lang], '', []);
        const ownPaths = new Set(own.map((l) => l.path));
        for (const p of en.keys()) {
          if (ownPaths.has(p)) continue;
          // A list may be shorter in a translation (the blog category introductions drop a paragraph to stay
          // inside the word limit), but it must not be empty.
          const list = p.match(/^(.*)\[(\d+)\]$/);
          if (list && ownPaths.has(`${list[1]}[0]`)) continue;
          missing.push(`${path}.${lang}${p}: missing (English has it)`);
        }
        for (const l of own) {
          const e = en.get(l.path);
          if (e !== undefined && e === l.value && wordCount(e) > 3 && !allowed(e)) englishCopies.push(`${path}.${lang}${l.path}: "${e.slice(0, 80)}"`);
        }
      }
    }
  }
  return { tables, missing, englishCopies };
}

describe('middleware/labels: all 14 languages, no English copies', () => {
  const result = auditLabelTables();

  it('finds the label tables', () => {
    expect(result.tables).toBeGreaterThan(20);
  });

  it('every label table has all 14 languages and every English leaf in each of them', () => {
    expect(result.missing).toEqual([]);
  });

  it('no non-English label of more than three words equals the English one', () => {
    expect(result.englishCopies).toEqual([]);
  });
});
