"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Starfield } from "@/components/starfield";
import { createJourney } from "@/lib/scale-journey";
import {
  add, AU, between, bodies, cross, dot, ECLIPTIC_NORTH, GAL_X, GAL_Y, GMST, len, LY, mul, orbitPath, PC, PLACES, PLANETS, R_CMB,
  R_EARTH, R_MOON, R_SUN, shots, sub, unit, type Planet, type V3,
} from "@/lib/scale-space";

/**
 * The picture behind the /scale journey: one continuous pull-back from the Earth to the cosmic microwave
 * background, driven by the scroll. Everything is real: published maps for the surfaces, catalogues for the points,
 * and the Solar System as it stood when Webb launched. Distances are to scale; a body smaller than a pixel is drawn
 * as a dot so it can still be found.
 *
 * Precision over 20 orders of magnitude: positions are kept in kilometres in double precision, and every object is
 * handed to the GPU relative to the camera and scaled to a few units. A perspective view does not change when the
 * world is scaled around the eye.
 */

const O: V3 = [0, 0, 0];
const D2R = Math.PI / 180;
/** The Sun's limb sits at this fraction of the SDO frame's half-width (measured by scripts/scale/build_assets.py). */
const SUN_LIMB = 0.816;
/** The Milky Way illustration: 5600 px at 23.93 light-years per pixel, the Sun 1079 px below the centre. */
const MW_SIZE_LY = 5600 * 23.93;
const MW_SUN_TO_CENTRE_LY = 1079 * 23.93;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** 0 before `a`, 1 from `b` to `c`, 0 after `d`. */
const win = (x: number, a: number, b: number, c: number, d: number) => smooth(a, b, x) * (1 - smooth(c, d, x));

/** A sphere whose texture coordinates are longitude and latitude, with +z as the north pole. */
function lonLatSphere(nLon = 96, nLat = 48) {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= nLat; j++) {
    const lat = (j / nLat - 0.5) * Math.PI;
    for (let i = 0; i <= nLon; i++) {
      const lon = (i / nLon) * 2 * Math.PI;
      pos.push(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat));
      uv.push(i / nLon, j / nLat);
    }
  }
  for (let j = 0; j < nLat; j++)
    for (let i = 0; i < nLon; i++) {
      const a = j * (nLon + 1) + i;
      const b = a + nLon + 1;
      idx.push(a, a + 1, b + 1, a, b + 1, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const BODY_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(-w.xyz); // the camera is the origin
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const EARTH_FRAG = /* glsl */ `
  uniform sampler2D uDay;
  uniform sampler2D uNight;
  uniform vec3 uSun;
  uniform float uReady;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vec3 N = normalize(vN);
    vec2 uv = vec2(vUv.x + 0.5, vUv.y);
    float nl = dot(N, uSun);
    float day = smoothstep(-0.10, 0.20, nl);
    vec3 d = texture2D(uDay, uv).rgb;
    vec3 n = texture2D(uNight, uv).rgb;
    vec3 col = d * (0.04 + 1.75 * pow(max(nl, 0.0), 0.8)) * day;
    col = col / (1.0 + 0.35 * col); // a soft shoulder, so clouds of ice and sand do not burn out
    col += n * n * 2.2 * (1.0 - day);
    // sunlight glinting off water, where the map is dark and blue
    float water = smoothstep(0.02, 0.10, d.b - d.r) * (1.0 - smoothstep(0.25, 0.5, d.g));
    float spec = pow(max(dot(reflect(-uSun, N), vV), 0.0), 38.0);
    col += vec3(1.0, 0.93, 0.82) * spec * 0.45 * water * day;
    // air: brighter and bluer towards the limb, on the day side
    float rim = pow(1.0 - max(dot(N, vV), 0.0), 3.2);
    col += vec3(0.30, 0.56, 1.0) * rim * (0.10 + 0.95 * smoothstep(-0.25, 0.35, nl));
    gl_FragColor = vec4(col * uReady, 1.0);
  }`;

const AIR_FRAG = /* glsl */ `
  uniform vec3 uSun;
  uniform float uReady;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vec3 N = normalize(vN);
    float d = max(dot(N, vV), 0.0);
    float glow = pow(smoothstep(0.0, 0.34, d), 2.4) * (1.0 - smoothstep(0.34, 0.42, d));
    float lit = 0.06 + 0.94 * smoothstep(-0.35, 0.35, dot(N, uSun));
    gl_FragColor = vec4(vec3(0.28, 0.55, 1.0) * glow * lit * 0.7 * uReady, 1.0);
  }`;

const MOON_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uSun;
  uniform float uReady;
  varying vec2 vUv;
  varying vec3 vN;
  void main() {
    float nl = dot(normalize(vN), uSun);
    vec3 c = texture2D(uMap, vec2(vUv.x + 0.5, vUv.y)).rgb;
    gl_FragColor = vec4(c * (0.012 + 1.25 * pow(max(nl, 0.0), 0.8)) * uReady, 1.0);
  }`;

const CMB_VERT = /* glsl */ `
  varying vec2 vUv;
  varying float vFacing;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
  }`;
const CMB_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  uniform float uRim;
  varying vec2 vUv;
  varying float vFacing;
  void main() {
    vec3 c = texture2D(uMap, vUv).rgb;
    float k = mix(0.5 + 0.5 * vFacing, 0.22 + 0.78 * pow(1.0 - vFacing, 1.6), uRim);
    gl_FragColor = vec4(c * k * uOpacity, 1.0);
  }`;

const STAR_VERT = /* glsl */ `
  attribute float aMag;
  attribute vec3 aColor;
  attribute float aSun;
  uniform float uUnit;   // view units per parsec
  uniform float uGain;   // magnitudes of extra exposure
  uniform float uPx;
  uniform float uOpacity;
  uniform float uSunFade;
  varying vec4 vColor;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float d = max(length(mv.xyz) / uUnit, 1e-7);
    float m = aMag + 5.0 * log(d / 10.0) / 2.302585 - uGain;
    float f = pow(10.0, -0.4 * (m - 4.0));
    float a = clamp(0.75 * pow(f, 0.45), 0.0, 1.0) * uOpacity * mix(1.0, uSunFade, aSun);
    vColor = vec4(aColor, a);
    gl_PointSize = clamp(1.6 * pow(f, 0.2), 0.9, 6.5) * uPx;
    gl_Position = projectionMatrix * mv;
    if (a < 0.02) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const DOT_FRAG = /* glsl */ `
  varying vec4 vColor;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = exp(-r * r * 3.2) * (1.0 - smoothstep(0.8, 1.0, r));
    gl_FragColor = vec4(vColor.rgb * vColor.a * a, 1.0);
  }`;

const CLOUD_VERT = /* glsl */ `
  attribute float aLum;
  attribute float aSeed;
  uniform float uPx;
  uniform float uOpacity;
  uniform float uIcon;    // pixels a galaxy picture spans at one view unit from the eye
  uniform float uShare;   // share of the points drawn as a picture of a galaxy; the rest are a faint dust
  uniform vec2 uRange;    // smallest and largest picture (pixels)
  uniform vec3 uColor;
  uniform vec2 uRedden;   // distances from home (in the catalogue's unit) between which light goes from as-seen to deep red
  varying vec4 vColor;
  varying float vPicture;
  varying float vRed;
  varying vec3 vPick;     // sheet column, row and turn
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vPicture = aSeed < uShare ? 1.0 : 0.0;
    vRed = smoothstep(uRedden.x, uRedden.y, length(position));
    float s = uIcon * (0.6 + 0.8 * aLum) / max(length(mv.xyz), 1e-6);
    float size = vPicture > 0.5 ? clamp(s, uRange.x * (0.8 + 0.4 * aLum), uRange.y) : 1.25;
    float cell = floor(fract(aSeed * 61.7) * 16.0);
    vPick = vec3(mod(cell, 4.0), floor(cell / 4.0), fract(aSeed * 17.3) * 6.2832);
    vColor = vec4(uColor, uOpacity * (vPicture > 0.5 ? 1.0 : 0.16 + 0.22 * aLum));
    gl_PointSize = size * uPx;
    gl_Position = projectionMatrix * mv;
  }`;
const CLOUD_FRAG = /* glsl */ `
  uniform sampler2D uSheet;
  varying vec4 vColor;
  varying float vPicture;
  varying float vRed;
  varying vec3 vPick;
  void main() {
    vec2 pc = gl_PointCoord - 0.5;
    vec3 col;
    if (vPicture > 0.5) {
      float c = cos(vPick.z), s = sin(vPick.z);
      vec2 q = mat2(c, -s, s, c) * pc * 1.18;
      if (max(abs(q.x), abs(q.y)) >= 0.5) discard;
      col = texture2D(uSheet, (vPick.xy + q + 0.5) / 4.0).rgb * 1.25;
    } else {
      float r = length(pc) * 2.0;
      col = vColor.rgb * exp(-r * r * 3.2) * (1.0 - smoothstep(0.8, 1.0, r));
    }
    // redshift: the farther the light has come, the more the expansion of space has stretched it towards the red
    float lum = dot(col, vec3(0.3, 0.55, 0.15));
    vec3 red = lum * mix(vec3(1.45, 0.82, 0.42), vec3(1.7, 0.28, 0.10), vRed);
    col = mix(col, red, min(1.0, vRed * 1.6) * 0.9);
    gl_FragColor = vec4(col * vColor.a, 1.0);
  }`;

const MARK_VERT = /* glsl */ `
  attribute float aSize;
  attribute vec4 aColor;
  uniform float uPx;
  varying vec4 vColor;
  void main() {
    vColor = aColor;
    gl_PointSize = aSize * uPx;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    if (aColor.a < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const MARK_FRAG = /* glsl */ `
  varying vec4 vColor;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = (exp(-r * r * 9.0) * 0.9 + exp(-r * r * 2.2) * 0.3) * (1.0 - smoothstep(0.8, 1.0, r));
    gl_FragColor = vec4(vColor.rgb * vColor.a * a, 1.0);
  }`;

const GLOW_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform float uCore;
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float a = exp(-r * r * 60.0) * uCore + exp(-r * 7.0) * 0.55 + exp(-r * r * 3.0) * 0.10;
    a *= 1.0 - smoothstep(0.75, 1.0, r);
    gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * a * uOpacity, 1.0);
  }`;
const GLOW_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

type Mark = { at: V3; px: number; km?: number; rgb: [number, number, number]; alpha: (p: number) => number; max?: number };
type Label = { text: string; at: V3; alpha: (p: number) => number; hot?: (p: number) => boolean; el?: HTMLDivElement; side?: "left" };

const GOLD: [number, number, number] = [0.95, 0.77, 0.43];
const WHITE: [number, number, number] = [0.92, 0.93, 1.0];

export function ScaleBackdrop({ keys }: { keys: string[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const labelBox = labelsRef.current;
    if (!canvas || !labelBox) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    } catch {
      // no WebGL here: fall back to the plain starfield, once this effect has returned
      const id = requestAnimationFrame(() => setFailed(true));
      return () => cancelAnimationFrame(id);
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = Math.min(window.innerWidth, window.innerHeight) < 700 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
    const res = small ? "2k" : "4k";
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // textures are shown as published, no conversion
    renderer.setClearColor(0x030407, 1);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 1e-4, 1e4);
    const disposables: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

    const K = Object.fromEntries(keys.map((k, i) => [k, i])) as Record<string, number>;
    const B = bodies();
    const SHOTS = shots(B, keys);
    const journey = createJourney();
    journey.measure();

    let dirty = true;
    let disposed = false;
    const loader = new THREE.TextureLoader();
    const ready: Record<string, number> = {};
    const tex = (file: string, wrapS = false) => {
      const t = keep(
        loader.load(`/scale/${file}`, () => {
          ready[file] = performance.now();
          dirty = true;
        }),
      );
      t.anisotropy = 8;
      if (wrapS) t.wrapS = THREE.RepeatWrapping;
      return t;
    };
    /** 0 until the file has arrived, then a short fade to 1 (which keeps the frames coming until it is done). */
    const arrived = (file: string, now: number) => {
      if (!ready[file]) return 0;
      const a = Math.min(1, (now - ready[file]) / 700);
      if (a < 1) dirty = true;
      return a;
    };
    const flat = { depthTest: false, depthWrite: false, transparent: true } as const;
    const glowing = { ...flat, blending: THREE.AdditiveBlending } as const;
    const show = <T extends THREE.Object3D>(o: T, order: number) => {
      o.frustumCulled = false;
      o.renderOrder = order;
      o.matrixAutoUpdate = true;
      scene.add(o);
      return o;
    };

    /* ── the sky as seen from here ── */
    const sphere = keep(lonLatSphere());
    const skyFile = `sky-${res}.webp`;
    const skyMat = keep(new THREE.MeshBasicMaterial({ map: tex(skyFile), side: THREE.BackSide, ...flat, opacity: 0 }));
    const sky = show(new THREE.Mesh(sphere, skyMat), 0);
    sky.scale.setScalar(500);

    /* ── stars, in three dimensions ── */
    const starMat = keep(
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: DOT_FRAG,
        uniforms: { uUnit: { value: 1 }, uGain: { value: 0 }, uPx: { value: 1 }, uOpacity: { value: 1 }, uSunFade: { value: 0 } },
        ...glowing,
      }),
    );
    let stars: THREE.Points | null = null;
    fetch("/scale/stars.bin")
      .then((r) => r.arrayBuffer())
      .then((buf) => {
        if (disposed) return;
        const n = new DataView(buf).getUint32(0, true);
        const f = new Float32Array(buf, 4, n * 4);
        const rgb = new Uint8Array(buf, 4 + n * 16, n * 3);
        const pos = new Float32Array(n * 3);
        const mag = new Float32Array(n);
        const isSun = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          pos.set([f[i * 4], f[i * 4 + 1], f[i * 4 + 2]], i * 3);
          mag[i] = f[i * 4 + 3];
        }
        isSun[0] = 1;
        const g = keep(new THREE.BufferGeometry());
        g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        g.setAttribute("aMag", new THREE.BufferAttribute(mag, 1));
        g.setAttribute("aColor", new THREE.BufferAttribute(rgb, 3, true));
        g.setAttribute("aSun", new THREE.BufferAttribute(isSun, 1));
        stars = show(new THREE.Points(g, starMat), 3);
        dirty = true;
      })
      .catch(() => {});

    /* ── Earth, its air, the Moon ── */
    const dayFile = `earth-day-${res}.webp`;
    const nightFile = `earth-night-${res}.webp`;
    const earthMat = keep(
      new THREE.ShaderMaterial({
        vertexShader: BODY_VERT,
        fragmentShader: EARTH_FRAG,
        uniforms: { uDay: { value: tex(dayFile, true) }, uNight: { value: tex(nightFile, true) }, uSun: { value: new THREE.Vector3() }, uReady: { value: 0 } },
        depthTest: false,
        depthWrite: false,
      }),
    );
    const earth = show(new THREE.Mesh(sphere, earthMat), 12);
    const airMat = keep(
      new THREE.ShaderMaterial({
        vertexShader: BODY_VERT,
        fragmentShader: AIR_FRAG,
        uniforms: { uSun: earthMat.uniforms.uSun, uReady: earthMat.uniforms.uReady },
        ...glowing,
      }),
    );
    const air = show(new THREE.Mesh(sphere, airMat), 11);
    const moonFile = "moon-2k.webp";
    const moonMat = keep(
      new THREE.ShaderMaterial({
        vertexShader: BODY_VERT,
        fragmentShader: MOON_FRAG,
        uniforms: { uMap: { value: tex(moonFile, true) }, uSun: { value: new THREE.Vector3() }, uReady: { value: 0 } },
        depthTest: false,
        depthWrite: false,
      }),
    );
    const moon = show(new THREE.Mesh(sphere, moonMat), 13);
    // the Moon keeps one face to the Earth: longitude 0 points home, the pole stands on the ecliptic
    {
      const x = unit(mul(B.moonRel, -1));
      const z = unit(sub(ECLIPTIC_NORTH, mul(x, dot(ECLIPTIC_NORTH, x))));
      const y = cross(z, x);
      moon.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...z)));
    }

    /* ── the Sun: a soft glare, and the SDO frame once it is large enough to see ── */
    const quad = keep(new THREE.PlaneGeometry(1, 1));
    const glareMat = keep(new THREE.ShaderMaterial({ vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, uniforms: { uOpacity: { value: 0 }, uCore: { value: 1 } }, ...glowing }));
    const glare = show(new THREE.Mesh(quad, glareMat), 8);
    const sunFile = "sun-171.webp";
    let sunTex: THREE.Texture | null = null;
    const sunMat = keep(new THREE.MeshBasicMaterial({ ...glowing, opacity: 0 }));
    const sunDisc = show(new THREE.Mesh(quad, sunMat), 9);

    /* ── orbits and other lines ── */
    const lineMat = (rgb: [number, number, number]) => keep(new THREE.LineBasicMaterial({ color: new THREE.Color(...rgb), ...glowing, opacity: 0 }));
    const loop = (pts: Float32Array, rgb: [number, number, number]) => {
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute("position", new THREE.BufferAttribute(pts, 3));
      return show(new THREE.LineLoop(g, lineMat(rgb)), 5);
    };
    const orbits = PLANETS.map((p) => ({ name: p, line: loop(orbitPath(p), p === "earth" ? [0.5, 0.75, 1] : [0.8, 0.82, 0.9]) }));
    const circle = (a: V3, b: V3, n = 256) => {
      const out = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const t = (i / n) * 2 * Math.PI;
        out.set(add(mul(a, Math.cos(t)), mul(b, Math.sin(t))), i * 3);
      }
      return out;
    };
    // the Moon's path (through where the Moon is) and Webb's halo around L2 (about 800,000 by 450,000 km)
    const moonSide = unit(cross(ECLIPTIC_NORTH, B.moonRel));
    const moonOrbit = loop(circle(B.moonRel, mul(moonSide, len(B.moonRel))), [0.8, 0.82, 0.9]);
    const haloSide = unit(cross(ECLIPTIC_NORTH, B.away));
    const halo = loop(circle(mul(haloSide, 800_000), mul(ECLIPTIC_NORTH, 450_000)), GOLD);
    /** A straight line from the Sun to a place, drawn in its own unit so single precision is enough. */
    const leader = (to: V3, unitKm: number, rgb: [number, number, number] = [0.8, 0.82, 0.9]) => {
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, to[0] / unitKm, to[1] / unitKm, to[2] / unitKm]), 3));
      return { line: show(new THREE.Line(g, lineMat(rgb)), 5), unitKm, reach: len(to) };
    };

    /* ── the Milky Way, from outside (an illustration: nobody has seen it from there) ── */
    const mwFile = `milkyway-${small ? "2k" : "4k"}.webp`;
    let mw: THREE.Mesh | null = null;
    let mwMat: THREE.MeshBasicMaterial | null = null;
    const makeMilkyWay = () => {
      const h = MW_SIZE_LY / 2;
      const c = mul(GAL_X, MW_SUN_TO_CENTRE_LY);
      const corner = (u: number, v: number) => add(c, add(mul(GAL_Y, (0.5 - u) * 2 * h), mul(GAL_X, (v - 0.5) * 2 * h)));
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute("position", new THREE.Float32BufferAttribute([...corner(0, 0), ...corner(1, 0), ...corner(1, 1), ...corner(0, 1)], 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      mwMat = keep(new THREE.MeshBasicMaterial({ map: tex(mwFile), side: THREE.DoubleSide, ...glowing, opacity: 0 }));
      mw = show(new THREE.Mesh(g, mwMat), 2);
    };

    /* ── galaxies and quasars from the surveys ── */
    const iconFile = "galaxy-icons.webp";
    const sheet = { value: null as THREE.Texture | null };
    const cloudMat = (rgb: [number, number, number], share: number, redden: [number, number]) =>
      keep(
        new THREE.ShaderMaterial({
          vertexShader: CLOUD_VERT,
          fragmentShader: CLOUD_FRAG,
          uniforms: {
            uPx: { value: 1 }, uOpacity: { value: 0 }, uIcon: { value: 1 }, uShare: { value: share }, uRange: { value: new THREE.Vector2(6, 20) },
            uColor: { value: new THREE.Vector3(...rgb) }, uSheet: sheet, uRedden: { value: new THREE.Vector2(redden[0], redden[1]) },
          },
          ...glowing,
        }),
      );
    type Cloud = { points: THREE.Points; mat: THREE.ShaderMaterial; unitKm: number };
    const clouds: { galaxies?: Cloud; quasars?: Cloud } = {};
    const asked: Record<string, boolean> = {};
    const loadCloud = (name: "galaxies" | "quasars", stride: number, unitLy: number, mat: THREE.ShaderMaterial) => {
      if (asked[name]) return;
      asked[name] = true;
      fetch(`/scale/${name}.bin`)
        .then((r) => r.arrayBuffer())
        .then((buf) => {
          if (disposed) return;
          const view = new DataView(buf);
          const n = view.getUint32(0, true);
          const max = view.getFloat32(4, true);
          const q = new Int16Array(buf, 8, n * stride);
          const pos = new Float32Array(n * 3);
          const lum = new Float32Array(n);
          const seed = new Float32Array(n);
          let r = 12345 + n;
          for (let i = 0; i < n; i++) {
            pos.set([q[i * stride] / 32767, q[i * stride + 1] / 32767, q[i * stride + 2] / 32767], i * 3);
            lum[i] = stride > 3 ? q[i * stride + 3] / 32767 : 0.4;
            r = (Math.imul(r, 1664525) + 1013904223) >>> 0; // which picture, and which way up
            seed[i] = r / 4294967296;
          }
          const g = keep(new THREE.BufferGeometry());
          g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
          g.setAttribute("aLum", new THREE.BufferAttribute(lum, 1));
          g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
          clouds[name] = { points: show(new THREE.Points(g, mat), 4), mat, unitKm: max * unitLy * LY };
          ready[name] = performance.now();
          dirty = true;
        })
        .catch(() => {});
    };
    // the nearby survey reaches 1.4 billion light-years: barely reddened. The quasars reach 13 billion: deep red.
    const galaxyMat = cloudMat([1.0, 0.92, 0.8], 0.08, [0.6, 4]);
    const quasarMat = cloudMat([0.85, 0.9, 1.0], 0.016, [0.12, 0.93]);

    /* ── the last sphere ── */
    const cmbFile = "cmb-2k.webp";
    let cmb: { back: THREE.Mesh; front: THREE.Mesh; mats: THREE.ShaderMaterial[] } | null = null;
    const makeCmb = () => {
      const map = tex(cmbFile, true);
      const mats = [0, 1].map((rim) =>
        keep(
          new THREE.ShaderMaterial({
            vertexShader: CMB_VERT,
            fragmentShader: CMB_FRAG,
            uniforms: { uMap: { value: map }, uOpacity: { value: 0 }, uRim: { value: rim } },
            side: rim ? THREE.FrontSide : THREE.BackSide,
            ...glowing,
          }),
        ),
      );
      cmb = { back: show(new THREE.Mesh(sphere, mats[0]), 1), front: show(new THREE.Mesh(sphere, mats[1]), 6), mats };
    };

    /* ── dots for what is too small to see, and names ── */
    const P = B.planets;
    const starAt: Record<string, V3> = {};
    const planetWin = (p: number) => win(p, K.sun + 0.35, K.jupiter - 0.15, K.voyager + 0.35, K.proxima - 0.3);
    const tint: Record<Planet, [number, number, number]> = {
      mercury: [0.7, 0.68, 0.66], venus: [0.95, 0.88, 0.7], earth: [0.45, 0.65, 1.0], mars: [0.95, 0.5, 0.35], jupiter: [0.9, 0.78, 0.62],
      saturn: [0.95, 0.85, 0.6], uranus: [0.6, 0.9, 0.95], neptune: [0.4, 0.55, 1.0], pluto: [0.75, 0.7, 0.68],
    };
    const nebula = (k: number) => (p: number) => win(p, k - 0.5, k - 0.05, K.cliffs + 0.45, K.galcen - 0.25);
    const marks: Mark[] = [
      ...PLANETS.filter((p) => p !== "earth").map((p): Mark => ({ at: P[p], px: p === "jupiter" || p === "saturn" ? 6 : 4.5, rgb: tint[p], alpha: (x) => planetWin(x) * 0.95 })),
      { at: B.voyager1, px: 5, rgb: GOLD, alpha: (p) => win(p, K.neptune + 0.4, K.voyager - 0.1, K.voyager + 0.4, K.proxima - 0.3) },
      { at: B.voyager2, px: 4, rgb: GOLD, alpha: (p) => win(p, K.neptune + 0.4, K.voyager - 0.1, K.voyager + 0.4, K.proxima - 0.3) * 0.7 },
      { at: B.l2, px: 5, rgb: GOLD, alpha: (p) => win(p, K.moon + 0.5, K.l2 - 0.1, K.l2 + 0.4, K.sun - 0.3) },
      { at: PLACES.orion, px: 7, rgb: GOLD, alpha: nebula(K.orion) },
      { at: PLACES.ring, px: 7, rgb: GOLD, alpha: nebula(K.ring) },
      { at: PLACES.pillars, px: 7, rgb: GOLD, alpha: nebula(K.pillars) },
      { at: PLACES.cliffs, px: 7, rgb: GOLD, alpha: nebula(K.cliffs) },
      { at: PLACES.sgrC, px: 7, rgb: GOLD, alpha: (p) => win(p, K.galcen - 0.5, K.galcen - 0.05, K.galcen + 0.4, K.tarantula - 0.2) },
      { at: PLACES.lmc, px: 3, km: 9_000 * LY, rgb: WHITE, alpha: (p) => win(p, K.galcen + 0.4, K.tarantula - 0.2, K.phantom - 0.2, K.phantom + 0.3) * 0.6 },
      { at: PLACES.smc, px: 3, km: 5_000 * LY, rgb: WHITE, alpha: (p) => win(p, K.galcen + 0.4, K.tarantula - 0.2, K.phantom - 0.2, K.phantom + 0.3) * 0.5 },
      { at: PLACES.tarantula, px: 6, rgb: GOLD, alpha: (p) => win(p, K.tarantula - 0.4, K.tarantula - 0.05, K.tarantula + 0.35, K.phantom - 0.4) },
      { at: PLACES.m31, px: 4, km: 75_000 * LY, rgb: WHITE, alpha: (p) => win(p, K.tarantula + 0.3, K.tarantula + 0.6, K.quintet - 0.2, K.quintet + 0.3) * 0.6 },
      { at: PLACES.m33, px: 3, km: 30_000 * LY, rgb: WHITE, alpha: (p) => win(p, K.tarantula + 0.3, K.tarantula + 0.6, K.quintet - 0.2, K.quintet + 0.3) * 0.5 },
      { at: PLACES.m81, px: 3.5, rgb: WHITE, alpha: (p) => win(p, K.tarantula + 0.5, K.phantom - 0.3, K.quintet - 0.2, K.quintet + 0.3) * 0.6 },
      { at: PLACES.cenA, px: 3.5, rgb: WHITE, alpha: (p) => win(p, K.tarantula + 0.5, K.phantom - 0.3, K.quintet - 0.2, K.quintet + 0.3) * 0.6 },
      { at: PLACES.galacticCentre, px: 5, rgb: [1, 0.93, 0.8], alpha: (p) => win(p, K.phantom - 0.25, K.phantom + 0.1, K.smacs - 0.3, K.smacs + 0.2) * 0.9 },
      { at: PLACES.phantom, px: 7, rgb: GOLD, alpha: (p) => win(p, K.phantom - 0.5, K.phantom - 0.05, K.phantom + 0.4, K.quintet - 0.2) },
      { at: PLACES.quintet, px: 7, rgb: GOLD, alpha: (p) => win(p, K.quintet - 0.5, K.quintet - 0.05, K.quintet + 0.4, K.smacs - 0.2) },
      { at: PLACES.smacs, px: 7, rgb: GOLD, alpha: (p) => win(p, K.smacs - 0.5, K.smacs - 0.05, K.smacs + 0.5, K.firstgal - 0.1) },
      { at: PLACES.jades, px: 7, rgb: GOLD, alpha: (p) => win(p, K.firstgal - 0.5, K.firstgal - 0.05, K.cmb + 0.3, K.cmb + 0.8) },
      { at: PLACES.mom, px: 7, rgb: GOLD, alpha: (p) => win(p, K.firstgal - 0.5, K.firstgal - 0.05, K.cmb + 0.3, K.cmb + 0.8) },
      { at: O, px: 5, rgb: WHITE, alpha: (p) => win(p, K.smacs - 0.3, K.smacs, 99, 100) * 0.9 },
    ];
    // two that move with the bodies' own visibility: the Earth and the Moon once they are specks
    const earthDot: Mark = { at: B.earth, px: 5, rgb: tint.earth, alpha: () => 0 };
    const moonDot: Mark = { at: B.moon, px: 3.2, rgb: [0.8, 0.8, 0.8], alpha: () => 0 };
    const redDwarfs: Mark[] = [];
    marks.push(earthDot, moonDot);
    const MAXM = 64;
    const markGeo = keep(new THREE.BufferGeometry());
    const markPos = new Float32Array(MAXM * 3);
    const markSize = new Float32Array(MAXM);
    const markCol = new Float32Array(MAXM * 4);
    markGeo.setAttribute("position", new THREE.BufferAttribute(markPos, 3).setUsage(THREE.DynamicDrawUsage));
    markGeo.setAttribute("aSize", new THREE.BufferAttribute(markSize, 1).setUsage(THREE.DynamicDrawUsage));
    markGeo.setAttribute("aColor", new THREE.BufferAttribute(markCol, 4).setUsage(THREE.DynamicDrawUsage));
    const markMat = keep(new THREE.ShaderMaterial({ vertexShader: MARK_VERT, fragmentShader: MARK_FRAG, uniforms: { uPx: { value: 1 } }, ...glowing }));
    show(new THREE.Points(markGeo, markMat), 20);

    const near = (k: number) => (p: number) => Math.abs(p - k) < 0.55;
    const starWin = (p: number) => win(p, K.proxima - 0.45, K.proxima - 0.05, K.proxima + 0.4, K.trappist - 0.3);
    const farStarWin = (p: number) => win(p, K.trappist - 0.45, K.trappist - 0.05, K.trappist + 0.4, K.orion - 0.35);
    let sunPx = 0;
    const labels: Label[] = [
      { text: "Earth", at: B.earth, alpha: (p) => win(p, K.earth + 0.55, K.moon - 0.1, K.l2 + 0.4, K.sun - 0.3) },
      { text: "Moon", at: B.moon, alpha: (p) => win(p, K.moon + 0.5, K.l2 - 0.2, K.l2 + 0.4, K.sun - 0.3) },
      { text: "L2 · Webb's orbit", at: B.l2, alpha: (p) => win(p, K.moon + 0.6, K.l2 - 0.1, K.l2 + 0.4, K.sun - 0.3), hot: () => true },
      {
        text: "Sun", at: O,
        alpha: (p) => (1 - smooth(5, 10, sunPx)) * Math.max(win(p, K.moon + 0.6, K.l2 - 0.1, K.l2 + 0.45, K.sun - 0.45), win(p, K.sun + 0.55, K.jupiter - 0.1, K.galcen + 0.4, K.tarantula - 0.3)),
      },
      { text: "Jupiter", at: P.jupiter, alpha: (p) => win(p, K.jupiter - 0.5, K.jupiter - 0.1, K.neptune + 0.3, K.voyager - 0.3), hot: near(K.jupiter) },
      { text: "Saturn", at: P.saturn, alpha: (p) => win(p, K.saturn - 0.5, K.saturn - 0.1, K.neptune + 0.3, K.voyager - 0.3), hot: near(K.saturn) },
      { text: "Uranus", at: P.uranus, alpha: (p) => win(p, K.neptune - 0.5, K.neptune - 0.1, K.neptune + 0.3, K.voyager - 0.3) },
      { text: "Neptune", at: P.neptune, alpha: (p) => win(p, K.neptune - 0.5, K.neptune - 0.1, K.voyager + 0.3, K.proxima - 0.45), hot: near(K.neptune) },
      { text: "Voyager 1", at: B.voyager1, alpha: (p) => win(p, K.voyager - 0.45, K.voyager - 0.05, K.voyager + 0.35, K.proxima - 0.35), hot: () => true },
      { text: "Voyager 2", at: B.voyager2, alpha: (p) => win(p, K.voyager - 0.45, K.voyager - 0.05, K.voyager + 0.35, K.proxima - 0.35) },
      { text: "Orion Bar", at: PLACES.orion, alpha: nebula(K.orion), hot: near(K.orion) },
      { text: "Southern Ring", at: PLACES.ring, alpha: nebula(K.ring), hot: near(K.ring), side: "left" },
      { text: "Pillars of Creation", at: PLACES.pillars, alpha: nebula(K.pillars), hot: near(K.pillars) },
      { text: "Cosmic Cliffs", at: PLACES.cliffs, alpha: nebula(K.cliffs), hot: near(K.cliffs) },
      { text: "Galactic centre", at: PLACES.sgrC, alpha: (p) => win(p, K.galcen - 0.5, K.galcen - 0.05, K.galcen + 0.4, K.tarantula - 0.2), hot: () => true },
      { text: "Tarantula Nebula · Large Magellanic Cloud", at: PLACES.tarantula, alpha: (p) => win(p, K.tarantula - 0.4, K.tarantula - 0.05, K.tarantula + 0.35, K.phantom - 0.4), hot: () => true },
      { text: "Small Magellanic Cloud", at: PLACES.smc, alpha: (p) => win(p, K.tarantula - 0.4, K.tarantula - 0.05, K.tarantula + 0.35, K.phantom - 0.4), side: "left" },
      { text: "Milky Way", at: PLACES.galacticCentre, alpha: (p) => win(p, K.tarantula - 0.3, K.tarantula, K.smacs - 0.3, K.smacs + 0.1), side: "left" },
      { text: "Andromeda", at: PLACES.m31, alpha: (p) => win(p, K.tarantula + 0.45, K.tarantula + 0.65, K.phantom - 0.2, K.phantom - 0.02) },
      { text: "Virgo Cluster", at: PLACES.virgo, alpha: (p) => win(p, K.phantom - 0.3, K.phantom, K.quintet - 0.35, K.quintet - 0.05) },
      { text: "Phantom Galaxy", at: PLACES.phantom, alpha: (p) => win(p, K.phantom - 0.5, K.phantom - 0.05, K.phantom + 0.4, K.quintet - 0.2), hot: () => true },
      { text: "Stephan's Quintet", at: PLACES.quintet, alpha: (p) => win(p, K.quintet - 0.5, K.quintet - 0.05, K.quintet + 0.4, K.smacs - 0.2), hot: () => true },
      { text: "Coma Cluster", at: PLACES.coma, alpha: (p) => win(p, K.quintet - 0.4, K.quintet - 0.05, K.quintet + 0.4, K.smacs - 0.3), side: "left" },
      { text: "SMACS 0723", at: PLACES.smacs, alpha: (p) => win(p, K.smacs - 0.5, K.smacs - 0.05, K.smacs + 0.5, K.firstgal - 0.1), hot: () => true },
      { text: "JADES-GS-z14-0", at: PLACES.jades, alpha: (p) => win(p, K.firstgal - 0.5, K.firstgal - 0.05, K.cmb + 0.3, K.cmb + 0.8), hot: () => true },
      { text: "MoM-z14", at: PLACES.mom, alpha: (p) => win(p, K.firstgal - 0.5, K.firstgal - 0.05, K.cmb + 0.3, K.cmb + 0.8), hot: () => true, side: "left" },
      { text: "We are here", at: O, alpha: (p) => win(p, K.smacs - 0.3, K.smacs, K.cmb + 0.3, K.cmb + 0.7) },
    ];
    const mountLabel = (l: Label) => {
      const el = document.createElement("div");
      el.className = "absolute left-0 top-0 flex items-center gap-2 whitespace-nowrap font-mono text-[11px] tracking-[0.16em] uppercase will-change-transform";
      el.style.textShadow = "0 0 3px #030407, 0 0 8px #030407, 0 0 14px #030407";
      el.style.opacity = "0";
      const ring = document.createElement("span");
      ring.className = "block h-[9px] w-[9px] shrink-0 rounded-full border";
      const text = document.createElement("span");
      text.textContent = l.text;
      if (l.side === "left") el.append(text, ring);
      else el.append(ring, text);
      labelBox.append(el);
      l.el = el;
    };
    labels.forEach(mountLabel);

    // lines from home to the places named at each stop
    const leaders: { l: ReturnType<typeof leader>; alpha: (p: number) => number }[] = [
      { l: leader(B.voyager1, AU, GOLD), alpha: (p) => win(p, K.neptune + 0.4, K.voyager - 0.1, K.voyager + 0.4, K.proxima - 0.3) * 0.55 },
      { l: leader(B.voyager2, AU, GOLD), alpha: (p) => win(p, K.neptune + 0.4, K.voyager - 0.1, K.voyager + 0.4, K.proxima - 0.3) * 0.35 },
      { l: leader(PLACES.orion, LY), alpha: (p) => nebula(K.orion)(p) * 0.3 },
      { l: leader(PLACES.ring, LY), alpha: (p) => nebula(K.ring)(p) * 0.3 },
      { l: leader(PLACES.pillars, LY), alpha: (p) => nebula(K.pillars)(p) * 0.3 },
      { l: leader(PLACES.cliffs, LY), alpha: (p) => nebula(K.cliffs)(p) * 0.3 },
      { l: leader(PLACES.sgrC, LY), alpha: (p) => win(p, K.galcen - 0.5, K.galcen - 0.05, K.galcen + 0.4, K.tarantula - 0.2) * 0.3 },
      { l: leader(PLACES.tarantula, LY), alpha: (p) => win(p, K.tarantula - 0.4, K.tarantula - 0.05, K.tarantula + 0.35, K.phantom - 0.4) * 0.3 },
      { l: leader(PLACES.phantom, 1e6 * LY), alpha: (p) => win(p, K.phantom - 0.5, K.phantom - 0.05, K.phantom + 0.4, K.quintet - 0.2) * 0.3 },
      { l: leader(PLACES.quintet, 1e6 * LY), alpha: (p) => win(p, K.quintet - 0.5, K.quintet - 0.05, K.quintet + 0.4, K.smacs - 0.2) * 0.3 },
      { l: leader(PLACES.smacs, 1e9 * LY), alpha: (p) => win(p, K.smacs - 0.5, K.smacs - 0.05, K.smacs + 0.5, K.firstgal - 0.1) * 0.3 },
      { l: leader(PLACES.jades, 1e9 * LY), alpha: (p) => win(p, K.firstgal - 0.5, K.firstgal - 0.05, K.cmb + 0.3, K.cmb + 0.8) * 0.3 },
      { l: leader(PLACES.mom, 1e9 * LY), alpha: (p) => win(p, K.firstgal - 0.5, K.firstgal - 0.05, K.cmb + 0.3, K.cmb + 0.8) * 0.3 },
    ];
    fetch("/scale/stars-named.json")
      .then((r) => r.json() as Promise<Record<string, [number, number, number]>>)
      .then((named) => {
        if (disposed) return;
        for (const [k, v] of Object.entries(named)) starAt[k] = mul(v, PC);
        const starLabel = (name: string, text: string, alpha: (p: number) => number, hot = false, side?: "left") => {
          if (!starAt[name]) return;
          const l: Label = { text, at: starAt[name], alpha, hot: hot ? () => true : undefined, side };
          mountLabel(l);
          labels.push(l);
        };
        starLabel("Proxima Centauri", "Proxima · Alpha Centauri", starWin, true);
        starLabel("Sirius", "Sirius", (p) => Math.max(starWin(p), farStarWin(p)), false, "left");
        starLabel("Barnard's Star", "Barnard's Star", starWin);
        starLabel("TRAPPIST-1", "TRAPPIST-1", farStarWin, true);
        starLabel("Vega", "Vega", farStarWin);
        starLabel("Arcturus", "Arcturus", farStarWin, false, "left");
        if (starAt["Proxima Centauri"]) {
          const m: Mark = { at: starAt["Proxima Centauri"], px: 5, rgb: [1, 0.55, 0.4], alpha: (p) => win(p, K.voyager + 0.6, K.proxima - 0.1, K.trappist + 0.3, K.orion - 0.3) };
          redDwarfs.push(m);
          leaders.push({ l: leader(starAt["Proxima Centauri"], LY), alpha: (p) => starWin(p) * 0.35 });
        }
        if (starAt["TRAPPIST-1"]) {
          redDwarfs.push({ at: starAt["TRAPPIST-1"], px: 5, rgb: [1, 0.5, 0.38], alpha: (p) => win(p, K.proxima + 0.5, K.trappist - 0.1, K.trappist + 0.4, K.orion - 0.2) });
          leaders.push({ l: leader(starAt["TRAPPIST-1"], LY), alpha: (p) => farStarWin(p) * 0.35 });
        }
        marks.push(...redDwarfs);
        dirty = true;
      })
      .catch(() => {});

    /* ── frame ── */
    let width = 0;
    let height = 0;
    let dpr = 1;
    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      dpr = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      journey.measure();
      dirty = true;
    };

    const cur = { pos: NaN, fx: 0, fade: 1, cover: 0 };
    let shown = NaN; // reduced motion: the station being displayed
    let revealed = false;
    let last = performance.now();
    let spin = 0;
    let raf = 0;
    const v3 = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    const spinQ = new THREE.Quaternion();
    const zAxis = new THREE.Vector3(0, 0, 1);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const elapsed = (now - last) / 1000;
      const dt = Math.min(0.1, elapsed);
      last = now;
      const j = journey.read();
      if (!j) return;
      let target = j.pos;
      if (reduce) {
        // no travelling: one still view per stop, swapped with a fade
        const station = Math.round(j.pos);
        if (Number.isNaN(shown)) shown = station;
        if (station !== shown && revealed && canvas.style.opacity !== "0") {
          canvas.style.opacity = "0";
          labelBox.style.opacity = "0";
          window.setTimeout(() => {
            shown = station;
            canvas.style.opacity = "1";
            labelBox.style.opacity = "1";
            dirty = true;
          }, 320);
        }
        target = shown;
      }
      if (Number.isNaN(cur.pos) || reduce) {
        if (cur.pos !== target) dirty = true;
        cur.pos = target;
        cur.fx = j.focusX;
      } else {
        // a little glide after the scroll; a tab that was asleep catches up at once
        const k = 1 - Math.exp(-elapsed * 9);
        if (Math.abs(target - cur.pos) > 1e-5 || Math.abs(j.focusX - cur.fx) > 1e-4) dirty = true;
        cur.pos += (target - cur.pos) * k;
        cur.fx += (j.focusX - cur.fx) * (1 - Math.exp(-elapsed * 5));
      }
      if (j.cover !== cur.cover && veilRef.current) {
        cur.cover = j.cover;
        veilRef.current.style.opacity = (j.cover * 0.6).toFixed(3);
      }
      if (j.fade !== cur.fade) {
        cur.fade = j.fade;
        canvas.parentElement!.style.opacity = String(j.fade);
      }
      const p = cur.pos;
      const turning = !reduce && p < K.l2 + 0.6; // the Earth turns while it can be seen turning
      if (turning) spin += dt * ((2 * Math.PI) / 240);
      if (!dirty && !turning) return;
      if (j.fade <= 0) return;
      dirty = false;

      /* camera */
      const n = keys.length;
      const s = Math.min(n + 1, Math.max(0, p + 1));
      const i = Math.min(n, Math.floor(s));
      const c = between(SHOTS[i], SHOTS[i + 1], s - i);
      const fwd = unit(sub(c.look, c.cam));
      const right = unit(cross(fwd, c.up));
      const up = cross(right, fwd);
      basis.makeBasis(v3.set(...right).clone(), v3.set(...up).clone(), v3.set(-fwd[0], -fwd[1], -fwd[2]).clone());
      camera.quaternion.setFromRotationMatrix(basis);
      camera.fov = c.fov;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      // the subject sits in the picture column (and low in the hero), by shifting the lens rather than turning the camera
      const ox = cur.fx;
      const oy = (width >= 768 ? -0.5 : -0.42) * (1 - smooth(-1, 0, p));
      camera.projectionMatrix.elements[8] = -ox;
      camera.projectionMatrix.elements[9] = -oy;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      const tanHalf = Math.tan((c.fov * D2R) / 2);
      const pxPerRad = height / 2 / tanHalf; // screen pixels per radian, near the axis

      /** Put an object where it belongs, relative to the eye, scaled into a comfortable range. */
      const place = (o: THREE.Object3D, origin: V3, unitKm: number, radiusKm: number) => {
        const rel = sub(origin, c.cam);
        const f = 10 / Math.max(len(rel), radiusKm, 1e-9);
        o.position.set(rel[0] * f, rel[1] * f, rel[2] * f);
        o.scale.setScalar(unitKm * f);
        return f;
      };
      /** Apparent radius in pixels of something `radiusKm` across at `at`. */
      const apparent = (at: V3, radiusKm: number) => (radiusKm / Math.max(len(sub(at, c.cam)), 1e-9)) * pxPerRad;
      const project = (at: V3): [number, number, number] => {
        const rel = sub(at, c.cam);
        const z = dot(rel, fwd);
        if (z <= 0) return [0, 0, -1];
        return [((dot(rel, right) / (z * tanHalf * camera.aspect) + ox) * 0.5 + 0.5) * width, (0.5 - (dot(rel, up) / (z * tanHalf) + oy) * 0.5) * height, z];
      };

      /* sky and stars */
      // through a long lens the map is only a blur, so it is dimmed out as the view narrows
      skyMat.opacity = 0.34 * win(p, -3, -2, K.voyager + 0.3, K.proxima + 0.7) * smooth(15, 32, c.fov) * arrived(skyFile, now);
      sky.visible = skyMat.opacity > 0.003;
      if (stars) {
        const f = place(stars, O, PC, 2000 * PC);
        const camPc = len(c.cam) / PC;
        starMat.uniforms.uUnit.value = PC * f;
        starMat.uniforms.uGain.value = Math.max(0, 5 * Math.log10(camPc / 8)) * 0.8;
        starMat.uniforms.uPx.value = dpr;
        // once the Milky Way itself is in view, it is the stars: the catalogue's few thousand step aside
        starMat.uniforms.uOpacity.value = 1 - smooth(K.trappist + 0.4, K.orion - 0.12, p);
        starMat.uniforms.uSunFade.value = smooth(K.voyager + 0.35, K.proxima - 0.1, p);
        stars.visible = starMat.uniforms.uOpacity.value > 0.003;
      }

      /* Earth and Moon */
      const sunFromEarth = unit(mul(B.earth, -1));
      const ePx = apparent(B.earth, R_EARTH);
      earth.visible = air.visible = ePx > 0.6;
      if (earth.visible) {
        place(earth, B.earth, R_EARTH, 0);
        place(air, B.earth, R_EARTH * 1.062, 0);
        spinQ.setFromAxisAngle(zAxis, GMST + spin);
        earth.quaternion.copy(spinQ);
        earthMat.uniforms.uSun.value.set(...sunFromEarth);
        earthMat.uniforms.uReady.value = Math.min(arrived(dayFile, now), arrived(nightFile, now));
      }
      const mPx = apparent(B.moon, R_MOON);
      moon.visible = mPx > 0.6;
      if (moon.visible) {
        place(moon, B.moon, R_MOON, 0);
        moonMat.uniforms.uSun.value.set(...unit(mul(B.moon, -1)));
        moonMat.uniforms.uReady.value = arrived(moonFile, now);
      }
      // whichever is farther is drawn first
      const moonBehind = len(sub(B.moon, c.cam)) > len(sub(B.earth, c.cam));
      moon.renderOrder = moonBehind ? 10 : 13;
      earthDot.alpha = () => (1 - smooth(1.2, 3, ePx)) * Math.max(win(p, K.earth, K.moon, K.l2 + 0.5, K.sun - 0.2), planetWin(p)) * 0.95;
      moonDot.alpha = () => (1 - smooth(0.8, 2, mPx)) * win(p, K.moon, K.l2 - 0.3, K.l2 + 0.5, K.sun - 0.3) * 0.8;

      /* Sun */
      const sPx = apparent(O, R_SUN);
      sunPx = sPx;
      const glareOn = Math.max(win(p, K.moon + 0.3, K.l2 - 0.3, K.voyager + 0.5, K.proxima - 0.1), 0);
      const glarePx = Math.max(46, sPx * 5.2);
      glareMat.uniforms.uOpacity.value = glareOn * (sPx > 40 ? 0.55 : 1);
      glareMat.uniforms.uCore.value = 1 - smooth(3, 12, sPx);
      glare.visible = glareOn > 0.003;
      if (glare.visible) {
        const f = place(glare, O, 1, 0);
        glare.scale.setScalar(((glarePx * 2) / pxPerRad) * len(c.cam) * f);
        glare.quaternion.copy(camera.quaternion);
      }
      if (!sunTex && p > K.moon - 0.5) {
        sunTex = tex(sunFile);
        sunMat.map = sunTex;
        sunMat.needsUpdate = true;
      }
      sunMat.opacity = smooth(2.5, 9, sPx) * arrived(sunFile, now);
      sunDisc.visible = sunMat.opacity > 0.003;
      if (sunDisc.visible) {
        place(sunDisc, O, (2 * R_SUN) / SUN_LIMB, 0);
        sunDisc.quaternion.copy(camera.quaternion);
      }

      /* orbits */
      const orbitOn = planetWin(p);
      for (const o of orbits) {
        const m = o.line.material as THREE.LineBasicMaterial;
        const near2 = o.name === "earth" ? win(p, K.moon + 0.6, K.l2 - 0.05, K.l2 + 0.12, K.l2 + 0.4) * 0.3 : 0;
        m.opacity = Math.max(orbitOn * (o.name === "pluto" ? 0.2 : 0.42), near2);
        o.line.visible = m.opacity > 0.003;
        if (o.line.visible) place(o.line, O, AU, 45 * AU);
      }
      {
        const m = moonOrbit.material as THREE.LineBasicMaterial;
        m.opacity = win(p, K.moon + 0.45, K.l2 - 0.2, K.l2 + 0.45, K.sun - 0.35) * 0.4;
        moonOrbit.visible = m.opacity > 0.003;
        if (moonOrbit.visible) place(moonOrbit, B.earth, 1, 400_000);
        const h = halo.material as THREE.LineBasicMaterial;
        h.opacity = win(p, K.moon + 0.6, K.l2 - 0.1, K.l2 + 0.4, K.sun - 0.3) * 0.5;
        halo.visible = h.opacity > 0.003;
        if (halo.visible) place(halo, B.l2, 1, 800_000);
      }
      for (const { l, alpha } of leaders) {
        const m = l.line.material as THREE.LineBasicMaterial;
        m.opacity = alpha(p);
        l.line.visible = m.opacity > 0.003;
        if (l.line.visible) place(l.line, O, l.unitKm, l.reach);
      }

      /* Milky Way */
      if (!mw && p > K.proxima) makeMilkyWay();
      if (mw && mwMat) {
        const m = mwMat as THREE.MeshBasicMaterial;
        // close in, the painting is only a blur: it stays faint until there is something to see in it
        const halfLy = (len(sub(c.look, c.cam)) * tanHalf) / LY;
        m.opacity = win(p, K.trappist + 0.45, K.orion + 0.3, K.phantom + 0.2, K.phantom + 0.75) * (0.34 + 0.6 * smooth(2_500, 24_000, halfLy)) * arrived(mwFile, now);
        (mw as THREE.Mesh).visible = m.opacity > 0.003;
        if ((mw as THREE.Mesh).visible) place(mw, O, LY, 95_000 * LY);
      }

      /* the surveys */
      if (p > K.galcen) {
        loadCloud("galaxies", 4, 1e6, galaxyMat);
        if (!sheet.value) sheet.value = tex(iconFile);
      }
      if (p > K.phantom) loadCloud("quasars", 3, 1e9, quasarMat);
      const g = clouds.galaxies;
      if (g) {
        // far away the whole survey is a few pixels wide: it dims so that it does not burn into one white blot
        const packed = smooth(40, 420, apparent(O, g.unitKm));
        g.mat.uniforms.uOpacity.value = win(p, K.tarantula + 0.3, K.phantom - 0.05, K.smacs + 0.4, K.firstgal - 0.05) * (0.03 + 0.97 * packed * packed) * Math.min(arrived("galaxies", now), arrived(iconFile, now));
        const f = place(g.points, O, g.unitKm, g.unitKm);
        // A galaxy is drawn a few million light-years across: far too big, or it could not be seen at all. Only
        // some get a picture (fewer as more of the survey comes into view), so they stay apart from each other.
        const halfMly = (len(sub(c.look, c.cam)) * tanHalf) / (1e6 * LY);
        g.mat.uniforms.uIcon.value = 2.6e6 * LY * f * pxPerRad;
        g.mat.uniforms.uShare.value = 0.085 - 0.06 * smooth(Math.log10(50), Math.log10(500), Math.log10(halfMly));
        g.mat.uniforms.uRange.value.set(13 * (0.3 + 0.7 * packed), 34);
        g.mat.uniforms.uPx.value = dpr;
        g.points.visible = g.mat.uniforms.uOpacity.value > 0.003;
      }
      const q = clouds.quasars;
      if (q) {
        // the galaxies bow out as the last sphere comes up
        q.mat.uniforms.uOpacity.value = win(p, K.quintet + 0.35, K.smacs - 0.05, K.smacs + 0.4, K.firstgal - 0.05) * Math.min(arrived("quasars", now), arrived(iconFile, now));
        const f = place(q.points, O, q.unitKm, q.unitKm);
        q.mat.uniforms.uIcon.value = 26e6 * LY * f * pxPerRad;
        q.mat.uniforms.uRange.value.set(14, 24);
        q.mat.uniforms.uPx.value = dpr;
        q.points.visible = q.mat.uniforms.uOpacity.value > 0.003;
      }

      /* the microwave background */
      if (!cmb && p > K.quintet) makeCmb();
      if (cmb) {
        const lvl = 0.78 * smooth(K.smacs + 0.3, K.firstgal, p) * (0.5 + 0.5 * smooth(K.firstgal, K.cmb, p)) * (1 - 0.35 * smooth(K.cmb, K.cmb + 1, p)) * arrived(cmbFile, now);
        for (const m of cmb.mats) m.uniforms.uOpacity.value = lvl;
        cmb.back.visible = cmb.front.visible = lvl > 0.003;
        if (cmb.back.visible) {
          place(cmb.back, O, R_CMB, R_CMB);
          place(cmb.front, O, R_CMB, R_CMB);
        }
      }

      /* dots */
      let nm = 0;
      for (const m of marks) {
        if (nm >= MAXM) break;
        const a = m.alpha(p);
        const rel = sub(m.at, c.cam);
        const d = len(rel);
        const f = 10 / Math.max(d, 1e-9);
        markPos.set([rel[0] * f, rel[1] * f, rel[2] * f], nm * 3);
        markSize[nm] = Math.min(64, Math.max(m.px, m.km ? ((m.km / Math.max(d, 1e-9)) * pxPerRad * 2.6) : 0)) * 2.4;
        markCol.set([m.rgb[0], m.rgb[1], m.rgb[2], a], nm * 4);
        nm++;
      }
      markGeo.setDrawRange(0, nm);
      markGeo.attributes.position.needsUpdate = true;
      markGeo.attributes.aSize.needsUpdate = true;
      markGeo.attributes.aColor.needsUpdate = true;
      markMat.uniforms.uPx.value = dpr;

      renderer.render(scene, camera);

      /* names */
      for (const l of labels) {
        const el = l.el;
        if (!el) continue;
        const a = l.alpha(p);
        if (a < 0.01) {
          if (el.style.opacity !== "0") el.style.opacity = "0";
          continue;
        }
        const [x, y, z] = project(l.at);
        if (z < 0 || x < -50 || x > width + 50 || y < -20 || y > height + 20) {
          el.style.opacity = "0";
          continue;
        }
        const hot = l.hot?.(p) ?? false;
        el.style.opacity = String(a * (hot ? 1 : 0.82));
        el.style.color = hot ? "var(--color-gold)" : "var(--color-fg)";
        // the ring sits on the place itself; the text runs to its right, or to its left
        el.style.transform = l.side === "left" ? `translate3d(${x + 4.5}px, ${y}px, 0) translate(-100%, -50%)` : `translate3d(${x - 4.5}px, ${y}px, 0) translate(0, -50%)`;
      }
      if (!revealed && ready[dayFile]) {
        revealed = true;
        canvas.style.opacity = "1";
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    ro.observe(document.body);
    raf = requestAnimationFrame(frame);
    const onLost = (e: Event) => e.preventDefault();
    canvas.addEventListener("webglcontextlost", onLost);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      labelBox.replaceChildren();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    };
  }, [keys]);

  return (
    <div data-scale-backdrop aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {failed ? (
        <Starfield className="h-full w-full" density={0.9} />
      ) : (
        <>
          <canvas ref={canvasRef} className="block h-full w-full transition-opacity duration-[900ms]" style={{ opacity: 0 }} />
          <div ref={labelsRef} className="absolute inset-0 transition-opacity duration-300" />
          <div ref={veilRef} className="absolute inset-0 bg-ink" style={{ opacity: 0 }} />
        </>
      )}
    </div>
  );
}
