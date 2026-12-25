import { describe, expect, it } from 'vitest';
import { withoutIds } from './helpers/without-ids';

describe('withoutIds', () => {
  it('takes out ids, hashes and times that hold a short name or number by chance', () => {
    const row = JSON.stringify([{ id: 'f1adaa62-0361-4f70-8c2d-75f27ada4500', sha256: 'ada777'.repeat(11).slice(0, 64), created_at: '2026-12-25T11:32:22.777Z', at: '2026-12-25T11:32:22+00:00', n: 1 }]);
    expect(row).toMatch(/ada/);
    expect(withoutIds(row)).toBe('[{"id":"<id>","sha256":"<hash>","created_at":"<time>","at":"<time>","n":1}]');
  });

  it('keeps everything that could be a leak', () => {
    for (const leak of ['Ada', 'ada@customer.test', '{"amount":777.5}', 'PO 4500/A-7', 'dada-4500', 'nda:ada:f1adaa62', '2026-12-25 777']) expect(withoutIds(`x ${leak} y`)).toBe(`x ${leak} y`);
    expect(withoutIds('ada f1adaa62-0361-4f70-8c2d-75f27ada4500 4500')).toBe('ada <id> 4500');
  });
});
