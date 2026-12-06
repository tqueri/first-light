/**
 * Sky-map placements corrected by hand-checked measurement.
 *
 * A few of STScI's mosaics carry a wrong position in their own header: the picture is fine, but it sits several
 * arcseconds from where the stars really are, so on the map it doubles the stars of its neighbours. Each entry
 * here was measured against the 2MASS star catalogue (hundreds of matched stars, the same offset in every part of
 * the picture) and confirmed against an overlapping neighbour, which lines up to within a pixel once shifted.
 *
 * east/north: how far the picture must move on the sky, in arcseconds, to sit on the catalogue.
 * corners: the header placement the offset was measured against. If STScI reprocesses the file and the placement
 * changes, the entry no longer applies and is ignored (it would otherwise correct a file that is already right).
 *
 * Measured 2026-12-06 (programme 10678, Galactic Centre) with scripts/wow/astrometry.py.
 */
export const TILE_FIXES: Record<string, { east: number; north: number; corners: number[] }> = {
  "jw10678-o040_t040_nircam": { east: -3.79, north: -19.84, corners: [266.368253, -29.200932, 266.367638, -29.101714, 266.414647, -29.101484, 266.415307, -29.200701] },
  "jw10678-o041_t041_nircam": { east: -5.27, north: -1.07, corners: [266.332974, -29.182108, 266.332355, -29.082891, 266.379356, -29.082659, 266.38002, -29.181876] },
  "jw10678-o100_t100_nircam": { east: -6.54, north: -8.18, corners: [266.531385, -28.68934, 266.530772, -28.590122, 266.57755, -28.589891, 266.578208, -28.689109] },
};

/** Corners of a tile, moved by its correction when the stored placement is still the one that was measured. */
export function fixedCorners(g: string, corners: number[]): number[] {
  const fix = TILE_FIXES[g];
  if (!fix || fix.corners.length !== corners.length) return corners;
  // 2e-5° is 0.07″: the same header, allowing for rounding
  if (corners.some((v, i) => Math.abs(v - fix.corners[i]) > 2e-5)) return corners;
  return corners.map((v, i) =>
    i % 2 ? v + fix.north / 3600 : v + fix.east / 3600 / Math.cos(((corners[i + 1] + fix.north / 3600) * Math.PI) / 180),
  );
}
