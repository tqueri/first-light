"use client";

import clsx from "clsx";
import { FrameImg } from "@/components/frame-img";
import { ArrowUpRight, Pause, Play, Search, X, Crosshair, Layers, Sparkles } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { RomanSky, SkyNew, SkyPicture, SkyTile } from "@/lib/data";
import { INSTRUMENTS, instrumentOf } from "@/lib/instruments";
import { esaImage, frameUrl, mastFile, obsIdFromJpeg, tileUrl } from "@/lib/images";
import { builtFile } from "@/lib/built-shared";
import { bvToRgb, decToDms, galacticToRaDec, raDecToVec, raToHms, SKY_PRESETS, tileBinsAround, vecToRaDec } from "@/lib/sky-math";

/* ───────────────────────── types ───────────────────────── */

type Payload = { cells: number[][]; targets: string[]; news?: SkyNew[]; pictures?: SkyPicture[]; roman?: RomanSky[]; generatedAt?: string };
type Cell = {
  idx: number; id: number; ra: number; dec: number; n: number; nImg: number; nSpec: number; nCube: number; nTs: number;
  mask: number; first: number; last: number; nProg: number; target: string;
};
type Detail = {
  id: number; ra: number; dec: number;
  targets: { name: string; n: number; instruments: string[] }[];
  programs: { id: number; title: string | null; pi: string | null; type: string | null; n: number; caption?: string | null }[];
  images: { obsid: string; obs_id: string; target_name: string | null; instrument: string | null; filters: string | null; t_min: number | null; jpeg_url: string | null }[];
  byType: { type: string; n: number }[];
  first: number | null; last: number | null;
};
export type MonthCount = { month: string; image: number; spectrum: number; cube: number; timeseries: number };

const GOLD = new THREE.Color("#f2c46d");
const ICE = new THREE.Color("#7fd4ff");
const VIOLET = new THREE.Color("#b79cff");
const mjdToDate = (m: number) => new Date((m - 40587) * 86400000);
const fmtDate = (m: number) =>
  mjdToDate(m).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtInt = (n: number) => n.toLocaleString("en-US");

/* ───────────────────────── what's new ───────────────────────── */

type NewWindow = "visit" | "1" | "7" | "30";
type NewItem = SkyNew & { key: string };
const NEW_WINDOWS: { w: NewWindow; label: string }[] = [
  { w: "visit", label: "Last visit" },
  { w: "1", label: "24 h" },
  { w: "7", label: "7 days" },
  { w: "30", label: "30 days" },
];
const DAY_MS = 86_400_000;
/** Deepest zoom (degrees of sky, vertically): close enough for a 2′ picture to fill the screen. */
const MIN_FOV = 0.025;

/** The server sends one batch per programme, target and day; show one row per programme and target. */
function mergeNews(groups: SkyNew[]): NewItem[] {
  const byKey = new Map<string, NewItem>();
  for (const g of groups) {
    // Solar System targets drift across the sky and often come as many pointings: one row per programme.
    const key = `${g.pid}|${g.moving ? "moving" : g.target}`;
    const m = byKey.get(key);
    if (!m) {
      byKey.set(key, { ...g, key, cells: [...g.cells] });
      continue;
    }
    m.n += g.n;
    m.nImg += g.nImg;
    m.nSpec += g.nSpec;
    m.nCube += g.nCube;
    m.nTs += g.nTs;
    m.mask |= g.mask;
    m.seen = Math.max(m.seen, g.seen);
    m.released = Math.max(m.released ?? 0, g.released ?? 0) || null;
    m.observed = Math.max(m.observed ?? 0, g.observed ?? 0) || null;
    m.cells = [...new Set([...m.cells, ...g.cells])];
    m.jpeg ??= g.jpeg;
  }
  return [...byKey.values()].sort((a, b) => b.seen - a.seen || b.n - a.n);
}

const VISIT_KEY = "deepframe.sky.visit";
const SESSION_GAP_MS = 2 * 3_600_000;

/**
 * Start of "since your last visit": when the previous session on this page ended. The value is kept for the
 * whole session (a new one starts after 2 h away), so reloading the page doesn't reset the list to zero.
 */
function visitBaseline(): number | null {
  const now = Date.now();
  let prev: { last?: unknown; since?: unknown } | null = null;
  try {
    prev = JSON.parse(localStorage.getItem(VISIT_KEY) ?? "null");
  } catch {
    // storage unavailable (private mode, blocked cookies): no baseline
  }
  const last = typeof prev?.last === "number" ? prev.last : null;
  const kept = typeof prev?.since === "number" ? prev.since : null;
  const since = last == null ? null : now - last > SESSION_GAP_MS ? last : kept;
  try {
    localStorage.setItem(VISIT_KEY, JSON.stringify({ last: now, since }));
  } catch {
    // ignore
  }
  return since;
}

const fmtAgo = (ms: number, now: number) => {
  const h = (now - ms) / 3_600_000;
  if (h < 1) return "just now";
  if (h < 24) return `${Math.floor(h)} h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
};
const fmtVisit = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const TYPE_WORDS = [
  ["nImg", "image", "images"],
  ["nSpec", "spectrum", "spectra"],
  ["nCube", "IFU cube", "IFU cubes"],
  ["nTs", "time series", "time series"],
] as const;
const typeSummary = (g: SkyNew) =>
  TYPE_WORDS.filter(([k]) => g[k] > 0)
    .map(([k, one, many]) => `${fmtInt(g[k])} ${g[k] === 1 ? one : many}`)
    .join(" · ");

/* ───────────────────────── shaders ───────────────────────── */

const glowFrag = /* glsl */ `
  varying vec3 vColor; varying float vAlpha; varying float vRing;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float core = smoothstep(0.42, 0.0, d);
    float halo = exp(-d * d * 4.0) * 0.55;
    float ring = vRing * smoothstep(0.09, 0.0, abs(d - 0.82));
    float a = (core + halo) * vAlpha + ring;
    // AdditiveBlending is (SRC_ALPHA, ONE): output straight colour, alpha once.
    gl_FragColor = vec4(vColor, min(a, 1.0));
  }`;

const cellVert = /* glsl */ `
  attribute float aSize; attribute vec3 aColor; attribute float aFirst; attribute float aVisible; attribute float aIndex;
  attribute float aNew;
  uniform float uTime; uniform float uScale; uniform float uPR; uniform float uHover; uniform float uSelected; uniform float uCellPx;
  uniform float uNewMode; uniform float uClock; uniform float uDeep;
  varying vec3 vColor; varying float vAlpha; varying float vRing;
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    float born = step(aFirst, uTime) * aVisible;
    float age = uTime - aFirst;
    float flash = born * (1.0 - smoothstep(0.0, 40.0, age)) * (1.0 - uNewMode);
    float hov = (abs(aIndex - uHover) < 0.5 || abs(aIndex - uSelected) < 0.5) ? 1.0 : 0.0;
    // "What's new" mode: every other cell fades back, new cells grow and get a pulsing ring.
    float isNew = aNew * uNewMode;
    float rest = uNewMode * (1.0 - aNew);
    float pulse = 0.5 + 0.5 * sin(uClock * 3.2);
    float base = min(aSize * uScale, max(uCellPx * 1.2, 14.0));
    gl_PointSize = born * (base * (1.0 + flash * 1.8) * (1.0 - rest * 0.3) + hov * 14.0 + isNew * (12.0 + 8.0 * pulse)) * uPR;
    vColor = mix(aColor, vec3(1.0), flash * 0.7 + hov * 0.35 + isNew * 0.3);
    // zoomed deep into a colour picture, the cell glows step back so the picture shows
    vAlpha = born * (0.9 + flash * 0.4) * (1.0 - rest * 0.8) * (1.0 - 0.85 * uDeep * (1.0 - isNew));
    vRing = max(hov, isNew * (0.45 + 0.55 * pulse)) * born;
  }`;

const starVert = /* glsl */ `
  attribute float aSize; attribute vec3 aColor; attribute float aPhase;
  uniform float uScale; uniform float uPR; uniform float uClock; uniform float uOpacity;
  varying vec3 vColor; varying float vAlpha; varying float vRing;
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    float tw = 0.82 + 0.18 * sin(uClock * (0.6 + aPhase) + aPhase * 40.0);
    gl_PointSize = aSize * uScale * uPR;
    vColor = aColor;
    vAlpha = tw * uOpacity;
    vRing = 0.0;
  }`;

const mwVert = /* glsl */ `
  attribute float aSize; attribute vec3 aColor; attribute float aAlpha;
  uniform float uScale; uniform float uPR; uniform float uOpacity;
  varying vec3 vColor; varying float vAlpha; varying float vRing;
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale * uPR;
    vColor = aColor;
    vAlpha = aAlpha * uOpacity;
    vRing = 0.0;
  }`;

/* ───────────────────────── geometry builders ───────────────────────── */

function buildMilkyWay(): THREE.Points {
  // Procedural, but geometrically faithful: points distributed in galactic
  // coordinates (thin disc + central bulge), converted to equatorial J2000.
  const N = 70000;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const alpha = new Float32Array(N);
  const size = new Float32Array(N);
  const warm = new THREE.Color("#ffe2b8");
  const cool = new THREE.Color("#c9d4ff");
  const tmp = new THREE.Color();
  let i = 0;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
  while (i < N) {
    const l = rnd() * 360;
    const lw = l > 180 ? l - 360 : l;
    const centre = Math.exp(-((lw / 38) ** 2));
    const w = 0.28 + 0.72 * Math.exp(-((lw / 75) ** 2));
    if (rnd() > w) continue;
    const sigma = 5.5 + 9 * Math.exp(-((lw / 18) ** 2));
    const b = gauss() * sigma;
    const [ra, dec] = galacticToRaDec(l, b);
    raDecToVec(ra, dec, pos, i * 3);
    tmp.copy(cool).lerp(warm, centre);
    col[i * 3] = tmp.r;
    col[i * 3 + 1] = tmp.g;
    col[i * 3 + 2] = tmp.b;
    alpha[i] = (0.03 + 0.06 * centre) * Math.exp(-((b / (sigma * 1.4)) ** 2));
    size[i] = 8 + rnd() * 12;
    i++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  const m = new THREE.ShaderMaterial({
    vertexShader: mwVert,
    fragmentShader: glowFrag,
    uniforms: { uScale: { value: 1 }, uPR: { value: 1 }, uOpacity: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Points(g, m);
}

function buildStars(rows: number[][]): THREE.Points {
  const n = rows.length;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const phase = new Float32Array(n);
  rows.forEach(([ra, dec, mag, bv], i) => {
    raDecToVec(ra, dec, pos, i * 3);
    const [r, g, b] = bvToRgb(bv);
    // keep stars close to white so Webb's coloured points stay legible on top
    col.set([0.55 + r * 0.45, 0.55 + g * 0.45, 0.55 + b * 0.45], i * 3);
    size[i] = Math.max(1.2, Math.min(6, 5.6 - mag * 0.85));
    phase[i] = Math.random();
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
  g.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
  const m = new THREE.ShaderMaterial({
    vertexShader: starVert,
    fragmentShader: glowFrag,
    uniforms: { uScale: { value: 1 }, uPR: { value: 1 }, uClock: { value: 0 }, uOpacity: { value: 0.55 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Points(g, m);
}

function polylineSegments(lines: number[][], color: string, opacity: number) {
  const verts: number[] = [];
  const v = [0, 0, 0];
  for (const line of lines) {
    for (let k = 0; k + 3 < line.length; k += 2) {
      raDecToVec(line[k], line[k + 1], v);
      verts.push(v[0], v[1], v[2]);
      raDecToVec(line[k + 2], line[k + 3], v);
      verts.push(v[0], v[1], v[2]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  return new THREE.LineSegments(
    g,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
}

function buildGrid() {
  const group = new THREE.Group();
  const meridians: number[][] = [];
  for (let h = 0; h < 24; h++) {
    const line: number[] = [];
    for (let d = -80; d <= 80; d += 4) line.push(h * 15, d);
    meridians.push(line);
  }
  const parallels: number[][] = [];
  for (const d of [-75, -60, -45, -30, -15, 15, 30, 45, 60, 75]) {
    const line: number[] = [];
    for (let r = 0; r <= 360; r += 3) line.push(r, d);
    parallels.push(line);
  }
  const equator: number[][] = [[...Array.from({ length: 121 }, (_, i) => [i * 3, 0]).flat()]];
  const galactic: number[][] = [
    Array.from({ length: 181 }, (_, i) => galacticToRaDec(i * 2, 0)).flat(),
  ];
  group.add(polylineSegments(meridians, "#9fb3d9", 0.07));
  group.add(polylineSegments(parallels, "#9fb3d9", 0.07));
  group.add(polylineSegments(equator, "#9fb3d9", 0.22));
  group.add(polylineSegments(galactic, "#f2c46d", 0.22));
  return group;
}

/* ───────────────────────── colour pictures on the sky ───────────────────────── */

const pictureVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const pictureFrag = /* glsl */ `
  uniform sampler2D uMap; uniform float uFade; varying vec2 vUv;
  void main() {
    vec2 e = min(vUv, 1.0 - vUv);
    float feather = smoothstep(0.0, 0.025, min(e.x, e.y));
    // MAX blending: black sky in the picture never hides what is behind it, overlaps keep the brightest
    gl_FragColor = vec4(texture2D(uMap, vUv).rgb * feather * uFade, 1.0);
  }`;
/** Official (ESA/Webb) pictures: drawn on top, hiding what lies under them; only the feathered edge blends. */
const pictureTopFrag = /* glsl */ `
  uniform sampler2D uMap; uniform float uFade; varying vec2 vUv;
  void main() {
    vec2 e = min(vUv, 1.0 - vUv);
    float feather = smoothstep(0.0, 0.025, min(e.x, e.y));
    gl_FragColor = vec4(texture2D(uMap, vUv).rgb, feather * uFade);
  }`;
const markerFrag = /* glsl */ `
  varying vec3 vColor; varying float vAlpha;
  void main() {
    vec2 c = abs(gl_PointCoord - 0.5) * 2.0;
    float edge = max(c.x, c.y);
    if (edge > 1.0 || edge < 0.62) discard;
    gl_FragColor = vec4(vColor, vAlpha);
  }`;
const markerVert = /* glsl */ `
  attribute float aOn; uniform float uPR; varying vec3 vColor; varying float vAlpha;
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = 9.0 * uPR * aOn;
    vColor = vec3(0.95, 0.77, 0.43);
    vAlpha = 0.75 * aOn;
  }`;

/** Roman pictures while small on screen: a blue dot (Webb's pictures have gold squares). */
const romanDotVert = /* glsl */ `
  attribute float aOn; uniform float uPR; varying float vAlpha;
  void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = 9.0 * uPR * step(0.01, aOn);
    vAlpha = aOn;
  }`;
const romanDotFrag = /* glsl */ `
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    // a filled dot with a soft rim
    float a = (1.0 - smoothstep(0.6, 1.0, r)) * 0.9 + 0.1 * (1.0 - r);
    gl_FragColor = vec4(0.56, 0.71, 1.0, a * vAlpha);
  }`;
/** Below this size on screen (px) a Roman picture also gets its dot; above twice it, the dot is gone. */
const ROMAN_DOT_PX = 18;

type PictureSlot = {
  p: SkyPicture;
  centre: THREE.Vector3;
  corners: THREE.Vector3[];
  size: number; // largest side, degrees
  mesh: THREE.Mesh;
  outline: THREE.LineLoop;
  tex: "none" | "loading" | "thumb" | "screen";
  seen: number;
};

/** Angular separation in degrees. */
function angSep(ra1: number, dec1: number, ra2: number, dec2: number) {
  const r = Math.PI / 180;
  const c = Math.sin(dec1 * r) * Math.sin(dec2 * r) + Math.cos(dec1 * r) * Math.cos(dec2 * r) * Math.cos((ra1 - ra2) * r);
  return Math.acos(Math.max(-1, Math.min(1, c))) / r;
}

/** Field of view (vertical, degrees) that fits a picture on screen, allowing for its rotation. */
function fovFor(p: Pick<SkyPicture, "rot" | "w" | "h">, aspect: number) {
  const t = (p.rot * Math.PI) / 180;
  const w = Math.abs(p.w * Math.cos(t)) + Math.abs(p.h * Math.sin(t));
  const h = Math.abs(p.w * Math.sin(t)) + Math.abs(p.h * Math.cos(t));
  return Math.max(MIN_FOV, Math.max(h, w / aspect) * 1.15);
}

/** Is a direction on the sky inside a picture's quad? (gnomonic projection about the picture's centre) */
function insidePicture(p: { centre: THREE.Vector3; corners: THREE.Vector3[] }, v: THREE.Vector3): boolean {
  const c = p.centre;
  if (v.dot(c) <= 0) return false;
  const e1 = new THREE.Vector3(0, 1, 0).cross(c).normalize();
  if (e1.lengthSq() < 0.5) e1.set(1, 0, 0);
  const e2 = c.clone().cross(e1).normalize();
  const proj = (w: THREE.Vector3): [number, number] => [w.dot(e1) / w.dot(c), w.dot(e2) / w.dot(c)];
  const [x, y] = proj(v);
  return pointInQuad(x, y, p.corners.map(proj));
}

function pointInQuad(x: number, y: number, q: [number, number][]) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = q[i], [bx, by] = q[(i + 1) % 4];
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (cross !== 0) {
      if (sign && Math.sign(cross) !== sign) return false;
      sign = Math.sign(cross);
    }
  }
  return true;
}

/** Quad corners on the sky (bottom-left, bottom-right, top-right, top-left of the image), gnomonic. */
function pictureCorners(p: SkyPicture): { centre: THREE.Vector3; corners: THREE.Vector3[] } {
  const a = (p.ra * Math.PI) / 180, d = (p.dec * Math.PI) / 180, t = (p.rot * Math.PI) / 180;
  const centre = new THREE.Vector3(...(raDecToVec(p.ra, p.dec) as number[]));
  // East and north on the sky; seen from inside the sphere east is to the left of north.
  const E = new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a));
  const N = new THREE.Vector3(-Math.sin(d) * Math.cos(a), Math.cos(d), Math.sin(d) * Math.sin(a));
  // "North is t° left of vertical": the image's up is north turned t° clockwise; its right is 90° further.
  const up = N.clone().multiplyScalar(Math.cos(t)).addScaledVector(E, -Math.sin(t));
  const right = E.clone().multiplyScalar(-Math.cos(t)).addScaledVector(N, -Math.sin(t));
  const hw = Math.tan(((p.w / 2) * Math.PI) / 180), hh = Math.tan(((p.h / 2) * Math.PI) / 180);
  const at = (x: number, y: number) => centre.clone().addScaledVector(right, x * hw).addScaledVector(up, y * hh);
  return { centre, corners: [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)] };
}

/** A textured quad on the sky (corners: bottom-left, bottom-right, top-right, top-left): MAX-blended (our tiles),
 * or opaque on top of everything else (`top`: official ESA/Webb pictures). */
function quadMesh(corners: THREE.Vector3[], top = false): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(corners.flatMap((c) => [c.x, c.y, c.z]), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      vertexShader: pictureVert,
      fragmentShader: top ? pictureTopFrag : pictureFrag,
      uniforms: { uMap: { value: null }, uFade: { value: 0 } },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      ...(top ? { blending: THREE.NormalBlending } : { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation }),
    }),
  );
  mesh.visible = false;
  mesh.renderOrder = top ? 7 : 5;
  return mesh;
}

function buildPicture(p: SkyPicture): PictureSlot {
  const { centre, corners } = pictureCorners(p);
  const mesh = quadMesh(corners, true);
  const outline = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(corners),
    new THREE.LineBasicMaterial({ color: "#f2c46d", transparent: true, opacity: 0.55, depthWrite: false }),
  );
  outline.visible = false;
  outline.renderOrder = 8;
  return { p, centre, corners, size: Math.max(p.w, p.h), mesh, outline, tex: "none", seen: 0 };
}

/* ───────────────────────── observations in colour, built here ───────────────────────── */

/** Tiles appear below this field of view (degrees): they are arcminutes across, nothing to see further out. */
const TILE_FOV = 1.2;
/** tiles in view that get loaded (nearest the centre first); every loaded tile in view is shown */
const TILE_MAX_IN_VIEW = 150;
/** the nearest ones also get the sharper files once large on screen */
const TILE_MAX_SHARP = 24;
/** GPU memory kept for tiles (MB, estimated): beyond it, tiles out of view go first, least recently seen first */
const TILE_BUDGET_MB = 700;
const TILE_MAX_BIG = 3;
/** estimated GPU memory of a tile's texture by level (RGBA with mipmaps), MB */
const TILE_MB: Record<number, number> = { 0: 0, 192: 0.2, 768: 3, 1280: 9, 2560: 37 };
/** full colour renders in flight (each pulls several large frames from MAST) */
const TILE_MAX_LOADING = 5;
/** quick previews in flight (MAST 128 px thumbnail, a fraction of a second each) */
const TILE_MAX_PREVIEWS = 10;

type TileSlot = {
  t: SkyTile;
  centre: THREE.Vector3;
  size: number; // degrees (√area)
  mesh: THREE.Mesh;
  tex: 0 | 192 | 768 | 1280 | 2560;
  covered: boolean; // under an ESA picture: that one shows instead
  seen: number;
  /** marks where this tile has Webb data, so the Roman pictures (drawn after) stay under it */
  mask: THREE.Mesh;
};

/** Webb's picture covers this pixel: inside the feathered edge, where the picture has data (a coarse mip level is
 * not black: dark sky with its faint stars counts, the empty corners of a rotated mosaic do not). */
const tileMaskFrag = /* glsl */ `
  uniform sampler2D uMap; uniform float uFade; varying vec2 vUv;
  void main() {
    vec2 e = min(vUv, 1.0 - vUv);
    vec3 coarse = texture2D(uMap, vUv, 5.0).rgb;
    if (uFade < 0.99 || min(e.x, e.y) < 0.025 || max(coarse.r, max(coarse.g, coarse.b)) < 0.006) discard;
    gl_FragColor = vec4(0.0);
  }`;

function buildTile(t: SkyTile, pictures: PictureSlot[]): TileSlot {
  const corners = [0, 1, 2, 3].map((i) => new THREE.Vector3(...(raDecToVec(t.c[i * 2], t.c[i * 2 + 1]) as number[])));
  const centre = corners.reduce((s, c) => s.add(c), new THREE.Vector3()).normalize();
  // hidden when its centre or a corner falls inside an official picture: that one is shown on top instead
  const covered = pictures.some((p) => [centre, ...corners].some((v) => insidePicture(p, v)));
  const mesh = quadMesh(corners);
  // same geometry and uniforms (texture, fade); writes only the stencil
  const mask = new THREE.Mesh(
    mesh.geometry,
    new THREE.ShaderMaterial({
      vertexShader: pictureVert,
      fragmentShader: tileMaskFrag,
      uniforms: (mesh.material as THREE.ShaderMaterial).uniforms,
      side: THREE.DoubleSide,
      colorWrite: false,
      depthWrite: false,
      depthTest: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    }),
  );
  mask.visible = false;
  mask.renderOrder = 5.5;
  return { t, centre, size: Math.sqrt(t.a), mesh, tex: 0, covered, seen: 0, mask };
}

/* ───────────────────────── Roman Space Telescope pictures (NASA), under Webb's ───────────────────────── */

const romanVert = /* glsl */ `
  attribute vec2 aPic; varying vec2 vUv; varying vec2 vPic;
  void main() { vUv = uv; vPic = aPic; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
/** Opaque where the picture has data; its outer edge is feathered and its empty (black) margins let the sky through. */
const romanFrag = /* glsl */ `
  uniform sampler2D uMap; uniform float uFade; varying vec2 vUv; varying vec2 vPic;
  void main() {
    vec2 e = min(vPic, 1.0 - vPic);
    float edge = smoothstep(0.0, 0.004, min(e.x, e.y));
    vec3 c = texture2D(uMap, vUv).rgb;
    vec3 coarse = texture2D(uMap, vUv, 4.0).rgb;
    float data = smoothstep(0.002, 0.012, max(coarse.r, max(coarse.g, coarse.b)));
    gl_FragColor = vec4(c, edge * data * uFade);
  }`;

type RomanTile = { key: string; level: number; mesh: THREE.Mesh; centre: THREE.Vector3; radius: number; tex: "none" | "loading" | "ok" | "failed"; seen: number };
type RomanSlot = {
  p: RomanSky;
  centre: THREE.Vector3;
  /** tangent plane at the AVM reference point: the picture is flat in it, so tiles placed in it map exactly */
  C: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  tiles: Map<string, RomanTile>;
};

function buildRoman(p: RomanSky): RomanSlot {
  const w = p.wcs;
  const a = (w.ra * Math.PI) / 180, d = (w.dec * Math.PI) / 180, t = (w.rot * Math.PI) / 180;
  const C = new THREE.Vector3(...(raDecToVec(w.ra, w.dec) as number[]));
  // the same axes as pictureCorners(), at the reference point instead of the centre
  const E = new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a));
  const N = new THREE.Vector3(-Math.sin(d) * Math.cos(a), Math.cos(d), Math.sin(d) * Math.sin(a));
  const up = N.clone().multiplyScalar(Math.cos(t)).addScaledVector(E, -Math.sin(t));
  const right = E.clone().multiplyScalar(-Math.cos(t)).addScaledVector(N, -Math.sin(t));
  return { p, centre: new THREE.Vector3(...(raDecToVec(p.ra, p.dec) as number[])), C, right, up, tiles: new Map() };
}

/** Point of the picture at fractions x (from the left) and y (from the bottom), in its tangent plane. */
function romanAt(r: RomanSlot, x: number, y: number): THREE.Vector3 {
  const w = r.p.wcs;
  return r.C.clone()
    .addScaledVector(r.right, (x - w.fx) * ((w.w * Math.PI) / 180))
    .addScaledVector(r.up, (y - w.fy) * ((w.h * Math.PI) / 180));
}

/** Pixel size of the picture at a pyramid level (each level below the finest halves it, rounding up). */
function romanLevelSize(p: RomanSky, level: number): [number, number] {
  const f = 2 ** (p.l1 - level);
  return [Math.ceil(p.width / f), Math.ceil(p.height / f)];
}

function buildRomanTile(r: RomanSlot, level: number, col: number, row: number): RomanTile {
  const [W, H] = romanLevelSize(r.p, level);
  const T = r.p.tile;
  const x0 = (col * T) / W, x1 = Math.min(W, (col + 1) * T) / W;
  // rows count from the top of the picture; y in the plane counts from the bottom
  const y1 = 1 - (row * T) / H, y0 = 1 - Math.min(H, (row + 1) * T) / H;
  const pic = [x0, y0, x1, y0, x1, y1, x0, y1];
  const corners = [romanAt(r, x0, y0), romanAt(r, x1, y0), romanAt(r, x1, y1), romanAt(r, x0, y1)];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(corners.flatMap((c) => [c.x, c.y, c.z]), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setAttribute("aPic", new THREE.Float32BufferAttribute(pic, 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      vertexShader: romanVert,
      fragmentShader: romanFrag,
      uniforms: { uMap: { value: null }, uFade: { value: 0 } },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.NormalBlending,
      // only where no Webb tile has drawn its mask
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.KeepStencilOp,
      stencilZFail: THREE.KeepStencilOp,
      stencilZPass: THREE.KeepStencilOp,
    }),
  );
  mesh.visible = false;
  // above Webb's tiles in draw order (so after their mask), finer levels over coarser ones; under ESA's pictures (7)
  mesh.renderOrder = 6 + level * 0.01;
  const centre = romanAt(r, (x0 + x1) / 2, (y0 + y1) / 2).normalize();
  const radius = Math.max(...corners.map((c) => centre.angleTo(c.clone().normalize())));
  return { key: `${level}/${col}_${row}`, level, mesh, centre, radius, tex: "none", seen: 0 };
}

/* ───────────────────────── component ───────────────────────── */

export function SkyExplorer({ monthly }: { monthly: MonthCount[] }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const labelLayerRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const [cells, setCells] = useState<Cell[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<Cell | null>(null);
  const [selected, setSelected] = useState<Cell | null>(null);
  const [detailEntry, setDetailEntry] = useState<{ id: number; data: Detail } | null>(null);
  const [instMask, setInstMask] = useState(31);
  const [layers, setLayers] = useState({ pictures: true, tiles: true, milkyway: true, stars: true, constellations: true, grid: true });
  /** which telescopes are shown: Webb (its observations, pictures and tiles) and Roman (its pictures) */
  const [scopes, setScopes] = useState({ webb: true, roman: true });
  const [showLayers, setShowLayers] = useState(false);
  const [query, setQuery] = useState("");
  const [playing, setPlaying] = useState(false);
  const [timeMjd, setTimeMjd] = useState<number | null>(null);
  const [news, setNews] = useState<SkyNew[]>([]);
  const [loadedAt, setLoadedAt] = useState(0);
  /** version of the sky payload: cell ids are only valid within one version (the cron renumbers them) */
  const [skyVersion, setSkyVersion] = useState("");
  const [lastVisit, setLastVisit] = useState<number | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [newWindow, setNewWindow] = useState<NewWindow | null>(null);
  const [pictures, setPictures] = useState<SkyPicture[]>([]);
  const [picture, setPicture] = useState<SkyPicture | null>(null);
  /** A "What's new" item with no fixed cell (Solar System targets): marked where Webb pointed at the time. */
  const [pin, setPin] = useState<NewItem | null>(null);
  const pinRef = useRef<{ ra: number; dec: number } | null>(null);
  /** ?mark=<g>&label=: a picture built here, arrived at from the gallery or the home page */
  const [mark, setMark] = useState<{ g: string; label: string; ra: number; dec: number } | null>(null);
  const pinElRef = useRef<HTMLDivElement>(null);
  const newModeRef = useRef(0);

  // Mutable scene state shared with the render loop (no re-renders per frame).
  const view = useRef({ ra: 159.2, dec: -40, fov: 75 });
  const flight = useRef<null | { from: THREE.Vector3; to: THREE.Vector3; fov0: number; fov1: number; fovMid: number; t0: number; dur: number }>(null);
  const engine = useRef<{
    cellsPts?: THREE.Points;
    stars?: THREE.Points;
    mw?: THREE.Points;
    grid?: THREE.Group;
    constellations?: THREE.LineSegments;
    labels: { ra: number; dec: number; el: HTMLDivElement }[];
    camera?: THREE.PerspectiveCamera;
    renderer?: THREE.WebGLRenderer;
    positions?: Float32Array;
  }>({ labels: [] });
  const timeRef = useRef<number>(0);
  const range = useRef<[number, number]>([59600, 61400]);
  const [rangeState, setRangeState] = useState<[number, number]>([59600, 61400]);
  const cleanupRef = useRef<() => void>(() => {});
  const hoverIdx = useRef(-1);
  const selectedIdx = useRef(-1);
  const playingRef = useRef(false);
  const cellsRef = useRef<Cell[]>([]);
  const maskRef = useRef(31);
  const picturesRef = useRef<PictureSlot[]>([]);
  const picturesOnRef = useRef(true);
  const tilesOnRef = useRef(true);
  const romanOnRef = useRef(true);
  const webbOnRef = useRef(true);
  const romansRef = useRef<RomanSlot[]>([]);
  const creditRef = useRef<HTMLParagraphElement>(null);

  /* ─── scene ─── */
  const initScene = useCallback(
    (
      list: Cell[],
      stars: number[][],
      cons: { lines: number[][]; labels: [number, number, string, number][] },
      pictures: SkyPicture[],
      roman: RomanSky[],
    ) => {
      const mount = mountRef.current!;
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance", stencil: true });
      } catch {
        setError("WebGL is not available in this browser.");
        return;
      }
      const pr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(pr);
      renderer.setClearColor(0x020306, 1);
      mount.appendChild(renderer.domElement);
      renderer.domElement.style.display = "block";
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(view.current.fov, 1, 0.01, 10);
      camera.position.set(0, 0, 0);
      camera.up.set(0, 1, 0);

      const mw = buildMilkyWay();
      const starPts = buildStars(stars);
      const grid = buildGrid();
      const constellations = polylineSegments(cons.lines, "#8ea6d8", 0.2);
      scene.add(mw, grid, constellations, starPts);

      // ESA/Webb colour pictures at their true place, size and orientation; a gold square while too small to see
      const slots = pictures.map(buildPicture);
      const markerPos = new Float32Array(slots.length * 3);
      const markerOn = new Float32Array(slots.length);
      slots.forEach((s, i) => {
        markerPos.set([s.centre.x, s.centre.y, s.centre.z], i * 3);
        scene.add(s.mesh, s.outline);
      });
      const mg = new THREE.BufferGeometry();
      mg.setAttribute("position", new THREE.BufferAttribute(markerPos, 3));
      mg.setAttribute("aOn", new THREE.BufferAttribute(markerOn, 1));
      const markers = new THREE.Points(
        mg,
        new THREE.ShaderMaterial({
          vertexShader: markerVert,
          fragmentShader: markerFrag,
          uniforms: { uPR: { value: pr } },
          transparent: true,
          depthWrite: false,
          depthTest: false,
        }),
      );
      markers.renderOrder = 12;
      scene.add(markers);
      picturesRef.current = slots;
      let disposed = false;
      const loading = new Set<PictureSlot>();
      const failed = new Set<PictureSlot>();
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin("anonymous");
      // observations in colour, built here (/api/frame tile mode), fetched by grid bin once zoomed in
      const tiles = new Map<string, TileSlot>();
      const binsAsked = new Set<string>();
      let binsInFlight = 0;
      const tilesLoading = new Set<TileSlot>();
      const tilesFailed = new Set<TileSlot>();
      const askBin = (d: number, r: number) => {
        const k = `${d},${r}`;
        binsAsked.add(k);
        binsInFlight++;
        fetch(`/api/sky/tiles?d=${d}&r=${r}`)
          .then((res) => (res.ok ? (res.json() as Promise<SkyTile[]>) : Promise.reject(new Error(String(res.status)))))
          .then((list) => {
            if (disposed) return;
            for (const t of list) {
              if (tiles.has(t.g)) continue;
              const s = buildTile(t, slots);
              tiles.set(t.g, s);
              scene.add(s.mesh, s.mask);
            }
          })
          .catch(() => binsAsked.delete(k))
          .finally(() => binsInFlight--);
      };
      const previewsLoading = new Set<TileSlot>();
      const loadTile = (s: TileSlot, w: 192 | 768 | 1280 | 2560) => {
        const busy = w === 192 ? previewsLoading : tilesLoading;
        busy.add(s);
        loader.load(
          // built on deepframe from the science data (Blob), else rendered live from MAST previews
          s.t.u ? builtFile(s.t.u, w === 192 ? 256 : w === 768 ? 1024 : w === 1280 ? 2048 : 4096) : tileUrl(s.t.g, w === 2560 ? 1280 : w),
          (tex) => {
            busy.delete(s);
            if (disposed) return void tex.dispose();
            // a late preview must not replace a sharper image that arrived first
            if (s.tex > w) return void tex.dispose();
            tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            const u = (s.mesh.material as THREE.ShaderMaterial).uniforms.uMap;
            (u.value as THREE.Texture | null)?.dispose();
            u.value = tex;
            s.tex = w;
          },
          undefined,
          () => {
            busy.delete(s);
            // a failed preview is fine (the colour version may still work); a failed colour render is final
            if (w !== 192) tilesFailed.add(s);
          },
        );
      };
      const unloadTile = (s: TileSlot) => {
        const u = (s.mesh.material as THREE.ShaderMaterial).uniforms.uMap;
        (u.value as THREE.Texture | null)?.dispose();
        u.value = null;
        s.tex = 0;
        s.mesh.visible = false;
        s.mask.visible = false;
      };

      // Roman Space Telescope pictures: tile pyramids on Blob, the level matched to the zoom, under Webb's tiles
      const romans = roman.map(buildRoman);
      romansRef.current = romans;
      const romanDotOn = new Float32Array(romans.length);
      const rdg = new THREE.BufferGeometry();
      rdg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(romans.flatMap((r) => [r.centre.x, r.centre.y, r.centre.z])), 3));
      rdg.setAttribute("aOn", new THREE.BufferAttribute(romanDotOn, 1));
      const romanDots = new THREE.Points(
        rdg,
        new THREE.ShaderMaterial({
          vertexShader: romanDotVert,
          fragmentShader: romanDotFrag,
          uniforms: { uPR: { value: pr } },
          transparent: true,
          depthWrite: false,
          depthTest: false,
        }),
      );
      romanDots.renderOrder = 12;
      scene.add(romanDots);
      let romanLoading = 0;
      const loadRoman = (r: RomanSlot, t: RomanTile) => {
        t.tex = "loading";
        romanLoading++;
        loader.load(
          `${r.p.url}/${t.key}.webp`,
          (tex) => {
            romanLoading--;
            if (disposed) return void tex.dispose();
            tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            (t.mesh.material as THREE.ShaderMaterial).uniforms.uMap.value = tex;
            t.tex = "ok";
          },
          undefined,
          () => {
            romanLoading--;
            t.tex = "failed";
          },
        );
      };
      const unloadRoman = (t: RomanTile) => {
        const u = (t.mesh.material as THREE.ShaderMaterial).uniforms.uMap;
        (u.value as THREE.Texture | null)?.dispose();
        u.value = null;
        t.tex = "none";
        t.mesh.visible = false;
      };

      const loadPicture = (s: PictureSlot, size: "thumb700x" | "screen") => {
        loading.add(s);
        loader.load(
          esaImage(s.p.id, size),
          (t) => {
            loading.delete(s);
            if (disposed) return void t.dispose();
            t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            const u = (s.mesh.material as THREE.ShaderMaterial).uniforms.uMap;
            (u.value as THREE.Texture | null)?.dispose();
            u.value = t;
            s.tex = size === "screen" ? "screen" : "thumb";
          },
          undefined,
          () => {
            loading.delete(s);
            failed.add(s);
          },
        );
      };

      // JWST cells
      const n = list.length;
      const pos = new Float32Array(n * 3);
      const col = new Float32Array(n * 3);
      const size = new Float32Array(n);
      const first = new Float32Array(n);
      const vis = new Float32Array(n).fill(1);
      const isNew = new Float32Array(n);
      const index = new Float32Array(n);
      const c = new THREE.Color();
      list.forEach((cell, i) => {
        raDecToVec(cell.ra, cell.dec, pos, i * 3);
        const spec = cell.nSpec + cell.nCube;
        const tot = cell.nImg + spec + cell.nTs || 1;
        c.setRGB(0, 0, 0)
          .add(GOLD.clone().multiplyScalar(cell.nImg / tot))
          .add(ICE.clone().multiplyScalar(spec / tot))
          .add(VIOLET.clone().multiplyScalar(cell.nTs / tot));
        col.set([c.r, c.g, c.b], i * 3);
        size[i] = 7 + Math.log10(cell.n + 1) * 4.2;
        first[i] = cell.first;
        index[i] = i;
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
      g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
      g.setAttribute("aFirst", new THREE.BufferAttribute(first, 1));
      g.setAttribute("aVisible", new THREE.BufferAttribute(vis, 1));
      g.setAttribute("aNew", new THREE.BufferAttribute(isNew, 1));
      g.setAttribute("aIndex", new THREE.BufferAttribute(index, 1));
      const cellsPts = new THREE.Points(
        g,
        new THREE.ShaderMaterial({
          vertexShader: cellVert,
          fragmentShader: glowFrag,
          uniforms: {
            uTime: { value: timeRef.current },
            uScale: { value: 1 },
            uPR: { value: pr },
            uHover: { value: -1 },
            uSelected: { value: -1 },
            uCellPx: { value: 2 },
            uNewMode: { value: 0 },
            uClock: { value: 0 },
            uDeep: { value: 0 },
          },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      cellsPts.renderOrder = 10;
      scene.add(cellsPts);

      // Constellation labels (DOM overlay, positioned each frame)
      const layer = labelLayerRef.current!;
      layer.innerHTML = "";
      const labels = cons.labels
        .filter((l) => l[3] <= 2)
        .map(([ra, dec, name]) => {
          const el = document.createElement("div");
          el.textContent = name.toUpperCase();
          el.className =
            "absolute left-0 top-0 whitespace-nowrap font-mono text-[9px] tracking-[0.3em] text-[#8ea6d8]/60 pointer-events-none will-change-transform";
          layer.appendChild(el);
          return { ra, dec, el };
        });

      engine.current = { cellsPts, stars: starPts, mw, grid, constellations, labels, camera, renderer, positions: pos };

      const resize = () => {
        const w = mount.clientWidth;
        const h = mount.clientHeight;
        renderer.setSize(w, h, false);
        renderer.domElement.style.width = `${w}px`;
        renderer.domElement.style.height = `${h}px`;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(mount);

      const tmpV = new THREE.Vector3();
      const tmpA = [0, 0, 0];
      const dirV = new THREE.Vector3();
      let last = performance.now();
      let lastUi = 0;
      let newMix = 0;
      let deepMix = 0;
      let deepTarget = 0;
      let lastLod = 0;
      const camDir = new THREE.Vector3();
      const clock0 = performance.now();

      const loop = (now: number) => {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;

        // fly-to animation
        const f = flight.current;
        if (f) {
          const t = Math.min(1, (now - f.t0) / f.dur);
          const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
          dirV.copy(f.from).lerp(f.to, e).normalize();
          const [ra, dec] = vecToRaDec(dirV.x, dirV.y, dirV.z);
          view.current.ra = ra;
          view.current.dec = dec;
          const arc = Math.sin(Math.PI * e);
          view.current.fov = f.fov0 + (f.fov1 - f.fov0) * e + arc * Math.max(0, f.fovMid - Math.max(f.fov0, f.fov1));
          if (t >= 1) flight.current = null;
        }

        // time-lapse
        if (playingRef.current) {
          const [a, b] = range.current;
          timeRef.current += ((b - a) / 28) * dt;
          if (timeRef.current >= b) {
            timeRef.current = b;
            playingRef.current = false;
            setPlaying(false);
          }
        }

        const { ra, dec, fov } = view.current;
        camera.fov = fov;
        camera.updateProjectionMatrix();
        raDecToVec(ra, Math.max(-89.5, Math.min(89.5, dec)), tmpA);
        camera.lookAt(tmpA[0], tmpA[1], tmpA[2]);

        const zoom = Math.max(1, 60 / fov);
        const mat = cellsPts.material as THREE.ShaderMaterial;
        mat.uniforms.uTime.value = timeRef.current;
        mat.uniforms.uHover.value = hoverIdx.current;
        mat.uniforms.uSelected.value = selectedIdx.current;
        mat.uniforms.uScale.value = Math.pow(zoom, 0.3);
        mat.uniforms.uCellPx.value = (0.2 / fov) * mount.clientHeight;
        newMix += (newModeRef.current - newMix) * Math.min(1, dt * 5);
        mat.uniforms.uNewMode.value = newMix;
        mat.uniforms.uClock.value = (now - clock0) / 1000;
        const sm = starPts.material as THREE.ShaderMaterial;
        sm.uniforms.uScale.value = Math.pow(zoom, 0.35);
        sm.uniforms.uPR.value = pr;
        sm.uniforms.uClock.value = (now - clock0) / 1000;
        const mm = mw.material as THREE.ShaderMaterial;
        mm.uniforms.uScale.value = Math.pow(zoom, 0.9);
        mm.uniforms.uPR.value = pr;

        // colour pictures: visibility, texture level of detail, credit line (throttled)
        if (now - lastLod > 120) {
          lastLod = now;
          const on = picturesOnRef.current;
          camera.getWorldDirection(camDir);
          const half = ((Math.hypot(fov * camera.aspect, fov) / 2) * Math.PI) / 180;
          const markersAllowed = on && fov < 100;
          let loaded = 0;
          let best: PictureSlot | null = null;
          let bestPx = 0;
          slots.forEach((s, i) => {
            const px = (s.size / fov) * mount.clientHeight;
            const ang = camDir.angleTo(s.centre);
            const inView = ang < half + ((s.size / 2) * Math.PI) / 180;
            const show = on && inView && px > 6;
            s.mesh.visible = show && s.tex !== "none";
            s.outline.visible = show && s.tex === "none";
            markerOn[i] = markersAllowed && inView && px <= 14 ? 1 : 0;
            (s.mesh.material as THREE.ShaderMaterial).uniforms.uFade.value = Math.min(1, Math.max(0, (px - 6) / 30));
            if (show) s.seen = now;
            if (show && px > 40 && s.tex === "none" && !loading.has(s) && !failed.has(s)) loadPicture(s, "thumb700x");
            if (show && px > 700 && s.tex === "thumb" && !loading.has(s) && !failed.has(s)) loadPicture(s, "screen");
            if (s.tex !== "none") loaded++;
            if (show && s.tex !== "none" && px > bestPx && ang < half * 0.7) {
              bestPx = px;
              best = s;
            }
          });
          mg.attributes.aOn.needsUpdate = true;
          // keep GPU memory bounded: unload the pictures that have been out of view the longest
          if (loaded > 40) {
            const stale = slots.filter((s) => s.tex !== "none" && now - s.seen > 2000).sort((a, b) => a.seen - b.seen);
            for (const s of stale.slice(0, loaded - 40)) {
              const u = (s.mesh.material as THREE.ShaderMaterial).uniforms.uMap;
              (u.value as THREE.Texture | null)?.dispose();
              u.value = null;
              s.tex = "none";
              s.mesh.visible = false;
            }
          }
          const top = best as PictureSlot | null;

          // tiles: ask for the grid bins around the view, then show the best few, loading a few at a time
          const tilesOn = tilesOnRef.current && fov < TILE_FOV;
          if (tilesOn && binsInFlight < 2) {
            const radius = Math.min(2, (half * 180) / Math.PI);
            for (const [d, r] of tileBinsAround(ra, dec, radius)) {
              if (binsInFlight >= 2) break;
              if (!binsAsked.has(`${d},${r}`)) askBin(d, r);
            }
          }
          const candidates: { s: TileSlot; px: number; off: number }[] = [];
          for (const s of tiles.values()) {
            const px = (s.size / fov) * mount.clientHeight;
            const off = camDir.angleTo(s.centre);
            const inView = off < half + ((s.size / 2) * Math.PI) / 180;
            const hidden = s.covered && picturesOnRef.current; // the ESA picture shows there instead
            if (tilesOn && inView && px > 40 && !hidden && !tilesFailed.has(s)) candidates.push({ s, px, off });
            else s.mesh.visible = false;
          }
          // what you are looking at first (nearest the centre of the view); then more filters (real colour). Every
          // tile in view that has loaded stays on screen; the loading goes from the centre outwards.
          candidates.sort((p, q) => p.off - q.off || q.s.t.n - p.s.t.n);
          let bestTile: { s: TileSlot; px: number } | null = null;
          candidates.forEach(({ s, px }, i) => {
            s.seen = now;
            if (i < TILE_MAX_IN_VIEW) {
              // instant preview from MAST's thumbnail, then the colour version, then a sharper one up close
              if (s.tex === 0 && px > 60 && previewsLoading.size < TILE_MAX_PREVIEWS && !previewsLoading.has(s)) loadTile(s, 192);
              if (tilesLoading.size < TILE_MAX_LOADING && !tilesLoading.has(s)) {
                if (s.tex <= 192 && px > 80) loadTile(s, 768);
                else if (i < TILE_MAX_SHARP && s.tex === 768 && px > 1000) loadTile(s, 1280);
                // Webb's own pixels, once the 2048 px file would be stretched (px is √area: a long picture is wider than that)
                else if (i < TILE_MAX_SHARP && s.tex === 1280 && s.t.x && px * renderer.getPixelRatio() > 1500) loadTile(s, 2560);
              }
            }
            if (s.tex && (!bestTile || px > bestTile.px)) bestTile = { s, px };
            s.mesh.visible = s.tex !== 0;
            (s.mesh.material as THREE.ShaderMaterial).uniforms.uFade.value = Math.min(1, Math.max(0, (px - 40) / 60));
          });
          const loadedTiles = [...tiles.values()].filter((s) => s.tex !== 0);
          // the largest textures are heavy (≈37 MB each on the GPU): only a few out of view are kept
          const bigTiles = loadedTiles.filter((s) => s.tex === 2560 && now - s.seen > 2000);
          bigTiles
            .sort((a, b) => b.seen - a.seen)
            .slice(TILE_MAX_BIG)
            .forEach(unloadTile);
          // GPU memory: tiles out of view go first, the longest unseen first; tiles in view are never unloaded
          let tileMb = loadedTiles.reduce((m, s) => m + (s.tex ? TILE_MB[s.tex] : 0), 0);
          if (tileMb > TILE_BUDGET_MB)
            for (const s of loadedTiles.filter((x) => x.tex && now - x.seen > 2000).sort((a, b) => a.seen - b.seen)) {
              if (tileMb <= TILE_BUDGET_MB) break;
              tileMb -= TILE_MB[s.tex];
              unloadTile(s);
            }
          const tileTop = bestTile as { s: TileSlot; px: number } | null;
          for (const s of tiles.values()) s.mask.visible = s.mesh.visible && romanOnRef.current;

          // Roman pictures: the coarsest level (one tile) as soon as the picture is a few dozen pixels across, then
          // the level whose pixels match the screen's, for the tiles in view; coarser loaded tiles stay underneath
          const romanOn = romanOnRef.current;
          const devArcsec = (fov * 3600) / (mount.clientHeight * renderer.getPixelRatio());
          let romanTop: { r: RomanSlot; px: number } | null = null;
          const wanted: { r: RomanSlot; t: RomanTile; off: number }[] = [];
          romans.forEach((r, i) => {
            const px = (r.p.size / fov) * mount.clientHeight;
            const near = camDir.angleTo(r.centre) < half + ((r.p.size / 2) * Math.PI) / 180;
            romanDotOn[i] = romanOn && near ? Math.min(1, Math.max(0, (2 * ROMAN_DOT_PX - px) / ROMAN_DOT_PX)) : 0;
          });
          rdg.attributes.aOn.needsUpdate = true;
          for (const r of romans) {
            const px = (r.p.size / fov) * mount.clientHeight;
            const off = camDir.angleTo(r.centre);
            const inView = romanOn && px > 8 && off < half + ((r.p.size / 2) * Math.PI) / 180;
            const fade = Math.min(1, Math.max(0, (px - 8) / 40));
            let level = r.p.l0;
            if (inView) {
              const finest = (r.p.wcs.w * 3600) / r.p.width; // arcsec per pixel at the finest level
              level = Math.max(r.p.l0, Math.min(r.p.l1, r.p.l1 - Math.floor(Math.log2(Math.max(1, devArcsec / finest)))));
              const tile = (L: number, c: number, w: number) => {
                const key = `${L}/${c}_${w}`;
                let t = r.tiles.get(key);
                if (!t) {
                  t = buildRomanTile(r, L, c, w);
                  r.tiles.set(key, t);
                  scene.add(t.mesh);
                }
                return t;
              };
              wanted.push({ r, t: tile(r.p.l0, 0, 0), off: -1 });
              if (level > r.p.l0) {
                const [W, H] = romanLevelSize(r.p, level);
                const cols = Math.ceil(W / r.p.tile), rows = Math.ceil(H / r.p.tile);
                // the tiles in view (their meshes are made once; far, never-loaded ones are dropped when many pile up)
                for (let c = 0; c < cols; c++)
                  for (let w = 0; w < rows; w++) {
                    const key = `${level}/${c}_${w}`;
                    const t = r.tiles.get(key) ?? tile(level, c, w);
                    const o = camDir.angleTo(t.centre);
                    if (o < half + t.radius) wanted.push({ r, t, off: o });
                    else if (r.tiles.size > 400 && t.tex === "none") {
                      scene.remove(t.mesh);
                      t.mesh.geometry.dispose();
                      (t.mesh.material as THREE.Material).dispose();
                      r.tiles.delete(key);
                    }
                  }
              }
              if (px > 160 && off < half * 0.7 && (!romanTop || px > romanTop.px)) romanTop = { r, px };
            }
            for (const t of r.tiles.values()) {
              const show = inView && t.tex === "ok" && t.level <= level && camDir.angleTo(t.centre) < half + t.radius;
              t.mesh.visible = show;
              if (show) {
                t.seen = now;
                (t.mesh.material as THREE.ShaderMaterial).uniforms.uFade.value = fade;
              }
            }
          }
          wanted.sort((p, q) => p.off - q.off);
          for (const { r, t } of wanted) {
            t.seen = now;
            if (t.tex === "none" && romanLoading < 6) loadRoman(r, t);
          }
          // GPU memory: at most ~48 tiles (4 MB each) beyond the ones in view
          const romanLoaded = romans.flatMap((r) => [...r.tiles.values()].filter((t) => t.tex === "ok" && t.level > r.p.l0));
          if (romanLoaded.length > 48)
            romanLoaded
              .filter((t) => now - t.seen > 2000)
              .sort((a, b) => a.seen - b.seen)
              .slice(0, romanLoaded.length - 48)
              .forEach(unloadRoman);
          const rTop = romanTop as { r: RomanSlot; px: number } | null;

          deepTarget = (top && bestPx > 250) || (tileTop && tileTop.px > 250) || (rTop && rTop.px > 250) ? 1 : 0;
          const credit = creditRef.current;
          if (credit) {
            const text =
              top && bestPx > 160
                ? `${top.p.title} · ${top.p.credit ?? "ESA/Webb"} · CC BY 4.0`
                : tileTop && tileTop.px > 160
                  ? tileTop.s.t.u
                    ? `Built here · ${(tileTop.s.t.t ?? tileTop.s.t.g).replace(/_/g, " ")} · data NASA/ESA/CSA/STScI, colours and processing deepframe`
                    : `${(tileTop.s.t.t ?? tileTop.s.t.g).replace(/_/g, " ")} · quick colour preview by deepframe from public Webb data (MAST)`
                  : rTop
                    ? `${rTop.r.p.title} · Nancy Grace Roman Space Telescope · ${rTop.r.p.credit ?? "NASA, STScI, Caltech/IPAC"}`
                    : "";
            if (credit.textContent !== text) credit.textContent = text;
          }
        }
        deepMix += (deepTarget - deepMix) * Math.min(1, dt * 4);
        mat.uniforms.uDeep.value = deepMix;
        sm.uniforms.uOpacity.value = 0.55 * (1 - 0.8 * deepMix);
        mm.uniforms.uOpacity.value = 1 - 0.9 * deepMix;

        renderer.render(scene, camera);

        // labels
        const w = mount.clientWidth;
        const h = mount.clientHeight;
        const showLabels = constellations.visible && fov < 110;
        for (const l of engine.current.labels) {
          if (!showLabels) {
            l.el.style.opacity = "0";
            continue;
          }
          raDecToVec(l.ra, l.dec, tmpA);
          tmpV.set(tmpA[0], tmpA[1], tmpA[2]).project(camera);
          if (tmpV.z > 1 || tmpV.x < -1.1 || tmpV.x > 1.1 || tmpV.y < -1.1 || tmpV.y > 1.1) {
            l.el.style.opacity = "0";
            continue;
          }
          l.el.style.opacity = "1";
          l.el.style.transform = `translate(${((tmpV.x + 1) / 2) * w}px, ${((1 - tmpV.y) / 2) * h}px) translate(-50%, -50%)`;
        }

        // pin for a moving target picked in "What's new"
        const pinEl = pinElRef.current;
        if (pinEl) {
          const pp = pinRef.current;
          let shown = false;
          if (pp) {
            raDecToVec(pp.ra, pp.dec, tmpA);
            tmpV.set(tmpA[0], tmpA[1], tmpA[2]).project(camera);
            shown = tmpV.z <= 1 && Math.abs(tmpV.x) < 1.2 && Math.abs(tmpV.y) < 1.2;
            if (shown) pinEl.style.transform = `translate(${((tmpV.x + 1) / 2) * w}px, ${((1 - tmpV.y) / 2) * h}px) translate(-50%, -50%)`;
          }
          pinEl.style.opacity = shown ? "1" : "0";
        }

        // HUD readout (throttled)
        if (now - lastUi > 80) {
          lastUi = now;
          const hud = hudRef.current;
          if (hud) {
            hud.querySelector("[data-ra]")!.textContent = raToHms(ra);
            hud.querySelector("[data-dec]")!.textContent = decToDms(dec);
            hud.querySelector("[data-fov]")!.textContent = fov < 1 ? `${(fov * 60).toFixed(1)}′` : `${fov.toFixed(1)}°`;
          }
          if (playingRef.current) setTimeMjd(timeRef.current);
        }
        raf = requestAnimationFrame(loop);
      };
      let raf = requestAnimationFrame(loop);

      // cleanup on unmount
      cleanupRef.current = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        disposed = true;
        for (const s of tiles.values()) {
          unloadTile(s);
          s.mesh.geometry.dispose();
          (s.mesh.material as THREE.Material).dispose();
        }
        for (const s of slots) {
          ((s.mesh.material as THREE.ShaderMaterial).uniforms.uMap.value as THREE.Texture | null)?.dispose();
          s.mesh.geometry.dispose();
          (s.mesh.material as THREE.Material).dispose();
          s.outline.geometry.dispose();
        }
        renderer.dispose();
        renderer.domElement.remove();
      };
    },
    [],
  );
  useEffect(() => () => cleanupRef.current(), []);

  /* ─── data ─── */
  useEffect(() => {
    let cancelled = false;
    const since = visitBaseline();
    (async () => {
      try {
        const [p, stars, cons] = await Promise.all([
          fetch("/api/sky").then((r) => r.json() as Promise<Payload>),
          fetch("/sky/stars.json").then((r) => r.json() as Promise<number[][]>),
          fetch("/sky/constellations.json").then((r) => r.json() as Promise<{ lines: number[][]; labels: [number, number, string, number][] }>),
        ]);
        if (cancelled) return;
        const list: Cell[] = p.cells.map((c, idx) => ({
          idx, id: c[0], ra: c[1], dec: c[2], n: c[3], nImg: c[4], nSpec: c[5], nCube: c[6], nTs: c[7], mask: c[8],
          first: c[9] || 59600, last: c[10], nProg: c[11], target: p.targets[idx],
        }));
        cellsRef.current = list;
        const firsts = list.map((c) => c.first).filter((f) => f > 59500);
        const now = Date.now() / 86400000 + 40587;
        range.current = [Math.min(...firsts) - 5, now];
        setRangeState(range.current);
        timeRef.current = now;
        setTimeMjd(now);
        initScene(list, stars, cons, p.pictures ?? [], p.roman ?? []);
        setPictures(p.pictures ?? []);
        setNews(p.news ?? []);
        setLoadedAt(Date.now());
        setSkyVersion(p.generatedAt ?? "");
        setLastVisit(since);
        setCells(list);
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  /* ─── visibility filters ─── */
  useEffect(() => {
    maskRef.current = instMask;
    const e = engine.current;
    if (!e.cellsPts) return;
    const attr = e.cellsPts.geometry.getAttribute("aVisible") as THREE.BufferAttribute;
    cellsRef.current.forEach((c, i) => (attr.array[i] = scopes.webb && c.mask & instMask ? 1 : 0));
    attr.needsUpdate = true;
  }, [instMask, cells, scopes.webb]);

  useEffect(() => {
    const e = engine.current;
    if (!e.mw) return;
    e.mw.visible = layers.milkyway;
    e.stars!.visible = layers.stars;
    e.constellations!.visible = layers.constellations;
    e.grid!.visible = layers.grid;
    picturesOnRef.current = layers.pictures && scopes.webb;
    tilesOnRef.current = layers.tiles && scopes.webb;
    webbOnRef.current = scopes.webb;
    romanOnRef.current = scopes.roman;
  }, [layers, cells, scopes]);

  useEffect(() => {
    hoverIdx.current = hover ? hover.idx : -1;
  }, [hover]);

  useEffect(() => {
    selectedIdx.current = selected ? selected.idx : -1;
    if (!selected) return;
    const ctrl = new AbortController();
    fetch(`/api/sky/cell?id=${selected.id}&v=${encodeURIComponent(skyVersion)}`, { signal: ctrl.signal })
      .then((r) => r.json() as Promise<Detail>)
      .then((data) => setDetailEntry({ id: selected.id, data }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [selected, skyVersion]);
  const detail = selected && detailEntry?.id === selected.id ? detailEntry.data : null;

  /* ─── interaction ─── */
  const flyTo = useCallback((ra: number, dec: number, fov: number) => {
    const from = new THREE.Vector3(...(raDecToVec(view.current.ra, view.current.dec) as number[]));
    const to = new THREE.Vector3(...(raDecToVec(ra, dec) as number[]));
    const ang = (from.angleTo(to) * 180) / Math.PI;
    flight.current = {
      from,
      to,
      fov0: view.current.fov,
      fov1: fov,
      fovMid: Math.min(100, Math.max(view.current.fov, ang * 0.9)),
      t0: performance.now(),
      dur: 1400 + Math.min(1600, ang * 14),
    };
  }, []);

  const pick = useCallback((clientX: number, clientY: number): Cell | null => {
    const e = engine.current;
    const mount = mountRef.current;
    if (!e.camera || !e.positions || !mount || !webbOnRef.current) return null;
    const rect = mount.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const w = rect.width;
    const h = rect.height;
    const v = new THREE.Vector3();
    let best: Cell | null = null;
    let bestD = 14 * 14;
    const t = timeRef.current;
    for (const c of cellsRef.current) {
      if (c.first > t || !(c.mask & maskRef.current)) continue;
      v.set(e.positions[c.idx * 3], e.positions[c.idx * 3 + 1], e.positions[c.idx * 3 + 2]).project(e.camera);
      if (v.z > 1) continue;
      const sx = ((v.x + 1) / 2) * w;
      const sy = ((1 - v.y) / 2) * h;
      const d = (sx - x) ** 2 + (sy - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }, []);

  /** A colour picture under the pointer: its gold square while it is tiny, or the picture itself once large. */
  const pickPicture = useCallback((clientX: number, clientY: number): { p: SkyPicture; marker: boolean } | null => {
    const e = engine.current;
    const mount = mountRef.current;
    if (!e.camera || !mount || !picturesOnRef.current) return null;
    const rect = mount.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top, w = rect.width, h = rect.height;
    const fov = view.current.fov;
    const v = new THREE.Vector3();
    const toScreen = (p: THREE.Vector3): [number, number] | null => {
      v.copy(p).project(e.camera!);
      return v.z > 1 ? null : [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
    };
    let marker: PictureSlot | null = null;
    let markerD = 12 * 12;
    let inside: PictureSlot | null = null;
    for (const s of picturesRef.current) {
      const px = (s.size / fov) * h;
      if (px <= 14) {
        const c = toScreen(s.centre);
        if (!c) continue;
        const d = (c[0] - x) ** 2 + (c[1] - y) ** 2;
        if (d < markerD) {
          markerD = d;
          marker = s;
        }
      } else if (px > 60) {
        const q = s.corners.map(toScreen);
        if (q.some((p) => !p)) continue;
        // the smallest picture wins: it is the detail the user is looking at
        if (pointInQuad(x, y, q as [number, number][]) && (!inside || s.p.w * s.p.h < inside.p.w * inside.p.h)) inside = s;
      }
    }
    if (inside) return { p: inside.p, marker: false };
    return marker ? { p: marker.p, marker: true } : null;
  }, []);

  /** A Roman picture's dot under the pointer (only while the dot is shown: the picture is small on screen). */
  const pickRoman = useCallback((clientX: number, clientY: number): RomanSky | null => {
    const e = engine.current;
    const mount = mountRef.current;
    if (!e.camera || !mount || !romanOnRef.current) return null;
    const rect = mount.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top, w = rect.width, h = rect.height;
    const v = new THREE.Vector3();
    let best: RomanSky | null = null;
    let bestD = 12 * 12;
    for (const r of romansRef.current) {
      if ((r.p.size / view.current.fov) * h >= 2 * ROMAN_DOT_PX) continue;
      v.copy(r.centre).project(e.camera);
      if (v.z > 1) continue;
      const d = (((v.x + 1) / 2) * w - x) ** 2 + (((1 - v.y) / 2) * h - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = r.p;
      }
    }
    return best;
  }, []);

  const framePicture = useCallback(
    (p: SkyPicture) => {
      const mount = mountRef.current;
      flyTo(p.ra, p.dec, fovFor(p, mount ? mount.clientWidth / Math.max(1, mount.clientHeight) : 1.6));
      setPin(null);
      setPicture(p);
    },
    [flyTo],
  );

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !cells) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let dragDist = 0;
    let pinch0 = 0;
    let fov0 = 0;

    const down = (e: PointerEvent) => {
      mount.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragDist = 0;
      flight.current = null;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
        fov0 = view.current.fov;
      }
    };
    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) {
        const c = pick(e.clientX, e.clientY);
        setHover((prev) => (prev?.idx === c?.idx ? prev : c));
        const tt = tooltipRef.current;
        if (tt) {
          const r = mount.getBoundingClientRect();
          tt.style.transform = `translate(${e.clientX - r.left + 16}px, ${e.clientY - r.top + 16}px)`;
        }
        mount.style.cursor = c ? "pointer" : "grab";
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch0 > 0) view.current.fov = Math.max(MIN_FOV, Math.min(110, (fov0 * pinch0) / d));
        return;
      }
      dragDist += Math.abs(dx) + Math.abs(dy);
      const degPerPx = view.current.fov / mount.clientHeight;
      const cosd = Math.max(0.15, Math.cos((view.current.dec * Math.PI) / 180));
      view.current.ra = (view.current.ra + (dx * degPerPx) / cosd + 360) % 360;
      view.current.dec = Math.max(-89.5, Math.min(89.5, view.current.dec + dy * degPerPx));
      mount.style.cursor = "grabbing";
      setHover(null);
    };
    const up = (e: PointerEvent) => {
      const wasTap = pointers.size === 1 && dragDist < 5;
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch0 = 0;
      mount.style.cursor = "grab";
      if (wasTap) {
        const hit = pickPicture(e.clientX, e.clientY);
        if (hit) {
          if (hit.marker) framePicture(hit.p);
          else {
            setPin(null);
            setPicture(hit.p);
          }
          return;
        }
        // a Roman picture's dot: fly in until the picture fills the view
        const roman = pickRoman(e.clientX, e.clientY);
        if (roman) {
          const aspect = mount.clientWidth / Math.max(1, mount.clientHeight);
          flyTo(roman.ra, roman.dec, fovFor({ rot: roman.wcs.rot, w: roman.wcs.w, h: roman.wcs.h }, aspect));
          return;
        }
        const c = pick(e.clientX, e.clientY);
        setSelected(c);
      }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      flight.current = null;
      view.current.fov = Math.max(MIN_FOV, Math.min(110, view.current.fov * Math.exp(e.deltaY * 0.0012)));
    };
    const leave = () => setHover(null);
    mount.addEventListener("pointerdown", down);
    mount.addEventListener("pointermove", move);
    mount.addEventListener("pointerup", up);
    mount.addEventListener("pointercancel", up);
    mount.addEventListener("pointerleave", leave);
    mount.addEventListener("wheel", wheel, { passive: false });
    return () => {
      mount.removeEventListener("pointerdown", down);
      mount.removeEventListener("pointermove", move);
      mount.removeEventListener("pointerup", up);
      mount.removeEventListener("pointercancel", up);
      mount.removeEventListener("pointerleave", leave);
      mount.removeEventListener("wheel", wheel);
    };
  }, [cells, pick, pickPicture, pickRoman, framePicture, flyTo]);

  // Opening move: honour ?ra=&dec=&fov= deep links, otherwise glide onto the southern Milky Way.
  useEffect(() => {
    if (!cells) return;
    const focus = (ra: number, dec: number, fov: number) => {
      flyTo(ra, dec, fov);
      let best: Cell | null = null;
      let bestD = Infinity;
      for (const c of cells) {
        const d = (c.dec - dec) ** 2 + ((c.ra - ra) * Math.cos((dec * Math.PI) / 180)) ** 2;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (best && bestD < 0.3 * 0.3) setSelected(best);
    };
    const q = new URLSearchParams(window.location.search);
    const ra = Number(q.get("ra"));
    const dec = Number(q.get("dec"));
    const t = setTimeout(() => {
      // ?pic=<gallery id> frames that colour picture (from a gallery page); ?ra=&dec=&fov= is the fallback
      const pic = q.get("pic") ? pictures.find((p) => p.id === q.get("pic")) : undefined;
      if (pic) framePicture(pic);
      else if (q.has("ra") && Number.isFinite(ra) && Number.isFinite(dec)) {
        const g = q.get("mark");
        if (g && /^jw\d{5}-[a-z0-9]+_[a-z0-9]+_[a-z]+$/.test(g)) {
          // a picture built here: fly straight to it (selecting the cell would zoom back out to the cell)
          flyTo(ra, dec, Number(q.get("fov")) || 0.3);
          setMark({ g, label: (q.get("label") ?? g).slice(0, 80), ra, dec });
        } else focus(ra, dec, Number(q.get("fov")) || 4);
      }
      else flyTo(140, -45, 95);
      // ?new opens "What's new" (optionally ?new=visit|1|7|30 picks the window)
      if (q.has("new")) {
        const w = q.get("new");
        if (NEW_WINDOWS.some((x) => x.w === w)) setNewWindow(w as NewWindow);
        setNewOpen(true);
      }
    }, 300);
    const onFocus = (e: Event) => {
      const d = (e as CustomEvent<{ ra: number; dec: number; fov: number }>).detail;
      focus(d.ra, d.dec, d.fov);
    };
    window.addEventListener("sky:focus", onFocus);
    return () => {
      clearTimeout(t);
      window.removeEventListener("sky:focus", onFocus);
    };
  }, [cells, flyTo, pictures, framePicture]);

  /* ─── time-lapse ─── */
  const togglePlay = () => {
    if (!playingRef.current) {
      const [a, b] = range.current;
      if (timeRef.current >= b - 1) timeRef.current = a;
      playingRef.current = true;
      setPlaying(true);
    } else {
      playingRef.current = false;
      setPlaying(false);
      setTimeMjd(timeRef.current);
    }
  };
  const scrub = (v: number) => {
    playingRef.current = false;
    setPlaying(false);
    timeRef.current = v;
    setTimeMjd(v);
  };

  /* ─── derived ─── */
  const sortedFirsts = useMemo(() => (cells ? cells.map((c) => c.first).sort((a, b) => a - b) : []), [cells]);
  const cellsSoFar = useMemo(() => {
    if (timeMjd == null) return 0;
    let lo = 0;
    let hi = sortedFirsts.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (sortedFirsts[m] <= timeMjd) lo = m + 1;
      else hi = m;
    }
    return lo;
  }, [sortedFirsts, timeMjd]);
  const productsSoFar = useMemo(() => {
    if (timeMjd == null) return 0;
    const month = mjdToDate(timeMjd).toISOString().slice(0, 7);
    return monthly.filter((m) => m.month <= month).reduce((s, m) => s + m.image + m.spectrum + m.cube + m.timeseries, 0);
  }, [monthly, timeMjd]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2 || !cells) return [];
    const presets = SKY_PRESETS.filter((p) => (p.name + " " + p.sub).toLowerCase().includes(q)).map((p) => ({
      key: "p" + p.name, label: p.name, sub: p.sub, ra: p.ra, dec: p.dec, fov: p.fov, cell: null as Cell | null,
      pic: null as SkyPicture | null,
    }));
    const fromPictures = pictures
      .filter((p) => p.title.toLowerCase().includes(q))
      .slice(0, 4)
      .map((p) => ({ key: "i" + p.id, label: p.title, sub: "colour picture", ra: p.ra, dec: p.dec, fov: 1, cell: null, pic: p }));
    const seen = new Set<string>();
    const fromCells = cells
      .filter((c) => c.target.toLowerCase().includes(q))
      .sort((a, b) => b.n - a.n)
      .filter((c) => {
        const k = c.target.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 8)
      .map((c) => ({ key: "c" + c.id, label: c.target, sub: `${fmtInt(c.n)} products`, ra: c.ra, dec: c.dec, fov: 3, cell: c, pic: null }));
    return [...presets, ...fromPictures, ...fromCells].slice(0, 9);
  }, [query, cells, pictures]);

  /** Fly to a named place; if Webb has a colour picture there, frame it. */
  const goToPlace = (ra: number, dec: number, fov: number) => {
    const near = pictures.filter((p) => angSep(p.ra, p.dec, ra, dec) < 0.35).sort((a, b) => b.w * b.h - a.w * a.h)[0];
    if (near) framePicture(near);
    else flyTo(ra, dec, fov);
  };
  const dataHere = (p: SkyPicture) => {
    let best: Cell | null = null;
    let bestD = 0.3;
    for (const c of cells ?? []) {
      const d = angSep(c.ra, c.dec, p.ra, p.dec);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best) setSelected(best);
  };

  /* ─── what's new ─── */
  const newSince = useCallback(
    (w: NewWindow) => (w === "visit" ? (lastVisit ?? Infinity) : loadedAt - Number(w) * DAY_MS),
    [lastVisit, loadedAt],
  );
  const newCounts = useMemo(() => {
    const out = { visit: 0, "1": 0, "7": 0, "30": 0 } as Record<NewWindow, number>;
    for (const { w } of NEW_WINDOWS) out[w] = mergeNews(news.filter((g) => g.seen > newSince(w))).length;
    return out;
  }, [news, newSince]);
  const hasVisitNews = lastVisit != null && newCounts.visit > 0;
  const activeWindow: NewWindow =
    newWindow ?? (hasVisitNews ? "visit" : newCounts["1"] > 0 ? "1" : newCounts["7"] > 0 ? "7" : "30");
  const newAll = useMemo(
    () => mergeNews(news.filter((g) => g.seen > newSince(activeWindow))),
    [news, newSince, activeWindow],
  );
  const newItems = useMemo(() => newAll.filter((g) => g.mask === 0 || (g.mask & instMask) !== 0), [newAll, instMask]);
  const newProducts = newItems.reduce((s, g) => s + g.n, 0);
  const cellById = useMemo(() => new Map((cells ?? []).map((c) => [c.id, c])), [cells]);

  // Light up the cells that hold new data while the panel is open.
  useEffect(() => {
    newModeRef.current = newOpen ? 1 : 0;
    const e = engine.current;
    if (!e.cellsPts || !cells) return;
    const ids = new Set(newItems.flatMap((g) => g.cells));
    const attr = e.cellsPts.geometry.getAttribute("aNew") as THREE.BufferAttribute;
    cells.forEach((c, i) => (attr.array[i] = ids.has(c.id) ? 1 : 0));
    attr.needsUpdate = true;
  }, [newOpen, newItems, cells]);

  const openNew = () => {
    // New data only exists at "now": leave the time-lapse wherever it was.
    playingRef.current = false;
    setPlaying(false);
    timeRef.current = range.current[1];
    setTimeMjd(range.current[1]);
    setNewOpen(true);
  };
  const goToNew = (g: NewItem) => {
    const cell = g.cell != null ? cellById.get(g.cell) : undefined;
    if (cell) {
      setPin(null);
      flyTo(cell.ra, cell.dec, 2.5);
      setSelected(cell);
    } else if (g.ra != null && g.dec != null) {
      // Planets, moons, asteroids: no fixed cell, so mark where Webb was pointing when it observed them.
      setSelected(null);
      setPicture(null);
      setPin(g);
      flyTo(g.ra, g.dec, 1.5);
    } else return;
    if (window.matchMedia("(max-width: 767px)").matches) setNewOpen(false);
  };
  useEffect(() => {
    pinRef.current = pin && pin.ra != null && pin.dec != null ? { ra: pin.ra, dec: pin.dec } : mark ? { ra: mark.ra, dec: mark.dec } : null;
  }, [pin, mark]);
  const windowPhrase =
    activeWindow === "visit"
      ? lastVisit != null
        ? `since your last visit (${fmtVisit(lastVisit)})`
        : "since your last visit"
      : activeWindow === "1"
        ? "in the last 24 hours"
        : `in the last ${activeWindow} days`;

  const [a, b] = rangeState;

  return (
    <div className="relative h-full w-full overflow-clip bg-[#020306]">
      <div ref={mountRef} className="absolute inset-0 touch-none" style={{ cursor: "grab" }} />
      <div ref={labelLayerRef} className="pointer-events-none absolute inset-0 overflow-hidden" />

      {/* loading / error */}
      {!cells && !error && (
        <div className="absolute inset-0 grid place-items-center">
          <div className="text-center">
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border border-line-2 border-t-gold" />
            <p className="eyebrow mt-5">Loading every public Webb pointing and Roman picture…</p>
          </div>
        </div>
      )}
      {error && (
        <div className="absolute inset-0 grid place-items-center p-8 text-center">
          <p className="max-w-md text-fg-2">The sky map could not start: {error}</p>
        </div>
      )}

      {/* title block */}
      <div
        className={clsx(
          "pointer-events-none absolute left-5 top-6 hidden max-w-md transition-opacity duration-300 md:left-8 md:block",
          newOpen && "opacity-0",
        )}
      >
        <p className="eyebrow">Interactive sky · J2000 equatorial</p>
        <h1 className="display mt-3 text-4xl md:text-5xl">Where Webb and Roman have looked</h1>
        <p className="mt-3 hidden text-sm leading-relaxed text-fg-2 md:block">
          Every glowing point is a spot where Webb has collected public data: gold mostly pictures, blue mostly
          spectra (light split into its colours), violet brightness over time. Gold squares are Webb&apos;s famous
          colour pictures, placed exactly where they are in the sky: click one to fly in. The wide pictures underneath
          come from NASA&apos;s Roman Space Telescope, which takes in far more sky at once; Webb&apos;s sharper views
          sit on top. Drag to look around, scroll to zoom.
        </p>
      </div>

      {/* search + presets */}
      <div className="absolute right-5 top-6 w-[min(360px,calc(100%-2.5rem))] md:right-8">
        <div className="glass flex items-center gap-2 rounded-full px-4 py-2.5">
          <Search className="h-4 w-4 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a target: Carina, JADES, M16…"
            className="w-full bg-transparent text-sm text-fg outline-none placeholder:text-dim"
            aria-label="Search targets"
          />
          {query && (
            <button onClick={() => setQuery("")} aria-label="Clear search">
              <X className="h-4 w-4 text-muted" />
            </button>
          )}
        </div>
        {results.length > 0 && (
          <ul className="glass mt-2 overflow-hidden rounded-xl">
            {results.map((r) => (
              <li key={r.key}>
                <button
                  className="flex w-full items-baseline justify-between gap-4 px-4 py-2.5 text-left text-sm hover:bg-white/5"
                  onClick={() => {
                    if (r.pic) framePicture(r.pic);
                    else if (r.cell) {
                      flyTo(r.ra, r.dec, r.fov);
                      setSelected(r.cell);
                    } else goToPlace(r.ra, r.dec, r.fov);
                    setQuery("");
                  }}
                >
                  <span className="truncate">{r.label}</span>
                  <span className="shrink-0 font-mono text-[10px] text-muted">{r.sub}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 hidden flex-wrap justify-end gap-1.5 md:flex">
          {SKY_PRESETS.slice(0, 8).map((p) => (
            <button
              key={p.name}
              onClick={() => goToPlace(p.ra, p.dec, p.fov)}
              className="rounded-full border border-line bg-ink/50 px-3 py-1 text-[11px] text-fg-2 backdrop-blur transition hover:border-gold hover:text-fg"
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      {/* moving target picked in "What's new": a pulsing pin where Webb pointed, and a card that explains it */}
      <div ref={pinElRef} className="pointer-events-none absolute left-0 top-0 opacity-0" aria-hidden>
        <span className="block h-14 w-14 animate-ping rounded-full border-2 border-gold/80" />
        <span className="absolute inset-0 m-auto block h-3 w-3 rounded-full bg-gold shadow-[0_0_12px_#f2c46d]" />
      </div>
      {mark && !pin && (
        <div className="glass absolute bottom-[124px] left-1/2 z-10 w-[min(420px,calc(100%-2.5rem))] -translate-x-1/2 rounded-xl p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="eyebrow !text-gold">Built here</p>
              <p className="mt-1.5 text-sm leading-snug">{mark.label}</p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                This colour picture was assembled on deepframe from Webb&apos;s raw science data. Zoom in on the marker
                to see it in place among the rest of Webb&apos;s observations.
              </p>
            </div>
            <button
              onClick={() => setMark(null)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line hover:border-fg"
              aria-label="Close"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <button onClick={() => flyTo(mark.ra, mark.dec, 0.3)} className="rounded-full border border-line px-3 py-1.5 hover:border-fg">
              Centre on it
            </button>
            <a href={`/gallery/built/${mark.g}`} className="inline-flex items-center gap-1 rounded-full bg-fg px-3 py-1.5 text-ink hover:bg-gold">
              Back to the picture <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}
      {pin && (
        <div className="glass absolute bottom-[124px] left-1/2 z-10 w-[min(440px,calc(100%-2.5rem))] -translate-x-1/2 rounded-xl p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="eyebrow">{pin.kind ?? "Solar System object"}</p>
              <p className="mt-1.5 text-sm leading-snug">{pin.target}</p>
              {pin.caption && <p className="mt-1.5 text-xs leading-snug text-fg-2">{pin.caption}</p>}
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                Planets, moons and asteroids move across the sky, so this marks where Webb was pointing when it
                observed {pin.target}
                {pin.observed ? ` (${fmtDate(pin.observed)})` : ""}. Webb follows moving targets as they go.
              </p>
            </div>
            <button
              onClick={() => setPin(null)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line hover:border-fg"
              aria-label="Close"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <button
              onClick={() => pin.ra != null && pin.dec != null && flyTo(pin.ra, pin.dec, 1.5)}
              className="rounded-full border border-line px-3 py-1.5 hover:border-fg"
            >
              Centre on it
            </button>
            <a
              href={pin.pid != null ? `/archive?q=${pin.pid}&sort=released` : `/archive?q=${encodeURIComponent(pin.target)}`}
              className="inline-flex items-center gap-1 rounded-full bg-fg px-3 py-1.5 text-ink hover:bg-gold"
            >
              See the data <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}

      {/* colour pictures: the credit line (mandatory, CC BY) of the picture in view, and the clicked picture's card */}
      <p
        ref={creditRef}
        className="pointer-events-none absolute bottom-[100px] left-1/2 w-max max-w-[min(640px,70%)] -translate-x-1/2 truncate text-center font-mono text-[10px] text-fg-2/80 [text-shadow:0_1px_6px_#000]"
      />
      {picture && (
        <div className="glass absolute bottom-[124px] left-1/2 z-10 w-[min(440px,calc(100%-2.5rem))] -translate-x-1/2 rounded-xl p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="eyebrow">Webb colour picture</p>
              <p className="mt-1.5 text-sm leading-snug">{picture.title}</p>
              <p className="mt-1 text-[11px] text-muted">{picture.credit ?? "ESA/Webb"} · CC BY 4.0</p>
            </div>
            <button
              onClick={() => setPicture(null)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line hover:border-fg"
              aria-label="Close picture card"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <button onClick={() => framePicture(picture)} className="rounded-full border border-line px-3 py-1.5 hover:border-fg">
              Fit to screen
            </button>
            <button onClick={() => dataHere(picture)} className="rounded-full border border-line px-3 py-1.5 hover:border-fg">
              Webb data here
            </button>
            <a
              href={`/gallery/${picture.id}`}
              className="inline-flex items-center gap-1 rounded-full bg-fg px-3 py-1.5 text-ink hover:bg-gold"
            >
              Full picture &amp; story <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}

      {/* hover tooltip */}
      <div
        ref={tooltipRef}
        className={clsx(
          "pointer-events-none absolute left-0 top-0 z-10 w-64 transition-opacity duration-150",
          hover ? "opacity-100" : "opacity-0",
        )}
      >
        {hover && (
          <div className="glass rounded-lg p-3.5">
            <p className="truncate text-sm">{hover.target || "Unnamed field"}</p>
            <p className="mt-1 font-mono text-[10px] text-muted">
              {raToHms(hover.ra)} · {decToDms(hover.dec)}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1">
              {INSTRUMENTS.filter((i) => hover.mask & i.bit).map((i) => (
                <span key={i.key} className="rounded-full px-1.5 py-px font-mono text-[9px] text-ink" style={{ background: i.color }}>
                  {i.label}
                </span>
              ))}
            </div>
            <p className="mt-2.5 text-xs text-fg-2">
              {fmtInt(hover.n)} products · {hover.nProg} programme{hover.nProg > 1 ? "s" : ""}
            </p>
            <p className="font-mono text-[10px] text-muted">first observed {fmtDate(hover.first)}</p>
          </div>
        )}
      </div>

      {/* HUD bottom-left: coordinates */}
      <div ref={hudRef} className="pointer-events-none absolute bottom-[104px] left-5 font-mono text-[10.5px] leading-5 tracking-[0.12em] text-muted md:left-8">
        <p>
          RA <span data-ra className="text-fg">—</span>
        </p>
        <p>
          DEC <span data-dec className="text-fg">—</span>
        </p>
        <p>
          FOV <span data-fov className="text-fg">—</span>
        </p>
      </div>

      {/* layers + instrument filters */}
      <div className="absolute bottom-[104px] right-5 flex flex-col items-end gap-2 md:right-8">
        {showLayers && (
          <div className="glass w-60 rounded-xl p-4">
            <p className="eyebrow mb-3">Layers</p>
            {(
              [
                ["pictures", "Webb colour pictures (ESA/Webb)"],
                ["tiles", "Built here from Webb's raw data (zoom in)"],
                ["milkyway", "Milky Way (galactic disc model)"],
                ["stars", "Naked-eye stars (Hipparcos)"],
                ["constellations", "Constellations"],
                ["grid", "RA/Dec grid · galactic plane"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex cursor-pointer items-center justify-between gap-3 py-1 text-xs text-fg-2">
                {label}
                <input
                  type="checkbox"
                  checked={layers[k]}
                  onChange={(e) => setLayers((l) => ({ ...l, [k]: e.target.checked }))}
                  className="accent-[#f2c46d]"
                />
              </label>
            ))}
            <p className="eyebrow mb-2 mt-4">Instruments</p>
            <div className="flex flex-wrap gap-1.5">
              {INSTRUMENTS.map((i) => {
                const on = (instMask & i.bit) !== 0;
                return (
                  <button
                    key={i.key}
                    onClick={() => setInstMask((m) => (m & i.bit ? m & ~i.bit : m | i.bit) || 31)}
                    className={clsx("rounded-full border px-2.5 py-1 font-mono text-[10px] transition", on ? "text-ink" : "border-line text-muted")}
                    style={on ? { background: i.color, borderColor: i.color } : undefined}
                  >
                    {i.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {/* telescopes: one click shows or hides everything from Webb or from Roman */}
        <div className="glass flex items-center gap-1 rounded-full p-1" role="group" aria-label="Telescopes shown">
          {(
            [
              ["webb", "Webb", "#f2c46d", "James Webb Space Telescope: observations, colour pictures and tiles"],
              ["roman", "Roman", "#8fb6ff", "Nancy Grace Roman Space Telescope: wide pictures, under Webb's"],
            ] as const
          ).map(([k, label, color, title]) => (
            <button
              key={k}
              onClick={() => {
                // hiding Webb also closes what was picked among its observations
                if (k === "webb" && scopes.webb) {
                  setSelected(null);
                  setHover(null);
                }
                setScopes((v) => ({ ...v, [k]: !v[k] }));
              }}
              aria-pressed={scopes[k]}
              title={title}
              className={clsx(
                "flex items-center gap-2 rounded-full px-3 py-1.5 text-xs transition",
                scopes[k] ? "bg-white/10 text-fg" : "text-muted hover:text-fg-2",
              )}
            >
              <span
                className="h-2 w-2 rounded-full border transition"
                style={{ background: scopes[k] ? color : "transparent", borderColor: color }}
              />
              {label}
            </button>
          ))}
        </div>
        <button
          onClick={() => setShowLayers((v) => !v)}
          className="glass flex items-center gap-2 rounded-full px-4 py-2 text-xs text-fg-2 hover:text-fg"
        >
          <Layers className="h-3.5 w-3.5" /> Layers & filters
        </button>
      </div>

      {/* timeline */}
      <div className="absolute inset-x-0 bottom-0 border-t border-line bg-ink/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1600px] items-center gap-5 px-5 py-4 md:px-8">
          <button
            onClick={togglePlay}
            disabled={!cells}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-fg text-ink transition hover:bg-gold disabled:opacity-40"
            aria-label={playing ? "Pause time-lapse" : "Play Webb's mission as a time-lapse"}
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-4 font-mono text-[10.5px] tracking-[0.12em] text-muted">
              <span>
                {timeMjd ? (
                  <>
                    <span className="text-fg">{fmtDate(timeMjd)}</span>
                    <span className="hidden sm:inline"> · mission time-lapse</span>
                  </>
                ) : (
                  "—"
                )}
              </span>
              <span className="tabular-nums">
                <span className="text-fg">{fmtInt(cellsSoFar)}</span> cells ·{" "}
                <span className="text-gold">{fmtInt(productsSoFar)}</span> products
              </span>
            </div>
            <input
              type="range"
              className="slider mt-3"
              min={a}
              max={b}
              step={1}
              value={timeMjd ?? b}
              onChange={(e) => scrub(Number(e.target.value))}
              style={{ ["--pct" as string]: `${(((timeMjd ?? b) - a) / (b - a || 1)) * 100}%` }}
              aria-label="Observation date"
            />
          </div>
          <button
            onClick={() => (newOpen ? setNewOpen(false) : openNew())}
            disabled={!cells}
            aria-pressed={newOpen}
            className={clsx(
              "flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-xs transition disabled:opacity-40",
              newOpen
                ? "border-gold bg-gold text-ink"
                : hasVisitNews
                  ? "border-gold/60 text-fg hover:border-gold"
                  : "border-line text-fg-2 hover:border-fg hover:text-fg",
            )}
          >
            {hasVisitNews && !newOpen ? (
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-gold" />
              </span>
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {hasVisitNews ? (
              <>
                <span className="font-mono tabular-nums">{newCounts.visit}</span>
                <span className="hidden sm:inline">new since your last visit</span>
                <span className="sm:hidden">new</span>
              </>
            ) : (
              <>
                <span>What&apos;s new</span>
                {newCounts["7"] > 0 && (
                  <span className="hidden font-mono text-[10px] opacity-70 sm:inline">{newCounts["7"]} this week</span>
                )}
              </>
            )}
          </button>
        </div>
      </div>

      {/* what's new panel */}
      <aside
        inert={!newOpen}
        aria-label="What's new on the sky"
        className={clsx(
          "absolute bottom-[88px] left-0 top-0 z-20 flex w-full max-w-[400px] flex-col border-r border-line bg-ink/85 backdrop-blur-2xl transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
          newOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="border-b border-line p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="eyebrow">What&apos;s new</p>
              <h2 className="mt-2 text-2xl font-light tracking-tight">
                {newItems.length} {newItems.length === 1 ? "target" : "targets"}
                <span className="text-muted"> · {fmtInt(newProducts)} products</span>
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-muted">
                Public Webb data that reached deepframe {windowPhrase}. Their cells pulse on the sky.
              </p>
            </div>
            <button
              onClick={() => setNewOpen(false)}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line hover:border-fg"
              aria-label="Close what's new"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-5 grid grid-cols-4 gap-1 rounded-full border border-line p-1" role="tablist">
            {NEW_WINDOWS.map(({ w, label }) => {
              const off = w === "visit" && lastVisit == null;
              const on = activeWindow === w;
              return (
                <button
                  key={w}
                  role="tab"
                  aria-selected={on}
                  disabled={off}
                  title={off ? "Available from your next visit" : undefined}
                  onClick={() => setNewWindow(w)}
                  className={clsx(
                    "rounded-full px-1.5 py-1.5 text-[11px] whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-35",
                    on ? "bg-fg text-ink" : "text-fg-2 hover:text-fg",
                  )}
                >
                  {label}
                  <span className={clsx("ml-1 font-mono text-[9.5px]", on ? "text-ink/60" : "text-dim")}>{newCounts[w]}</span>
                </button>
              );
            })}
          </div>
          {newAll.length > newItems.length && (
            <p className="mt-3 text-[11px] text-muted">
              {newAll.length - newItems.length} hidden by the instrument filter ·{" "}
              <button onClick={() => setInstMask(31)} className="text-fg-2 underline-offset-2 hover:text-fg hover:underline">
                show all
              </button>
            </p>
          )}
        </div>

        {newItems.length === 0 ? (
          <div className="p-6 text-sm leading-relaxed text-fg-2">
            <p>Nothing new {windowPhrase}.</p>
            <p className="mt-2 text-xs text-muted">The archive is refreshed from MAST once a day, around 06:30 UTC.</p>
            {activeWindow !== "7" && newCounts["7"] > 0 && (
              <button
                onClick={() => setNewWindow("7")}
                className="mt-4 rounded-full border border-line px-3 py-1.5 text-xs hover:border-fg"
              >
                Show the last 7 days
              </button>
            )}
          </div>
        ) : (
          <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
            {newItems.map((g) => {
              const cell = g.cell != null ? cellById.get(g.cell) : undefined;
              const body = (
                <div className="flex gap-3.5 px-6 py-4">
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-sm border border-line bg-ink-2">
                    {obsIdFromJpeg(g.jpeg) ? (
                      <FrameImg src={frameUrl({ id: obsIdFromJpeg(g.jpeg)! }, 192)} alt="" className="object-cover" />
                    ) : g.jpeg ? (
                      <Image src={mastFile(g.jpeg.replace(/\.jpg$/, "_thumb.jpg"))} alt="" fill unoptimized className="object-cover grayscale" />
                    ) : (
                      <span className="absolute inset-0 grid place-items-center">
                        <span className="h-1.5 w-1.5 rounded-full bg-gold" />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="truncate text-sm text-fg">{g.target}</p>
                      <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-gold">
                        {fmtAgo(g.seen, loadedAt)}
                        {!cell && g.ra == null && <ArrowUpRight className="h-3 w-3 text-muted" />}
                      </span>
                    </div>
                    {(g.kind || g.moving) && (
                      <p className="mt-0.5 text-[11.5px] text-gold/90">{g.kind ?? "Solar System object"}</p>
                    )}
                    {g.caption ? (
                      <p className="mt-1 line-clamp-3 text-xs leading-snug text-fg-2" title={g.title ?? undefined}>
                        {g.caption}
                        <span className="ml-1 font-mono text-[9px] text-dim" title="Written by AI from the programme's description">
                          AI
                        </span>
                      </p>
                    ) : (
                      g.title && <p className="mt-1 line-clamp-2 text-xs leading-snug text-muted">{g.title}</p>
                    )}
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10px] text-muted">
                      <span>{typeSummary(g)}</span>
                      {INSTRUMENTS.filter((i) => g.mask & i.bit).map((i) => (
                        <span key={i.key} className="inline-flex items-center gap-1">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: i.color }} />
                          {i.label}
                        </span>
                      ))}
                      {g.pid != null && <span className="text-dim">programme {g.pid}</span>}
                    </p>
                  </div>
                </div>
              );
              return (
                <li key={g.key}>
                  {cell || (g.ra != null && g.dec != null) ? (
                    <button
                      onClick={() => goToNew(g)}
                      onMouseEnter={() => cell && (hoverIdx.current = cell.idx)}
                      onMouseLeave={() => (hoverIdx.current = hover ? hover.idx : -1)}
                      className="block w-full text-left transition hover:bg-white/[0.03]"
                    >
                      {body}
                    </button>
                  ) : (
                    // nothing to show on the map (no position at all): open it in the archive
                    <a
                      href={g.pid != null ? `/archive?q=${g.pid}&sort=released` : `/archive?q=${encodeURIComponent(g.target)}`}
                      className="block transition hover:bg-white/[0.03]"
                    >
                      {body}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      {/* selected cell panel */}
      <aside
        className={clsx(
          "absolute bottom-[88px] right-0 top-0 z-20 w-full max-w-[420px] overflow-y-auto border-l border-line bg-ink/85 backdrop-blur-2xl transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
          selected ? "translate-x-0" : "translate-x-full",
        )}
      >
        {selected && (
          <div className="p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="eyebrow">Sky cell #{selected.id}</p>
                <h2 className="mt-2 text-2xl font-light tracking-tight">{selected.target || "Unnamed field"}</h2>
                <p className="mt-1 font-mono text-[10.5px] text-muted">
                  {raToHms(selected.ra)} · {decToDms(selected.dec)}
                </p>
              </div>
              <div className="flex gap-1">
                <button
                  onClick={() => flyTo(selected.ra, selected.dec, 2.5)}
                  className="grid h-9 w-9 place-items-center rounded-full border border-line hover:border-fg"
                  aria-label="Centre on this cell"
                >
                  <Crosshair className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setSelected(null)}
                  className="grid h-9 w-9 place-items-center rounded-full border border-line hover:border-fg"
                  aria-label="Close panel"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-3 gap-px overflow-hidden rounded-sm border border-line bg-line text-center">
              {[
                ["Products", fmtInt(selected.n)],
                ["Programmes", String(selected.nProg)],
                ["First light", mjdToDate(selected.first).getUTCFullYear().toString()],
              ].map(([k, v]) => (
                <div key={k} className="bg-ink px-2 py-3">
                  <p className="font-mono text-lg">{v}</p>
                  <p className="eyebrow !text-[9px]">{k}</p>
                </div>
              ))}
            </div>

            {!detail ? (
              <div className="mt-8 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded bg-white/5" />
                ))}
              </div>
            ) : (
              <>
                {detail.images.length > 0 && (
                  <div className="mt-8">
                    <p className="eyebrow mb-3">Images in this cell</p>
                    <div className="grid grid-cols-2 gap-2">
                      {detail.images.slice(0, 6).map((im) => {
                        const inst = instrumentOf(im.instrument);
                        return (
                          <a
                            key={im.obsid}
                            href={`https://mast.stsci.edu/search/ui/#/jwst/results?obs_id=${encodeURIComponent(im.obs_id)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="group relative aspect-square overflow-hidden rounded-sm border border-line bg-ink-2"
                          >
                            <FrameImg src={frameUrl({ id: im.obs_id }, 384)} alt={`${inst.label} ${im.filters} image, tinted by wavelength`} className="object-cover transition duration-500 group-hover:scale-105" />
                            <span
                              className="absolute bottom-1.5 left-1.5 rounded-full px-1.5 py-px font-mono text-[9px] text-ink"
                              style={{ background: inst.color }}
                            >
                              {inst.label} {im.filters}
                            </span>
                          </a>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="mt-8">
                  <p className="eyebrow mb-3">Targets</p>
                  <ul className="divide-y divide-line border-y border-line">
                    {detail.targets.map((t) => (
                      <li key={t.name} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                        <span className="truncate">{t.name}</span>
                        <span className="shrink-0 font-mono text-[10.5px] text-muted">{fmtInt(t.n)}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-8">
                  <p className="eyebrow mb-3">Programmes</p>
                  <ul className="space-y-3">
                    {detail.programs.map((p) => (
                      <li key={p.id}>
                        <a
                          href={`https://www.stsci.edu/jwst/science-execution/program-information?id=${p.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="group block rounded-sm border border-line p-3 transition hover:border-line-2"
                        >
                          <p className="font-mono text-[10px] text-gold">
                            PID {p.id} · {p.type} · {fmtInt(p.n)} products
                          </p>
                          {p.caption && (
                            <p className="mt-1.5 text-sm leading-snug text-fg">
                              {p.caption}
                              <span className="ml-1 font-mono text-[9px] text-dim" title="Written by AI from the programme's description">
                                AI
                              </span>
                            </p>
                          )}
                          <p
                            className={clsx(
                              "mt-1 leading-snug group-hover:text-fg",
                              p.caption ? "text-xs text-muted" : "text-sm text-fg-2",
                            )}
                          >
                            {p.title}
                          </p>
                          {p.pi && <p className="mt-1 text-xs text-muted">PI {p.pi}</p>}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-8">
                  <p className="eyebrow mb-3">Data types</p>
                  <div className="flex h-2 overflow-hidden rounded-full">
                    {detail.byType.map((t) => (
                      <div
                        key={t.type}
                        style={{
                          flex: t.n,
                          background: t.type === "image" ? "#f2c46d" : t.type === "timeseries" ? "#b79cff" : "#7fd4ff",
                          opacity: t.type === "cube" ? 0.6 : 1,
                        }}
                      />
                    ))}
                  </div>
                  <p className="mt-2 font-mono text-[10px] text-muted">
                    {detail.byType.map((t) => `${t.type} ${fmtInt(t.n)}`).join(" · ")}
                  </p>
                </div>
              </>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
