// One small draft for the tests: a proven value, and a paragraph without a source.
const DENSITY = 'Aluminium 6061 has a density of 2.70 g/cm³.';
export const evaluateSample = {
  DENSITY,
  ARTICLE: `<h2>Housings</h2><p>${DENSITY}</p><p>Walls below 0.8 mm bend, says ISO 2768-1.</p><p>Round corners help.</p>`,
  PROVEN: { text: DENSITY, kind: 'number', source: 'material:aluminium-6061', quote: 'Aluminium 6061-T6, Density: 2.70 g/cm³ (typical)' },
};
