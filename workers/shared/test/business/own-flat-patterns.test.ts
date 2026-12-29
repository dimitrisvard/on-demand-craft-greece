// The patterns our own nesting once stored with a request (request-facts.ts, withoutOwnFlatPatterns): which DXF is ours and
// which one the customer sent. Older patterns can be wrong, and a partner cuts from what he gets.

import { describe, expect, it } from 'vitest';
import { withoutOwnFlatPatterns } from '../../src/business/request-facts';

const part = (id: string | undefined, ...files: string[]) => ({ id, original_values: { files } });
const file = (id: string, file_name: string, part_id: string | null = null, file_type: string | null = 'application/dxf', source = 'web') => ({ id, file_name, part_id, file_type, source });
const kept = (files: ReturnType<typeof file>[], parts: unknown[]): string[] => withoutOwnFlatPatterns(files, parts).map((f) => f.id);

describe('withoutOwnFlatPatterns', () => {
  // The quote form makes one part per dropped file, and the old nesting stored its DXF with the part of the STEP file.
  it('a name clears a DXF only for the part it belongs to', () => {
    const files = [file('step', 'bracket.step', 'p1', ''), file('ours', 'bracket.dxf', 'p1'), file('theirs', 'bracket.dxf', 'p2')];
    expect(kept(files, [part('p1', 'bracket.step'), part('p2', 'bracket.dxf')])).toEqual(['step', 'theirs']);
    // Both in one part: the customer sent it.
    expect(kept(files.slice(0, 2), [part('p1', 'bracket.step', 'bracket.dxf')])).toEqual(['step', 'ours']);
  });

  it('a DXF of another part is no pattern of this STEP file, whatever type the computer gave it', () => {
    // Added to part 2 later, so no part names it.
    expect(kept([file('step', 'bracket.step', 'p1', ''), file('later', 'bracket.dxf', 'p2')], [part('p1', 'bracket.step'), part('p2', 'plan.pdf')])).toEqual(['step', 'later']);
  });

  it('a file without a part, or of a part that is gone, is judged by the names of all parts', () => {
    const files = [file('step', 'bracket.step', 'p1', ''), file('loose', 'bracket.dxf'), file('gone', 'bracket.dxf', 'p9')];
    expect(kept(files, [part('p1', 'bracket.step'), part('p2', 'bracket.dxf')])).toEqual(['step', 'loose', 'gone']);
    expect(kept(files, [part('p1', 'bracket.step')])).toEqual(['step']);
    // A STEP file without a part may belong to any of them.
    expect(kept([file('step', 'bracket.step', null, ''), file('ours', 'bracket.dxf', 'p1')], [part('p1')])).toEqual(['step']);
  });

  it('knows the model that was replaced since by the name the part gives, and a mail by its source', () => {
    expect(kept([file('new', 'bracket_v2.step', 'p1', ''), file('ours', 'bracket.dxf', 'p1')], [part('p1', 'bracket.step')])).toEqual(['new']);
    expect(kept([file('step', 'a.step', 'p1', ''), file('mail', 'a.dxf', 'p1', 'application/dxf', 'email'), file('tp', 'a.dxf', 'p1', 'application/dxf', 'techpilot'), file('typed', 'a.dxf', 'p1', 'image/vnd.dxf')], [part('p1')])).toEqual(['step', 'mail', 'tp', 'typed']);
  });

  // The old nesting put its DXF next to the STEP file. The quote form uses RFQ-1/part-x, the portal and the dashboard <id of the request>/<id of the part>.
  const at = (f: ReturnType<typeof file>, folder: string) => ({ ...f, file_path: `${folder}/${f.file_name}` });
  const FORM = 'RFQ-1/part-bracket', PORTAL = '0a1b2c3d-1111-4222-8333-444455556666/p1';

  it('a DXF in another folder than its STEP file came from the customer, whatever type his computer gave it', () => {
    const step = at(file('step', 'bracket.step', 'p1', ''), FORM), parts = [part('p1', 'bracket.step')];
    expect(kept([step, at(file('ours', 'bracket.dxf', 'p1'), FORM), at(file('portal', 'bracket.dxf', 'p1'), PORTAL), at(file('loose', 'bracket.dxf'), PORTAL.slice(0, 36))], parts)).toEqual(['step', 'portal', 'loose']);
    // Two parts of the quote form; staff deleted the line of the DXF.
    expect(kept([step, at(file('gone', 'bracket.dxf', 'p2'), 'RFQ-1/part-bracket-2')], parts)).toEqual(['step', 'gone']);
    // Without a folder the names decide.
    expect(kept([step, file('unknown', 'bracket.dxf', 'p1')], parts)).toEqual(['step']);
  });

  it('a STEP file that was replaced or deleted since does not clear its old pattern', () => {
    const ours = at(file('ours', 'bracket.dxf', 'p1'), FORM), parts = [part('p1', 'bracket.step')];
    expect(kept([ours], parts)).toEqual([]);
    for (const name of ['bracket.step', 'bracket.stp', 'bracket_v2.step']) expect(kept([ours, at(file('new', name, 'p1', ''), PORTAL)], parts)).toEqual(['new']);
    // The nesting ran after the STEP file was replaced for the first time, and the file was replaced once more.
    const later = at(file('later', 'bracket.dxf', 'p1'), PORTAL);
    for (const name of ['bracket.step', 'bracket_v3.step']) expect(kept([later, at(file('new', name, 'p1', ''), PORTAL)], parts)).toEqual(['new']);
  });

  it('knows a pattern of our own in the flat folder of a mail, and one of a part without file names', () => {
    const flat = PORTAL.slice(0, 36), pattern = { ...file('ours', 'bracket.dxf', 'p1'), file_path: `${flat}/abc-bracket.dxf` };
    const mailed = { ...file('mail', 'plan.dxf', 'p1', 'application/dxf', 'email'), file_path: `${flat}/def-plan.dxf` };
    for (const name of ['bracket.step', 'bracket_v2.step']) expect(kept([pattern, mailed, at(file('new', name, 'p1', ''), PORTAL)], [part('p1', 'bracket.step')])).toEqual(['mail', 'new']);
    expect(kept([at(file('ours', 'bracket.dxf', 'p1'), FORM), at(file('new', 'bracket.step', 'p1', ''), PORTAL)], [part('p1')])).toEqual(['new']);
  });

  it('a DXF the customer added in place of his STEP file is his', () => {
    expect(kept([at(file('theirs', 'bracket.dxf', 'p1'), PORTAL)], [part('p1', 'bracket.step')])).toEqual(['theirs']);
  });

  it('takes parts as they are stored: without an id, without files, or no object at all', () => {
    expect(kept([file('step', 'a.step', null, ''), file('ours', 'a.dxf')], [null, 'x', {}, { id: 'p1', original_values: null }, part(undefined, 'b.dxf')])).toEqual(['step']);
  });
});
