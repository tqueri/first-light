/**
 * The sky as seen by someone standing outside (three.js, no React). The viewer is at the origin: X east, Y up, Z south.
 * Stars, lines and the Milky Way are stored in J2000 and turned into this frame for the time shown; the Moon and the
 * planets are placed one by one. Draws only when something changed.
 */
import { Body, Illumination, Observer, Rotation_EQJ_HOR } from "astronomy-engine";
import * as THREE from "three";
import { bvToRgb, raDecToVec } from "@/lib/sky-math";
import { altAz, STAR_NAMES, type Place, type Target } from "@/lib/tonight";

const D2R = Math.PI / 180;
/** The Moon is half a degree wide, a few pixels on screen, so it is never drawn smaller than this. */
const MOON_MIN_PX = 30;
const PLANETS: [Body, string, number][] = [
  [Body.Mercury, "#d8cfc4", 0], [Body.Venus, "#fff6de", -4], [Body.Mars, "#ff9a6b", 1], [Body.Jupiter, "#ffe9c9", -2.2],
  [Body.Saturn, "#f3dca6", 0.8], [Body.Uranus, "#a9e6ea", 5.7], [Body.Neptune, "#8fb2ff", 7.8],
];

export const dirOf = (alt: number, az: number, out = new THREE.Vector3()) =>
  out.set(Math.sin(az * D2R) * Math.cos(alt * D2R), Math.sin(alt * D2R), -Math.cos(az * D2R) * Math.cos(alt * D2R));

const DOME_VERT = `varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const DOME_FRAG = `
uniform sampler2D uSky; uniform mat3 uToEq; uniform vec3 uSun; uniform float uSunAlt; uniform float uMilky; uniform float uMoon; uniform float uCity;
varying vec3 vD;
const float PI = 3.14159265;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 d = normalize(vD);
  float h = max(d.y, 0.0);
  float low = exp(-h * 4.5);
  vec3 c = mix(vec3(0.012, 0.017, 0.034), vec3(0.040, 0.050, 0.078), low);
  c += vec3(0.030, 0.040, 0.062) * uMoon * (0.5 + 0.5 * low);
  c += vec3(0.150, 0.105, 0.062) * uCity * (0.12 + 0.88 * exp(-h * 3.2));
  float day = smoothstep(-13.0, 6.0, uSunAlt);
  c = mix(c, mix(vec3(0.11, 0.24, 0.50), vec3(0.46, 0.58, 0.72), low), day * day);
  float toward = dot(normalize(d.xz + 1e-5), normalize(uSun.xz + 1e-5)) * 0.5 + 0.5;
  float dusk = smoothstep(-18.0, -4.0, uSunAlt) * (1.0 - smoothstep(4.0, 16.0, uSunAlt));
  c += vec3(0.80, 0.34, 0.12) * dusk * pow(toward, 4.0) * exp(-h * 8.0);
  c += vec3(0.24, 0.16, 0.30) * dusk * pow(toward, 1.5) * exp(-h * 3.0) * 0.55;
  float s = max(dot(d, uSun), 0.0);
  c += vec3(1.0, 0.92, 0.75) * (smoothstep(0.99985, 0.99993, s) + pow(s, 900.0) * 0.6 + pow(s, 40.0) * 0.16) * step(-1.0, uSunAlt);
  vec3 q = uToEq * d;
  vec2 uv = vec2(fract(atan(-q.z, q.x) / (2.0 * PI)), asin(clamp(q.y, -1.0, 1.0)) / PI + 0.5);
  c += texture2D(uSky, uv).rgb * uMilky * smoothstep(0.02, 0.4, d.y);
  c += (hash(gl_FragCoord.xy) - 0.5) / 160.0;
  gl_FragColor = vec4(c, 1.0);
}`;
const STAR_VERT = `
attribute float aMag; attribute vec3 aColor; uniform float uLimit; uniform float uPx; uniform float uZoom;
varying vec3 vC; varying float vA;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  float air = 0.35 / max(w.y / length(w.xyz) + 0.08, 0.08);
  float m = aMag + min(air, 3.0) * 0.55;
  vA = clamp((uLimit - m) / 1.4, 0.0, 1.0);
  vC = aColor;
  gl_PointSize = (2.6 + pow(max(5.4 - aMag, 0.0), 1.25) * 1.15) * uPx * uZoom;
  gl_Position = vA <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * w;
}`;
const STAR_FRAG = `
varying vec3 vC; varying float vA;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = (smoothstep(0.62, 0.12, r) + 0.3 * pow(max(1.0 - r, 0.0), 2.0)) * vA;
  gl_FragColor = vec4(mix(vC, vec3(1.0), smoothstep(0.4, 0.0, r) * 0.6) * a, 1.0);
}`;
const MOON_VERT = `varying vec2 vUv; varying vec3 vN; void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const MOON_FRAG = `
uniform sampler2D uMap; uniform vec3 uLight; varying vec2 vUv; varying vec3 vN;
void main() {
  float lit = smoothstep(-0.04, 0.22, dot(normalize(vN), uLight));
  gl_FragColor = vec4(texture2D(uMap, vUv).rgb * (0.045 + 1.25 * lit), 1.0);
}`;

function points(rows: { v: ArrayLike<number>; mag: number; color: [number, number, number] }[], uniforms: Record<string, THREE.IUniform>) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(rows.flatMap((r) => [r.v[0], r.v[1], r.v[2]]), 3));
  g.setAttribute("aMag", new THREE.Float32BufferAttribute(rows.map((r) => r.mag), 1));
  g.setAttribute("aColor", new THREE.Float32BufferAttribute(rows.flatMap((r) => r.color), 3));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  p.frustumCulled = false;
  return p;
}

/** The ground: a low, made-up line of hills. It covers everything below the horizon. */
function buildGround() {
  const N = 720, pos: number[] = [], col: number[] = [], idx: number[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const ridge = 1.1 + 0.55 * Math.sin(a * 5 + 1) + 0.35 * Math.sin(a * 11 + 2.3) + 0.16 * Math.sin(a * 29) + 0.1 * Math.sin(a * 67 + 1);
    for (const [alt, shade] of [[ridge, 0.022], [-9, 0.016], [-89, 0.01]]) {
      dirOf(alt, a / D2R, v);
      pos.push(v.x, v.y, v.z);
      col.push(shade * 0.8, shade * 0.95, shade * 1.25);
    }
    if (i < N) for (const k of [0, 1]) {
      const p = i * 3 + k;
      idx.push(p, p + 1, p + 3, p + 1, p + 4, p + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aC", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    vertexShader: `attribute vec3 aC; varying vec3 vC; void main() { vC = aC; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }`,
    // "transparent" for the order only: three.js draws opaque things first, and the ground has to come last
    side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false,
  }));
}

type Label = { el: HTMLElement; id?: string; w: number; prio: number; dir: () => THREE.Vector3; on: () => boolean; dx: number; anchor: number };

export type SkyView = ReturnType<typeof createSky>;

export function createSky(host: HTMLElement, targets: Target[], on: { pick: (id: string) => void }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
  const px = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(px);
  renderer.domElement.style.cssText = "display:block;touch-action:none;cursor:grab";
  const layer = document.createElement("div");
  layer.className = "pointer-events-none absolute inset-0 overflow-hidden";
  layer.setAttribute("aria-hidden", "true");
  host.append(renderer.domElement, layer);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.01, 10);
  const sky = new THREE.Group();
  sky.matrixAutoUpdate = false;
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;
  const sunDir = new THREE.Vector3(0, -1, 0), moonDir = new THREE.Vector3(0, -1, 0);
  const dome = {
    uSky: { value: blank as THREE.Texture }, uToEq: { value: new THREE.Matrix3() }, uSun: { value: sunDir }, uSunAlt: { value: -30 },
    uMilky: { value: 0 }, uMoon: { value: 0 }, uCity: { value: 0 },
  };
  const domeMesh = new THREE.Mesh(
    new THREE.SphereGeometry(5, 48, 32),
    new THREE.ShaderMaterial({ vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, uniforms: dome, side: THREE.BackSide, depthTest: false, depthWrite: false }),
  );
  const uLimit = { value: 6 }, uPx = { value: px }, uZoom = { value: 1 };
  const bodies = points(PLANETS.map(([, c, mag]) => ({ v: [0, -1, 0], mag, color: new THREE.Color().setStyle(c, "").toArray() as [number, number, number] })), { uLimit, uPx, uZoom });
  const moonU = { uMap: { value: blank as THREE.Texture }, uLight: { value: sunDir } };
  const moon = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({ vertexShader: MOON_VERT, fragmentShader: MOON_FRAG, uniforms: moonU, transparent: true, depthTest: false, depthWrite: false }));
  moon.frustumCulled = false;
  const ground = buildGround();
  ground.frustumCulled = false;
  [domeMesh, sky, bodies, moon, ground].forEach((o, i) => {
    o.traverse((c) => (c.renderOrder = i));
    scene.add(o);
  });
  // a Group's own order outranks that of everything in it, which would put the stars in front of the ground
  sky.renderOrder = 0;

  let dead = false, dirty = true, raf = 0, W = 1, H = 1;
  let az = 180, alt = 26, fov = 70;
  let fly: { az: number; alt: number; fov: number; a0: number; h0: number; f0: number; t0: number } | null = null;
  let selected: string | null = null;
  let city = false, sunAlt = -30;
  let lineMat: THREE.LineBasicMaterial | null = null;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wake = () => {
    dirty = true;
    if (!raf && !dead) raf = requestAnimationFrame(frame);
  };

  /* ── labels ── */
  const labels: Label[] = [];
  const bodyDirs = new Map<string, THREE.Vector3>([["Moon", moonDir]]);
  const fixed = (ra: number, dec: number) => {
    const v = new THREE.Vector3(...(raDecToVec(ra, dec) as [number, number, number])), out = new THREE.Vector3();
    return () => out.copy(v).applyMatrix4(sky.matrix);
  };
  const label = (text: string, cls: string, prio: number, dir: Label["dir"], show: Label["on"], o: { id?: string; dx?: number; ring?: boolean } = {}) => {
    const el = document.createElement("div");
    el.className = `absolute left-0 top-0 whitespace-nowrap ${cls}`;
    el.style.visibility = "hidden";
    el.textContent = text;
    if (o.ring) {
      const r = document.createElement("i");
      r.className = "absolute -left-[17px] top-1/2 h-[10px] w-[10px] -translate-y-1/2 rounded-full border border-current opacity-80";
      el.prepend(r);
    }
    layer.append(el);
    labels.push({ el, id: o.id, w: el.offsetWidth || text.length * 7, prio, dir, on: show, dx: o.dx ?? 0, anchor: o.dx ? 0 : 0.5 });
  };
  const shadow = "[text-shadow:0_0_6px_#030407,0_0_2px_#030407]";
  ["North", "North-east", "East", "South-east", "South", "South-west", "West", "North-west"].forEach((n, i) => {
    const d = dirOf(-1.2, i * 45);
    label(n, i % 2 ? "text-[11px] text-muted" : "text-[13px] font-medium text-fg", 100, () => d, () => true);
  });
  label("Moon", `text-xs text-fg ${shadow}`, 95, () => moonDir, () => true, { id: "moon", dx: 24 });
  for (const [b, , mag] of PLANETS) {
    const v = new THREE.Vector3(0, -1, 0);
    bodyDirs.set(b, v);
    label(b, `text-xs text-gold ${shadow}`, 90 - mag, () => v, () => uLimit.value > Math.min(mag, 3), { id: b.toLowerCase(), dx: 11 });
  }
  for (const g of targets) if (g.ra != null)
    label(g.name.replace(/^The (centre of the )?/, (_, c) => (c ? "Centre of the " : "")), `text-[11px] text-ice ${shadow}`, g.how === "eye" ? 70 : g.how === "binoculars" ? 60 : 50, fixed(g.ra, g.dec!), () => sunAlt < -10 && (fov < 62 || g.how !== "telescope" || g.id === selected), { id: g.id, dx: 12, ring: true });
  for (const [n, ra, dec] of STAR_NAMES)
    label(n, `text-[11px] text-fg-2 ${shadow}`, 40, fixed(ra, dec), () => uLimit.value > 2, { dx: 9 });

  const stop = new AbortController();
  const get = (u: string) => fetch(u, { signal: stop.signal }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(u))));
  const ready = Promise.all([get("/sky/stars.json"), get("/sky/constellations.json")]).then(([rows, con]: [number[][], { lines: number[][]; labels: [number, number, string, number][] }]) => {
    if (dead) return;
    const stars = points(rows.map(([ra, dec, mag, bv]) => ({ v: [...raDecToVec(ra, dec)], mag, color: bvToRgb(bv) })), { uLimit, uPx, uZoom });
    const verts: number[] = [];
    for (const l of con.lines) for (let k = 0; k + 3 < l.length; k += 2) verts.push(...raDecToVec(l[k], l[k + 1]), ...raDecToVec(l[k + 2], l[k + 3]));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    lineMat = new THREE.LineBasicMaterial({ color: 0x8fa9dc, transparent: true, opacity: 0.2, depthTest: false, depthWrite: false });
    const lines = new THREE.LineSegments(g, lineMat);
    lines.frustumCulled = false;
    stars.renderOrder = lines.renderOrder = 1;
    sky.add(lines, stars);
    for (const [ra, dec, name, rank] of con.labels)
      label(name, `text-[10px] uppercase tracking-[0.16em] text-[#8fa9dc]/80 ${shadow}`, 30 - rank, fixed(ra, dec), () => uLimit.value > 2.6 && (rank < 3 || fov < 50));
    labels.sort((a, b) => b.prio - a.prio);
    place();
    wake();
  });
  const load = (url: string, then: (t: THREE.Texture) => void) =>
    new THREE.TextureLoader().load(url, (t) => {
      if (dead) return t.dispose();
      then(t);
      wake();
    });
  load("/scale/sky-4k.webp", (t) => {
    // no mipmaps: the wrap-around line would show as a seam
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.wrapS = THREE.RepeatWrapping;
    dome.uSky.value = t;
  });
  load("/scale/moon-2k.webp", (t) => (moonU.uMap.value = t));

  /* ── time and place ── */
  let where: Place = { name: "", lat: 45, lon: 0, tz: "UTC" }, at = Date.now();
  function place() {
    const obs = new Observer(where.lat, where.lon, 0);
    const r = Rotation_EQJ_HOR(new Date(at), obs).rot;
    // a J2000 vector (x, y, z) becomes north, west, up; three.js holds the first as (x, z, −y), the second as (−west, up, −north)
    const col = (x: number, y: number, z: number) => {
      const n = r[0][0] * x + r[1][0] * y + r[2][0] * z, w = r[0][1] * x + r[1][1] * y + r[2][1] * z, u = r[0][2] * x + r[1][2] * y + r[2][2] * z;
      return new THREE.Vector3(-w, u, -n);
    };
    sky.matrix.makeBasis(col(1, 0, 0), col(0, 0, 1), col(0, -1, 0));
    sky.matrixWorldNeedsUpdate = true;
    dome.uToEq.value.setFromMatrix4(sky.matrix).transpose();

    const s = altAz(obs, at, { body: Body.Sun });
    sunAlt = s.alt;
    dirOf(s.alt, s.az, sunDir);
    dome.uSunAlt.value = sunAlt;
    const m = altAz(obs, at, { body: Body.Moon });
    dirOf(m.alt, m.az, moonDir);
    const shine = Illumination(Body.Moon, new Date(at)).phase_fraction ** 2 * THREE.MathUtils.clamp(m.alt / 25, 0, 1);
    const p = bodies.geometry.getAttribute("position") as THREE.BufferAttribute;
    PLANETS.forEach(([b], i) => {
      const q = altAz(obs, at, { body: b });
      const v = dirOf(q.alt, q.az, bodyDirs.get(b)!);
      p.setXYZ(i, v.x, v.y, v.z);
    });
    p.needsUpdate = true;
    // faintest magnitude the eye catches, as the Sun goes down
    const steps: [number, number][] = [[-18, 6.4], [-12, 4.6], [-6, 1.2], [0, -3], [5, -5]];
    let limit = sunAlt <= -18 ? 6.4 : -5;
    for (let i = 0; i < steps.length - 1; i++) {
      const [a, la] = steps[i], [b, lb] = steps[i + 1];
      if (sunAlt > a && sunAlt <= b) limit = la + ((lb - la) * (sunAlt - a)) / (b - a);
    }
    const dark = THREE.MathUtils.smoothstep(-sunAlt, 9, 18);
    uLimit.value = Math.min(limit - 1.3 * shine * dark, city ? 3.9 : 9);
    dome.uMoon.value = shine;
    dome.uCity.value = city ? dark : 0;
    dome.uMilky.value = city ? 0 : 0.85 * dark * (1 - 0.75 * shine);
    if (lineMat) lineMat.opacity = 0.24 * THREE.MathUtils.smoothstep(uLimit.value, 1, 4);
  }

  /* ── drawing ── */
  const v = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), basis = new THREE.Matrix4();
  const spots: { id: string; x: number; y: number }[] = [];
  const marker = document.createElement("div");
  marker.className = "absolute left-0 top-0 h-9 w-9 rounded-full border border-gold";
  marker.style.visibility = "hidden";
  layer.append(marker);
  function project(d: THREE.Vector3) {
    v.copy(d).applyMatrix4(camera.matrixWorldInverse);
    if (v.z > -0.02) return null;
    v.applyMatrix4(camera.projectionMatrix);
    return { x: (v.x * 0.5 + 0.5) * W, y: (0.5 - v.y * 0.5) * H };
  }
  function frame(now: number) {
    raf = 0;
    if (dead) return;
    if (fly) {
      const k = calm ? 1 : Math.min(1, (now - fly.t0) / 1100), e = 1 - (1 - k) ** 3;
      az = fly.a0 + (fly.az - fly.a0) * e;
      alt = fly.h0 + (fly.alt - fly.h0) * e;
      fov = fly.f0 + (fly.fov - fly.f0) * e;
      dirty = true;
      if (k >= 1) fly = null;
    }
    if (dirty) draw();
    dirty = false;
    if (fly) raf = requestAnimationFrame(frame);
  }
  function draw() {
    camera.fov = fov;
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    camera.lookAt(dirOf(alt, az, v));
    camera.updateMatrixWorld();
    uZoom.value = Math.min(1.8, Math.sqrt(70 / fov));
    const perPx = (fov * D2R) / H;
    moon.scale.setScalar(Math.max(0.26 * D2R, (MOON_MIN_PX / 2) * perPx));
    moon.position.copy(moonDir);
    // near side towards us, lunar north towards the sky's north pole (good to a few degrees)
    X.copy(moonDir).negate();
    Y.set(0, 1, 0).transformDirection(sky.matrix);
    Y.addScaledVector(X, -Y.dot(X)).normalize();
    Z.crossVectors(X, Y);
    moon.quaternion.setFromRotationMatrix(basis.makeBasis(X, Y, Z));
    renderer.render(scene, camera);

    spots.length = 0;
    marker.style.visibility = "hidden";
    // kept free for the clock and the zoom buttons
    const taken: [number, number, number, number][] = [[0, 0, 250, 125], [W - 70, 10, W, 125]];
    for (const l of labels) {
      const d = l.dir();
      const p = (l.prio === 100 || d.y > 0.025) && l.on() ? project(d) : null;
      if (!p || p.x < -40 || p.x > W + 40 || p.y < -20 || p.y > H + 20) {
        l.el.style.visibility = "hidden";
        continue;
      }
      if (l.id) spots.push({ id: l.id, x: p.x, y: p.y });
      if (l.id && l.id === selected) {
        marker.style.visibility = "visible";
        marker.style.transform = `translate(${p.x - 18}px, ${p.y - 18}px)`;
      }
      const ring = l.el.firstElementChild as HTMLElement | null;
      if (ring) ring.style.opacity = l.id === selected ? "0" : "";
      const dx = l.id && l.id === selected ? Math.max(l.dx, 24) : l.dx;
      const x = p.x + dx - l.w * l.anchor, y = p.y - 8;
      const box: [number, number, number, number] = [x - (l.dx ? 18 : 4), y - 2, x + l.w + 4, y + 18];
      const clash = taken.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1]);
      l.el.style.visibility = clash && l.id !== selected ? "hidden" : "visible";
      if (clash && l.id !== selected) continue;
      taken.push(box);
      l.el.style.transform = `translate(${x}px, ${y}px)`;
    }
  }

  /* ── looking around ── */
  const pointers = new Map<number, { x: number; y: number }>();
  let moved = 0, pinch = 0;
  const c = renderer.domElement;
  const zoomTo = (f: number) => {
    fov = THREE.MathUtils.clamp(f, 12, 95);
    wake();
  };
  const down = (e: PointerEvent) => {
    c.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) moved = 0;
    pinch = 0;
    fly = null;
    c.style.cursor = "grabbing";
  };
  const move = (e: PointerEvent) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    moved += Math.abs(dx) + Math.abs(dy);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) zoomTo((fov * pinch) / dist);
      pinch = dist;
      return;
    }
    const k = fov / H;
    az = (az - (dx * k) / Math.max(0.25, Math.cos(alt * D2R)) + 360) % 360;
    alt = THREE.MathUtils.clamp(alt + dy * k, -5, 89);
    wake();
  };
  const up = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    pinch = 0;
    c.style.cursor = "grab";
    if (e.type !== "pointerup" || moved > 6) return;
    const b = c.getBoundingClientRect();
    let best = 30, id = "";
    for (const s of spots) {
      const d = Math.hypot(s.x - (e.clientX - b.left), s.y - (e.clientY - b.top));
      if (d < best) [best, id] = [d, s.id];
    }
    if (id) on.pick(id);
  };
  // the plain wheel scrolls the page; with Ctrl (or a trackpad pinch) it zooms
  const wheel = (e: WheelEvent) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomTo(fov * Math.exp(e.deltaY * 0.004));
  };
  c.addEventListener("pointerdown", down);
  c.addEventListener("pointermove", move);
  c.addEventListener("pointerup", up);
  c.addEventListener("pointercancel", up);
  c.addEventListener("wheel", wheel, { passive: false });
  const size = new ResizeObserver(() => {
    W = Math.max(1, host.clientWidth);
    H = Math.max(1, host.clientHeight);
    renderer.setSize(W, H);
    dirty = true;
    draw(); // at once: resizing clears the canvas
  });
  size.observe(host);

  return {
    ready,
    set(p: Place, t: number, inCity: boolean) {
      where = p;
      at = t;
      city = inCity;
      place();
      wake();
    },
    face(a: number, h: number) {
      az = a;
      alt = h;
      fly = null;
      wake();
    },
    select(id: string | null) {
      selected = id;
      wake();
    },
    /** Turn towards a point of the sky, the short way round. */
    look(a: number, h: number) {
      const d = ((a - az + 540) % 360) - 180;
      fly = { az: az + d, alt: THREE.MathUtils.clamp(h, 8, 85), fov: Math.min(fov, 60), a0: az, h0: alt, f0: fov, t0: performance.now() };
      wake();
    },
    turn(da: number, dh: number) {
      fly = null;
      az = (az + da + 360) % 360;
      alt = THREE.MathUtils.clamp(alt + dh, -5, 89);
      wake();
    },
    zoom: (k: number) => zoomTo(fov * k),
    dispose() {
      dead = true;
      stop.abort();
      cancelAnimationFrame(raf);
      size.disconnect();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      });
      dome.uSky.value.dispose();
      moonU.uMap.value.dispose();
      blank.dispose();
      renderer.dispose();
      c.remove();
      layer.remove();
    },
  };
}
