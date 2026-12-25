// Price break by quantity from the visitor's own figures (roadmap WP 10.4).
import { priceBreak } from '../compute/priceBreak';
import { n, num } from './shared';
import type { ToolDef } from '../types';

const MAX_EUR = 1_000_000;
const CHART_PCS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

const def: ToolDef = {
  id: 'price-break',
  inputs: [
    { id: 'setup_eur', kind: 'number', unit: 'EUR', min: 0, max: MAX_EUR, step: 1, initial: 100 },
    { id: 'piece_eur', kind: 'number', unit: 'EUR', min: 0.0001, max: MAX_EUR, step: 0.01, initial: 10 },
    { id: 'quantity_pcs', kind: 'number', unit: '', min: 1, max: 1000000, step: 1, integer: true, initial: 20 },
  ],
  compute: (v) => {
    const r = priceBreak({ setup_eur: n(v, 'setup_eur'), piece_eur: n(v, 'piece_eur'), quantity_pcs: n(v, 'quantity_pcs') });
    return r && { ...r };
  },
  outputs: [
    { id: 'unit_cost_eur', fields: ['unit_cost_eur'], unit: 'EUR', decimals: 2, money: true, main: true },
    { id: 'batch_cost_eur', fields: ['batch_cost_eur'], unit: 'EUR', decimals: 2, money: true },
    { id: 'setup_share_eur', fields: ['setup_share_eur'], unit: 'EUR', decimals: 2, money: true },
    { id: 'setup_share_percent', fields: ['setup_share_percent'], unit: '%', decimals: 1, money: true },
  ],
  formula: ['k = R / n + e'],
  sources: [
    { name: 'AccountingTools, setup cost', url: 'https://www.accountingtools.com/articles/setup-cost' },
    { name: 'Racklify, batch production costs', url: 'https://racklify.com/encyclopedia/how-to-calculate-batch-production-costs-setup-yield-and-unit-cost/' },
  ],
  expectedFile: 'price-break.json',
  notOffer: true,
  charts: (v) => [{
    headers: [{ label: 'quantity_pcs' }, { label: 'unit_cost_eur', unit: 'EUR' }, { label: 'batch_cost_eur', unit: 'EUR' }, { label: 'setup_share_percent', unit: '%' }],
    rows: CHART_PCS.map((pcs) => {
      const r = priceBreak({ setup_eur: n(v, 'setup_eur'), piece_eur: n(v, 'piece_eur'), quantity_pcs: pcs })!;
      return [String(pcs), num(r.unit_cost_eur, 2), num(r.batch_cost_eur, 2), num(r.setup_share_percent, 1)];
    }),
  }],
  quote: { process: 'not-sure', quantity: 'quantity_pcs' },
};

export default def;
