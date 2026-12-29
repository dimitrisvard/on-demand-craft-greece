// What is missing in a request before it can be priced (roadmap WP 4.3): a fixed list of points, found by fixed rules.
// Pure; no model decides what is asked, it may only word the questions (workers/ops/src/missing-info/).
//
// Rules
//   - files      files the visitor attached that never arrived (PartFacts.files_missing); the point carries their names
//   - drawing    no drawing, picture or CAD file for the part, and none that got lost on the way (that one is asked for by
//                its name)
//   - material   not named, or named in words nobody can price ("metal"); not when the customer asked for advice. A
//                material that is written but not on our lists is no gap: a person prices it.
//   - thickness  sheet and laser parts without one, unless a 3D file carries it (also one that is asked for again)
//   - quantity, country   not said; not a quantity the page asked for already
//   - Not asked: the process (a person decides it on the intake card) and the tolerance (general tolerances apply when
//     nothing is written).
//   - missingState() is the same text for the same gaps, so "once per state" can use it as a key.

import { isDrawingFile, isModel3d, SHEET_PROCESSES, type RequestFacts } from './request-facts';

/** In the order they are asked. Label = English name for the dashboard. */
export const MISSING_POINTS = { files: 'Files that did not arrive', drawing: 'Drawing or CAD file', material: 'Material', thickness: 'Sheet thickness', quantity: 'Quantity', country: 'Delivery country' } as const;
export type MissingCode = keyof typeof MISSING_POINTS;
export const MISSING_CODES = Object.keys(MISSING_POINTS) as MissingCode[];

export interface MissingPoint {
  code: MissingCode;
  /** Numbers of the parts it is missing for (PartFacts.no); empty for a point of the whole request. */
  parts: number[];
  /** Only for 'files': their names as the visitor's computer had them (untrusted text). */
  files?: string[];
}

export function missingPoints(facts: RequestFacts): MissingPoint[] {
  const { parts } = facts;
  const lost = parts.filter((p) => p.files_missing?.length);
  const found: Record<MissingCode, number[] | null> = {
    files: lost.map((p) => p.no),
    drawing: parts.filter((p) => p.drawing === false && !p.files_missing?.some(isDrawingFile)).map((p) => p.no),
    material: parts.filter((p) => !p.material_named && !p.material_open).map((p) => p.no),
    thickness: parts.filter((p) => (SHEET_PROCESSES as readonly string[]).includes(p.process ?? '') && p.thickness_mm === null && !p.model_3d && !p.files_missing?.some(isModel3d)).map((p) => p.no),
    quantity: parts.filter((p) => p.quantity === null && !p.quantity_open).map((p) => p.no),
    country: facts.country === null ? [] : null,
  };
  return MISSING_CODES.flatMap((code) => {
    const list = found[code];
    return list === null || (code !== 'country' && list.length === 0) ? [] : [{ code, parts: list, ...(code === 'files' ? { files: [...new Set(lost.flatMap((p) => p.files_missing ?? []))] } : {}) }];
  });
}

/**
 * What the customer left to us, for the dashboard only ("Not sure, recommend one", or no process at all): a person
 * decides it before the parts can be priced. Never asked by mail, so it is no part of missingPoints().
 */
export function openChoices(facts: RequestFacts): Array<{ label: string; parts: number[] }> {
  const at = (test: (p: RequestFacts['parts'][number]) => boolean): number[] => facts.parts.filter(test).map((p) => p.no);
  return [
    { label: 'Process', parts: at((p) => p.process === null) },
    { label: 'Material', parts: at((p) => p.material_open) },
  ].filter((c) => c.parts.length > 0);
}

/** 'drawing:1,2;quantity:2;country', '' when nothing is missing. */
export function missingState(points: readonly MissingPoint[]): string {
  return points.map((p) => (p.parts.length ? `${p.code}:${p.parts.join(',')}` : p.code)).join(';');
}

/** One line for a card: 'Drawing or CAD file (parts 1, 2), Delivery country'. */
export function missingText(points: readonly MissingPoint[], partCount: number): string {
  const at = (p: MissingPoint): string => (partCount < 2 || p.parts.length === 0 ? '' : p.parts.length === partCount ? ' (all parts)' : ` (part${p.parts.length > 1 ? 's' : ''} ${p.parts.slice(0, 10).join(', ')}${p.parts.length > 10 ? ' and more' : ''})`);
  return points.map((p) => MISSING_POINTS[p.code] + at(p)).join(', ');
}
