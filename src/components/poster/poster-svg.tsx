"use client";

/**
 * The poster itself, drawn in millimetres: the "Simple" design here, the others in poster-atlas.tsx,
 * poster-words.tsx and poster-full.tsx. Everything is vector except the Milky Way's glow, so the same component is
 * the preview, the cart thumbnail and the print file. The map shows the whole sky overhead: the zenith in the centre,
 * the horizon at the rim, north up and east on the left, as when lying on your back.
 */
import { Body, Illumination, Observer, Rotation_EQJ_HOR } from "astronomy-engine";
import { useEffect, useId, useMemo, useState } from "react";
import { areaOf, coords, discOf, discStyle, ems, frontOf, goesAround, posterDate, productName, type Poster } from "@/lib/poster";
import { raDecToVec } from "@/lib/sky-math";
import { altAz } from "@/lib/tonight";
import { SERIF, serif } from "./fonts";
import { Atlas } from "./poster-atlas";
import { Bottle } from "./poster-bottle";
import { FullSky } from "./poster-full";
import { lookAround, Round } from "./poster-round";
import { Bold, Dome } from "./poster-words";

const D2R = Math.PI / 180;
export type SkyData = { stars: number[][]; lines: number[][]; labels: [number, number, string, number][] };

let cache: Promise<SkyData> | null = null;
export function loadSky(): Promise<SkyData> {
  const get = (u: string) => fetch(u).then((r) => (r.ok ? r.json() : Promise.reject(new Error(u))));
  cache ??= Promise.all([get("/sky/stars.json"), get("/sky/constellations.json")]).then(([stars, c]) => ({ stars, lines: c.lines, labels: c.labels }));
  cache.catch(() => (cache = null));
  return cache;
}
const pictures = new Map<string, Promise<ImageData>>();
function loadPicture(url: string): Promise<ImageData> {
  const known = pictures.get(url);
  if (known) return known;
  const made = new Promise<ImageData>((ok, no) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(img, 0, 0);
      ok(g.getImageData(0, 0, c.width, c.height));
    };
    img.onerror = () => no(new Error(`${url} could not be loaded.`));
    img.src = url;
  });
  pictures.set(url, made);
  made.catch(() => pictures.delete(url));
  return made;
}
/** The Milky Way, and NASA's map of the Moon. */
const loadGlow = () => loadPicture("/scale/sky-4k.webp"), loadMoon = () => loadPicture("/scale/moon-2k.webp");

/** J2000 directions to the local (north, west, up) frame, and back with the transpose. */
export function frame(p: Pick<Poster, "t" | "lat" | "lon">) {
  return Rotation_EQJ_HOR(new Date(p.t), new Observer(p.lat, p.lon, 0)).rot;
}
/** Where a star is from there: north, west, up. */
export function local(r: number[][], ra: number, dec: number): [number, number, number] {
  const v = raDecToVec(ra, dec), x = v[0], y = -v[2], z = v[1];
  return [r[0][0] * x + r[1][0] * y + r[2][0] * z, r[0][1] * x + r[1][1] * y + r[2][1] * z, r[0][2] * x + r[1][2] * y + r[2][2] * z];
}
/** Stereographic, horizon at radius 1: keeps the shapes of the constellations. x right (west), y down (south). */
export function project(r: number[][], ra: number, dec: number): [number, number, number] {
  const [n, w, u] = local(r, ra, dec), k = 1 / (1 + Math.max(u, -0.7));
  return [w * k, -n * k, u];
}
export const flat = (alt: number, az: number): [number, number] => {
  const k = Math.tan(((90 - Math.max(alt, -60)) / 2) * D2R);
  return [-Math.sin(az * D2R) * k, -Math.cos(az * D2R) * k];
};

/** Which way (north, west, up) a point of the round map looks, both sides of its square from 0 to 1. */
function lookUp(x: number, y: number): [number, number, number] | null {
  const X = x * 2 - 1, Y = y * 2 - 1, q = X * X + Y * Y, u = (1 - q) / (1 + q);
  return q > 1.01 ? null : [-Y * (1 + u), X * (1 + u), u];
}
/** How bright the Milky Way is where one looks (north, west, up), from 0 to 1. */
export function glowAt(src: ImageData, r: number[][]): (look: [number, number, number]) => number {
  const { width: W, height: H, data } = src;
  const at = (i: number, j: number) => {
    const o = (Math.max(0, Math.min(H - 1, j)) * W + ((i % W) + W) % W) * 4;
    return (data[o] + data[o + 1] + data[o + 2]) / 765;
  };
  return ([n, w, u]) => {
    const x = r[0][0] * n + r[0][1] * w + r[0][2] * u, y = r[1][0] * n + r[1][1] * w + r[1][2] * u, z = r[2][0] * n + r[2][1] * w + r[2][2] * u;
    const a = (((Math.atan2(y, x) / (2 * Math.PI)) % 1) + 1) % 1 * W - 0.5, b = (0.5 - Math.asin(Math.max(-1, Math.min(1, z))) / Math.PI) * H - 0.5;
    const i0 = Math.floor(a), j0 = Math.floor(b), fx = a - i0, fy = b - j0;
    return (at(i0, j0) * (1 - fx) + at(i0 + 1, j0) * fx) * (1 - fy) + (at(i0, j0 + 1) * (1 - fx) + at(i0 + 1, j0 + 1) * fx) * fy;
  };
}
/** The Milky Way under the map, as a picture `pw` by `ph` pixels with a transparent background. */
function paintGlow(src: ImageData, r: number[][], pw: number, ph: number, ink: boolean, look: (x: number, y: number) => [number, number, number] | null): string {
  const c = document.createElement("canvas");
  c.width = pw;
  c.height = ph;
  const g = c.getContext("2d")!, out = g.createImageData(pw, ph), bright = glowAt(src, r);
  for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) {
    const v = look((i + 0.5) / pw, (j + 0.5) / ph);
    if (!v || v[2] < -0.1) continue;
    const l = bright(v), o = (j * pw + i) * 4;
    out.data[o] = ink ? 38 : 214;
    out.data[o + 1] = ink ? 52 : 222;
    out.data[o + 2] = ink ? 92 : 255;
    out.data[o + 3] = Math.min(255, l * (ink ? 170 : 215));
  }
  g.putImageData(out, 0, 0);
  return c.toDataURL("image/png");
}

export const LOOK = {
  night: { page: "#070a14", disc: "#0b1022", star: "#ffffff", line: "#7f95c9", lineOpacity: 0.55, ring: "#d9b36a", text: "#f3efe6", soft: "#a9adbd", planet: "#f2c46d", names: "#b9c7ec" },
  paper: { page: "#fbf8f1", disc: "#fbf8f1", star: "#182040", line: "#5a6a9a", lineOpacity: 0.5, ring: "#182040", text: "#182040", soft: "#5d6275", planet: "#a8691a", names: "#3d4a78" },
} as const;

export const PLANETS = [Body.Mercury, Body.Venus, Body.Mars, Body.Jupiter, Body.Saturn];

const RICH = { atlas: Atlas, bold: Bold, dome: Dome, full: FullSky, round: Round };
/** Width of the Milky Way's picture, on the page and in print: larger where the sky is. */
const GLOW = { bold: [760, 2400], atlas: [640, 2200], dome: [860, 2800], full: [1000, 3200], simple: [640, 2200], round: [1100, 2700] };

export function PosterSvg({ poster, print = false, className, onReady }: { poster: Poster; print?: boolean; className?: string; onReady?: () => void }) {
  const p = useMemo(() => frontOf(poster), [poster]);
  const [sky, setSky] = useState<SkyData | null>(null);
  const [failed, setFailed] = useState(false);
  const [band, setBand] = useState<{ key: string; url: string } | null>(null);
  const [moon, setMoon] = useState<ImageData | null>(null);
  const [milky, setMilky] = useState<ImageData | null>(null);
  const { t, lat, lon, style, on, size } = p, id = `poster${useId().replace(/\W/g, "")}`;
  const steel = p.on === "bottle", design = goesAround(p.on) ? "round" : p.design, { w: W, h: H } = areaOf(p);
  const key = `${t},${lat},${lon},${style},${p.on},${p.design}`, rich = design !== "simple", ink = discStyle(p) === "paper", px = GLOW[design][print ? 1 : 0];

  useEffect(() => {
    let live = true;
    loadSky().then((d) => live && setSky(d), () => live && setFailed(true));
    if (rich) loadMoon().then((d) => live && setMoon(d), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [rich]);
  useEffect(() => {
    if (!steel) return;
    let live = true;
    loadGlow().then((d) => live && setMilky(d), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [steel]);
  useEffect(() => {
    // the bottle's drawing makes its own out of dots
    if (steel) return;
    let live = true;
    // waits a moment, so that dragging through times stays smooth
    const id = setTimeout(() => {
      loadGlow().then((src) => {
        if (live) setBand({ key, url: paintGlow(src, frame({ t, lat, lon }), px, design === "round" ? Math.round((px * H) / W) : px, ink, design === "round" ? lookAround({ on, lat, size }) : lookUp) });
      }, () => live && setFailed(true));
    }, print ? 0 : 120);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [key, t, lat, lon, ink, print, px, design, W, H, on, size, steel]);
  const ready = !!sky && (steel ? !!milky : band?.key === key) && (!rich || !!moon);
  useEffect(() => {
    if (ready) onReady?.();
  }, [ready, onReady]);

  const { R, cx, cy } = discOf(p);
  const c = LOOK[style];

  const map = useMemo(() => {
    if (!sky || rich) return null;
    const r = frame({ t, lat, lon });
    const f = (n: number) => (n * R).toFixed(2);
    // one path per brightness step keeps the file small and quick to print
    const steps = new Map<number, string>();
    for (const [ra, dec, mag] of sky.stars) {
      const [x, y, u] = project(r, ra, dec);
      if (u < 0) continue;
      const size = Math.round(Math.max(0.16, 0.2 + Math.max(0, 5.6 - mag) ** 1.45 * 0.105) * 20) / 20;
      const s = size.toFixed(2), d = (size * 2).toFixed(2);
      steps.set(size, `${steps.get(size) ?? ""}M${(x * R - size).toFixed(2)} ${f(y)}a${s} ${s} 0 1 0 ${d} 0a${s} ${s} 0 1 0 -${d} 0`);
    }
    let lines = "";
    for (const l of sky.lines) for (let k = 0; k + 3 < l.length; k += 2) {
      const a = project(r, l[k], l[k + 1]), b = project(r, l[k + 2], l[k + 3]);
      if (a[2] < -0.25 || b[2] < -0.25 || (a[2] < 0 && b[2] < 0)) continue;
      // stop short of the stars
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) * R, cut = Math.min(0.3, 1.5 / len);
      lines += `M${f(a[0] + dx * cut)} ${f(a[1] + dy * cut)}L${f(b[0] - dx * cut)} ${f(b[1] - dy * cut)}`;
    }
    const bright = sky.stars.filter((s) => s[2] < 3).map((s) => project(r, s[0], s[1])).filter((v) => v[2] > 0).map(([x, y]) => [x * R, y * R]);
    const labels = sky.labels.flatMap(([ra, dec, name, rank]) => {
      const [x, y, u] = project(r, ra, dec);
      if (u < 0.12 || rank > 2 || Math.hypot(x, y) > 0.88) return [];
      // a name moves up or down until no bright star is under it (letters are about 2.4 mm wide, the text sits on y)
      const half = name.length * 1.2 + 1.5;
      const free = (dy: number) => !bright.some(([sx, sy]) => Math.abs(sx - x * R) < half && Math.abs(sy - (y * R + dy - 1)) < 2.6);
      return [{ name, x: x * R, y: y * R + ([0, 4.5, -4.5, 8, -8].find(free) ?? 0) }];
    });
    const obs = new Observer(lat, lon, 0);
    const planets = PLANETS.flatMap((body) => {
      const h = altAz(obs, t, { body });
      if (h.alt < 1) return [];
      const [x, y] = flat(h.alt, h.az);
      return [{ body, x: x * R, y: y * R }];
    });
    const m = altAz(obs, t, { body: Body.Moon }), s = altAz(obs, t, { body: Body.Sun });
    let moon = null;
    if (m.alt > 1) {
      const [x, y] = flat(m.alt, m.az), [sx, sy] = flat(s.alt, s.az);
      const lit = Illumination(Body.Moon, new Date(t)).phase_fraction, q = R * 0.026;
      moon = {
        x: x * R, y: y * R, q, turn: Math.atan2(sy - y, sx - x) / D2R,
        // the lit half on the Sun's side, closed by the terminator
        path: `M0 ${-q}A${q} ${q} 0 0 1 0 ${q}A${Math.abs(1 - 2 * lit) * q} ${q} 0 0 ${lit < 0.5 ? 0 : 1} 0 ${-q}Z`,
      };
    }
    return { steps: [...steps], lines, labels, planets, moon };
  }, [sky, rich, t, lat, lon, R]);

  // sizes for reading from across a room; a long text shrinks until it fits
  const fit = (s: string, max: number) => Math.min(max, (W * 0.84) / Math.max(1, ems(s) * 0.82));
  const titleSize = fit(p.title, 31), noteSize = fit(p.note, 12.5);
  const webbLine = p.webb && `That day, the Webb telescope looked at ${p.webb}`;
  const top = cy + R + 34, foot = H - (webbLine ? 38 : 25);
  const caption = `${productName(p)}. The sky over ${p.place} on ${posterDate(p)}`;

  const missing = <text x={cx} y={cy} fill={c.soft} fontSize={5} textAnchor="middle">{failed ? "The stars could not be loaded. Reload the page." : "Placing the stars…"}</text>;
  if (design !== "simple") {
    const Rich = RICH[design];
    return (
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio={print ? "xMidYMid slice" : undefined} role="img" aria-label={caption} className={className} style={{ fontFamily: "var(--font-geist), sans-serif", display: "block" }}>
        {steel ? <Bottle p={p} sky={sky} milky={milky} moon={moon} id={id} print={print} /> : <Rich p={p} sky={sky} band={band?.key === key ? band.url : null} moon={moon} id={id} print={print} />}
        {!sky && missing}
      </svg>
    );
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio={print ? "xMidYMid slice" : undefined} role="img" aria-label={caption} className={className} style={{ fontFamily: "var(--font-geist), sans-serif", display: "block" }}>
      <rect width={W} height={H} fill={c.page} />
      <g transform={`translate(${cx} ${cy})`}>
        <clipPath id={id}><circle r={R} /></clipPath>
        <circle r={R} fill={c.disc} />
        <g clipPath={`url(#${id})`}>
          {band?.key === key && <image href={band.url} x={-R} y={-R} width={2 * R} height={2 * R} />}
          {map && (
            <>
              <path d={map.lines} stroke={c.line} strokeOpacity={c.lineOpacity} strokeWidth={0.28} fill="none" strokeLinecap="round" />
              {map.steps.map(([size, d]) => <path key={size} d={d} fill={c.star} fillOpacity={size < 0.4 ? 0.75 : 1} />)}
              {p.names && map.labels.map((l) => (
                <text key={l.name} x={l.x} y={l.y} fill={c.names} stroke={c.disc} strokeWidth={0.8} strokeLinejoin="round" paintOrder="stroke" fontSize={2.8} letterSpacing={0.35} textAnchor="middle">{l.name.toUpperCase()}</text>
              ))}
              {map.planets.map((b) => (
                <g key={b.body} transform={`translate(${b.x} ${b.y})`} fill={c.planet}>
                  <circle r={1.15} />
                  {/* near the right edge the name goes to the left, or the circle would cut it */}
                  {Math.hypot(b.x + 3 + b.body.length * 2.5, b.y) < R - 1 ? <text x={2.4} y={1.3} fontSize={4.2}>{b.body}</text> : <text x={-2.4} y={1.3} fontSize={4.2} textAnchor="end">{b.body}</text>}
                </g>
              ))}
              {map.moon && (
                <g transform={`translate(${map.moon.x} ${map.moon.y}) rotate(${map.moon.turn})`}>
                  <circle r={map.moon.q} fill={style === "night" ? "#1b2238" : "#d9d5ca"} stroke={c.star} strokeOpacity={0.5} strokeWidth={0.15} />
                  <path d={map.moon.path} fill={style === "night" ? "#f6f1e4" : "#ffffff"} stroke={style === "night" ? "none" : c.star} strokeWidth={0.2} />
                </g>
              )}
            </>
          )}
        </g>
        <circle r={R} fill="none" stroke={c.ring} strokeWidth={0.45} />
        <circle r={R + 6.5} fill="none" stroke={c.ring} strokeOpacity={0.55} strokeWidth={0.2} />
        {[["N", 0, -1], ["E", -1, 0], ["S", 0, 1], ["W", 1, 0]].map(([n, x, y]) => (
          <text key={n} x={Number(x) * (R + 3.3)} y={Number(y) * (R + 3.3) + 1.5} fill={c.ring} fontSize={4.2} textAnchor="middle">{n}</text>
        ))}
      </g>
      <g textAnchor="middle" className={serif.variable} style={{ fontFamily: SERIF }} fontWeight={500}>
        {p.title && <text x={cx} y={top} fill={c.text} fontSize={titleSize} >{p.title}</text>}
        {p.note && <text x={cx} y={p.title ? top + 20.5 : top} fill={c.text} fontSize={noteSize} fontStyle="italic">{p.note}</text>}
        <text x={cx} y={foot - 27} fill={c.text} fontSize={fit(p.place, 17)}>{p.place}</text>
        <text x={cx} y={foot - 12.5} fill={c.soft} fontSize={11.4}>{posterDate(p)}</text>
        <text x={cx} y={foot} fill={c.soft} fontSize={8.6}>{coords(p)}</text>
        {webbLine && <text x={cx} y={H - 21} fill={c.planet} fontSize={fit(webbLine, 8)} fontStyle="italic">{webbLine}</text>}
      </g>
      {!map && missing}
    </svg>
  );
}
