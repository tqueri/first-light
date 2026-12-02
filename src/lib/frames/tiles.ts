/**
 * Sky tiles: every placed observation drawn on the sky map as its automatic-colour image. The tile index
 * (src/lib/data.ts getTiles) and the image route (/api/frame?tile=1) must agree on which product's array the
 * image covers, so both order an observation's products with this one rule and take the first.
 */
export const TILE_REF_ORDER = "w.area desc, p.obs_id";

/** SQL for an observation key from a product's obs_id ("jw05324-o030_t031_nircam_clear-f444w" → "jw05324-o030_t031_nircam"). */
export const OBS_GROUP_SQL = (col: string) =>
  `split_part(${col}, '_', 1) || '_' || split_part(${col}, '_', 2) || '_' || split_part(${col}, '_', 3)`;
