// The invented request behind the sample address of the partner cost page (roadmap WP 4.1): the owner shows it to a
// partner before the link is used for real. No part, number or drawing here belongs to a customer. The page works with
// the flag off, reads no database row and stores nothing.

import type { PartnerContent } from '../../../shared/src/business/partner-cost';

export const SAMPLE_CONTENT: PartnerContent = {
  v: 1,
  reference: 'EXAMPLE-001',
  lines: [
    {
      line_no: 1, part_id: null, process: 'sheet_metal', name: 'Bracket A', material: 'S235JR', thickness: '3 mm', finish: 'RAL 7016', tolerance: 'ISO 2768-m', note: '', quantities: [10, 50, 200],
      files: [{ key: 'bracket', name: 'part-1-drawing', kind: 'image' }, { key: 'bracket.dxf', name: 'part-1.dxf', kind: 'other' }],
    },
    {
      line_no: 2, part_id: null, process: 'cnc', name: 'Flange B', material: 'EN AW-6082 T6', thickness: '', finish: '', tolerance: 'ISO 2768-f', note: '4 x M6', quantities: [25],
      files: [{ key: 'flange', name: 'part-2-drawing', kind: 'image' }],
    },
  ],
  files: [],
};

const svg = (inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 460" width="800" height="460"><rect width="800" height="460" fill="#fff"/><g fill="none" stroke="#0f172a" stroke-width="3">${inner}</g></svg>`;
const text = (x: number, y: number, t: string) => `<text x="${x}" y="${y}" font-family="Arial,sans-serif" font-size="22" fill="#0f172a" stroke="none" text-anchor="middle">${t}</text>`;
const dimension = (x1: number, x2: number, y: number, t: string) =>
  `<g stroke="#0369a1" stroke-width="1.5"><path d="M${x1} ${y - 14}V${y + 8}M${x2} ${y - 14}V${y + 8}M${x1} ${y}H${x2}M${x1 + 12} ${y - 5}L${x1} ${y}L${x1 + 12} ${y + 5}M${x2 - 12} ${y - 5}L${x2} ${y}L${x2 - 12} ${y + 5}"/></g>${text((x1 + x2) / 2, y + 30, t)}`;

const FILES: Readonly<Record<string, { body: string; type: string }>> = {
  bracket: {
    type: 'image/svg+xml',
    body: svg(
      `<rect x="60" y="90" width="420" height="240" rx="12"/><path d="M270 90V330" stroke-dasharray="14 8" stroke-width="1.5"/><circle cx="110" cy="140" r="16"/><circle cx="430" cy="140" r="16"/><circle cx="110" cy="280" r="16"/><circle cx="430" cy="280" r="16"/>${dimension(60, 480, 365, '120')}<path d="M580 330V102Q580 90 592 90H740V106H596V330Z"/>${dimension(580, 740, 365, '40')}${text(270, 60, 'BRACKET A')}${text(660, 60, 't = 3')}${text(270, 440, '4 x 9')}`,
    ),
  },
  flange: {
    type: 'image/svg+xml',
    body: svg(
      `<circle cx="270" cy="210" r="140"/><circle cx="270" cy="210" r="55"/><circle cx="270" cy="210" r="98" stroke-dasharray="16 6 4 6" stroke-width="1.5"/><circle cx="270" cy="112" r="13"/><circle cx="270" cy="308" r="13"/><circle cx="172" cy="210" r="13"/><circle cx="368" cy="210" r="13"/>${dimension(130, 410, 385, '80')}<rect x="600" y="70" width="48" height="280"/><path d="M600 155H648M600 265H648" stroke-dasharray="10 6" stroke-width="1.5"/>${dimension(600, 648, 385, '12')}${text(270, 45, 'FLANGE B')}`,
    ),
  },
  'bracket.dxf': {
    type: 'application/octet-stream',
    body: ['0', 'SECTION', '2', 'ENTITIES', ...[[0, 0, 120, 0], [120, 0, 120, 80], [120, 80, 0, 80], [0, 80, 0, 0]].flatMap(([x1, y1, x2, y2]) => ['0', 'LINE', '8', '0', '10', `${x1}`, '20', `${y1}`, '11', `${x2}`, '21', `${y2}`]), ...[[15, 15], [105, 15], [15, 65], [105, 65]].flatMap(([x, y]) => ['0', 'CIRCLE', '8', '0', '10', `${x}`, '20', `${y}`, '40', '4.5']), '0', 'ENDSEC', '0', 'EOF', ''].join('\r\n'),
  },
};

export function sampleFile(key: string): { body: string; type: string } | null {
  return Object.prototype.hasOwnProperty.call(FILES, key) ? FILES[key] : null;
}
