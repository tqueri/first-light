/**
 * Helpers for pictures built on deepframe (see src/lib/built.ts) that the browser can use too.
 */
import { PIVOT_UM } from "./lab/filters";

export type BuiltImage = {
  g: string;
  url: string;
  width: number;
  height: number;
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

export const BUILT_SIZES = [256, 1024, 2048] as const;
export type BuiltSize = (typeof BUILT_SIZES)[number];
export const builtFile = (url: string, size: BuiltSize) => `${url}/${size}.webp`;

/** Whose data, whose processing. Never "ESA/Webb": that credit belongs to their own pictures. */
export const BUILT_CREDIT = "Data: NASA, ESA, CSA, STScI (MAST) · colours and processing: deepframe";

/* ───────────── colours (same mapping as scripts/wow/wow.py) ───────────── */

const pivot = (f: string) => PIVOT_UM[f] ?? Number(f.replace(/\D/g, "")) / 100;

function hueRgb(h: number): [number, number, number] {
  const k = (n: number) => (n + h / 60) % 6;
  const c = (n: number) => 1 - Math.max(0, Math.min(k(n), 4 - k(n), 1));
  return [c(5), c(3), c(1)];
}

/** Each filter's display colour (hex) and wavelength, in the order of wavelength. */
export function builtColours(filters: string[]): { filter: string; um: number; hex: string }[] {
  const sorted = [...filters].sort((a, b) => pivot(a) - pivot(b));
  const n = sorted.length;
  const hue = (i: number) =>
    n === 1 ? 215 - 185 * Math.min(1, Math.max(0, Math.log(pivot(sorted[0]) / 0.9) / Math.log(21 / 0.9))) : n === 2 ? [205, 30][i] : 18 + 207 * (1 - i / (n - 1));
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
