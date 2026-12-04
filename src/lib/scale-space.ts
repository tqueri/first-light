/**
 * Where things are, for the /scale backdrop. One frame for everything: heliocentric, equatorial (ICRS) axes,
 * kilometres, in double precision. The Solar System is frozen at the minute Webb launched, so the Earth, the Moon
 * and the planets sit where they really were.
 */
import { lookbackGyr } from "./cosmology";

export type V3 = [number, number, number];

export const AU = 149_597_870.7;
export const LY = 9_460_730_472_580.8;
export const PC = 30_856_775_814_913.67;
export const R_EARTH = 6_371;
export const R_MOON = 1_737.4;
export const R_SUN = 695_700;
const D2R = Math.PI / 180;

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
export const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** `v` turned by `angle` (radians) around the unit axis `k`. */
export const rotate = (v: V3, k: V3, angle: number): V3 => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
};
export const slerp = (a: V3, b: V3, t: number): V3 => {
  const d = Math.min(1, Math.max(-1, dot(a, b)));
  const w = Math.acos(d);
  if (w < 1e-5) return unit(mix(a, b, t));
  const s = Math.sin(w);
  return add(mul(a, Math.sin((1 - t) * w) / s), mul(b, Math.sin(t * w) / s));
};
export const fromRaDec = (raDeg: number, decDeg: number): V3 => {
  const ra = raDeg * D2R;
  const dec = decDeg * D2R;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
};

/* ───────────── frames ───────────── */

const OBLIQUITY = 23.439_281 * D2R;
/** Ecliptic (J2000) → equatorial. */
const fromEcliptic = (v: V3): V3 => [
  v[0],
  v[1] * Math.cos(OBLIQUITY) - v[2] * Math.sin(OBLIQUITY),
  v[1] * Math.sin(OBLIQUITY) + v[2] * Math.cos(OBLIQUITY),
];
export const ECLIPTIC_NORTH: V3 = fromEcliptic([0, 0, 1]);

/** The galactic axes in equatorial coordinates: towards the galactic centre, towards l = 90°, towards the north pole. */
export const GAL_X: V3 = [-0.0548755604162154, -0.873437090234885, -0.4838350155487132];
export const GAL_Y: V3 = [0.4941094278755837, -0.4448296299600112, 0.7469822444972189];
export const GAL_Z: V3 = [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669];
export const fromGalactic = (lDeg: number, bDeg: number): V3 => {
  const l = lDeg * D2R;
  const b = bDeg * D2R;
  return add(add(mul(GAL_X, Math.cos(b) * Math.cos(l)), mul(GAL_Y, Math.cos(b) * Math.sin(l))), mul(GAL_Z, Math.sin(b)));
};

/* ───────────── the Solar System at launch ───────────── */

/** 25 December 2021, 12:20 UTC: Ariane 5 flight VA256 lifts off with Webb. */
export const EPOCH_JD = 2_459_574.013_888_9;
export const EPOCH_LABEL = "25 December 2021, 12:20 UTC";
const T = (EPOCH_JD - 2_451_545.0) / 36_525;

/** JPL's Keplerian elements for approximate positions (valid 1800–2050): a, e, I, L, ϖ, Ω and their rates per century. */
const ELEMENTS: Record<string, [number[], number[]]> = {
  mercury: [[0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
  venus: [[0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255], [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418]],
  earth: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0]],
  mars: [[1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
  jupiter: [[5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
  saturn: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
  uranus: [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503], [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
  neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
  pluto: [[39.48211675, 0.2488273, 17.14001206, 238.92903833, 224.06891629, 110.30393684], [-0.00031596, 0.0000517, 0.00004818, 145.20780515, -0.04062942, -0.01183482]],
};
export const PLANETS = ["mercury", "venus", "earth", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto"] as const;
export type Planet = (typeof PLANETS)[number];

function orbitFrame(name: Planet) {
  const [e0, rate] = ELEMENTS[name];
  const [a, e, inc, L, peri, node] = e0.map((v, i) => v + rate[i] * T);
  return { a, e, inc: inc * D2R, L: L * D2R, peri: peri * D2R, node: node * D2R };
}
/** Heliocentric position (km, equatorial) at eccentric anomaly E on a planet's orbit. */
function onOrbit(o: ReturnType<typeof orbitFrame>, E: number): V3 {
  const x = o.a * (Math.cos(E) - o.e);
  const y = o.a * Math.sqrt(1 - o.e * o.e) * Math.sin(E);
  const w = o.peri - o.node;
  const cw = Math.cos(w), sw = Math.sin(w), cn = Math.cos(o.node), sn = Math.sin(o.node), ci = Math.cos(o.inc), si = Math.sin(o.inc);
  return mul(
    fromEcliptic([
      (cw * cn - sw * sn * ci) * x + (-sw * cn - cw * sn * ci) * y,
      (cw * sn + sw * cn * ci) * x + (-sw * sn + cw * cn * ci) * y,
      sw * si * x + cw * si * y,
    ]),
    AU,
  );
}
export function planetPosition(name: Planet): V3 {
  const o = orbitFrame(name);
  const M = o.L - o.peri;
  let E = M;
  for (let i = 0; i < 12; i++) E -= (E - o.e * Math.sin(E) - M) / (1 - o.e * Math.cos(E));
  return onOrbit(o, E);
}
/** The whole orbit as a closed line of `n` points, in astronomical units (single precision is enough for a line). */
export function orbitPath(name: Planet, n = 256): Float32Array {
  const o = orbitFrame(name);
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const p = onOrbit(o, (i / n) * 2 * Math.PI);
    out.set([p[0] / AU, p[1] / AU, p[2] / AU], i * 3);
  }
  return out;
}

/** The Moon from the Earth's centre (km, equatorial): the main terms of Meeus, good to a few arcminutes. */
export function moonFromEarth(): V3 {
  const Lp = (218.3164477 + 481_267.88123421 * T) * D2R;
  const D = (297.8501921 + 445_267.1114034 * T) * D2R;
  const M = (357.5291092 + 35_999.0502909 * T) * D2R;
  const Mp = (134.9633964 + 477_198.8675055 * T) * D2R;
  const F = (93.272095 + 483_202.0175233 * T) * D2R;
  const s = Math.sin, c = Math.cos;
  const lon =
    Lp +
    (6_288_774 * s(Mp) + 1_274_027 * s(2 * D - Mp) + 658_314 * s(2 * D) + 213_618 * s(2 * Mp) - 185_116 * s(M) - 114_332 * s(2 * F) +
      58_793 * s(2 * D - 2 * Mp) + 57_066 * s(2 * D - M - Mp) + 53_322 * s(2 * D + Mp) + 45_758 * s(2 * D - M) - 40_923 * s(M - Mp) -
      34_720 * s(D) - 30_383 * s(M + Mp)) * 1e-6 * D2R;
  const lat =
    (5_128_122 * s(F) + 280_602 * s(Mp + F) + 277_693 * s(Mp - F) + 173_237 * s(2 * D - F) + 55_413 * s(2 * D - Mp + F) +
      46_271 * s(2 * D - Mp - F) + 32_573 * s(2 * D + F)) * 1e-6 * D2R;
  const r =
    385_000.56 +
    (-20_905_355 * c(Mp) - 3_699_111 * c(2 * D - Mp) - 2_955_968 * c(2 * D) - 569_925 * c(2 * Mp) + 48_888 * c(M) - 3_149 * c(2 * F) +
      246_158 * c(2 * D - 2 * Mp) - 152_138 * c(2 * D - M - Mp) - 170_733 * c(2 * D + Mp) - 204_586 * c(2 * D - M) - 129_620 * c(M - Mp) +
      108_743 * c(D) + 104_755 * c(M + Mp)) / 1000;
  return mul(fromEcliptic([Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]), r);
}

/** Greenwich sidereal angle at the epoch (radians): where longitude 0 points on the sky. */
export const GMST = (((280.46061837 + 360.98564736629 * (EPOCH_JD - 2_451_545.0)) % 360) + 360) % 360 * D2R;

/* ───────────── everything the scene needs to know ───────────── */

export type Bodies = ReturnType<typeof bodies>;
export function bodies() {
  const earth = planetPosition("earth");
  const moonRel = moonFromEarth();
  const moon = add(earth, moonRel);
  const away = unit(earth); // from the Sun through the Earth: where L2 lies
  const l2 = add(earth, mul(away, 1_500_000));
  const planets = Object.fromEntries(PLANETS.map((p) => [p, p === "earth" ? earth : planetPosition(p)])) as Record<Planet, V3>;
  // Voyager 1 and 2: the directions they are leaving in (JPL), at the distances they have reached by now.
  const voyager1 = mul(fromRaDec(257.9, 12.3), 25.5e9);
  const voyager2 = mul(fromRaDec(301.9, -59.2), 21.3e9);
  return { earth, moon, moonRel, away, l2, planets, voyager1, voyager2 };
}

const lookbackLy = (z: number) => lookbackGyr(z) * 1e9;
const ly = (dir: V3, d: number): V3 => mul(dir, d * LY);

/** Named places beyond the Solar System (km from the Sun). Distances are the ones the page quotes. */
export const PLACES = {
  galacticCentre: ly(GAL_X, 25_820),
  orion: ly(fromRaDec(83.84, -5.41), 1_400),
  ring: ly(fromRaDec(151.757, -40.436), 2_500),
  pillars: ly(fromRaDec(274.7, -13.807), 6_500),
  cliffs: ly(fromRaDec(159.3, -58.62), 7_600),
  sgrC: ly(fromRaDec(266.151, -29.47), 25_800),
  lmc: ly(fromRaDec(80.894, -69.756), 161_000),
  tarantula: ly(fromRaDec(84.676, -69.101), 161_000),
  smc: ly(fromRaDec(13.187, -72.829), 200_000),
  m31: ly(fromRaDec(10.685, 41.269), 2.54e6),
  m33: ly(fromRaDec(23.462, 30.66), 2.73e6),
  m81: ly(fromRaDec(148.888, 69.065), 11.8e6),
  cenA: ly(fromRaDec(201.365, -43.019), 12.4e6),
  virgo: ly(fromRaDec(187.706, 12.391), 53.8e6),
  phantom: ly(fromRaDec(24.174, 15.783), 32e6),
  coma: ly(fromRaDec(194.953, 27.981), 321e6),
  quintet: ly(fromRaDec(338.99, 33.96), 290e6),
  smacs: ly(fromRaDec(110.827, -73.454), lookbackLy(0.388)),
  jades: ly(fromRaDec(53.0829, -27.8556), lookbackLy(14.18)),
  mom: ly(fromRaDec(150.0934, 2.2731), lookbackLy(14.44)),
} satisfies Record<string, V3>;

/** Light-travel distance to the cosmic microwave background (km): the radius of the last sphere. */
export const R_CMB = lookbackLy(1089.9) * LY;

/* ───────────── the camera, stop by stop ───────────── */

export type Shot = {
  /** what the camera pulls back from */
  anchor: V3;
  cam: V3;
  look: V3;
  /** vertical field of view, degrees */
  fov: number;
  up: V3;
  /** when, on the way into this shot (0 … 1), the camera turns from the previous subject to this one */
  pan?: [number, number];
};

/** A camera that frames a region `half` km tall around `look`, from the direction `dir`. */
function framed(anchor: V3, look: V3, dir: V3, half: number, fov: number, up: V3): Shot {
  const dist = half / Math.tan((fov * D2R) / 2);
  return { anchor, cam: add(look, mul(dir, dist)), look, fov, up };
}

/**
 * One shot for the hero, one per stop (in the order of STOPS) and one for the epilogue.
 * Up to L2 the camera is placed by the light (where the Sun is); from Jupiter outward it only ever backs away
 * along one line, tilted 40° out of the Milky Way's plane, so the rest of the journey is a single zoom out.
 */
export function shots(b: Bodies, keys: string[]): Shot[] {
  const sunward = unit(mul(b.earth, -1));
  const north: V3 = [0, 0, 1];
  // Earth: the Sun over the right shoulder, so the left limb is in night
  const side = unit(cross(north, sunward));
  const earthDir = unit(add(add(mul(sunward, Math.cos(52 * D2R)), mul(side, -Math.sin(52 * D2R))), mul(north, 0.3)));
  const hero: Shot = { anchor: b.earth, cam: add(b.earth, mul(earthDir, 27_000)), look: b.earth, fov: 30, up: north };
  const earth: Shot = { anchor: b.earth, cam: add(b.earth, mul(earthDir, 46_000)), look: b.earth, fov: 30, up: north };

  // The Moon: from just beyond its far side, the Earth small behind it, up and to the right
  const out = unit(b.moonRel);
  const moonDir = unit(add(rotate(out, north, 12 * D2R), mul(north, -Math.tan(4 * D2R))));
  const moon: Shot = { anchor: b.earth, cam: add(b.moon, mul(moonDir, 15_500)), look: b.moon, fov: 30, up: north, pan: [0.55, 1] };

  // L2: from behind it, looking home: Sun, Earth and Moon all on one side
  const l2Dir = unit(add(rotate(b.away, ECLIPTIC_NORTH, 7 * D2R), mul(ECLIPTIC_NORTH, 0.09)));
  const l2: Shot = { anchor: b.earth, cam: add(b.earth, mul(l2Dir, 4.4e6)), look: add(b.earth, mul(b.away, 0.5e6)), fov: 24, up: ECLIPTIC_NORTH };

  // The Sun through a long lens, from one astronomical unit
  const sunDir = unit(add(rotate(b.away, ECLIPTIC_NORTH, 60 * D2R), mul(ECLIPTIC_NORTH, 0.1)));
  const sun: Shot = { anchor: [0, 0, 0], cam: mul(sunDir, AU), look: [0, 0, 0], fov: 1.55, up: ECLIPTIC_NORTH, pan: [0, 0.3] };

  const tilt = 40 * D2R;
  const back = unit(add(mul(GAL_X, -Math.cos(tilt)), mul(GAL_Z, Math.sin(tilt))));
  const O: V3 = [0, 0, 0];
  const wide = (half: number, look: V3 = O, fov = 32) => framed(O, look, back, half, fov, GAL_Z);
  // the planets are seen from the same side, but from higher above their own plane, so the orbits open up
  const flatBack = unit(sub(back, mul(ECLIPTIC_NORTH, dot(back, ECLIPTIC_NORTH))));
  const above = unit(add(mul(flatBack, Math.cos(40 * D2R)), mul(ECLIPTIC_NORTH, Math.sin(40 * D2R))));
  const orrery = (half: number) => framed(O, O, above, half, 32, ECLIPTIC_NORTH);
  const table: Record<string, Shot> = {
    earth,
    moon,
    l2,
    sun,
    jupiter: orrery(5.2 * AU * 1.2),
    saturn: orrery(9.54 * AU * 1.2),
    neptune: orrery(30.07 * AU * 1.15),
    voyager: orrery(25.5e9 * 1.1),
    proxima: wide(4.2465 * LY * 1.45),
    trappist: wide(40.66 * LY * 1.5),
    orion: wide(1_400 * LY * 2.1),
    ring: wide(2_500 * LY * 1.8),
    pillars: wide(6_500 * LY * 1.6),
    cliffs: wide(7_600 * LY * 1.75),
    galcen: wide(26_000 * LY * 1.05, mul(GAL_X, 12_000 * LY)),
    tarantula: wide(150_000 * LY, add(mul(GAL_X, 24_000 * LY), mul(PLACES.lmc, 0.42))),
    phantom: wide(32e6 * LY * 1.5),
    quintet: wide(290e6 * LY * 1.55),
    smacs: wide(lookbackLy(0.388) * LY * 1.7),
    firstgal: wide(R_CMB * 0.86),
    cmb: wide(R_CMB * 1.55),
  };
  const last = wide(R_CMB * 2.35);
  return [hero, ...keys.map((k) => table[k] ?? last), last];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The camera between two shots: it backs away exponentially, and the things it looks at slide with the distance. */
export function between(A: Shot, B: Shot, e: number): { cam: V3; look: V3; fov: number; up: V3 } {
  const ra = sub(A.cam, A.anchor);
  const rb = sub(B.cam, B.anchor);
  const da = len(ra);
  const db = len(rb);
  const dist = Math.exp(lerp(Math.log(da), Math.log(db), e));
  const w = Math.abs(db - da) > 1e-9 * da ? Math.min(1, Math.max(0, (dist - da) / (db - da))) : e;
  const dir = slerp(unit(ra), unit(rb), e);
  const anchor = mix(A.anchor, B.anchor, w);
  return {
    cam: add(anchor, mul(dir, dist)),
    look: mix(A.look, B.look, B.pan ? smoothstep(B.pan[0], B.pan[1], e) : w),
    fov: Math.exp(lerp(Math.log(A.fov), Math.log(B.fov), e)),
    up: unit(mix(A.up, B.up, e)),
  };
}
