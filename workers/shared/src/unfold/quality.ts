// How finely a STEP file is read for the flat pattern (occt-import-js).
//
// Lines, arcs and circles come out exact with any value: the corners lie on them, however few there are. Only free curves
// need small steps. A plate with a thousand holes takes a minute or two to read, half of it for corners nobody needs, so a
// large file without a free curve is read with fewer. Steps of more than 0.3 rad on a round face make the check fail, they
// look like flats; the reader takes about half the angle it is given.

export interface ReadQuality { readonly deflection: { readonly mm: number }; readonly angle: number }

/** Keeps free curves within 5 micrometres and small bends recognisable without making the mesh heavy. */
export const UNFOLD_QUALITY: ReadQuality = Object.freeze({ deflection: Object.freeze({ mm: 0.005 }), angle: 0.2 });
/** For a file whose edges are all lines and circles. */
export const PLAIN_QUALITY: ReadQuality = Object.freeze({ deflection: Object.freeze({ mm: 0.05 }), angle: 0.4 });

/** A small file is read in a second or two either way. */
const LARGE = 1_000_000;
const FREE = /B_SPLINE|BEZIER|ELLIPSE|PARABOLA|HYPERBOLA|OFFSET_CURVE|OFFSET_SURFACE|SURFACE_OF|TOROIDAL|TRIMMED_CURVE/;

export function qualityFor(file: Uint8Array): ReadQuality {
  if (file.length < LARGE) return UNFOLD_QUALITY;
  return FREE.test(new TextDecoder('latin1').decode(file)) ? UNFOLD_QUALITY : PLAIN_QUALITY;
}
