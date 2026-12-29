/**
 * Nesting orchestrator — ties together DXF import, grouping, nesting,
 * SVG preview generation, and DXF export into a single nestOrder() call.
 *
 * A part that can not be cut from its DXF, or that fits on no sheet, is left out and named: the totals are too low without
 * it, and the person has to know. The answer always says how many pieces were wanted and how many lie on the sheets.
 */

import { parseDXF, sizeText, NestingError } from './dxf-import.js';
import { groupPartsByMaterialThickness, autoSelectSheet, LARGEST_SHEET } from './grouper.js';
import { nestGroup } from './nester.js';
import { generateSvgPreview } from './preview.js';
import { generateNestedDxf } from './dxf-export.js';

export { NestingError };

/**
 * Material density table in kg/m³ (used for weight estimation): grades first, then families. Values of the grades:
 * EN 10088-1 (stainless), EN 573 / EN 485 (aluminium).
 */
const MATERIAL_DENSITY = {
  // Stainless steel
  304: 7900, 1.4301: 7900, 1.4307: 7900,
  316: 8000, 1.4401: 8000, 1.4404: 8000, 1.4571: 8000,
  430: 7700, 1.4016: 7700,
  stainless: 7900, inox: 7900,
  // Aluminium
  5754: 2670, 5083: 2660, 5052: 2680, 5005: 2700, 1050: 2710, 6061: 2700, 6082: 2700, 7075: 2810,
  aluminum: 2710,
  aluminium: 2710,
  steel: 7850,
  copper: 8960,
  brass: 8530, cuzn: 8530,
  titanium: 4510,
  zinc: 7130,
  iron: 7870,
  galvanized: 7850,
};

/**
 * Look up material density (kg/m³) by name, case-insensitive partial match.
 */
export function getMaterialDensity(materialName) {
  const lower = (materialName || '').toLowerCase();
  // A grade number stands alone ("Stainless Steel 304", "304L"), so it is not found inside a longer number.
  const names = (key) => (/^[\d.]+$/.test(key) ? new RegExp(`(^|[^\\d.])${key.replace('.', '\\.')}(?![\\d.])`).test(lower) : lower.includes(key));
  const isGrade = (key) => /^[\d.]+$/.test(key);
  const keys = Object.keys(MATERIAL_DENSITY);
  // The grade decides; without one, the family. "Stainless steel" is looked for before "steel".
  const found = keys.filter(isGrade).find(names) ?? keys.filter((k) => !isGrade(k)).find(names);
  return found ? MATERIAL_DENSITY[found] : 7850; // default to steel
}

/**
 * Nest an order of sheet-metal parts onto sheets grouped by material+thickness.
 *
 * @param {string[]} files — array of DXF file content strings (one per unique part)
 * @param {object} metadata — { parts: [{ name, fileIndex, material, thickness, quantity }], config?: {...} }
 * @returns {Promise<object>} { success, groups, summary, parts, skipped, warnings }
 *   parts    one entry per metadata.parts: { name, index, wanted, placed } in pieces
 *   skipped  the parts that are left out: { name, index, reason }; index is the place in metadata.parts
 *   warnings all sentences for the person, those about the skipped parts included
 */
export async function nestOrder(files, metadata) {
  const warnings = [];
  const skipped = [];
  const skip = (name, index, reason) => {
    skipped.push({ name, index, reason });
    warnings.push(`Left out: ${name}. ${reason}`);
  };

  try {
    // -----------------------------------------------------------------------
    // 1. Validate input
    // -----------------------------------------------------------------------
    if (!metadata || !metadata.parts || metadata.parts.length === 0) {
      throw new NestingError('No parts provided in the order', 'EMPTY_ORDER');
    }

    const startTime = Date.now();
    const config = metadata.config || {};

    // -----------------------------------------------------------------------
    // 2. Parse DXF files for each part
    // -----------------------------------------------------------------------
    const parsedParts = [];
    // Parts are told apart by their name below. Two parts of an order can have the same one, and one part can have two files.
    const labels = new Set();

    /** Pieces of every part, in the order of the request; `name` is the label in the result. */
    const pieces = [];

    for (const [index, partDef] of metadata.parts.entries()) {
      const name = String(partDef.name || `Part ${index + 1}`);
      let label = name;
      for (let n = 2; labels.has(label); n++) label = `${name} (${n})`;
      labels.add(label);
      const wanted = Math.max(1, Math.round(Number(partDef.quantity)) || 1);
      pieces.push({ name: label, index, wanted, placed: 0 });
      try {
        const dxfContent = files[partDef.fileIndex];
        if (!dxfContent) {
          skip(label, index, 'Its DXF is empty. Ask for the file again.');
          continue;
        }

        const parsed = parseDXF(dxfContent, {
          id: label,
          name: label,
          material: partDef.material,
          thickness: partDef.thickness,
          quantity: wanted,
        });

        warnings.push(...parsed.notes.map((note) => `${label}: ${note}`));
        parsedParts.push(parsed);
      } catch (err) {
        if (!(err instanceof NestingError)) console.error('Nesting: a DXF could not be read:', err);
        skip(label, index, err instanceof NestingError ? err.message : 'This DXF could not be read. Ask for a DXF with lines, arcs and circles only.');
      }
    }

    // -----------------------------------------------------------------------
    // 3. Group by material + thickness
    // -----------------------------------------------------------------------
    const groups = groupPartsByMaterialThickness(parsedParts);

    // -----------------------------------------------------------------------
    // 4. Nest each group
    // -----------------------------------------------------------------------
    const resultGroups = [];
    let totalPartsPlaced = 0;
    let totalSheetsUsed = 0;
    let totalPartArea = 0;
    let totalSheetArea = 0;

    for (const instances of groups.values()) {
      const { material } = instances[0];
      const thickness = Number(instances[0].thickness);
      const edgeMargin = config.edgeMargin ?? 5;
      const rotationMode = config.rotationMode || '90deg';

      try {
        // Determine sheet size
        const sheetSize = config.sheetSize
          ? { w: config.sheetSize.w, h: config.sheetSize.h }
          : autoSelectSheet(instances, edgeMargin, rotationMode);

        // Build the parts array for the nester — use the original parsed parts
        // (before quantity expansion) with outerContour set to the outer polygon.
        // The grouper already expanded by quantity, so each instance carries the
        // full part geometry. We need to de-duplicate back to unique parts with
        // their quantities for the nester (which does its own expansion).
        const uniquePartsMap = new Map();
        for (const inst of instances) {
          const baseId = inst.id || inst.name;
          if (!uniquePartsMap.has(baseId)) {
            uniquePartsMap.set(baseId, {
              partId: baseId,
              outerContour: inst.outer,
              outer: inst.outer,
              holes: inst.holes,
              shape: inst.shape,
              bendLines: inst.bendLines || [],
              name: inst.name,
              bbox: inst.bbox,
              area: inst.area,
              quantity: inst.quantity || 1,
            });
          }
        }
        const uniqueParts = [...uniquePartsMap.values()];

        // Call the nester
        const nestResult = await nestGroup(uniqueParts, {
          sheetW: sheetSize.w,
          sheetH: sheetSize.h,
          gap: config.gap ?? 3,
          edgeMargin,
          rotationMode,
          optimizationLevel: config.optimizationLevel || 'balanced',
        });

        for (const id of nestResult.tooLarge ?? []) {
          const { bbox } = uniquePartsMap.get(id), sheet = config.sheetSize ? sheetSize : LARGEST_SHEET;
          const room = sizeText(sheet.w - 2 * edgeMargin, sheet.h - 2 * edgeMargin);
          skip(id, pieces.find((p) => p.name === id).index, `It is ${sizeText(bbox.w, bbox.h)}. ${config.sheetSize
            ? `The sheet you chose (${sheet.w} x ${sheet.h} mm) has room for ${room}. Choose a larger sheet.`
            : `The largest sheet (${sheet.w} x ${sheet.h} mm) has room for ${room}.`}`);
        }
        if (nestResult.sheets.length === 0) continue;

        // Build the partsLookup for preview/export — the original parsed parts
        // keyed by partId so the generators can find geometry.
        const partsLookup = uniqueParts;

        // Process each sheet
        const sheets = [];
        const sheetArea = sheetSize.w * sheetSize.h;
        const density = getMaterialDensity(material); // kg/m³

        let groupPartsArea = 0; // sum of net part areas across all sheets in this group

        for (let si = 0; si < nestResult.sheets.length; si++) {
          const sheetData = nestResult.sheets[si];

          // Generate SVG preview
          const previewSvg = generateSvgPreview(sheetData, sheetSize, partsLookup);

          // Generate DXF export (base64)
          const nestedDxfBase64 = generateNestedDxf(sheetData, sheetSize, partsLookup);

          // Calculate utilization stats
          const partArea = sheetData.partArea || 0; // net part area (outer minus holes)
          const utilization = sheetData.utilization || 0;
          const wasteArea = sheetArea - partArea;

          // Actual used bounding area on the sheet (rectangular envelope around placements)
          const usedBbox = sheetData.usedBbox || { w: 0, h: 0 };
          const usedAreaMm2 = usedBbox.w * usedBbox.h;
          const usedAreaM2 = Math.round(usedAreaMm2 / 1e6 * 10000) / 10000;

          // Weight of the parts actually cut from this sheet (based on net part area,
          // not the bounding box — a bbox includes gaps between parts and is not
          // representative of how much steel ends up in the finished parts).
          const partsVolumeM3 = (partArea * thickness) / 1e9;
          const partsWeightKg = Math.round(partsVolumeM3 * density * 100) / 100;

          // Weight of the raw sheet consumed from stock.
          const sheetVolumeM3 = (sheetArea * thickness) / 1e9;
          const sheetWeightKg = Math.round(sheetVolumeM3 * density * 100) / 100;

          const usedUtilization = usedAreaMm2 > 0
            ? Math.round((partArea / usedAreaMm2) * 1000) / 10
            : 0;

          sheets.push({
            sheetIndex: si,
            placements: sheetData.placements,
            utilization,
            partArea,
            sheetArea,
            wasteArea,
            previewSvg,
            nestedDxfBase64,
            usedBbox,
            usedAreaMm2: Math.round(usedAreaMm2),
            usedAreaM2,
            // Weight of the parts that come off this sheet (finished weight).
            partsWeightKg,
            // Weight of the full raw sheet consumed from stock.
            sheetWeightKg,
            // Kept for backward compatibility with earlier consumers — equals the
            // finished parts weight now that the bbox-based value has been retired.
            usedWeightKg: partsWeightKg,
            usedUtilization,
          });

          totalPartArea += partArea;
          totalSheetArea += sheetArea;
          groupPartsArea += partArea;
          totalPartsPlaced += sheetData.placements.length;
          for (const { partId } of sheetData.placements) pieces.find((p) => p.name === partId).placed++;
        }

        totalSheetsUsed += sheets.length;

        // Compute group-level stats
        const avgUtilization = sheets.length > 0
          ? Math.round((sheets.reduce((sum, s) => sum + s.utilization, 0) / sheets.length) * 10) / 10
          : 0;

        // Raw material pulled from stock for this group: N full sheets.
        const groupTotalSheetArea = sheets.length * sheetArea; // mm²
        const sheetsVolumeM3 = (groupTotalSheetArea * thickness) / 1e9;
        const sheetsWeightKg = Math.round(sheetsVolumeM3 * density * 100) / 100;

        // Actual weight of the parts produced (net, after subtracting holes).
        const partsVolumeM3 = (groupPartsArea * thickness) / 1e9;
        const partsWeightKg = Math.round(partsVolumeM3 * density * 100) / 100;

        const totalMaterialDimensions = {
          sheetsW: sheetSize.w,
          sheetsH: sheetSize.h,
          totalSheets: sheets.length,
          totalAreaMm2: Math.round(groupTotalSheetArea),
          totalAreaM2: Math.round(groupTotalSheetArea / 1e6 * 1000) / 1000,
          partsAreaMm2: Math.round(groupPartsArea),
          partsAreaM2: Math.round(groupPartsArea / 1e6 * 10000) / 10000,
        };

        resultGroups.push({
          material,
          thickness,
          sheetSize,
          sheets,
          totalSheets: sheets.length,
          avgUtilization,
          totalMaterialDimensions,
          // Total raw-sheet weight consumed from stock.
          sheetsWeightKg,
          // Net weight of the finished parts.
          partsWeightKg,
          // Backwards-compatible alias — previously this was the raw-sheet weight.
          weightKg: sheetsWeightKg,
          densityKgM3: density,
        });
      } catch (err) {
        console.error('Nesting: a group failed:', err);
        for (const name of new Set(instances.map((inst) => inst.id))) {
          const { index } = pieces.find((p) => p.name === name);
          if (!skipped.some((s) => s.index === index)) skip(name, index, 'The nesting stopped with an error. Please try again.');
        }
      }
    }

    // -----------------------------------------------------------------------
    // 5. Build summary
    // -----------------------------------------------------------------------
    const nestingTimeMs = Date.now() - startTime;
    const overallUtilization = totalSheetArea > 0
      ? Math.round(((totalPartArea / totalSheetArea) * 100) * 10) / 10
      : 0;

    // Aggregate weights across all groups. Two separate totals are exposed:
    //  - totalSheetsWeightKg: what you pull from stock (full sheets × thickness)
    //  - totalPartsWeightKg:  what the finished parts actually weigh (net area)
    const totalSheetsWeightKg = Math.round(
      resultGroups.reduce((sum, g) => sum + (g.sheetsWeightKg || 0), 0) * 100
    ) / 100;
    const totalPartsWeightKg = Math.round(
      resultGroups.reduce((sum, g) => sum + (g.partsWeightKg || 0), 0) * 100
    ) / 100;

    // Not expected: every part that fits gets its sheets. Said all the same, because the material would be too little.
    for (const p of pieces) if (p.placed < p.wanted && !skipped.some((s) => s.index === p.index)) warnings.push(`${p.name}: only ${p.placed} of ${p.wanted} pieces are on the sheets.`);

    return {
      success: true,
      groups: resultGroups,
      parts: pieces,
      skipped,
      summary: {
        // Pieces on the sheets, and pieces that were asked for.
        totalParts: totalPartsPlaced,
        wantedParts: pieces.reduce((sum, p) => sum + p.wanted, 0),
        totalSheets: totalSheetsUsed,
        materialGroups: resultGroups.length,
        overallUtilization,
        totalSheetsWeightKg,
        totalPartsWeightKg,
        // Backwards-compatible alias — historically this was the raw sheet weight.
        totalWeightKg: totalSheetsWeightKg,
        nestingTimeMs,
      },
      warnings,
    };
  } catch (err) {
    // Re-throw NestingErrors as-is
    if (err instanceof NestingError) {
      throw err;
    }
    // Wrap unexpected errors
    throw new NestingError(
      `Unexpected nesting error: ${err.message}`,
      'INTERNAL_ERROR',
      { originalError: err.message },
    );
  }
}
