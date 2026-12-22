"use client";

/**
 * Two short films over the poster on its wall, drawn from the same star data and the same projection as the print:
 * LookUp starts from the ground on the customer's night and tips the view up until the horizon closes into the circle
 * of the poster; SkyTurn turns the sky inside the circle when the date or the place changes.
 */
import { Body, Equator, Observer } from "astronomy-engine";
import { useEffect, useId, useRef, useState } from "react";
import { discOf, discStyle, SIZES, type Poster } from "@/lib/poster";
import { raDecToVec } from "@/lib/sky-math";
import { frame, loadSky, LOOK } from "./poster-svg";
import { BoldTitle } from "./poster-words";

const D2R = Math.PI / 180;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Where the camera points: `alt` degrees above the southern horizon, `S` pixels per unit, looking at (cx, cy). */
type Cam = { alt: number; S: number; cx: number; cy: number };
type Data = { stars: Float32Array; mags: Float32Array; lines: Float32Array; glow: Uint8ClampedArray };
const GW = 1024, GH = 512;

/** Equatorial J2000 direction in the axes that astronomy-engine's rotation expects. */
const toEqj = (ra: number, dec: number): [number, number, number] => {
  const v = raDecToVec(ra, dec);
  return [v[0], -v[2], v[1]];
};

/** The Milky Way is soft anyway: a small copy is enough for a moving picture. */
const loadBand = () => fetch("/scale/sky-4k.webp").then((r) => (r.ok ? r.blob() : Promise.reject(new Error("The Milky Way could not be loaded.")))).then((b) => createImageBitmap(b, { resizeWidth: GW, resizeHeight: GH, resizeQuality: "high" }));

let data: Promise<Data> | null = null;
function load(): Promise<Data> {
  data ??= Promise.all([loadSky(), loadBand()]).then(([sky, src]) => {
    const stars = new Float32Array(sky.stars.length * 3), mags = new Float32Array(sky.stars.length);
    sky.stars.forEach((s, i) => {
      stars.set(toEqj(s[0], s[1]), i * 3);
      mags[i] = s[2];
    });
    const seg: number[] = [];
    for (const l of sky.lines) for (let k = 0; k + 3 < l.length; k += 2) seg.push(...toEqj(l[k], l[k + 1]), ...toEqj(l[k + 2], l[k + 3]));
    const c = document.createElement("canvas");
    c.width = GW;
    c.height = GH;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(src, 0, 0, GW, GH);
    src.close();
    const px = g.getImageData(0, 0, GW, GH).data, glow = new Uint8ClampedArray(GW * GH);
    for (let i = 0; i < glow.length; i++) glow[i] = (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / 3;
    return { stars, mags, lines: new Float32Array(seg), glow };
  });
  data.catch(() => (data = null));
  return data;
}

/** Local (north, west, up) direction to the screen; the third value grows without limit behind the viewer. */
function eye(c: Cam) {
  const s = Math.sin(c.alt * D2R), k0 = Math.cos(c.alt * D2R);
  return (n: number, w: number, u: number): [number, number, number] => {
    const z = -n * k0 + u * s, k = 1 / Math.max(0.004, 1 + z);
    return [c.cx + w * k * c.S, c.cy - (n * s + u * k0) * k * c.S, k];
  };
}
const local = (alt: number, az: number): [number, number, number] => {
  const c = Math.cos(alt * D2R);
  return [c * Math.cos(az * D2R), -c * Math.sin(az * D2R), Math.sin(alt * D2R)];
};

const ridge = (az: number) => {
  const a = az * D2R;
  return 1.5 + 0.7 * Math.sin(a * 5 + 1) + 0.4 * Math.sin(a * 11 + 2.3) + 0.16 * Math.sin(a * 29);
};
/** Pines around the horizon: azimuth and height in degrees. None behind the two people, who stand to the south. */
const PINES: [number, number][] = [];
for (let i = 0, a = 7; a < 360; i++, a += 3.1 + ((i * 7919) % 97) / 9) if (Math.abs(a - 180) > 9) PINES.push([a, 2.6 + ((i * 104729) % 83) / 24]);

type Scene = { cam: Cam; rot: number[][]; W: number; H: number; dot: number; lines: number; ground: number; words: number; /** pixels of the canvas per CSS pixel, for the size of the words */ dpr?: number; look: (typeof LOOK)[keyof typeof LOOK]; ink: boolean; bodies: { v: [number, number, number]; name: string }[]; bodyAlpha: number };

function paint(g: CanvasRenderingContext2D, d: Data, low: HTMLCanvasElement, s: Scene) {
  const { cam, rot: r, W, H, look } = s, at = eye(cam);
  g.clearRect(0, 0, W, H);

  // the sky: everything inside the horizon, which stays a circle however the view is tipped
  const tip = (90 - cam.alt) * D2R, hy = cam.cy - Math.tan(tip) * cam.S, hr = cam.S / Math.cos(tip);
  const edge = new Path2D();
  if (s.ground > 0) for (let a = 0; a <= 360; a += 1) edge.lineTo(...(at(...local(mix(0, ridge(a), s.ground), a)).slice(0, 2) as [number, number]));
  else edge.arc(cam.cx, cam.cy, cam.S, 0, 7);
  edge.closePath();

  g.save();
  g.clip(edge);
  const air = g.createRadialGradient(cam.cx, cam.cy - Math.tan(tip / 2) * cam.S, 0, cam.cx, hy, hr);
  air.addColorStop(0, look.disc);
  air.addColorStop(0.72, look.disc);
  if (s.ground > 0) {
    air.addColorStop(0.93, `rgb(${mix(11, 24, s.ground)} ${mix(16, 36, s.ground)} ${mix(34, 72, s.ground)})`);
    air.addColorStop(1, `rgb(${mix(11, 58, s.ground)} ${mix(16, 74, s.ground)} ${mix(34, 116, s.ground)})`);
  } else air.addColorStop(1, look.disc);
  g.fillStyle = air;
  g.fillRect(0, 0, W, H);

  // the Milky Way, worked out backwards from each pixel of a small picture
  const lw = low.width, lh = low.height, lg = low.getContext("2d")!, out = lg.createImageData(lw, lh);
  const sn = Math.sin(cam.alt * D2R), cs = Math.cos(cam.alt * D2R), [cr, cg, cb] = s.ink ? [38, 52, 92] : [214, 222, 255], strength = s.ink ? 170 : 215;
  for (let j = 0; j < lh; j++) for (let i = 0; i < lw; i++) {
    const X = (((i + 0.5) / lw) * W - cam.cx) / cam.S, Y = (cam.cy - ((j + 0.5) / lh) * H) / cam.S, q = X * X + Y * Y;
    const z = (1 - q) / (1 + q), w = X * (1 + z), v = Y * (1 + z);
    const u = z * sn + v * cs, n = v * sn - z * cs;
    if (u < -0.05) continue;
    const x = r[0][0] * n + r[0][1] * w + r[0][2] * u, y = r[1][0] * n + r[1][1] * w + r[1][2] * u, e = r[2][0] * n + r[2][1] * w + r[2][2] * u;
    const a = Math.floor((((Math.atan2(y, x) / (2 * Math.PI)) % 1) + 1) * GW) % GW, b = Math.min(GH - 1, Math.floor((0.5 - Math.asin(Math.max(-1, Math.min(1, e))) / Math.PI) * GH));
    const o = (j * lw + i) * 4;
    out.data[o] = cr;
    out.data[o + 1] = cg;
    out.data[o + 2] = cb;
    out.data[o + 3] = (d.glow[b * GW + a] / 255) * strength;
  }
  lg.putImageData(out, 0, 0);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(low, 0, 0, W, H);

  const turn = (v: ArrayLike<number>, o: number): [number, number, number] => [
    r[0][0] * v[o] + r[1][0] * v[o + 1] + r[2][0] * v[o + 2],
    r[0][1] * v[o] + r[1][1] * v[o + 1] + r[2][1] * v[o + 2],
    r[0][2] * v[o] + r[1][2] * v[o + 1] + r[2][2] * v[o + 2],
  ];

  if (s.lines > 0) {
    g.beginPath();
    for (let i = 0; i < d.lines.length; i += 6) {
      const p = turn(d.lines, i), q = turn(d.lines, i + 3);
      if (p[2] < -0.25 || q[2] < -0.25) continue;
      const a = at(...p), b = at(...q);
      if (a[2] > 6 || b[2] > 6) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1], cut = Math.min(0.3, (1.5 * s.dot) / Math.max(1, Math.hypot(dx, dy)));
      g.moveTo(a[0] + dx * cut, a[1] + dy * cut);
      g.lineTo(b[0] - dx * cut, b[1] - dy * cut);
    }
    g.strokeStyle = look.line;
    g.globalAlpha = look.lineOpacity * s.lines;
    g.lineWidth = Math.max(0.6, 0.28 * s.dot);
    g.stroke();
  }

  g.fillStyle = look.star;
  for (let i = 0; i < d.mags.length; i++) {
    const v = turn(d.stars, i * 3);
    if (v[2] < -0.02) continue;
    const [x, y] = at(...v), m = d.mags[i];
    if (x < -4 || y < -4 || x > W + 4 || y > H + 4) continue;
    const size = Math.max(0.16, 0.2 + Math.max(0, 5.6 - m) ** 1.45 * 0.105) * s.dot;
    g.globalAlpha = clamp((size < 0.4 * s.dot ? 0.75 : 1) * Math.max(0.35, Math.min(1, size * 1.6)));
    if (size < 0.75) g.fillRect(x - 0.6, y - 0.6, 1.2, 1.2);
    else {
      g.beginPath();
      g.arc(x, y, size, 0, 7);
      g.fill();
    }
  }
  if (s.bodyAlpha > 0) for (const b of s.bodies) {
    const v = turn(b.v, 0);
    if (v[2] < 0.01) continue;
    const [x, y] = at(...v), moon = b.name === "Moon";
    g.globalAlpha = s.bodyAlpha;
    g.fillStyle = moon ? (s.ink ? "#ffffff" : "#f6f1e4") : look.planet;
    g.beginPath();
    g.arc(x, y, (moon ? 3.1 : 1.15) * s.dot, 0, 7);
    g.fill();
  }
  g.restore();

  if (s.ground > 0) {
    const land = new Path2D();
    land.rect(-10, -10, W + 20, H + 20);
    land.addPath(edge);
    g.fillStyle = "#04060b";
    g.fill(land, "evenodd");
    g.strokeStyle = g.fillStyle;
    g.lineCap = g.lineJoin = "round";
    // trees and people are drawn in degrees on the horizon, so that they bend with the view
    const spot = (az: number, alt: number) => at(...local(alt, az));
    g.beginPath();
    for (const [a, h] of PINES) {
      const base = ridge(a) - 0.6, top = base + h * s.ground + 0.6;
      const p = [[0, top], [h * 0.09, mix(base, top, 0.62)], [h * 0.05, mix(base, top, 0.62)], [h * 0.15, mix(base, top, 0.3)], [h * 0.07, mix(base, top, 0.3)], [h * 0.2, base]];
      [...p, ...p.slice(1).reverse().map(([x, y]) => [-x, y])].forEach(([x, y], i) => {
        const [X, Y] = spot(a + x, y);
        if (i) g.lineTo(X, Y);
        else g.moveTo(X, Y);
      });
      g.closePath();
    }
    g.fill();
    const base = ridge(180) - 0.25;
    for (const [az, tall, points] of [[178.7, 5.6, true], [181.1, 5.1, false]] as [number, number, boolean][]) {
      const T = tall * s.ground, q = (x: number, y: number) => spot(az + x * T, base + y * T);
      const limb = (width: number, ...pts: [number, number][]) => {
        g.beginPath();
        pts.forEach(([x, y]) => g.lineTo(...(q(x, y).slice(0, 2) as [number, number])));
        g.lineWidth = Math.max(0.5, width * T * D2R * q(0, 0.5)[2] * cam.S);
        g.stroke();
      };
      limb(0.2, [0, 0.72], [0, 0.5]);
      limb(0.095, [-0.045, 0.5], [-0.06, 0]);
      limb(0.095, [0.045, 0.5], [0.06, 0]);
      limb(0.07, [-0.1, 0.75], [-0.15, 0.58], [-0.13, 0.42]);
      if (points) limb(0.065, [0.1, 0.76], [0.2, 0.88], [0.3, 1.06]);
      else limb(0.07, [0.1, 0.75], [0.15, 0.58], [0.13, 0.42]);
      const [hx, hy2, hk] = q(0, 0.92);
      g.beginPath();
      g.arc(hx, hy2, 0.078 * T * D2R * hk * cam.S, 0, 7);
      g.fill();
    }
    if (s.words > 0) {
      g.globalAlpha = s.words;
      g.fillStyle = "#b9bac2";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `${(s.dpr ?? 1) * Math.max(11, Math.min(15, W / (s.dpr ?? 1) / 48))}px ${getComputedStyle(document.body).fontFamily}`;
      for (const [az, name] of [[0, "North"], [90, "East"], [180, "South"], [270, "West"]] as [number, string][]) {
        const [x, y, k] = spot(az, -Math.min(9, 1100 / cam.S));
        // the caption is at the bottom
        if (k < 3 && y < H - 84 * (s.dpr ?? 1)) g.fillText(name, x, y);
      }
      g.globalAlpha = 1;
    }
  }
  if (s.ground <= 0) {
    g.beginPath();
    g.arc(cam.cx, cam.cy, cam.S, 0, 7);
    g.strokeStyle = look.ring;
    g.lineWidth = Math.max(0.6, 0.45 * s.dot);
    g.stroke();
  }
}

/** Planets and the Moon as fixed directions: they barely move among the stars within an hour or two. */
function wanderers(p: Poster) {
  const obs = new Observer(p.lat, p.lon, 0), when = new Date(p.t);
  return [Body.Moon, Body.Mercury, Body.Venus, Body.Mars, Body.Jupiter, Body.Saturn].map((b) => {
    const e = Equator(b, when, obs, false, true);
    return { name: String(b), v: toEqj(e.ra * 15, e.dec) };
  });
}

/** Sizes the canvas to its box and finds the poster's circle under it, in the same pixels. The designer marks the stage. */
function measure(canvas: HTMLCanvasElement, poster: Poster) {
  const box = canvas.getBoundingClientRect(), sheet = canvas.closest("[data-stage]")!.querySelector("[data-sheet]")!.getBoundingClientRect();
  const dpr = Math.min(1.5, window.devicePixelRatio || 1), W = Math.round(box.width * dpr), H = Math.round(box.height * dpr);
  if (canvas.width !== W || canvas.height !== H) [canvas.width, canvas.height] = [W, H];
  const w = SIZES[poster.size].w, mm = (sheet.width / w) * dpr;
  const d = discOf(poster);
  return { W, H, dpr, mm, disc: { alt: 90, S: d.R * mm, cx: (sheet.left - box.left) * dpr + d.cx * mm, cy: (sheet.top - box.top) * dpr + d.cy * mm } };
}
const small = (W: number, H: number) => {
  const c = document.createElement("canvas");
  c.width = 168;
  c.height = Math.max(1, Math.round((168 * H) / W));
  return c;
};

const STAND = 2.6, TIP = 4.6, HOLD = 2.4, FADE = 1.3;

/** "This is what you would have seen, and this is how it becomes the poster." */
export function LookUp({ poster, day, onDone }: { poster: Poster; day: string; onDone: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [clock, setClock] = useState("");

  useEffect(() => {
    let raf = 0, live = true;
    const c = canvas.current!, hour = new Intl.DateTimeFormat("en-GB", { timeZone: poster.tz, hour: "2-digit", minute: "2-digit" });
    load().then((d) => {
      if (!live) return;
      const g = c.getContext("2d")!, bodies = wanderers(poster);
      let low: HTMLCanvasElement | null = null, start = 0;
      const tick = (now: number) => {
        if (!live) return;
        start ||= now;
        const s = (now - start) / 1000, k = ease(clamp((s - STAND) / TIP)), m = measure(c, poster), end = STAND + TIP + HOLD;
        if (s > end + FADE) return onDone();
        low ??= small(m.W, m.H);
        // the last two hours of the evening go by, and stop at the chosen minute
        const back = (1 - clamp(s / (STAND + TIP))) ** 1.6 * 2 * 3_600_000, t = poster.t - back;
        paint(g, d, low, {
          W: m.W, H: m.H, dpr: m.dpr,
          cam: { alt: mix(17, 90, k), S: Math.exp(mix(Math.log(2 * m.H), Math.log(m.disc.S), k)), cx: mix(m.W / 2, m.disc.cx, k), cy: mix(m.H * 0.5, m.disc.cy, k) },
          rot: frame({ t, lat: poster.lat, lon: poster.lon }), dot: mix(1.7 * m.dpr, m.mm, k), lines: clamp((s - STAND - 0.8) / 2.2), ground: 1, words: clamp((s - 0.6) / 0.8), look: LOOK.night, ink: false, bodies, bodyAlpha: 1,
        });
        box.current!.style.opacity = String(1 - clamp((s - end) / FADE));
        setStep(s < STAND ? 0 : s < STAND + TIP * 0.72 ? 1 : 2);
        setClock(hour.format(t));
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, () => live && onDone());
    return () => {
      live = false;
      cancelAnimationFrame(raf);
    };
  }, [poster, onDone]);

  const say = [`You, in ${poster.place}, on ${day}.`, "Now look straight up.", poster.design === "full" ? "Your poster is this sky, from edge to edge." : poster.design === "dome" ? "The horizon closes around you. The curve on your poster is its southern edge." : "The horizon closes around you. That circle is your poster."][step];
  return (
    <div ref={box} className="absolute inset-0 overflow-hidden bg-[#04060b] md:rounded-md">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden />
      <p className="absolute inset-x-6 bottom-7 text-balance text-center text-[clamp(1.05rem,2.2vw,1.5rem)] font-light text-fg" aria-live="polite">{say}</p>
      <p className="absolute left-5 top-5 text-sm tabular-nums text-fg-2" aria-hidden>{clock}</p>
      <button type="button" onClick={onDone} className="absolute right-4 top-3 h-10 rounded-full px-4 text-sm text-fg-2 transition hover:text-fg">Skip</button>
    </div>
  );
}

/** The sky turning inside the circle from one moment and place to another, the short way round. Lies on the paper itself. */
export function SkyTurn({ from, to, seconds = 1.75, onDone }: { from: Poster; to: Poster; seconds?: number; onDone: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), clip = useId();
  useEffect(() => {
    let raf = 0, live = true;
    const c = canvas.current!;
    load().then((d) => {
      if (!live) return;
      const day = 86_164_091, g = c.getContext("2d")!; // one turn of the sky, in ms
      let turn = ((((to.t - from.t) + ((to.lon - from.lon) / 360) * day) % day) + day) % day;
      if (turn > day / 2) turn -= day;
      const near = Math.abs(to.t - from.t) < day, bodies = near ? wanderers(to) : [], fade = near ? 0.6 : 0.12;
      let low: HTMLCanvasElement | null = null, start = 0;
      const tick = (now: number) => {
        if (!live) return;
        start ||= now;
        const s = (now - start) / 1000, k = ease(clamp((s - fade) / (seconds - fade - 0.45))), m = measure(c, to);
        if (s > seconds) return onDone();
        low ??= small(m.W, m.H);
        paint(g, d, low, {
          W: m.W, H: m.H, cam: m.disc, rot: frame({ t: from.t + turn * k, lat: mix(from.lat, to.lat, k), lon: from.lon }),
          dot: m.mm, lines: 1, ground: 0, words: 0, look: LOOK[discStyle(to)], ink: discStyle(to) === "paper", bodies, bodyAlpha: 1,
        });
        c.style.opacity = String(Math.min(clamp(s / fade), 1 - clamp((s - seconds + 0.4) / 0.4)));
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, () => live && onDone());
    return () => {
      live = false;
      cancelAnimationFrame(raf);
    };
  }, [from, to, seconds, onDone]);
  const { w, h } = SIZES[to.size], { R, cx, cy } = discOf(to);
  return (
    <>
      <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" style={{ opacity: 0 }} aria-hidden />
      {to.design === "bold" && (
        <svg viewBox={`0 0 ${w} ${h}`} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          <clipPath id={clip}><circle cx={cx} cy={cy} r={R} /></clipPath>
          <g clipPath={`url(#${clip})`}><BoldTitle p={to} fill={LOOK[discStyle(to)].text} /></g>
        </svg>
      )}
    </>
  );
}
