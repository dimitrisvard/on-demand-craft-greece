// DIN to ISO numbers of fasteners (roadmap WP 10.4).
import { dinToIso, FASTENERS } from '../compute/dinIso';
import { s } from './shared';
import type { ToolDef } from '../types';

const def: ToolDef = {
  id: 'din-iso-fasteners',
  inputs: [{ id: 'din_number', kind: 'choice', initial: '912', options: () => FASTENERS.map((x) => x.din), label: (v) => `DIN ${v}` }],
  compute: (v) => dinToIso({ din: s(v, 'din_number') }),
  outputs: [
    { id: 'iso_number', fields: ['iso'], unit: '', decimals: 0, text: true, main: true },
    { id: 'iso_status', fields: ['status'], unit: '', decimals: 0, word: true, main: true },
    { id: 'fastener_item', fields: ['item'], unit: '', decimals: 0, word: true },
  ],
  formula: ['M10: 17 → 16 mm', 'M12: 19 → 18 mm', 'M14: 22 → 21 mm', 'M22: 32 → 34 mm'],
  sources: [
    { name: 'REYHER, Conversion in Standards', url: 'https://www.reyher.de/fileadmin/user_upload/Downloadbereich/Produkte/F4_EN_REYHER_Conversion_in_Standards_2015_ks.pdf' },
    { name: 'Würth Industrie, DIN EN ISO', url: 'https://prueflabor.wuerth-industrie.com/web/media/en/pictures/wuerthindustrie/unternehmen/download_center/Broschuere_DIN-EN-ISO_Normung_DE.pdf' },
    { name: 'Optimas, fastener standards comparison', url: 'https://optimas.com/technical-resources/general-fastener-standards-comparison/' },
  ],
  expectedFile: 'din-iso-fasteners.json',
  charts: () => [{
    headers: [{ label: 'din_number' }, { label: 'iso_number' }, { label: 'fastener_item' }],
    rows: FASTENERS.map((x) => [`DIN ${x.din}`, x.iso ? { name: x.iso } : '–', { words: [x.item] }]),
  }],
  quote: { process: 'not-sure' },
};

export default def;
