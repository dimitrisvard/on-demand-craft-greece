// DIN numbers of fasteners and the ISO or EN standard that took their place (roadmap WP 10.4). Pure.
// Facts (pairs of numbers) from the conversion lists of REYHER, Wuerth and Optimas; every pair here stands in at least
// two of them. A pair is not a promise that both parts are the same: hexagon sizes M10, M12, M14 and M22 changed.
// A later version in another language has to pass middleware/tools/expected/din-iso-fasteners.json.

export interface FastenerPair { din: string; iso: string | null; item: string }
const f = (din: string, iso: string | null, item: string): FastenerPair => ({ din, iso, item });

/** `item` is an id of texts.words; iso null = no ISO standard took over. */
export const FASTENERS: readonly FastenerPair[] = [
  f('1', 'ISO 2339', 'item_taper_pin'), f('7', 'ISO 2338', 'item_parallel_pin'), f('84', 'ISO 1207', 'item_slotted_cheese'), f('85', 'ISO 1580', 'item_slotted_pan'),
  f('94', 'ISO 1234', 'item_split_pin'), f('125', 'ISO 7089, ISO 7090', 'item_washer'), f('126', 'ISO 7091', 'item_washer'), f('127', null, 'item_spring_washer'),
  f('439', 'ISO 4035, ISO 4036', 'item_thin_nut'), f('471', null, 'item_retaining_ring'), f('603', null, 'item_coach_bolt'), f('912', 'ISO 4762', 'item_socket_cap'),
  f('913', 'ISO 4026', 'item_set_screw'), f('914', 'ISO 4027', 'item_set_screw'), f('915', 'ISO 4028', 'item_set_screw'), f('916', 'ISO 4029', 'item_set_screw'),
  f('931', 'ISO 4014', 'item_hex_bolt'), f('933', 'ISO 4017', 'item_hex_screw'), f('934', 'ISO 4032', 'item_hex_nut'), f('960', 'ISO 8765', 'item_hex_bolt'),
  f('961', 'ISO 8676', 'item_hex_screw'), f('963', 'ISO 2009', 'item_slotted_countersunk'), f('965', 'ISO 7046', 'item_cross_countersunk'), f('980', 'ISO 7042', 'item_lock_nut'),
  f('982', 'ISO 7040', 'item_lock_nut'), f('985', 'ISO 10511', 'item_lock_nut'), f('1481', 'ISO 8752', 'item_spring_pin'), f('6325', 'ISO 8734', 'item_parallel_pin'),
  f('6797', null, 'item_toothed_washer'), f('6921', 'EN 1665', 'item_flange_bolt'), f('6923', 'EN 1661', 'item_flange_nut'), f('7981', 'ISO 7049', 'item_tapping_screw'),
  f('7982', 'ISO 7050', 'item_tapping_screw'), f('7985', 'ISO 7045', 'item_cross_pan'), f('7991', 'ISO 10642', 'item_socket_countersunk'), f('9021', 'ISO 7093', 'item_large_washer'),
];

/** null for a number that is not in the list. */
export function dinToIso(i: { din: string }): { item: string; iso: string } | { item: string; status: 'no_iso' } | null {
  const row = FASTENERS.find((x) => x.din === i.din);
  if (!row) return null;
  return row.iso ? { item: row.item, iso: row.iso } : { item: row.item, status: 'no_iso' };
}
