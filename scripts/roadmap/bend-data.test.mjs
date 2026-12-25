// The command that takes the owner's table (roadmap WP 10.5). Example numbers only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { parseCsv, readTable, rulesFromTable, takeTable } from './bend-data.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const out = await build({ entryPoints: [`${ROOT}middleware/bend-data/rules.ts`], bundle: true, write: false, format: 'esm', logLevel: 'silent' });
const lib = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString('base64')}`);
const HEAD = 'material;thickness_mm;tool;die_opening_mm;inside_radius_mm;k_factor;bend_deduction_mm;min_flange_mm;standard';
const example = { schema: 1, status: 'example', name: 'Microns Hub bend data', version: 0, date: '2026-01-01', page: lib.BEND_DATA_PAGE, process: 'Sheet metal bending', bend_angle_deg: 90, rules: [] };
const take = (text, current = example) => takeTable(parseCsv(text), current, lib, { today: '2027-01-31' });

test('semicolon, comma, tab, decimal comma, quotes, columns in any order', () => {
  const rows = [['Test 1', '2', 'V16', '16', '2', '0.41', '', '12', '']];
  const want = { material: 'Test 1', thickness_mm: 2, tool: 'V16', die_opening_mm: 16, inside_radius_mm: 2, k_factor: 0.41, bend_deduction_mm: 3.57, min_flange_mm: 12, standard: true };
  for (const text of [
    `${HEAD}\n${rows[0].join(';').replace('0.41', '0,41')}\n;;;;;;;;\n`,
    `\uFEFF${HEAD.replaceAll(';', ',')}\r\n${rows[0].join(',')}\r\n`,
    `${HEAD.replaceAll(';', ',')}\n${rows[0].join(',').replace('0.41', '"0,41"')}`,
    `${HEAD.replaceAll(';', '\t')}\n${rows[0].join('\t')}`,
    'Standard;min_flange_mm;bend_deduction_mm;k_factor;inside_radius_mm;die_opening_mm;tool;thickness_mm;MATERIAL\n;12;;0,41;2;16;V16;2;Test 1',
  ]) assert.deepEqual(rulesFromTable(parseCsv(text), lib), { rules: [want], problems: [] });
});

test('one of K-factor and deduction is enough; the result passes the checks; version and date', () => {
  const first = take(`${HEAD}\nTest 1;2;V16;16;2;;3,57;12;yes\nTest 1;2;V20;20;3;0,437;;14,5;no`);
  assert.deepEqual(first.problems, []);
  assert.equal(first.data.rules[0].k_factor, 0.41);
  assert.deepEqual([first.data.status, first.data.version, first.data.date], ['workshop', 1, '2027-01-31']);
  const again = take(`${HEAD}\nTest 1;2;V16;16;2;;3,57;12;yes\nTest 1;2;V20;20;3;0,437;;14,5;no`, first.data);
  assert.equal(again.same, true);
  assert.equal(again.data.version, 1);
  const changed = take(`${HEAD}\nTest 1;2;V16;16;2;;3,57;13;`, first.data);
  assert.equal(changed.data.version, 2);
});

test('mistakes are named with their row', () => {
  assert.match(take('material;tool\nx;y').problems[0], /missing: thickness_mm/);
  assert.deepEqual(take(`${HEAD}\nTest 1;two;V16;16;2;;;12;maybe`).problems, ['Row 1, thickness_mm: "two" is not a number.', 'Row 1, k_factor: enter the K-factor or the bend deduction.', 'Row 1, standard: "maybe" is not yes or no.']);
  assert.match(take(`${HEAD}\nTest 1;2;V16;16;2;0,41;4,2;12;`).problems[0], /4.2 does not fit/);
  assert.match(take(`${HEAD}\n=1+1;2;V16;16;2;0,41;;12;`).problems[0], /material: enter a name/);
});

test('an Excel file: a material or tool typed as a number is refused, as text it is taken', () => {
  const xlsx = createRequire(import.meta.url)('xlsx');
  const folder = mkdtempSync(join(tmpdir(), 'bend-data-'));
  const takeXlsx = (material, tool) => {
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([HEAD.split(';'), [material, 2, tool, 16, 2, 0.41, '', 11, '']]), 'Table');
    const file = join(folder, 'table.xlsx');
    writeFileSync(file, xlsx.write(book, { type: 'buffer', bookType: 'xlsx' }));
    return takeTable(readTable(file), example, lib, { today: '2027-01-31' });
  };
  try {
    const wrong = takeXlsx(1.4310, 16).problems;
    assert.equal(wrong.length, 2);
    assert.match(wrong[0], /^Row 1, material: the cell holds the number 1.431, .*format the column as text/);
    assert.match(wrong[1], /^Row 1, tool: the cell holds the number 16,/);
    const right = takeXlsx('1.4310', '16');
    assert.deepEqual(right.problems, []);
    assert.deepEqual([right.data.rules[0].material, right.data.rules[0].tool], ['1.4310', '16']);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('a CSV in which a spreadsheet dropped the last zero of the material number', () => {
  assert.match(take(`${HEAD}\n1.431;2;V16;16;2;0,41;;12;`).problems[0], /^Row 1, material: "1.431" is not a complete material number.*If it is 1.4310,/);
  assert.deepEqual(take(`${HEAD}\n1.4310;2;V16;16;2;0,41;;12;`).problems, []);
});

test('the command: the template is refused and nothing is written', () => {
  const file = `${ROOT}data/bend-rules.json`;
  const before = readFileSync(file, 'utf8');
  const run = (...args) => {
    try {
      return { code: 0, text: execFileSync(process.execPath, [`${ROOT}scripts/roadmap/bend-data.mjs`, ...args], { encoding: 'utf8', stdio: 'pipe' }) };
    } catch (e) {
      return { code: e.status, text: e.stderr };
    }
  };
  const refused = run(`${ROOT}data/bend-rules-template.csv`);
  assert.equal(refused.code, 1);
  assert.match(refused.text, /Nothing was changed[\s\S]*Row 1 is still an example/);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.equal(run().code, 0);
});
