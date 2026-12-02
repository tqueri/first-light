export type EsaSize = "thumb700x" | "screen" | "publicationjpg" | "large";

/** ESA/Webb CDN rendition of an archive image (CC BY 4.0). */
export const esaImage = (id: string, size: EsaSize = "screen") =>
  `https://cdn.esawebb.org/archives/images/${size}/${id}.jpg`;

export const esaPage = (id: string) => `https://esawebb.org/images/${id}/`;

/** MAST download URL for a `mast:` product URI (preview JPEGs are public). */
export const mastFile = (uri: string) => `https://mast.stsci.edu/portal/Download/file?uri=${uri}`;

export const mastSearch = (obsId: string) =>
  `https://mast.stsci.edu/search/ui/#/jwst/results?obs_id=${encodeURIComponent(obsId)}`;

/** Output widths of /api/frame (anything else is refused). 192 is built from MAST's small thumbnails. */
export const FRAME_WIDTHS = [192, 384, 768, 1280] as const;
export type FrameWidth = (typeof FRAME_WIDTHS)[number];

/** The observation a level-3 product belongs to: "jw05324-o030_t031_nircam_clear-f444w" → "jw05324-o030_t031_nircam". */
export const obsGroup = (obsId: string) => obsId.split("_").slice(0, 3).join("_");

/** obs_id of a MAST image preview URI ("mast:JWST/product/<obs_id>_i2d.jpg"); null for spectra and cube previews. */
export const obsIdFromJpeg = (uri: string | null | undefined) => (uri && /\/([^/]+)_i2d\.jpg$/.exec(uri)?.[1]) || null;

/**
 * Cleaned-up rendering of Webb data (see src/lib/frames/render.ts): a whole observation in automatic colour
 * (`obs`, all its filters aligned and mixed), or one product tinted by its wavelength (`id`, an obs_id).
 */
export const frameUrl = (q: { obs: string } | { id: string }, w: FrameWidth) =>
  "obs" in q
    ? `/api/frame?obs=${encodeURIComponent(q.obs)}&w=${w}&r=${RENDER_VERSION}`
    : `/api/frame?id=${encodeURIComponent(q.id)}&w=${w}&r=${RENDER_VERSION}`;

/** Bump when src/lib/frames/render.ts changes how images look: the URLs change, so caches don't serve old renders. */
export const RENDER_VERSION = 4;

/** Colour image of one observation for the sky map, covering exactly its reference array (see frames/tiles.ts). */
export const tileUrl = (obs: string, w: 192 | 768 | 1280) =>
  `/api/frame?obs=${encodeURIComponent(obs)}&w=${w}&tile=1&r=${RENDER_VERSION}`;

/** ESA only publishes `publicationjpg` (4000 px) for originals larger than that; smaller ones are served as `large`. */
export const esaDetailSize = (w: number | null | undefined, h: number | null | undefined): EsaSize =>
  w && h && Math.max(w, h) <= 4000 ? "large" : "publicationjpg";
