/**
 * STEP/STP File Parser for Deno Edge Functions
 *
 * Pure-text parser that extracts geometry from STEP/STP files (ISO 10303-21)
 * without requiring WASM or OpenCascade. Works by parsing the ASCII STEP
 * entities (CARTESIAN_POINT, EDGE_CURVE, LINE, CIRCLE, etc.) to build
 * a wireframe representation suitable for manufacturing PDF generation.
 * Arcs and ellipses are followed in their own plane; a free-form curve is
 * drawn as the straight line between its ends.
 *
 * This gives us: bounding box, wireframe edges, and dimensional analysis
 * — sufficient for generating professional manufacturing drawings.
 */

import type { Triangle, Vec3, STLData } from "./stl-parser";
import type { Edge2D, MeshAnalysis, BendLine } from "./mesh-analyzer";

// ── STEP entity parsing ───────────────────────────────────────────────────

interface StepEntity {
  id: number;
  type: string;
  params: string;
}

/** Parse STEP file text into a map of entities by ID */
function parseStepEntities(text: string): Map<number, StepEntity> {
  const entities = new Map<number, StepEntity>();
  // Match lines like: #123=ENTITY_TYPE(...);
  const entityRegex = /#(\d+)\s*=\s*([A-Z_][A-Z0-9_]*)\s*\(([^;]*)\)\s*;/g;
  let match: RegExpExecArray | null;

  while ((match = entityRegex.exec(text)) !== null) {
    entities.set(parseInt(match[1]), {
      id: parseInt(match[1]),
      type: match[2],
      params: match[3],
    });
  }

  return entities;
}

/** Parse a reference like #123 to get the entity ID */
function parseRef(s: string): number | null {
  const m = s.trim().match(/^#(\d+)$/);
  return m ? parseInt(m[1]) : null;
}

/** Parse a tuple of floats like "1.0,2.0,3.0" */
function parseFloats(s: string): number[] {
  return s.split(",").map((v) => parseFloat(v.trim())).filter((v) => !isNaN(v));
}

/** Extract CARTESIAN_POINT coordinates: CARTESIAN_POINT('name',(x,y,z)) */
function extractPoint(entity: StepEntity): Vec3 | null {
  if (entity.type !== "CARTESIAN_POINT") return null;
  // Find the coordinate tuple inside parentheses
  const tupleMatch = entity.params.match(/\(([^)]+)\)\s*$/);
  if (!tupleMatch) return null;
  const coords = parseFloats(tupleMatch[1]);
  if (coords.length >= 3) {
    return { x: coords[0], y: coords[1], z: coords[2] };
  }
  if (coords.length === 2) {
    return { x: coords[0], y: coords[1], z: 0 };
  }
  return null;
}

/** Resolve a ref to a CARTESIAN_POINT */
function resolvePoint(entities: Map<number, StepEntity>, ref: string): Vec3 | null {
  const id = parseRef(ref);
  if (id === null) return null;
  const ent = entities.get(id);
  if (!ent) return null;
  return extractPoint(ent);
}

// ── Edge extraction from STEP entities ────────────────────────────────────

interface WireEdge {
  start: Vec3;
  end: Vec3;
}

/**
 * Extract wireframe edges by finding EDGE_CURVE entities and resolving
 * their VERTEX_POINT start/end references to CARTESIAN_POINTs.
 *
 * EDGE_CURVE('',#start_vertex,#end_vertex,#curve,.T.)
 * VERTEX_POINT('',#point)
 */
function extractEdges(entities: Map<number, StepEntity>): WireEdge[] {
  const edges: WireEdge[] = [];

  // Helper: resolve VERTEX_POINT → CARTESIAN_POINT
  function resolveVertex(ref: string): Vec3 | null {
    const id = parseRef(ref);
    if (id === null) return null;
    const ent = entities.get(id);
    if (!ent) return null;

    if (ent.type === "VERTEX_POINT") {
      // VERTEX_POINT('',#point_ref)
      const parts = splitParams(ent.params);
      if (parts.length >= 2) {
        return resolvePoint(entities, parts[1]);
      }
    } else if (ent.type === "CARTESIAN_POINT") {
      return extractPoint(ent);
    }
    return null;
  }

  for (const [, entity] of entities) {
    if (entity.type !== "EDGE_CURVE") continue;
    // EDGE_CURVE('',#vertex1,#vertex2,#curve,.T.)
    const parts = splitParams(entity.params);
    if (parts.length < 4) continue;
    const p1 = resolveVertex(parts[1]);
    const p2 = resolveVertex(parts[2]);
    if (!p1 || !p2) continue;
    const points = arcPoints(entities, parts[3], p1, p2, parts[4] !== ".F.") ?? [p1, p2];
    for (let i = 1; i < points.length; i++) edges.push({ start: points[i - 1], end: points[i] });
  }

  return edges;
}

/** DIRECTION('',(x,y,z)) as a unit vector. */
function resolveDirection(entities: Map<number, StepEntity>, ref: string | undefined): Vec3 | null {
  const ent = entities.get(parseRef(ref ?? "") ?? -1);
  if (ent?.type !== "DIRECTION") return null;
  const [x, y, z] = parseFloats(ent.params.match(/\(([^)]+)\)\s*$/)?.[1] ?? "");
  const length = Math.hypot(x, y, z);
  return length > 0 ? { x: x / length, y: y / length, z: z / length } : null;
}

const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;

/** Centre and the two axes in the plane of AXIS2_PLACEMENT_3D('',#center,#axis,#ref_direction). */
function resolvePlane(entities: Map<number, StepEntity>, ref: string): { center: Vec3; u: Vec3; v: Vec3 } | null {
  const ent = entities.get(parseRef(ref) ?? -1);
  if (ent?.type !== "AXIS2_PLACEMENT_3D") return null;
  const parts = splitParams(ent.params);
  const center = resolvePoint(entities, parts[1] ?? "");
  if (!center) return null;
  const n = resolveDirection(entities, parts[2]) ?? { x: 0, y: 0, z: 1 };
  // The reference direction may be missing or not quite square to the axis.
  let r = resolveDirection(entities, parts[3]);
  if (!r || Math.abs(dot(r, n)) > 0.999) r = Math.abs(n.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const across = dot(r, n);
  const u = { x: r.x - n.x * across, y: r.y - n.y * across, z: r.z - n.z * across };
  const length = Math.hypot(u.x, u.y, u.z);
  u.x /= length; u.y /= length; u.z /= length;
  return { center, u, v: cross(n, u) };
}

const ARC_STEP = Math.PI / 12;

/** The points of an edge on a circle or an ellipse, in steps of 15 degrees; null for every other curve. */
function arcPoints(entities: Map<number, StepEntity>, ref: string, from: Vec3, to: Vec3, forward: boolean): Vec3[] | null {
  let curve = entities.get(parseRef(ref) ?? -1);
  // Some programs wrap the curve: SURFACE_CURVE('',#curve,(#pcurves),.PCURVE_S1.)
  if (curve && /^(SURFACE|SEAM|INTERSECTION)_CURVE$/.test(curve.type)) curve = entities.get(parseRef(splitParams(curve.params)[1] ?? "") ?? -1);
  if (curve?.type !== "CIRCLE" && curve?.type !== "ELLIPSE") return null;
  // CIRCLE('',#axis2_placement,radius) and ELLIPSE('',#axis2_placement,half axis,half axis)
  const parts = splitParams(curve.params);
  const plane = resolvePlane(entities, parts[1] ?? "");
  const a = parseFloat(parts[2]);
  const b = curve.type === "CIRCLE" ? a : parseFloat(parts[3]);
  if (!plane || !(a > 0) || !(b > 0)) return null;
  const { center, u, v } = plane;
  const angleOf = (p: Vec3): number => {
    const d = { x: p.x - center.x, y: p.y - center.y, z: p.z - center.z };
    return Math.atan2(dot(d, v) / b, dot(d, u) / a);
  };
  const start = angleOf(from);
  const turn = 2 * Math.PI;
  const closed = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) < 1e-6 * a;
  let span = closed ? turn : (angleOf(to) - start) * (forward ? 1 : -1);
  if (span <= 0) span += turn;
  const steps = Math.max(1, Math.ceil(span / ARC_STEP - 1e-9));
  const points = [from];
  for (let i = 1; i < steps; i++) {
    const t = start + (forward ? 1 : -1) * span * (i / steps);
    const x = a * Math.cos(t), y = b * Math.sin(t);
    points.push({ x: center.x + u.x * x + v.x * y, y: center.y + u.y * x + v.y * y, z: center.z + u.z * x + v.z * y });
  }
  points.push(to);
  return points;
}

/**
 * Split STEP entity params respecting nested parentheses.
 * e.g., "'name',#1,(1.0,2.0),#3" → ["'name'", "#1", "(1.0,2.0)", "#3"]
 */
function splitParams(params: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let current = "";

  for (const ch of params) {
    if (ch === "(") {
      depth++;
      current += ch;
    } else if (ch === ")") {
      depth--;
      current += ch;
    } else if (ch === "," && depth === 0) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) {
    result.push(current.trim());
  }

  return result;
}

// ── Projection helpers ───────────────────────────────────────────────────
// Z points up in a STEP file, as CAD programs write it and as the 3D viewer of the site shows it. On the paper x runs to
// the right and y up: with y down the views would show the mirror image of the part.

function projectTop(v: Vec3, c: Vec3): { x: number; y: number } {
  return { x: v.x - c.x, y: v.y - c.y };
}

function projectFront(v: Vec3, c: Vec3): { x: number; y: number } {
  return { x: v.x - c.x, y: v.z - c.z };
}

function projectRight(v: Vec3, c: Vec3): { x: number; y: number } {
  return { x: v.y - c.y, y: v.z - c.z };
}

/** From the front right, from above. */
function projectIso(v: Vec3, c: Vec3): { x: number; y: number } {
  const dx = v.x - c.x, dy = v.y - c.y, dz = v.z - c.z;
  const cos30 = Math.cos(Math.PI / 6);
  const sin30 = Math.sin(Math.PI / 6);
  return { x: (dx + dy) * cos30, y: dz + (dy - dx) * sin30 };
}

function projectEdge(
  edge: WireEdge,
  center: Vec3,
  projFn: (v: Vec3, c: Vec3) => { x: number; y: number },
): Edge2D {
  const p1 = projFn(edge.start, center);
  const p2 = projFn(edge.end, center);
  return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
}

// ── Main STEP parser ─────────────────────────────────────────────────────

/**
 * Parse a STEP/STP file and return a MeshAnalysis object.
 *
 * Extracts wireframe geometry directly from the STEP text format
 * without WASM dependencies. Suitable for manufacturing drawing PDFs.
 */
export async function parseSTEP(buffer: ArrayBuffer): Promise<MeshAnalysis> {
  const text = new TextDecoder().decode(new Uint8Array(buffer));

  // Verify it's actually a STEP file
  if (!text.includes("ISO-10303-21") && !text.includes("STEP")) {
    throw new Error("Not a valid STEP file (missing ISO-10303-21 header)");
  }

  console.log(`Parsing STEP file (${(buffer.byteLength / 1024).toFixed(0)} KB)...`);

  const entities = parseStepEntities(text);
  console.log(`Found ${entities.size} STEP entities`);

  // 1. Extract all CARTESIAN_POINTs for bounding box
  const allPoints: Vec3[] = [];
  for (const [, entity] of entities) {
    if (entity.type === "CARTESIAN_POINT") {
      const pt = extractPoint(entity);
      if (pt) allPoints.push(pt);
    }
  }

  if (allPoints.length === 0) {
    throw new Error("No geometry points found in STEP file");
  }

  // 2. Extract wireframe edges
  const allEdges = extractEdges(entities);

  console.log(`Extracted ${allEdges.length} edges`);

  // 3. Compute bounding box from all points
  const min: Vec3 = { x: Infinity, y: Infinity, z: Infinity };
  const max: Vec3 = { x: -Infinity, y: -Infinity, z: -Infinity };

  for (const pt of allPoints) {
    min.x = Math.min(min.x, pt.x);
    min.y = Math.min(min.y, pt.y);
    min.z = Math.min(min.z, pt.z);
    max.x = Math.max(max.x, pt.x);
    max.y = Math.max(max.y, pt.y);
    max.z = Math.max(max.z, pt.z);
  }

  const dimensions: Vec3 = {
    x: max.x - min.x,
    y: max.y - min.y,
    z: max.z - min.z,
  };
  const center: Vec3 = {
    x: (min.x + max.x) / 2,
    y: (min.y + max.y) / 2,
    z: (min.z + max.z) / 2,
  };

  // Estimate volume from bounding box (rough approximation)
  const volume = dimensions.x * dimensions.y * dimensions.z;
  const surfaceArea =
    2 * (dimensions.x * dimensions.y + dimensions.y * dimensions.z + dimensions.x * dimensions.z);

  // 4. If we have no edges, create bounding box wireframe as fallback
  if (allEdges.length === 0) {
    console.log("No edges found, generating bounding box wireframe");
    const corners = [
      { x: min.x, y: min.y, z: min.z },
      { x: max.x, y: min.y, z: min.z },
      { x: max.x, y: max.y, z: min.z },
      { x: min.x, y: max.y, z: min.z },
      { x: min.x, y: min.y, z: max.z },
      { x: max.x, y: min.y, z: max.z },
      { x: max.x, y: max.y, z: max.z },
      { x: min.x, y: max.y, z: max.z },
    ];
    // Bottom face
    allEdges.push({ start: corners[0], end: corners[1] });
    allEdges.push({ start: corners[1], end: corners[2] });
    allEdges.push({ start: corners[2], end: corners[3] });
    allEdges.push({ start: corners[3], end: corners[0] });
    // Top face
    allEdges.push({ start: corners[4], end: corners[5] });
    allEdges.push({ start: corners[5], end: corners[6] });
    allEdges.push({ start: corners[6], end: corners[7] });
    allEdges.push({ start: corners[7], end: corners[4] });
    // Vertical edges
    allEdges.push({ start: corners[0], end: corners[4] });
    allEdges.push({ start: corners[1], end: corners[5] });
    allEdges.push({ start: corners[2], end: corners[6] });
    allEdges.push({ start: corners[3], end: corners[7] });
  }

  // 5. Detect bends from CYLINDRICAL_SURFACE entities
  const bendLines: BendLine[] = [];
  const cylindricalSurfaces: Array<{
    radius: number;
    center: Vec3;
    axis: Vec3;
  }> = [];

  for (const [, entity] of entities) {
    if (entity.type === "CYLINDRICAL_SURFACE") {
      // CYLINDRICAL_SURFACE('',#axis2_placement,radius)
      const parts = splitParams(entity.params);
      if (parts.length >= 3) {
        const radius = parseFloat(parts[2]);
        if (isNaN(radius) || radius <= 0 || radius > 50) continue;

        // Resolve axis placement for center point
        const axisId = parseRef(parts[1]);
        if (axisId === null) continue;
        const axisEnt = entities.get(axisId);
        if (!axisEnt) continue;

        const axisParts = splitParams(axisEnt.params);
        if (axisParts.length < 2) continue;
        const cylCenter = resolvePoint(entities, axisParts[1]);
        if (!cylCenter) continue;

        // Resolve axis direction
        const axisDir = resolveDirection(entities, axisParts[2]) ?? { x: 0, y: 0, z: 1 };

        cylindricalSurfaces.push({
          radius,
          center: cylCenter,
          axis: axisDir,
        });
      }
    }
  }

  // Deduplicate cylindrical surfaces (inner/outer pairs at same location)
  const seenBendCenters = new Set<string>();
  const maxDim = Math.max(dimensions.x, dimensions.y, dimensions.z);

  for (const cyl of cylindricalSurfaces) {
    // Round center for dedup
    const key = `${Math.round(cyl.center.x * 10)},${Math.round(cyl.center.y * 10)},${Math.round(cyl.center.z * 10)}`;
    if (seenBendCenters.has(key)) continue;
    seenBendCenters.add(key);

    // Create a bend line along the cylinder axis through the center
    const axLen = maxDim * 0.3; // reasonable length for the bend line
    const ax = cyl.axis;
    const axNorm = Math.sqrt(ax.x * ax.x + ax.y * ax.y + ax.z * ax.z) || 1;

    bendLines.push({
      start: {
        x: cyl.center.x - (ax.x / axNorm) * axLen,
        y: cyl.center.y - (ax.y / axNorm) * axLen,
        z: cyl.center.z - (ax.z / axNorm) * axLen,
      },
      end: {
        x: cyl.center.x + (ax.x / axNorm) * axLen,
        y: cyl.center.y + (ax.y / axNorm) * axLen,
        z: cyl.center.z + (ax.z / axNorm) * axLen,
      },
      angle: 90, // Default — STEP text doesn't directly encode the bend angle
    });
  }

  console.log(`Detected ${cylindricalSurfaces.length} cylindrical surfaces → ${bendLines.length} bend lines`);

  // 6. Generate 2D projections
  const featureEdges = allEdges.map((e) => ({ start: e.start, end: e.end }));
  const topView = allEdges.map((e) => projectEdge(e, center, projectTop));
  const frontView = allEdges.map((e) => projectEdge(e, center, projectFront));
  const rightView = allEdges.map((e) => projectEdge(e, center, projectRight));
  const isoView = allEdges.map((e) => projectEdge(e, center, projectIso));

  console.log(
    `STEP analysis: ${allPoints.length} points, ${allEdges.length} edges, dims: ${dimensions.x.toFixed(1)}×${dimensions.y.toFixed(1)}×${dimensions.z.toFixed(1)} mm`,
  );

  return {
    boundingBox: { min, max },
    dimensions,
    center,
    volume,
    surfaceArea,
    triangleCount: 0,
    up: "z",
    featureEdges,
    bendLines,
    topView,
    frontView,
    rightView,
    isoView,
  };
}
