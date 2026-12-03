/**
 * Helpers for pictures built on deepframe (see src/lib/built.ts) that the browser can use too.
 */
import { PIVOT_UM } from "./lab/filters";

export type BuiltImage = {
  g: string;
  url: string;
  width: number;
  height: number;
  /** clean rectangle [x0, y0, x1, y1] (fractions) shown in the gallery, empty for older pictures */
  crop: number[];
  /** how many times finer than the grid the colours were worked out on the detail was taken (1: same grid) */
  fine: number;
  /** pixel size of the largest gallery file, when known (the gallery version may be turned so the diffraction
   * spikes stand upright, so it no longer follows from crop × width/height) */
  shown: { width: number; height: number } | null;
  filters: string[];
  caption: string | null;
  builtAt: string;
  target: string | null;
  kind: string | null;
  instrument: string;
  programme: { id: number | null; title: string | null; pi: string | null; note: string | null };
  observed: number | null; // MJD
  released: number | null; // MJD
  ra: number;
  dec: number;
  /** angular size of the picture, degrees (√area) */
  size: number;
};

export const BUILT_SIZES = [256, 1024, 2048, 4096] as const;
export type BuiltSize = (typeof BUILT_SIZES)[number];
export const builtFile = (url: string, size: BuiltSize) => `${url}/${size}.webp`;
/** The 4096 px files exist only where Webb's own pixels are that fine (scripts/wow/wow.py BIG): `width`/`height`
 * are those of the largest file. */
export const builtHasBig = (b: Pick<BuiltImage, "width" | "height">) => Math.max(b.width, b.height) > 2048;
/** The gallery version: cropped to the largest clean rectangle when there is one. */
export const builtShown = (b: Pick<BuiltImage, "url" | "crop">, size: BuiltSize) =>
  b.crop.length === 4 ? `${b.url}/c${size}.webp` : builtFile(b.url, size);
/** The largest gallery version there is. */
export const builtLargest = (b: Pick<BuiltImage, "url" | "crop" | "width" | "height">) => builtShown(b, builtHasBig(b) ? 4096 : 2048);
/** `srcset` of the gallery version, so a dense screen gets every pixel Webb recorded and a phone a small file. */
export function builtSrcSet(b: Pick<BuiltImage, "url" | "crop" | "width" | "height"> & { shown?: BuiltImage["shown"] }): string {
  const { width, height } = builtShownSize(b);
  const seen = new Set<number>();
  return BUILT_SIZES.filter((s) => s >= 1024 && (s < 4096 || builtHasBig(b)))
    .map((s) => ({ s, w: Math.round(width * Math.min(1, s / Math.max(width, height))) }))
    .filter(({ w }) => !seen.has(w) && seen.add(w))
    .map(({ s, w }) => `${builtShown(b, s)} ${w}w`)
    .join(", ");
}
/** Pixel size of the gallery version. */
export const builtShownSize = (b: Pick<BuiltImage, "width" | "height" | "crop"> & { shown?: BuiltImage["shown"] }) =>
  b.shown
    ? b.shown
    : b.crop.length === 4
    ? { width: Math.round((b.crop[2] - b.crop[0]) * b.width), height: Math.round((b.crop[3] - b.crop[1]) * b.height) }
    : { width: b.width, height: b.height };

/** Whose data, whose processing. Never "ESA/Webb": that credit belongs to their own pictures. */
export const BUILT_CREDIT = "Data: NASA, ESA, CSA, STScI (MAST) · colours and processing: deepframe";

/* ───────────── colours (same mapping as scripts/wow/wow.py) ───────────── */

const pivot = (f: string) => PIVOT_UM[f] ?? Number(f.replace(/\D/g, "")) / 100;

function hueRgb(h: number): [number, number, number] {
  const k = (n: number) => (n + h / 60) % 6;
  const c = (n: number) => 1 - Math.max(0, Math.min(k(n), 4 - k(n), 1));
  return [c(5), c(3), c(1)];
}

/** Hue by position along the filters (half rank, half log-wavelength): the rule of the official pictures, learned
 * from their filter tables (scripts/wow/wow.py OFFICIAL_POS / OFFICIAL_HUE). */
const OFFICIAL_POS = [0, 0.3, 0.5, 0.65, 0.8, 1];
const OFFICIAL_HUE = [230, 185, 120, 70, 32, 0];
const interp = (x: number, xs: number[], ys: number[]) => {
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
  return ys[ys.length - 1];
};

/** Each filter's display colour (hex) and wavelength, in the order of wavelength. */
export function builtColours(filters: string[]): { filter: string; um: number; hex: string }[] {
  const sorted = [...filters].sort((a, b) => pivot(a) - pivot(b));
  const n = sorted.length;
  const lw = sorted.map((f) => Math.log(pivot(f)));
  const hue = (i: number) => {
    if (n === 1) return 215 - 185 * Math.min(1, Math.max(0, Math.log(pivot(sorted[0]) / 0.9) / Math.log(21 / 0.9)));
    if (n === 2) return [205, 30][i];
    const pos = 0.5 * (i / (n - 1)) + 0.5 * ((lw[i] - lw[0]) / Math.max(1e-9, lw[n - 1] - lw[0]));
    return interp(pos, OFFICIAL_POS, OFFICIAL_HUE);
  };
  const hex = (rgb: number[]) => "#" + rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
  return sorted.map((f, i) => {
    const [r, g, b] = hueRgb(hue(i));
    // shown a little lighter than the pure hue so the swatch reads as the colour it adds
    return { filter: f, um: pivot(f), hex: hex([r, g, b].map((v) => 0.25 + 0.75 * v)) };
  });
}

/** /sky deep link that frames the picture and drops a marker on it. */
export function builtSkyHref(b: { g: string; ra: number; dec: number; size: number; target: string | null }) {
  const fov = Math.min(1.1, Math.max(0.03, b.size * 1.6));
  const label = encodeURIComponent((b.target ?? b.g).replace(/_/g, " "));
  return `/sky?ra=${b.ra.toFixed(4)}&dec=${b.dec.toFixed(4)}&fov=${fov.toFixed(3)}&mark=${encodeURIComponent(b.g)}&label=${label}`;
}
