#!/usr/bin/env node
// Takes the owner's table of bending values into data/bend-rules.json (roadmap WP 10.5).
//
//   npm run bend-data                          checks data/bend-rules.json and says whether it can go live
//   npm run bend-data -- <table.xlsx|.csv>     checks the table and, if nothing is wrong, writes data/bend-rules.json
//       --process "Air bending"                the bending process, if the owner names it
//       --preview <folder>                     also writes every download there, to open in the programs (not the PDF)
//
// The table has the columns of data/bend-rules-template.csv, in any order. CSV with ; , or tab; decimal comma or point.
// k_factor or bend_deduction_mm may stay empty: the other one gives it. standard may stay empty where a material and
// thickness has one row. A wrong table changes nothing: every problem is printed with its row and the exit code is 1.
// In an Excel file material and tool must be text cells: as a number, 1.4310 is stored as 1.431.
// Version and date are set here; the same values again keep both.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SOURCE = join(ROOT, 'data/bend-rules.json');
const NUMBERS = ['thickness_mm', 'die_opening_mm', 'inside_radius_mm', 'k_factor', 'bend_deduction_mm', 'min_flange_mm'];
const COLUMNS = ['material', 'tool', ...NUMBERS, 'standard'];

/** The checks and generators of the website, so there is one set of rules. */
async function shared() {
  const out = await build({
    stdin: { contents: "export * from './rules'; export * from './files';", resolveDir: join(ROOT, 'middleware/bend-data'), loader: 'ts' },
    bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString('base64')}`);
}

/** The cells of a CSV text; the separator is the one of the header line. */
export function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const head = clean.split(/\r?\n/, 1)[0];
  const separator = [';', '\t', ','].reduce((best, s) => (head.split(s).length > head.split(best).length ? s : best), ';');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (clean[i + 1] === '"') cell += clean[++i];
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === separator) { row.push(cell); cell = ''; }
    else if (c === '\n') { rows.push([...row, cell]); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  return cell !== '' || row.length > 0 ? [...rows, [...row, cell]] : rows;
}

/** The cells of the first sheet; cells of an Excel file keep their type (text or number). */
export function readTable(path) {
  if (extname(path).toLowerCase() === '.csv') return parseCsv(readFileSync(path, 'utf8'));
  const xlsx = createRequire(import.meta.url)('xlsx');
  const book = xlsx.read(readFileSync(path), { type: 'buffer' });
  return xlsx.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, raw: true, defval: '' });
}

/** Rows of the table as rules; problems in plain sentences (row 1 = first row of values). */
export function rulesFromTable(cells, { bendOf, kFromDeduction }) {
  const problems = [];
  const names = (cells[0] ?? []).map((h) => String(h).trim().toLowerCase());
  const missing = COLUMNS.filter((c) => !names.includes(c));
  if (missing.length > 0) return { rules: [], problems: [`The first line must name the columns; missing: ${missing.join(', ')}.`] };
  const rules = cells.slice(1).filter((r) => r.some((c) => String(c ?? '').trim() !== '')).map((r, i) => {
    const text = (name) => String(r[names.indexOf(name)] ?? '').trim();
    const bad = (name, why) => { problems.push(`Row ${i + 1}, ${name}: ${why}.`); return NaN; };
    for (const name of ['material', 'tool']) {
      const cell = r[names.indexOf(name)];
      if (typeof cell === 'number') bad(name, `the cell holds the number ${cell}, and a number loses zeros at the end; format the column as text and enter the name again`);
    }
    const n = Object.fromEntries(NUMBERS.map((name) => {
      const s = text(name);
      if (s === '') return [name, null];
      return [name, /^\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : bad(name, `"${s}" is not a number`)];
    }));
    const base = { thickness_mm: n.thickness_mm, inside_radius_mm: n.inside_radius_mm };
    const known = Number.isFinite(base.thickness_mm) && Number.isFinite(base.inside_radius_mm);
    if (n.k_factor === null && n.bend_deduction_mm === null) bad('k_factor', 'enter the K-factor or the bend deduction');
    else if (known && n.k_factor === null) n.k_factor = Number(kFromDeduction(base.thickness_mm, base.inside_radius_mm, n.bend_deduction_mm).toFixed(3));
    else if (known && n.bend_deduction_mm === null) n.bend_deduction_mm = Number((bendOf({ ...base, k_factor: n.k_factor })?.bend_deduction_mm ?? NaN).toFixed(2));
    const mark = text('standard').toLowerCase();
    const standard = ['yes', 'y', 'x', '1', 'true', 'ja', 'ναι'].includes(mark) ? true : ['no', 'n', '0', 'false', 'nein', 'όχι'].includes(mark) ? false : mark === '' ? null : bad('standard', `"${mark}" is not yes or no`);
    return {
      material: text('material'), thickness_mm: n.thickness_mm, tool: text('tool'), die_opening_mm: n.die_opening_mm, inside_radius_mm: n.inside_radius_mm,
      k_factor: n.k_factor, bend_deduction_mm: n.bend_deduction_mm, min_flange_mm: n.min_flange_mm, standard,
    };
  });
  const alone = (rule) => rules.filter((x) => x.material === rule.material && x.thickness_mm === rule.thickness_mm).length === 1;
  return { rules: rules.map((x) => ({ ...x, standard: x.standard ?? alone(x) })), problems };
}

/** The new content of data/bend-rules.json, or what is wrong. `current` is the file as it is. */
export function takeTable(cells, current, lib, { today, process: name }) {
  const { rules, problems } = rulesFromTable(cells, lib);
  if (problems.length > 0) return { problems };
  const data = { ...current, status: 'workshop', process: name ?? current.process, rules };
  const same = current.status === 'workshop' && JSON.stringify(data) === JSON.stringify(current);
  if (!same) Object.assign(data, { version: current.status === 'workshop' ? current.version + 1 : 1, date: today });
  return { data, same, problems: lib.bendDataProblems(data) };
}

async function main(args) {
  const options = {};
  const files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--process' || args[i] === '--preview') options[args[i].slice(2)] = args[++i];
    else files.push(args[i]);
  }
  const lib = await shared();
  const current = JSON.parse(readFileSync(SOURCE, 'utf8'));
  let data = current;
  let problems;
  if (files.length > 0) {
    const taken = takeTable(readTable(resolve(files[0])), current, lib, { today: new Date().toISOString().slice(0, 10), process: options.process });
    problems = taken.problems;
    if (problems.length === 0) {
      data = taken.data;
      if (!taken.same) writeFileSync(SOURCE, `${JSON.stringify(data, null, 2)}\n`);
      console.log(taken.same ? `The values are the same as in version ${data.version}; nothing changed.` : `Written: data/bend-rules.json, version ${data.version}, ${data.date}.`);
    }
  } else problems = lib.bendDataProblems(current);
  if (problems.length > 0) {
    console.error(`Nothing was changed. Please correct:\n${problems.map((p) => `  ${p}`).join('\n')}`);
    return 1;
  }
  for (const m of lib.byMaterial(data)) console.log(`${m.material}: ${m.sheets.map((s) => `${s.thickness_mm} mm (radius ${s.rules.map((r) => r.inside_radius_mm).join(', ')})`).join('; ')}`);
  if (options.preview) {
    mkdirSync(options.preview, { recursive: true });
    for (const name of lib.bendFileNames(data)) writeFileSync(join(options.preview, name), lib.bendFile(data, name).body);
    console.log(`Downloads written to ${resolve(options.preview)}.`);
  }
  console.log(data.status === 'example' ? 'These are examples: the page cannot be switched on.' : 'Ready. After the next deploy the page can be switched on.');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
