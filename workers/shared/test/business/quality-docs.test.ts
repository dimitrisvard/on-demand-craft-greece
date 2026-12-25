// Quality documents (roadmap WP 4.5): the kinds, the flag's list, what a stored part is, and the edit of a quote.
import { describe, expect, it } from 'vitest';
import { FLAG_REGISTRY, isEditableFlag, isFieldSet, publicFlagKeys, settingProblem, type FlagSetting } from '../../src/flags/registry';
import { confirmedDocs, docOfName, docOfPart, documentPart, isAddedPart, isDocumentEdits, QUALITY_DOC_PART_NAMES, QUALITY_DOCS, QUALITY_DOCS_FLAG, requestedDocs } from '../../src/business/quality-docs';
import { surchargePartOf } from '../../src/business/quote-options';
import { factsOfRequest } from '../../src/business/request-facts';

describe('which documents exist', () => {
  it('only what the flag lists; unknown names, repeats and broken values count for nothing', () => {
    expect(confirmedDocs({ documents: ['material_certificate', 'dimensional_report', 'material_certificate', 'iso_9001', 7] })).toEqual(['dimensional_report', 'material_certificate']);
    for (const v of [{ documents: [] }, {}, null, undefined, { documents: 'dimensional_report' }, []]) expect(confirmedDocs(v)).toEqual([]);
    expect(requestedDocs(['first_article_inspection', 'dimensional_report', 'x'], ['dimensional_report'])).toEqual(['dimensional_report']);
    expect(requestedDocs(['dimensional_report'], [])).toEqual([]);
  });

  it('the flag needs the list, offers exactly the known kinds and tells the browser nothing else', () => {
    const spec = FLAG_REGISTRY[QUALITY_DOCS_FLAG];
    expect(isEditableFlag(QUALITY_DOCS_FLAG)).toBe(true);
    expect(spec.needs).toMatchObject([{ kind: 'value', field: 'documents' }]);
    expect(isFieldSet([])).toBe(false);
    const setting = spec.settings[0] as FlagSetting;
    expect(setting.options).toEqual([...QUALITY_DOCS]);
    expect(settingProblem(setting, ['dimensional_report'])).toBeNull();
    expect(settingProblem(setting, ['iso_9001'])).not.toBeNull();
    expect(spec.public_values).toEqual(['documents']);
    expect(publicFlagKeys()).toContain(QUALITY_DOCS_FLAG);
  });
});

describe('on a request', () => {
  it('a document is a part the quote added; a part of the customer never is one, whatever it is called', () => {
    for (const kind of QUALITY_DOCS) {
      const part = documentPart(kind, 40, 40);
      expect([docOfPart(part), isAddedPart(part), docOfName(part.product_name), part.quantity]).toEqual([kind, true, kind, 1]);
    }
    expect(isAddedPart(surchargePartOf(60))).toBe(true);
    for (const p of [{ product_name: QUALITY_DOC_PART_NAMES.dimensional_report }, { original_values: { source: 'web', document: 'dimensional_report' } }, { original_values: { source: 'quality_document', document: 'x' } }]) expect(isAddedPart(p)).toBe(false);
    expect([docOfPart(null), docOfPart(undefined), docOfName('Bracket')]).toEqual([null, null, null]);
  });

  it('it is no part for the fit score and the missing information', () => {
    const own = { id: 'p1', product_name: 'Bracket', quantity: 5, original_values: { process: 'cnc', material: 'EN AW-6082' } };
    expect(factsOfRequest({ country: 'DE', parts_details: [own, documentPart('dimensional_report', 40, 40)] })).toEqual(factsOfRequest({ country: 'DE', parts_details: [own] }));
  });
});

it('an edit names each document once, with a price or null', () => {
  const ok = [{ kind: 'dimensional_report', unit_price: 40 }, { kind: 'material_certificate', unit_price: null }];
  expect([isDocumentEdits(ok, 1000), isDocumentEdits([], 1000), isDocumentEdits([{ kind: 'dimensional_report', unit_price: 0 }], 1000)]).toEqual([true, true, true]);
  for (const bad of [null, {}, [ok[0], ok[0]], [{ kind: 'x', unit_price: 1 }], [{ kind: 'dimensional_report' }], [{ kind: 'dimensional_report', unit_price: -1 }], [{ kind: 'dimensional_report', unit_price: 1001 }], [{ kind: 'dimensional_report', unit_price: '4' }], [{ ...ok[0], note: 'x' }]]) {
    expect(isDocumentEdits(bad, 1000), JSON.stringify(bad)).toBe(false);
  }
});
