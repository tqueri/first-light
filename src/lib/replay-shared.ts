/**
 * The mission replay (/replay): types and pointing geometry shared by the server and the browser.
 * Directions are unit vectors in the axes of raDecToVec (src/lib/sky-math.ts).
 */
import { raDecToVec } from "./sky-math";

const D2R = Math.PI / 180;
/** Obliquity of the ecliptic, J2000. */
const EPS = 23.439 * D2R;

/** Webb keeps its sunshield between itself and the Sun, so it can only point this far from the Sun (degrees). */
export const SUN_MIN = 85;
export const SUN_MAX = 135;

/** One row per observation, in time order; the long texts are indexes into the lists. */
export type ReplayPayload = {
  /** [start MJD, ra, dec, instrument, kind, target, programme, moving 0/1, products] */
  obs: number[][];
  /** observation number within its programme ("o003"), same order as `obs` */
  nums: string[];
  /** rest of the key of the picture built here ("t003_nircam"), "" when there is none; a leading "*" marks a featured one */
  pics: string[];
  instruments: string[];
  kinds: string[];
  targets: string[];
  /** [id, title, principal investigator] */
  programmes: [number, string, string][];
  /** folder that holds every built picture */
  picBase: string;
};

export type ReplayObs = {
  i: number;
  t: number;
  ra: number;
  dec: number;
  instrument: string;
  kind: string | null;
  target: string;
  programme: { id: number; title: string; pi: string };
  moving: boolean;
  products: number;
  /** key of the picture built here (gallery/built/<g>), or null */
  g: string | null;
  featured: boolean;
  image: string | null;
};

export function replayObs(d: ReplayPayload, i: number): ReplayObs {
  const [t, ra, dec, inst, kind, target, prog, moving, products] = d.obs[i];
  const [id, title, pi] = d.programmes[prog];
  const pic = d.pics[i].replace("*", "");
  const g = pic ? `jw${String(id).padStart(5, "0")}-${d.nums[i]}_${pic}` : null;
  return {
    i, t, ra, dec,
    instrument: d.instruments[inst],
    kind: d.kinds[kind] || null,
    target: d.targets[target],
    programme: { id, title, pi },
    moving: moving === 1,
    products,
    g,
    featured: d.pics[i].startsWith("*"),
    image: g ? `${d.picBase}${g}/c1024.webp` : null,
  };
}

/** North pole of the ecliptic: the axis Webb's allowed zone turns around, once a year. */
export const ECLIPTIC_POLE: [number, number, number] = [0, Math.cos(EPS), Math.sin(EPS)];

/** Direction of the Sun at an MJD (low-precision formula, good to ~0.01°; same one as src/lib/findings.ts). */
export function sunVec(mjd: number): [number, number, number] {
  const n = mjd - 51544.5;
  const g = (357.528 + 0.9856003 * n) * D2R;
  const lon = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R;
  return [Math.cos(lon), Math.sin(EPS) * Math.sin(lon), -Math.cos(EPS) * Math.sin(lon)];
}

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const angleDeg = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) / D2R;

export const sunAngle = (o: { ra: number; dec: number; t: number }) => angleDeg(raDecToVec(o.ra, o.dec), sunVec(o.t));

/**
 * A direction as (angle from the Sun, position angle around the Sun counted from the ecliptic pole). Turning in
 * these two angles keeps the telescope inside its allowed zone all the way, which a straight great circle would not.
 */
export function toSunFrame(d: ArrayLike<number>, sun: ArrayLike<number>): [number, number] {
  const p = ECLIPTIC_POLE;
  const v = [sun[1] * p[2] - sun[2] * p[1], sun[2] * p[0] - sun[0] * p[2], sun[0] * p[1] - sun[1] * p[0]];
  return [Math.acos(Math.max(-1, Math.min(1, dot(d, sun)))), Math.atan2(dot(d, v), dot(d, p))];
}
export function fromSunFrame(e: number, phi: number, sun: ArrayLike<number>): [number, number, number] {
  const p = ECLIPTIC_POLE;
  const v = [sun[1] * p[2] - sun[2] * p[1], sun[2] * p[0] - sun[0] * p[2], sun[0] * p[1] - sun[1] * p[0]];
  const c = Math.cos(e), s = Math.sin(e), a = Math.cos(phi) * s, b = Math.sin(phi) * s;
  return [c * sun[0] + a * p[0] + b * v[0], c * sun[1] + a * p[1] + b * v[1], c * sun[2] + a * p[2] + b * v[2]];
}

export const mjdToIso = (mjd: number) => new Date((mjd - 40_587) * 86_400_000).toISOString().slice(0, 10);
export const isoToMjd = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000 + 40_587;
