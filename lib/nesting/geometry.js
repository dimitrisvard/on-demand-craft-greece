/**
 * Pure geometry utilities for sheet metal nesting engine.
 * All points are {x, y} objects in mm. No external dependencies.
 */

/**
 * Shoelace formula. Returns signed area:
 *   positive = counter-clockwise winding
 *   negative = clockwise winding
 */
export function polygonArea(points) {
  const n = points.length;
  if (n < 3) return 0;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += points[i].x * points[j].y;
    area -= points[j].x * points[i].y;
  }
  return area / 2;
}

/**
 * Returns the axis-aligned bounding box of a set of points.
 */
export function boundingBox(points) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

/**
 * Returns the centroid (geometric center) of a polygon.
 */
export function centroid(points) {
  const n = points.length;
  if (n === 0) return { x: 0, y: 0 };
  if (n === 1) return { x: points[0].x, y: points[0].y };
  if (n === 2) return { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };

  let cx = 0;
  let cy = 0;
  let areaSum = 0;

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const cross = points[i].x * points[j].y - points[j].x * points[i].y;
    cx += (points[i].x + points[j].x) * cross;
    cy += (points[i].y + points[j].y) * cross;
    areaSum += cross;
  }

  const area6 = areaSum * 3; // 6 * signed_area / 2 = 3 * areaSum
  return { x: cx / area6, y: cy / area6 };
}

/**
 * Ray-casting algorithm to test if a point is inside a polygon.
 */
export function pointInPolygon(point, polygon) {
  const { x, y } = point;
  const n = polygon.length;
  let inside = false;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x, yi = polygon[i].y;
    const xj = polygon[j].x, yj = polygon[j].y;

    const intersect =
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;

    if (intersect) inside = !inside;
  }

  return inside;
}

/**
 * Returns a new array of points rotated by angleDeg degrees around (cx, cy).
 */
export function rotatePoints(points, angleDeg, cx = 0, cy = 0) {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return points.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos,
    };
  });
}

/**
 * Where a placement of the nester puts a part: a turn around the origin and then a move, x' = x cos - y sin + dx and
 * y' = x sin + y cos + dy. The box of the turned outline starts at placement.position. The preview and the sheet DXF both
 * use this, so what the screen shows is what is cut.
 */
export function placeOf(outer, placement) {
  const angle = placement.rotation || 0, quarter = angle % 90 === 0, rad = (angle * Math.PI) / 180;
  const cos = quarter ? Math.round(Math.cos(rad)) : Math.cos(rad), sin = quarter ? Math.round(Math.sin(rad)) : Math.sin(rad);
  const box = boundingBox(outer.map((p) => ({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos })));
  return { angle, cos, sin, dx: placement.position.x - box.minX, dy: placement.position.y - box.minY };
}
