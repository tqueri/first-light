/**
 * The mission replay's scene and clock (three.js, no React): the sky as a glass globe with Webb at its centre,
 * the Sun, the zone Webb may point in, and every public observation appearing at the moment it was made.
 *
 * The view keeps the Sun on the left, so it is the sky that turns, once per year of mission time.
 * While playing, Webb is shown turning to one observation every couple of seconds (at a week per second there are
 * about forty); all the others still light up on the globe at their time. Stepping shows every single one.
 */
import * as THREE from "three";
import { bvToRgb, raDecToVec } from "@/lib/sky-math";
import {
  angleDeg, ECLIPTIC_POLE, fromSunFrame, replayObs, sunVec, SUN_MAX, SUN_MIN, toSunFrame, type ReplayObs, type ReplayPayload,
} from "@/lib/replay-shared";
import { instrumentOf } from "@/lib/instruments";

/** Seconds one observation stays on show while playing, and how long the turn towards the next one takes. */
const DWELL = 2.6;
const SLEW = 0.95;
const TRAIL = 260;
/** Camera direction, degrees of ecliptic longitude from the Sun, and height above the ecliptic. */
const VIEW_LON = 112;
const VIEW_LAT = 20;
/** Drawn width of the mirror, in globe radii. */
const WEBB = 0.17;
/** Playing opens here, 1 June 2022: before it there is little but calibration work. The timeline still goes back to it. */
const OPENING = 59731;

export type Tick = {
  t: number;
  /** observations made so far */
  count: number;
  /** degrees turned so far, from one public observation to the next */
  turned: number;
  /** current angle between Webb's line of sight and the Sun */
  sunAngle: number;
};

export type ReplayEngine = ReturnType<typeof createReplay>;

const GLOBE_VERT = `
varying vec3 vDir; varying vec3 vN; varying vec3 vV;
void main() {
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const GLOBE_FRAG = `
uniform sampler2D uSky; uniform vec3 uSun; uniform vec3 uPole; uniform float uHasSky;
varying vec3 vDir; varying vec3 vN; varying vec3 vV;
const float PI = 3.14159265;
float line(float x, float w) { return 1.0 - smoothstep(0.0, w, abs(x)); }
void main() {
  vec3 d = normalize(vDir);
  float front = gl_FrontFacing ? 1.0 : 0.0;
  vec2 uv = vec2(fract(atan(-d.z, d.x) / (2.0 * PI)), asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5);
  vec3 sky = texture2D(uSky, uv).rgb * uHasSky;
  float e = degrees(acos(clamp(dot(d, uSun), -1.0, 1.0)));
  float px = fwidth(e) * 1.4;
  float zone = smoothstep(${SUN_MIN}.0 - px, ${SUN_MIN}.0 + px, e) * (1.0 - smoothstep(${SUN_MAX}.0 - px, ${SUN_MAX}.0 + px, e));
  float edge = line(e - ${SUN_MIN}.0, px) + line(e - ${SUN_MAX}.0, px);
  float lat = degrees(asin(clamp(dot(d, uPole), -1.0, 1.0)));
  float ecl = line(lat, fwidth(lat) * 1.2);
  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.5);
  vec3 gold = vec3(0.95, 0.72, 0.36);
  vec3 c = sky * mix(0.62, 0.34, front) * mix(0.55, 1.0, zone);
  c += gold * zone * mix(0.05, 0.035, front);
  c += gold * edge * mix(0.16, 0.42, front);
  c += vec3(0.5, 0.6, 0.8) * ecl * mix(0.05, 0.12, front);
  c += vec3(0.42, 0.55, 0.85) * rim * 0.22;
  gl_FragColor = vec4(c, 1.0);
}`;
const DOTS_VERT = `
attribute float aT; attribute vec3 aColor;
uniform float uT; uniform float uFade; uniform float uPx;
varying vec3 vC; varying float vA;
void main() {
  float age = uT - aT;
  if (age < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
  float flash = exp(-age / uFade);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float facing = dot(normalize(normalMatrix * position), normalize(-mv.xyz));
  vA = mix(0.16, 0.62, smoothstep(-0.25, 0.35, facing)) + flash * 0.8;
  vC = mix(aColor, vec3(1.0), flash * 0.6);
  gl_PointSize = (3.4 + flash * 8.0) * uPx * (3.4 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const STARS_VERT = `
attribute float aMag; attribute vec3 aColor; uniform float uPx; varying vec3 vC; varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float facing = dot(normalize(normalMatrix * position), normalize(-mv.xyz));
  float b = clamp((5.2 - aMag) / 6.0, 0.0, 1.0);
  vA = (0.1 + 0.5 * b) * mix(0.45, 0.8, step(0.0, facing)); vC = aColor;
  gl_PointSize = (0.9 + 2.0 * b) * uPx * (3.4 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const DOTS_FRAG = `
varying vec3 vC; varying float vA;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.25, r) * vA;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vC * a, 1.0);
}`;

function glow(stops: [number, string][]) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [o, s] of stops) grad.addColorStop(o, s);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Webb, many millions of times too large. Line of sight along +Z, Sun side towards −Y; one unit = the mirror's width. */
function buildWebb() {
  const webb = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0xf2b84a, metalness: 0.35, roughness: 0.32, emissive: 0x6b4208, emissiveIntensity: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x23252d, metalness: 0.3, roughness: 0.7 });
  // 18 segments: a hexagonal grid of three rings without its centre
  const r = 0.115;
  const seg = new THREE.CylinderGeometry(r * 0.955, r * 0.955, 0.03, 6).rotateX(Math.PI / 2);
  const hexes = new THREE.InstancedMesh(seg, gold, 18);
  const m = new THREE.Matrix4();
  let n = 0;
  for (let q = -2; q <= 2; q++)
    for (let s = -2; s <= 2; s++) {
      if (Math.abs(q + s) > 2 || (q === 0 && s === 0)) continue;
      const x = r * Math.sqrt(3) * (q + s / 2), y = r * 1.5 * s;
      m.makeTranslation(x, y, 0.35 * (x * x + y * y)); // slightly concave
      hexes.setMatrixAt(n++, m);
    }
  const back = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.3, 0.1, 6).rotateX(Math.PI / 2), dark);
  back.position.z = -0.08;
  const second = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 24).rotateX(Math.PI / 2), gold);
  second.position.z = 0.72;
  const strut = (x: number, y: number) => {
    const a = new THREE.Vector3(x, y, 0.05), b = new THREE.Vector3(0, 0, 0.72);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, a.distanceTo(b), 6), dark);
    mesh.position.copy(a).lerp(b, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    return mesh;
  };
  const optics = new THREE.Group();
  optics.add(hexes, back, second, strut(0, 0.5), strut(-0.44, -0.26), strut(0.44, -0.26));
  optics.position.y = 0.55;
  webb.add(optics);
  // the five-layer sunshield: 21 m along the line of sight, 14 m across, next to a 6.5 m mirror
  const kite = new THREE.Shape([[0, 1.62], [0.5, 1.05], [1.08, 0], [0.5, -1.05], [0, -1.62], [-0.5, -1.05], [-1.08, 0], [-0.5, 1.05]].map(([x, y]) => new THREE.Vector2(x, y)));
  for (let i = 0; i < 5; i++) {
    const layer = new THREE.Mesh(
      new THREE.ShapeGeometry(kite).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: i === 4 ? 0xd9b3c4 : 0xb9bfd6, metalness: 0.55, roughness: 0.35, side: THREE.DoubleSide, emissive: 0x2b2538, emissiveIntensity: 0.6 }),
    );
    layer.scale.setScalar(0.92 + i * 0.02);
    layer.position.y = -0.04 - i * 0.045;
    webb.add(layer);
  }
  const bus = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.4), dark);
  bus.position.y = -0.32;
  webb.add(bus);
  return webb;
}

export function createReplay(
  host: HTMLElement,
  data: ReplayPayload,
  on: {
    tick(x: Tick): void;
    show(o: ReplayObs): void;
    playing(p: boolean): void;
    note(o: ReplayObs, loud: boolean): void;
    /** screen positions (CSS px): the target on the globe, the Sun; `near`: on the side facing the viewer */
    place(target: { x: number; y: number; near: boolean }, sun: { x: number; y: number }): void;
  },
) {
  const N = data.obs.length;
  const T = Float64Array.from(data.obs, (o) => o[0]);
  const start = T[0] - 2, end = T[N - 1];
  const dirs = new Float32Array(N * 3);
  const turned = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    raDecToVec(data.obs[i][1], data.obs[i][2], dirs, i * 3);
    if (i) turned[i] = turned[i - 1] + angleDeg(dirs.subarray(i * 3 - 3, i * 3), dirs.subarray(i * 3, i * 3 + 3));
  }
  const dirOf = (i: number) => dirs.subarray(i * 3, i * 3 + 3);
  /** number of observations started by time t */
  const countAt = (t: number) => {
    let lo = 0, hi = N;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (T[mid] <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  /* ───────── scene ───────── */
  const trash: { dispose(): void }[] = [];
  const keep = <X extends { dispose(): void }>(x: X) => (trash.push(x), x);
  const renderer = keep(new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }));
  renderer.setClearColor(0x030407, 1);
  renderer.domElement.className = "absolute inset-0 h-full w-full touch-pan-y cursor-grab active:cursor-grabbing";
  host.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 30);
  // everything on the sky sits in a group turned so that the ecliptic is level
  const root = new THREE.Group();
  root.quaternion.setFromUnitVectors(new THREE.Vector3(...ECLIPTIC_POLE), new THREE.Vector3(0, 1, 0));
  scene.add(root);

  const additive = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending } as const;
  const uSun = { value: new THREE.Vector3(1, 0, 0) };
  const uPx = { value: 1 };
  const uT = { value: start };
  const uFade = { value: 5 };
  const blank = keep(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1));
  blank.needsUpdate = true;
  const globeMat = keep(new THREE.ShaderMaterial({
    vertexShader: GLOBE_VERT, fragmentShader: GLOBE_FRAG, side: THREE.DoubleSide, ...additive,
    uniforms: { uSky: { value: blank }, uSun, uPole: { value: new THREE.Vector3(...ECLIPTIC_POLE) }, uHasSky: { value: 0 } },
  }));
  root.add(new THREE.Mesh(keep(new THREE.SphereGeometry(1, 96, 64)), globeMat));
  let dead = false;
  new THREE.TextureLoader().load("/scale/sky-2k.webp", (t) => {
    if (dead) return t.dispose();
    keep(t);
    t.wrapS = THREE.RepeatWrapping;
    t.generateMipmaps = false; // the seam at RA 0 would pick the smallest mipmap
    t.minFilter = THREE.LinearFilter;
    globeMat.uniforms.uSky.value = t;
    globeMat.uniforms.uHasSky.value = 1;
  });

  const color = new THREE.Color();
  const tint = data.instruments.map((k) => color.set(instrumentOf(k).color).toArray());
  const dots = keep(new THREE.BufferGeometry());
  dots.setAttribute("position", new THREE.BufferAttribute(dirs, 3));
  dots.setAttribute("aT", new THREE.BufferAttribute(Float32Array.from(T, (t) => t - start), 1)); // from the start: float32 cannot hold an MJD to the minute
  dots.setAttribute("aColor", new THREE.BufferAttribute(Float32Array.from(data.obs.flatMap((o) => tint[o[3]])), 3));
  const dotsMesh = new THREE.Points(dots, keep(new THREE.ShaderMaterial({ vertexShader: DOTS_VERT, fragmentShader: DOTS_FRAG, uniforms: { uT, uFade, uPx }, ...additive })));
  dotsMesh.frustumCulled = false;
  root.add(dotsMesh);

  fetch("/sky/stars.json")
    .then((r) => r.json())
    .then((stars: number[][]) => {
      if (dead) return;
      const bright = stars.filter((s) => s[2] < 5.2);
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(bright.flatMap((s) => raDecToVec(s[0], s[1]) as number[])), 3));
      g.setAttribute("aMag", new THREE.BufferAttribute(Float32Array.from(bright, (s) => s[2]), 1));
      g.setAttribute("aColor", new THREE.BufferAttribute(Float32Array.from(bright.flatMap((s) => bvToRgb(s[3]))), 3));
      root.add(new THREE.Points(g, keep(new THREE.ShaderMaterial({ vertexShader: STARS_VERT, fragmentShader: DOTS_FRAG, uniforms: { uPx }, ...additive }))));
    })
    .catch(() => {}); // only scenery

  const sunTex = keep(glow([[0, "rgba(255,255,255,1)"], [0.07, "rgba(255,246,220,1)"], [0.12, "rgba(255,206,120,.55)"], [0.35, "rgba(255,160,60,.13)"], [1, "rgba(255,120,30,0)"]]));
  const sunSprite = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: sunTex, ...additive })));
  sunSprite.scale.setScalar(0.95);
  root.add(sunSprite);

  const webb = buildWebb();
  webb.scale.setScalar(WEBB);
  root.add(webb);
  webb.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    keep(o.geometry);
    keep(o.material);
  });
  const sunLight = new THREE.DirectionalLight(0xfff0d8, 2.4);
  const eyeLight = new THREE.DirectionalLight(0xdfe8ff, 1.7);
  root.add(sunLight, sunLight.target);
  scene.add(eyeLight, new THREE.AmbientLight(0x8890b0, 0.9));

  // the line of sight: a thin cone of light from the mirror to the sky
  const beamMat = keep(new THREE.ShaderMaterial({
    vertexShader: `varying float vZ; void main() { vZ = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uC; uniform float uA; varying float vZ; void main() { gl_FragColor = vec4(uC * uA * (0.1 + 0.32 * vZ * vZ), 1.0); }`,
    uniforms: { uC: { value: new THREE.Color(0xf2c46d) }, uA: { value: 0 } }, side: THREE.DoubleSide, ...additive,
  }));
  const beam = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.03, 0.045, 0.93, 32, 1, true).translate(0, 0.535, 0).rotateX(Math.PI / 2)), beamMat);
  root.add(beam);
  const hexPts = Array.from({ length: 7 }, (_, i) => new THREE.Vector3(Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3), 0));
  const markMat = keep(new THREE.LineBasicMaterial({ color: 0xffffff, ...additive }));
  const mark = new THREE.Line(keep(new THREE.BufferGeometry().setFromPoints(hexPts)), markMat);
  root.add(mark);

  // where the line of sight has just been
  const trail: number[][] = [];
  const trailPos = new Float32Array(TRAIL * 3), trailCol = new Float32Array(TRAIL * 3);
  const trailGeo = keep(new THREE.BufferGeometry());
  trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute("color", new THREE.BufferAttribute(trailCol, 3));
  const trailLine = new THREE.Line(trailGeo, keep(new THREE.LineBasicMaterial({ vertexColors: true, ...additive })));
  trailLine.frustumCulled = false;
  root.add(trailLine);

  /* ───────── clock and pointing ───────── */
  let simT = start;
  let speed = 7; // days per second
  let playing = false;
  let count = 0;
  let shown = -1; // observation on show
  let next = -1; // the one Webb turns to next while playing
  let nextImg: HTMLImageElement | null = null; // held so the browser keeps the download
  const recent: number[] = []; // targets shown lately
  const slew = { from: [Math.PI / 2, 0] as [number, number], to: 0, at: -9, on: false };
  let sight: [number, number, number] = fromSunFrame(Math.PI / 2, 0, sunVec(simT));

  /** Something worth looking at about one dwell ahead: a picture if possible, and not the same target again. */
  function pickNext() {
    let a = countAt(simT + speed * DWELL * 0.7), b = countAt(simT + speed * DWELL * 1.4);
    if (shown >= 0) a = Math.max(a, shown + 1);
    if (a >= N) return (next = -1);
    if (b <= a) b = a + 1; // a quiet stretch: whatever comes next
    let best = a, bestScore = -1;
    for (let i = a; i < b; i++) {
      const target = data.obs[i][5];
      const s = (data.pics[i] ? 2 : 0) + (data.pics[i].startsWith("*") ? 2 : 0) + (recent.includes(target) ? 0 : 1.6) - (i - a) * 1e-4;
      if (s > bestScore) [best, bestScore] = [i, s];
    }
    next = best;
    const url = replayObs(data, best).image;
    if (url) {
      nextImg = new Image();
      nextImg.src = url;
    }
    return next;
  }
  function turnTo(i: number, now: number) {
    slew.from = toSunFrame(sight, sunVec(simT));
    slew.to = i;
    slew.at = now;
    slew.on = true;
  }
  function show(i: number, loud = true) {
    shown = i;
    recent.push(data.obs[i][5]);
    if (recent.length > 5) recent.shift();
    const o = replayObs(data, i);
    beamMat.uniforms.uC.value.set(instrumentOf(o.instrument).color);
    markMat.color.set(instrumentOf(o.instrument).color);
    on.show(o);
    if (loud) on.note(o, true);
  }
  function setPlaying(p: boolean) {
    if (p && (simT >= end || simT === start)) {
      simT = Math.max(start, OPENING);
      count = countAt(simT);
      shown = -1;
      recent.length = 0;
      trail.length = 0;
    }
    playing = p;
    next = -1;
    on.playing(p);
  }
  /** Stop at one observation and turn to it. */
  function goTo(i: number) {
    i = Math.max(0, Math.min(N - 1, i));
    if (playing) setPlaying(false);
    simT = T[i];
    count = i + 1;
    turnTo(i, performance.now() / 1000);
    show(i);
  }

  /* ───────── view ───────── */
  let W = 1, H = 1, yaw = 0, pitch = 0, spin = 0;
  const resize = () => {
    W = host.clientWidth || 1;
    H = host.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, W < 768 ? 1.75 : 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    uPx.value = dpr * Math.min(1.25, Math.max(0.8, H / 900));
    camera.aspect = W / H;
    // room for the panel: on its left on a wide screen, above it on a narrow one
    const wide = W >= 1024;
    const r = wide ? Math.min(H * 0.36, W * 0.25) : Math.min(W * 0.4, H * 0.225);
    camera.userData.dist = 1 / Math.sin(Math.atan((r / (H / 2)) * Math.tan((camera.fov / 2) * (Math.PI / 180))));
    camera.setViewOffset(W, H, wide ? W * 0.14 : -W * 0.02, wide ? H * 0.02 : H * 0.11, W, H);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  const el = renderer.domElement;
  let drag: { x: number; y: number; moved: number } | null = null;
  const down = (e: PointerEvent) => {
    drag = { x: e.clientX, y: e.clientY, moved: 0 };
    el.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag = { x: e.clientX, y: e.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy) };
    yaw -= dx * 0.005;
    spin = -dx * 0.005;
    pitch = Math.max(-1.7, Math.min(1.1, pitch + dy * 0.004));
  };
  const v = new THREE.Vector3();
  const up = (e: PointerEvent) => {
    const click = drag && drag.moved < 6;
    drag = null;
    if (!click) return;
    spin = 0;
    // the nearest visible observation on the near side of the globe
    const box = el.getBoundingClientRect();
    const mx = e.clientX - box.left, my = e.clientY - box.top;
    let best = -1, bestD = 18 * 18;
    const eye = root.worldToLocal(camera.position.clone());
    for (let i = 0; i < count; i++) {
      if (dirs[i * 3] * eye.x + dirs[i * 3 + 1] * eye.y + dirs[i * 3 + 2] * eye.z < 1) continue;
      v.fromArray(dirs, i * 3).applyMatrix4(root.matrixWorld).project(camera);
      const d = ((v.x + 1) * W * 0.5 - mx) ** 2 + ((1 - v.y) * H * 0.5 - my) ** 2;
      if (d < bestD) [best, bestD] = [i, d];
    }
    if (best >= 0) goTo(best);
  };
  const cancel = () => (drag = null);
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", cancel);

  /* ───────── frame ───────── */
  const basis = new THREE.Matrix4();
  const FORWARD = new THREE.Vector3(0, 0, 1);
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), S = new THREE.Vector3();
  const screen = (p: THREE.Vector3) => {
    p.applyMatrix4(root.matrixWorld).project(camera);
    return { x: (p.x + 1) * W * 0.5, y: (1 - p.y) * H * 0.5 };
  };
  let raf = 0, prev = 0, lastTick = 0;
  function frame(ms: number) {
    raf = requestAnimationFrame(frame);
    const now = ms / 1000;
    const dt = Math.min(0.1, now - prev || 0); // a tab that was asleep does not jump ahead
    prev = now;

    if (playing) {
      simT = Math.min(end, simT + dt * speed);
      if (next < 0 && simT < end) pickNext();
      if (next >= 0 && !slew.on && simT >= T[next] - speed * SLEW) turnTo(next, now);
      if (next >= 0 && simT >= T[next]) {
        show(next);
        pickNext();
      }
      const c = countAt(simT);
      if (c > count) on.note(replayObs(data, c - 1), false);
      count = c;
      if (simT >= end) setPlaying(false);
    }

    const sun = sunVec(simT);
    S.fromArray(sun);
    uSun.value.copy(S);
    uT.value = simT - start;
    uFade.value = playing ? Math.max(0.6, speed * 0.55) : 2;
    if (slew.on || shown >= 0) {
      const goal = dirOf(slew.on ? slew.to : shown);
      if (slew.on) {
        const k = Math.min(1, (now - slew.at) / SLEW);
        const f = k * k * k * (k * (6 * k - 15) + 10);
        const [e0, p0] = slew.from, [e1, p1] = toSunFrame(goal, sun);
        const dp = ((p1 - p0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
        sight = fromSunFrame(e0 + (e1 - e0) * f, p0 + dp * f, sun);
        if (k >= 1) slew.on = false;
      } else sight = [goal[0], goal[1], goal[2]];
    }

    // attitude: the shield side faces the Sun as squarely as the line of sight allows
    Z.fromArray(sight);
    Y.copy(S).multiplyScalar(-1).addScaledVector(Z, S.dot(Z)).normalize();
    X.crossVectors(Y, Z);
    webb.quaternion.setFromRotationMatrix(basis.makeBasis(X, Y, Z));
    beam.position.copy(Y).multiplyScalar(0.55 * WEBB);
    beam.quaternion.setFromUnitVectors(FORWARD, X.copy(Z).sub(beam.position).normalize());
    beamMat.uniforms.uA.value += ((shown < 0 ? 0 : slew.on ? 0.45 : 1) - beamMat.uniforms.uA.value) * Math.min(1, dt * 8);
    sunSprite.position.copy(S).multiplyScalar(1.42);
    sunLight.position.copy(S);
    const since = Math.max(0, now - slew.at - SLEW);
    mark.visible = shown >= 0 && !slew.on;
    mark.position.copy(Z).multiplyScalar(1.004);
    mark.quaternion.copy(webb.quaternion);
    mark.scale.setScalar(0.042 + 0.09 * Math.exp(-since * 7));

    const lastP = trail[trail.length - 1];
    if (shown >= 0 && (!lastP || angleDeg(lastP, sight) > 0.6)) {
      trail.push([...sight]);
      if (trail.length > TRAIL) trail.shift();
    }
    for (let i = 0; i < trail.length; i++) {
      trailPos.set(trail[i], i * 3);
      const a = 0.42 * (i / trail.length) ** 2;
      trailCol[i * 3] = a;
      trailCol[i * 3 + 1] = a * 0.86;
      trailCol[i * 3 + 2] = a * 0.62;
    }
    trailGeo.setDrawRange(0, trail.length);
    trailGeo.attributes.position.needsUpdate = trailGeo.attributes.color.needsUpdate = true;

    // the camera keeps its place relative to the Sun
    if (!drag && Math.abs(spin) > 1e-5) {
      yaw += spin;
      spin *= Math.exp(-dt * 4);
    }
    const sunW = v.copy(S).applyQuaternion(root.quaternion);
    const lon = Math.atan2(-sunW.z, sunW.x) + VIEW_LON * (Math.PI / 180) + yaw;
    const lat = Math.max(-1.35, Math.min(1.35, VIEW_LAT * (Math.PI / 180) + pitch));
    const D = camera.userData.dist as number;
    camera.position.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)).multiplyScalar(D);
    camera.lookAt(0, 0, 0);
    eyeLight.position.copy(camera.position);
    renderer.render(scene, camera);

    const eye = v.copy(camera.position).normalize();
    const near = X.copy(Z).applyQuaternion(root.quaternion).dot(eye) > 1 / D;
    on.place({ ...screen(Y.copy(Z)), near }, screen(X.copy(S).multiplyScalar(1.42)));
    if (now - lastTick > 0.08) {
      lastTick = now;
      on.tick({ t: simT, count, turned: count ? turned[count - 1] : 0, sunAngle: angleDeg(sight, sun) });
    }
  }
  raf = requestAnimationFrame(frame);

  return {
    start,
    end,
    total: N,
    play: () => setPlaying(true),
    pause: () => {
      if (!playing) return;
      setPlaying(false);
      // rest on the observation being shown, not between two
      if (shown >= 0) simT = Math.max(simT, T[shown]);
    },
    isPlaying: () => playing,
    setSpeed(s: number) {
      speed = s;
      next = -1;
    },
    /** Move the clock. Playing goes on from there; otherwise the observation under way then is shown. */
    seek(t: number) {
      t = Math.max(start, Math.min(end, t));
      trail.length = 0;
      if (!playing) return goTo(countAt(t) - 1);
      simT = t;
      count = countAt(t);
      shown = -1;
      next = -1;
      slew.on = false;
    },
    step: (d: number) => goTo((playing || shown < 0 ? count - 1 : shown) + d),
    /** First observation started on or after a date. */
    goToDate: (t: number) => goTo(countAt(t - 1e-6)),
    dispose() {
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      nextImg = null;
      for (const x of trash) x.dispose();
      el.remove();
    },
  };
}
