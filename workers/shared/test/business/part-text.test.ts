// One spelling of the metal for people (browser test of 29 December 2026, remark 10): "Aluminium", also for rows stored as
// "Aluminum"; the customer's own notes keep the words they came in.
import { describe, expect, it } from 'vitest';
import { britishMetal, materialOfValues, materialText, onceEach, shownDescription } from '../../src/business/part-text';
import { recogniseMaterial } from '../../src/business/material-names';

describe('the material as people read it', () => {
  it('writes Aluminium with the case it came in and leaves every other word', () => {
    expect(['Aluminum', 'aluminum 6082', 'ALUMINUM', 'aluminums', 'Aluminum6082', 'Aluminium 5754', 'Any available aluminum grade', 'Alumina', 'Alluminio', 'aluminumoxide'].map(britishMetal))
      .toEqual(['Aluminium', 'aluminium 6082', 'ALUMINIUM', 'aluminiums', 'Aluminium6082', 'Aluminium 5754', 'Any available aluminium grade', 'Alumina', 'Alluminio', 'aluminumoxide']);
  });

  it('a part stored with the old label or only with the code reads the same as a new one', () => {
    for (const materialLabel of ['Aluminum', 'Aluminium', undefined]) {
      expect(materialOfValues({ material: 'aluminum', materialLabel, materialSubtype: '5754', materialSubtypeLabel: 'Aluminum 5754 / 3.3535 / AlMg3' })).toBe('Aluminium 5754 / 3.3535 / AlMg3');
    }
    expect(materialText('Aluminum', '6082')).toBe('Aluminium 6082');
    expect(materialText('Aluminum', 'Not sure, recommend one', 'not-sure')).toBe('Aluminium (Not sure, recommend one)');
    expect(onceEach(['Aluminum', 'aluminium'])).toEqual(['Aluminum']);
  });

  it('a stored description: the material line only, never the words of the customer', () => {
    const stored = 'Process: CNC Milling\nMaterial: Aluminum 6082\nComments: our drawing says "aluminum, brushed"';
    expect(shownDescription(stored)).toBe('Process: CNC Milling\nMaterial: Aluminium 6082\nComments: our drawing says "aluminum, brushed"');
    expect([shownDescription(null), shownDescription(undefined), shownDescription('')]).toEqual(['', '', '']);
  });

  it('both spellings are the same metal and the same grade', () => {
    for (const grade of ['6082', '5754', '']) expect(recogniseMaterial(`Aluminum ${grade}`)).toEqual(recogniseMaterial(`Aluminium ${grade}`));
    expect(recogniseMaterial('Aluminum').family).toBe('aluminium');
  });
});
