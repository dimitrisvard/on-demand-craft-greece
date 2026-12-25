#!/usr/bin/env node
// Rebuild rule 9, signed-in areas: no hard-coded visible English in the customer portal, the partner portal
// and the dashboard shell. A heuristic over the TypeScript syntax tree; it fails on
//   - JSX text nodes that contain a word,
//   - string props that are shown or read out (title, placeholder, aria-label, alt, label, description ...),
//   - string literals that read like a sentence or a label anywhere else (toasts, errors, table headers, menu data),
//   - a translation key used there that lacks one of the 14 languages (locale files plus i18n-fragments), is an
//     English copy in most languages, or has other {{placeholders}} than the English text,
// unless the string is an argument of t(...) (the English default), is technical (class names, paths, ids,
// console output), or is on the allow-list below.
//
// Usage: node scripts/rebuild/check-i18n-hardcoded.mjs            check the portal and shell folders (exit 1 on a hit)
//        node scripts/rebuild/check-i18n-hardcoded.mjs --inventory <dir|file> ...   count per file, never fails
//        node scripts/rebuild/check-i18n-hardcoded.mjs --list <dir|file> ...       list every hit, never fails
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Folders and files that must be language-complete. */
export const CHECKED = [
  'src/components/customer-portal',
  'src/pages/customer',
  'src/components/partner-portal',
  'src/pages/partner',
  'src/components/dashboard/shell',
  'src/components/dashboard/DashboardOverview.tsx',
  'src/pages/Dashboard.tsx',
  // shared widgets the portals draw
  'src/components/shared/PartSpecsCard.tsx',
  'src/components/shared/PartThumbnail3D.tsx',
  'src/components/ThreeDViewerModal.tsx',
  'src/components/ui/close-label.tsx',
  // the "create a password" box
  'src/pages/QuoteSuccess.tsx',
];

/** Exact strings that may stay as they are: brand names, units, codes, formats. */
export const ALLOW = new Set([
  'Microns Hub', 'MICRONS HUB', 'PDF', 'STEP', 'STL', 'CAD', 'RFQ', 'PO', 'ID', 'EUR', 'IBAN', 'BIC',
  'Ctrl', 'Ctrl K', 'Esc', 'Enter', 'Xometry', 'CNC', 'SEO', 'URL', 'API', 'KB', 'MB', 'DXF', 'X-Ray',
]);

/** Props whose string value a person sees or hears. */
const VISIBLE_PROPS = new Set([
  'title', 'placeholder', 'alt', 'label', 'description', 'aria-label', 'aria-description', 'aria-placeholder',
  'aria-roledescription', 'aria-valuetext', 'heading', 'subtitle', 'text', 'tooltip', 'helperText', 'emptyText',
  'emptyMessage', 'message', 'hint', 'caption', 'confirmLabel', 'cancelLabel', 'actionLabel', 'eyebrow', 'lead',
  'summary', 'legend', 'buttonText', 'submitLabel', 'name_label',
]);
/** Object keys that carry visible text in menu and table data. */
const VISIBLE_KEYS = new Set([
  'label', 'title', 'description', 'placeholder', 'heading', 'subtitle', 'text', 'message', 'hint', 'tooltip',
  'group', 'header', 'caption', 'emptyText', 'name',
]);
/** Props and keys that never carry prose. */
const TECH_PROPS = new Set([
  'className', 'class', 'style', 'id', 'key', 'to', 'href', 'src', 'srcSet', 'type', 'role', 'variant', 'size',
  'name', 'value', 'htmlFor', 'target', 'rel', 'method', 'action', 'accept', 'autoComplete', 'inputMode', 'd',
  'viewBox', 'fill', 'stroke', 'side', 'align', 'tone', 'as', 'mode', 'dataKey', 'defaultValue', 'data-testid',
  'pattern', 'sizes', 'loading', 'decoding', 'fetchPriority', 'tabIndex', 'dir', 'lang', 'orientation', 'asChild',
  'strokeLinecap', 'strokeLinejoin', 'xmlns', 'path', 'element', 'queryKey', 'status', 'kind', 'icon', 'color',
]);
const TECH_CALLEES = /^(console\.\w+|require|import|navigate|useNavigate|from|select|eq|neq|in|is|order|or|ilike|like|gte|lte|gt|lt|rpc|channel|on|schema|filter|not|match|contains|includes|startsWith|endsWith|indexOf|split|join|replace|replaceAll|test|RegExp|getItem|setItem|removeItem|addEventListener|removeEventListener|querySelector|querySelectorAll|getElementById|createElement|setAttribute|getAttribute|localeCompare|toLocaleDateString|toLocaleString|toLocaleTimeString|DateTimeFormat|NumberFormat|DisplayNames|PluralRules|get|set|has|delete|append|fetch|cn|clsx|cva|twMerge|lazy|invoke|storage\.from|padStart|padEnd|useQuery|invalidateQueries|trackEvent|track|gtag|logEvent|searchParams\.\w+|params\.\w+|URLSearchParams|encodeURIComponent|useDashboardCrumbKey)$/;
const T_CALLEES = /^(t|i18n\.t|i18next\.t|tr|translate|tt|props\.t|ctx\.t)$/;

const hasWord = (s) => /\p{L}{2,}/u.test(s);
// A technical token: path, class list, identifier, MIME type, URL, date format, colour, number with unit.
function looksTechnical(s) {
  const v = s.trim();
  if (!hasWord(v)) return true;
  if (ALLOW.has(v)) return true;
  if (/^(https?:|mailto:|tel:|\/|\.\/|#|@\/|data:)/.test(v)) return true;
  if (/^[a-z0-9_.:\-/[\]=?&%+*,@]+$/.test(v)) return true;            // lower-case token(s) without spaces
  if (/^[\d.,\s×x…-]*\s*(mm|cm|m|kg|g|µm|mm²|cm²|mm³|cm³|in|KB|MB|GB|px|%|€|Ra|pcs)?$/.test(v)) return true; // number with a unit
  if (/^(\d+(\.\d+)?(px|rem|em|%)?\s+)+.*(rgba?\(|#[0-9a-f]{3,8}\b|solid|transparent)/i.test(v) || /^(@keyframes|rgba?\()/.test(v)) return true; // CSS value
  if (/^[A-Z0-9_]+$/.test(v)) return true;                             // CONSTANT
  if (/^[a-z][a-zA-Z0-9]*$/.test(v)) return true;                      // camelCase identifier
  if (/^[\w-]+\/[\w.+-]+$/.test(v)) return true;                       // mime type
  if (/^([a-z0-9!:[\]().%/_#-]+\s+)+[a-z0-9!:[\]().%/_#-]+$/.test(v) && /[-:[\]]/.test(v)) return true; // class list
  return false;
}
const UNIT = /^[\s\d.,:×x/|()-]*(mm|cm|kg|µm|mm²|cm²|mm³|cm³|in|KB|MB|GB|px|pcs)?[\s\d.,:×x/|()-]*$/;
function looksTechnicalUnit(v) { return ALLOW.has(v) || UNIT.test(v); }
// A template literal: prose when a word stands next to a space outside the ${...} holes.
function templateLooksLikeText(rawParts) {
  const parts = rawParts.map((p) => p.replace(/Microns Hub/g, ''));
  const joined = parts.join('\u0000');
  if (/^(https?:|mailto:|tel:|\/|\.\/|#|@\/|data:)/.test(joined.trim())) return false;
  const tokens = joined.split(/[\s\u0000]+/).filter(Boolean);
  const classy = tokens.length > 0 && tokens.every((x) => /^[a-z0-9!:[\]().%/_#,-]+$/.test(x)) && tokens.some((x) => /[-:[\]\d]/.test(x));
  if (classy) return false;
  return parts.some((p) => /\p{L}{2,}\s|\s\p{L}{2,}/u.test(p) && !UNIT.test(p)) || parts.some((p) => looksLikeText(p));
}
// Prose: a capitalised word, or two or more words.
function looksLikeText(s) {
  const v = s.trim();
  if (looksTechnical(v)) return false;
  if (/^\p{Lu}\p{Ll}+/u.test(v)) return true;
  if (/\p{L}{2,}\s+\p{L}{2,}/u.test(v)) return true;
  return false;
}

function calleeName(node) {
  if (!node) return '';
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) {
    const left = calleeName(node.expression);
    return left ? `${left.split('.').pop()}.${node.name.text}` : node.name.text;
  }
  return '';
}

function contextOf(node) {
  // Walk up: decide whether the literal is the default of a t() call, technical, or visible.
  let child = node;
  for (let p = node.parent; p; child = p, p = p.parent) {
    if (ts.isCallExpression(p) || ts.isNewExpression(p)) {
      const name = calleeName(p.expression);
      if (child !== p.expression) {
        if (T_CALLEES.test(name)) return 'translated';
        const last = name.split('.').pop();
        if (TECH_CALLEES.test(name) || TECH_CALLEES.test(last)) return 'technical';
      }
    }
    if (ts.isJsxAttribute(p)) {
      const name = p.name.getText();
      if (VISIBLE_PROPS.has(name)) return 'prop';
      if (TECH_PROPS.has(name) || name.startsWith('data-') || /^on[A-Z]/.test(name)) {
        // an event handler may raise a toast: keep looking only for handlers
        if (/^on[A-Z]/.test(name)) return 'code';
        return 'technical';
      }
      return 'prop-other';
    }
    if (ts.isPropertyAssignment(p) && child === p.initializer) {
      const key = p.name.getText().replace(/['"]/g, '');
      const obj = p.parent;
      const hasKey = ts.isObjectLiteralExpression(obj) && obj.properties.some((q) =>
        ts.isPropertyAssignment(q) && /^(key|i18nKey|tKey|\w+Key)$/.test(q.name.getText()));
      if (VISIBLE_KEYS.has(key)) return hasKey ? 'translated' : 'data';
      if (TECH_PROPS.has(key)) return 'technical';
    }
    if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
      ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(p.operatorToken.kind)) return 'technical';
    if (ts.isCaseClause(p) && child === p.expression) return 'technical';
    if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isTypeNode?.(p)) return 'technical';
    if (ts.isLiteralTypeNode(p) || ts.isTypeAliasDeclaration(p) || ts.isInterfaceDeclaration(p)) return 'technical';
    if (ts.isElementAccessExpression(p) && child === p.argumentExpression) return 'technical';
    if (ts.isThrowStatement(p)) return 'thrown';
  }
  return 'code';
}

export function scanSource(file, text) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const hits = [];
  const lineOf = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const lines = text.split('\n');
  // `// i18n-ignore` on the line, `// i18n-ignore-next` on the line before, or a block between
  // `/* i18n-ignore-start */` and `/* i18n-ignore-end */` (text stored for staff, never shown translated).
  const blocked = new Set();
  let inBlock = false;
  lines.forEach((l, i) => {
    if (/i18n-ignore-start/.test(l)) inBlock = true;
    if (inBlock) blocked.add(i + 1);
    if (/i18n-ignore-end/.test(l)) inBlock = false;
  });
  const ignored = (line) => blocked.has(line) || /i18n-ignore(?!-next|-start|-end)/.test(lines[line - 1] || '')
    || /i18n-ignore-next/.test(lines[line - 2] || '');
  const add = (n, kind, value) => {
    const line = lineOf(n);
    const v = value.replace(/\s+/g, ' ').trim();
    if (!v || ALLOW.has(v) || ignored(line)) return;
    hits.push({ line, kind, text: v });
  };
  const visit = (n) => {
    if (ts.isJsxText(n)) {
      const v = n.text.replace(/&[a-z]+;|&#\d+;/g, ' ').replace(/\s+/g, ' ').trim();
      if (hasWord(v) && !looksTechnicalUnit(v)) add(n, 'jsx-text', v);
    } else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) {
      const parts = ts.isTemplateExpression(n) ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)] : null;
      const value = parts ? parts.join(' … ') : n.text;
      const ctx = contextOf(n);
      if (parts) {
        if (!['translated', 'technical'].includes(ctx) && templateLooksLikeText(parts)) add(n, ctx === 'thrown' ? 'thrown' : 'string', value);
        n.templateSpans.forEach((s) => visit(s.expression));
        return;
      }
      if (ctx === 'prop') { if (hasWord(value) && !looksTechnical(value)) add(n, 'prop', value); }
      else if (ctx === 'data') { if (hasWord(value) && !looksTechnical(value)) add(n, 'data', value); }
      else if (ctx === 'code' || ctx === 'prop-other' || ctx === 'thrown') { if (looksLikeText(value)) add(n, ctx === 'thrown' ? 'thrown' : 'string', value); }
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

function walk(p, out = []) {
  if (!existsSync(p)) return out;
  if (statSync(p).isDirectory()) { for (const name of readdirSync(p)) walk(join(p, name), out); }
  else if (['.ts', '.tsx'].includes(extname(p)) && !/\.(test|spec)\.tsx?$/.test(p) && !p.endsWith('.d.ts')) out.push(p);
  return out;
}

// ---- every key used in the checked paths has all 14 languages (in the locale files or in a fragment) ----

const LANGS = ['cs', 'da', 'de', 'en', 'es', 'fi', 'fr', 'hu', 'it', 'nb', 'nl', 'pl', 'pt', 'sv'];
/** Keys whose text is the same in every language on purpose (abbreviations, formulas). */
const SAME_EVERYWHERE = new Set(['dash_nav_radar', 'dash_nav_seo', 'mh_portal_line_priced']);

/** Keys of t('key', ...) / t("key", ...) calls and of `key: '...'` / `labelKey: '...'` data rows. */
export function keysOf(text) {
  const keys = new Set();
  for (const m of text.matchAll(/\bt[r]?\(\s*['"]([a-zA-Z0-9_]+)['"]/g)) keys.add(m[1]);
  for (const m of text.matchAll(/\b(?:key|labelKey|titleKey|hintKey):\s*['"]((?:mh|dash)_[a-z0-9_]+)['"]/g)) keys.add(m[1]);
  for (const m of text.matchAll(/\[\s*'((?:mh|dash)_[a-z0-9_]+)',\s*'[^']*'\s*\]/g)) keys.add(m[1]); // [key, default] pairs
  return keys;
}

function loadCatalogue() {
  const dict = Object.fromEntries(LANGS.map((l) => [l, JSON.parse(readFileSync(join(ROOT, 'src/locales', l, 'translation.json'), 'utf8'))]));
  const dir = join(ROOT, 'scripts/rebuild/i18n-fragments');
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
      const frag = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      for (const [k, v] of Object.entries(frag)) for (const l of LANGS) if (v && typeof v[l] === 'string') dict[l][k] = v[l];
    }
  }
  return dict;
}

export function checkKeys(files) {
  const dict = loadCatalogue();
  const problems = [];
  const used = new Map();
  for (const file of files) for (const k of keysOf(readFileSync(file, 'utf8'))) if (!used.has(k)) used.set(k, relative(ROOT, file));
  for (const [k, file] of [...used].sort()) {
    const value = (l) => dict[l][k] ?? dict[l][`${k}_other`]; // plural keys are stored as key_one / key_other
    const missing = LANGS.filter((l) => typeof value(l) !== 'string' || value(l).trim() === '');
    if (missing.length) { problems.push(`${file}: ${k} has no text in ${missing.join(', ')}`); continue; }
    if (SAME_EVERYWHERE.has(k)) continue;
    const en = value('en');
    const copies = LANGS.filter((l) => l !== 'en' && value(l) === en);
    // A long text that equals the English one in most languages is an untranslated copy; short words
    // (Status, Menu, Vol.) are often the same word.
    if (copies.length >= 10 || (copies.length >= 4 && en.split(/\s+/).length > 3)) problems.push(`${file}: ${k} is the English text in ${copies.join(', ')}`);
    const holes = (v) => (v.match(/\{\{\s*\w+\s*\}\}/g) || []).map((x) => x.replace(/\s/g, '')).sort().join();
    const broken = LANGS.filter((l) => holes(value(l)) !== holes(en));
    if (broken.length) problems.push(`${file}: ${k} has other {{placeholders}} in ${broken.join(', ')}`);
  }
  return { problems, count: used.size };
}

function main() {
  const args = process.argv.slice(2);
  const inventory = args.includes('--inventory');
  const list = args.includes('--list');
  const targets = args.filter((a) => !a.startsWith('--'));
  const roots = targets.length ? targets : CHECKED;
  let total = 0;
  const rows = [];
  const allFiles = [];
  for (const root of roots) {
    for (const file of walk(join(ROOT, root)).sort()) {
      allFiles.push(file);
      const hits = scanSource(file, readFileSync(file, 'utf8'));
      if (!hits.length) continue;
      total += hits.length;
      rows.push([relative(ROOT, file), hits]);
    }
  }
  if (inventory) {
    for (const [file, hits] of rows) console.log(`${String(hits.length).padStart(5)}  ${file}`);
    console.log(`${String(total).padStart(5)}  total in ${rows.length} file(s)`);
    return 0;
  }
  for (const [file, hits] of rows) for (const h of hits) console.log(`${file}:${h.line}  [${h.kind}]  ${h.text.slice(0, 110)}`);
  if (list) { console.log(`${total} hard-coded string(s) in ${rows.length} file(s).`); return 0; }
  if (total) console.log(`\n${total} hard-coded string(s). Use t('key', 'English default'), or add a brand name or unit to ALLOW.`);
  else console.log(`No hard-coded visible strings in ${roots.length} checked path(s) (${allFiles.length} files).`);
  const keys = checkKeys(allFiles);
  for (const p of keys.problems) console.log(p);
  if (keys.problems.length) console.log(`\n${keys.problems.length} translation key problem(s).`);
  else console.log(`${keys.count} translation keys: all 14 languages present (locale files plus fragments).`);
  return total || keys.problems.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main());
