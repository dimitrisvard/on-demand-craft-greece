// The header both sides of the Fusion add-in use (roadmap WP 10.6), with the example the Python tests use as well.
import { describe, expect, it } from 'vitest';
import vector from '../../../../apps/fusion-addin/tests/handover-vector.json';
import { cleanFileName, decodeFiles, encodeFiles, kindOfName } from '../../src/business/addin-handover';

const enc = (v: unknown): string => encodeFiles(v as never);

describe('X-Handover-Files', () => {
  it('reads and writes the shared example', () => {
    expect(encodeFiles(vector.files)).toBe(vector.header);
    expect(decodeFiles(vector.header)).toEqual([{ ...vector.files[0], kind: 'step' }, { ...vector.files[1], kind: 'dxf' }]);
  });

  it('takes one STEP file, then at most one DXF file', () => {
    const f = (name: unknown, size: unknown = 1) => ({ name, size });
    expect(decodeFiles(enc([f('a.STP')]))).toEqual([{ name: 'a.STP', size: 1, kind: 'step' }]);
    for (const bad of [[], [f('a.dxf')], [f('a.step'), f('b.step')], [f('a.dxf'), f('a.step')], [f('a.step'), f('b.dxf'), f('c.dxf')], [f('a.exe')], [f('a.step.exe')], [f('a.step', 0)], [f('a.step', 1.5)], [f('a.step', '1')], [f(3)], [null], [f(`${'x'.repeat(120)}.step`)]]) {
      const header = btoa(JSON.stringify(bad)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
      expect(decodeFiles(header), JSON.stringify(bad)).toBeNull();
    }
    for (const bad of [null, '', '!!', btoa('{').replace(/=+$/, ''), 'A'.repeat(4001)]) expect(decodeFiles(bad)).toBeNull();
  });

  it('cleans names', () => {
    expect(cleanFileName('..\\..\\a/b:c\u0000\u202E.step')).toBe('.._.._a_b_c__.step');
    expect(cleanFileName('Teil Größe.step')).toBe('Teil Größe.step');
    expect([cleanFileName('  '), cleanFileName(1)]).toEqual([null, null]);
    expect([kindOfName('x.StEp'), kindOfName('x.dxf'), kindOfName('step')]).toEqual(['step', 'dxf', null]);
  });
});
