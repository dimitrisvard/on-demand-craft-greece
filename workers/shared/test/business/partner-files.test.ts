// The files of an order a production partner gets, and their names (src/business/partner-files.ts).
import { describe, expect, it } from 'vitest';
import { partnerPartFiles, type StoredPartFile } from '../../src/business/partner-files';

const PARTS = [
  { id: 'p1', product_name: 'Bracket', original_values: { files: ['acme-bracket.step'] } },
  { id: 'doc', product_name: 'Dimensional report with photos', original_values: { source: 'quality_document', document: 'dimensional_report' } },
  { id: 'p2', product_name: 'Plate', original_values: { files: ['Acme Bracket.DXF'] } },
];
const file = (id: string, part_id: string | null, file_name: string, more: Partial<StoredPartFile> = {}): StoredPartFile =>
  ({ id, part_id, file_name, file_path: `R/${id}`, file_type: '', source: 'web', created_at: '2026-12-29T09:00:00Z', ...more });
const given = (files: StoredPartFile[], parts: unknown = PARTS) => partnerPartFiles(files, parts).map((f) => [f.file.id, f.part, f.name]);

describe('partnerPartFiles', () => {
  it('names a file by the number of its part, never by the name the customer gave it', () => {
    const files = [
      file('c', 'p2', 'Acme Bracket.DXF'),
      file('b', 'p1', 'Acme Ltd drawing.PDF', { created_at: '2026-12-29T10:00:00Z' }),
      file('a', 'p1', 'acme-bracket.step'),
      file('d', 'p2', 'Acme without extension', { created_at: '2026-12-29T10:00:00Z' }),
    ];
    // The quality document has no number: the partner's page counts the parts to make.
    const expected = [['a', 1, 'part-1-file-1.step'], ['b', 1, 'part-1-file-2.pdf'], ['c', 2, 'part-2-file-1.dxf'], ['d', 2, 'part-2-file-2']];
    expect(given(files)).toEqual(expected);
    // The order the database answers in does not change a name, and old rows hold the parts as JSON text.
    expect(given([...files].reverse(), JSON.stringify(PARTS))).toEqual(expected);
  });

  it('leaves out a file without a part, of a part that is gone and of a quality document', () => {
    expect(given([file('a', null, 'Purchase order Acme.pdf'), file('b', '', 'general.pdf'), file('c', 'gone', 'old.step'), file('d', 'doc', 'report.pdf')])).toEqual([]);
    expect(given([file('a', null, 'x.pdf')], [{ product_name: 'A part without an id' }])).toEqual([]);
  });

  it('leaves out the flat pattern our own nesting stored, not a DXF of the same name sent for another part', () => {
    const dxf = { file_type: 'application/dxf' };
    expect(given([file('step', 'p1', 'acme-bracket.step'), file('ours', 'p1', 'acme-bracket.dxf', dxf), file('sent', 'p2', 'Acme Bracket.DXF', dxf)]))
      .toEqual([['step', 1, 'part-1-file-1.step'], ['sent', 2, 'part-2-file-1.dxf']]);
  });

  it('gives nothing without readable parts', () => {
    for (const parts of [null, 'no json', '{}', []]) expect(given([file('a', 'p1', 'a.step')], parts)).toEqual([]);
  });
});
