// Common materials with their names, density, use and process (roadmap WP 10.4), and the owner's own price band per
// material when he entered one (public_estimate_rules, tool material-price). No exchange or market price here.
import { gradeName, LIST_MATERIALS, listMaterial, MATERIAL_SOURCES } from '../materialList';
import { materialBands } from '../rates';
import { s, trimmed } from './shared';
import type { ChartName, ToolDef } from '../types';

const name = (x: string | null): ChartName | string => (x ? { name: x } : '–');

const def: ToolDef = {
  id: 'materials-table',
  inputs: [{ id: 'material', kind: 'choice', initial: '1.4301', options: () => LIST_MATERIALS.map((m) => m.id), family: (v) => listMaterial(v)?.family ?? 'steel', label: (v) => { const m = listMaterial(v); return m ? gradeName(m) : v; } }],
  compute: (v, rates) => {
    const m = listMaterial(s(v, 'material'));
    if (!m) return null;
    const band = materialBands(rates).find((b) => b.material === m.id);
    return {
      en: m.en, processes: m.processes.join(' '), use: m.use,
      ...(m.number ? { number: m.number } : {}), ...(m.aisi ? { aisi: m.aisi } : {}), ...(m.jis ? { jis: m.jis } : {}),
      ...(m.density_g_cm3 === null ? {} : { density_g_cm3: m.density_g_cm3 }),
      ...(band ? { band_low_eur: band.low_eur_per_kg, band_high_eur: band.high_eur_per_kg, valid_on: band.valid_on } : {}),
    };
  },
  outputs: [
    { id: 'en_name', fields: ['en'], unit: '', decimals: 0, text: true, main: true },
    { id: 'material_number', fields: ['number'], unit: '', decimals: 0, text: true },
    { id: 'aisi_name', fields: ['aisi'], unit: '', decimals: 0, text: true },
    { id: 'jis_name', fields: ['jis'], unit: '', decimals: 0, text: true },
    { id: 'density_g_cm3', fields: ['density_g_cm3'], unit: 'g/cm³', decimals: 2 },
    { id: 'typical_use', fields: ['use'], unit: '', decimals: 0, word: true },
    { id: 'suited_process', fields: ['processes'], unit: '', decimals: 0, word: true },
    { id: 'price_band_eur_kg', fields: ['band_low_eur', 'band_high_eur'], unit: 'EUR/kg', decimals: 2 },
    { id: 'price_band_date', fields: ['valid_on'], unit: '', decimals: 0, text: true },
  ],
  formula: ['m = V · ρ'],
  sources: [{ name: 'Microns Hub', page: 'materials' }, ...MATERIAL_SOURCES],
  expectedFile: 'materials-table.json',
  charts: () => [
    {
      headers: [{ label: 'en_name' }, { label: 'material_number' }, { label: 'aisi_name' }, { label: 'jis_name' }, { label: 'density_g_cm3', unit: 'g/cm³' }],
      rows: LIST_MATERIALS.map((m) => [name(m.en), name(m.number), name(m.aisi), name(m.jis), m.density_g_cm3 === null ? '–' : trimmed(m.density_g_cm3, 2)]),
    },
    {
      headers: [{ label: 'en_name' }, { label: 'material' }, { label: 'typical_use' }, { label: 'suited_process' }],
      rows: LIST_MATERIALS.map((m) => [name(m.en), { words: [m.family] }, { words: [m.use] }, { words: m.processes }]),
    },
  ],
  quote: { process: 'not-sure', material: (v) => listMaterial(s(v, 'material'))?.form ?? null },
};

export default def;
