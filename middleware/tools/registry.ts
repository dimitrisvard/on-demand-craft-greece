// The calculators (roadmap WP 7.6, extended by WP 10.4). A tool is one definition (defs/<id>.ts) and one entry here plus
// its slugs (slugs.ts), its texts in 14 languages (i18n/<lang>.json) and its expected values (expected/<id>.json);
// routing, the Worker page, the React page, sitemap, menus and the hand-over to the quote form follow from it.
//
// Rules
//   - compute is a pure function of the entered values (and, for a cost estimate, of the rates); it answers null for
//     anything out of range, and the page then says so instead of printing a number.
//   - Every value printed is calculated in compute/ or comes from a published table that `sources` names (PLAN section 8).
//   - No price in these files: rates come from public_estimate_rules.
//   - This list is for the Worker and the tests. React loads one definition at a time (src/lib/toolDefs.ts), so a
//     visitor gets the tables of the open calculator only; nothing under src/ may import this file.
import type { ToolId } from './slugs';
import type { ToolDef } from './types';
import bendAllowance from './defs/bend-allowance';
import sheetWeight from './defs/sheet-weight';
import laserCuttingCost from './defs/laser-cutting-cost';
import fitsTolerances from './defs/fits-tolerances';
import threadChart from './defs/thread-chart';
import generalTolerances from './defs/general-tolerances';
import pressBrakeForce from './defs/press-brake-force';
import minimumBendRadius from './defs/minimum-bend-radius';
import gaugeInchConverter from './defs/gauge-inch-converter';
import surfaceRoughness from './defs/surface-roughness';
import cuttingSpeed from './defs/cutting-speed';
import hardnessConversion from './defs/hardness-conversion';
import screwHoles from './defs/screw-holes';
import tighteningTorque from './defs/tightening-torque';
import thermalExpansion from './defs/thermal-expansion';
import barTubeWeight from './defs/bar-tube-weight';
import pipeThreads from './defs/pipe-threads';
import surfaceArea from './defs/surface-area';
import dinIsoFasteners from './defs/din-iso-fasteners';
import priceBreak from './defs/price-break';
import materialsTable from './defs/materials-table';
import priceRange from './defs/price-range';
export { densityOf, SHEET_MATERIALS } from './sheetMaterials';

export const TOOLS: Readonly<Record<ToolId, ToolDef>> = {
  'bend-allowance': bendAllowance,
  'sheet-weight': sheetWeight,
  'laser-cutting-cost': laserCuttingCost,
  'fits-tolerances': fitsTolerances,
  'thread-chart': threadChart,
  'general-tolerances': generalTolerances,
  'press-brake-force': pressBrakeForce,
  'minimum-bend-radius': minimumBendRadius,
  'gauge-inch-converter': gaugeInchConverter,
  'surface-roughness': surfaceRoughness,
  'cutting-speed': cuttingSpeed,
  'hardness-conversion': hardnessConversion,
  'screw-holes': screwHoles,
  'tightening-torque': tighteningTorque,
  'thermal-expansion': thermalExpansion,
  'bar-tube-weight': barTubeWeight,
  'pipe-threads': pipeThreads,
  'surface-area': surfaceArea,
  'din-iso-fasteners': dinIsoFasteners,
  'price-break': priceBreak,
  'materials-table': materialsTable,
  'price-range': priceRange,
};
