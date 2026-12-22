"use client";

/**
 * The "Atlas" design: the same sky as the simple one, dressed like a plate from an old star atlas. Everything on it is
 * true for that place and minute: the grid of the sky, the path of the Sun, the Moon through that week, and how long
 * the light of one star had travelled. In millimetres, like poster-svg.tsx, which loads the data and calls this.
 */
import { Body, Constellation, Illumination, MoonPhase, Observer } from "astronomy-engine";
import { useMemo } from "react";
import { areaOf, coords, discOf, ems, posterDate, type Poster, type StyleKey } from "@/lib/poster";
import { bvToRgb } from "@/lib/sky-math";
import { altAz, moonName, STAR_NAMES } from "@/lib/tonight";
import { SERIF, serif } from "./fonts";
import { flat, frame, LOOK, PLANETS, project, type SkyData } from "./poster-svg";

const D2R = Math.PI / 180;
export const n2 = (n: number) => n.toFixed(2);

/** Light-years, for near and well measured stars only (Hipparcos parallaxes). */
const LIGHT: Record<string, number> = { "Alpha Centauri": 4.4, Sirius: 8.6, Procyon: 11.5, Altair: 16.7, Vega: 25, Fomalhaut: 25.1, Pollux: 33.8, Arcturus: 36.7, Capella: 42.9 };

/** A four-pointed star around (0, 0). */
export const spark = (r: number, x = 0, y = 0) => `M${n2(x)} ${n2(y - r)}Q${n2(x)} ${n2(y)} ${n2(x + r)} ${n2(y)}Q${n2(x)} ${n2(y)} ${n2(x)} ${n2(y + r)}Q${n2(x)} ${n2(y)} ${n2(x - r)} ${n2(y)}Q${n2(x)} ${n2(y)} ${n2(x)} ${n2(y - r)}Z`;

/** The real Moon (NASA's map of it) lit as it was `phase` degrees after new Moon; south up below the equator. `night` is the colour of its dark part. */
export function paintMoon(src: ImageData, phase: number, south: boolean, px: number, ink: boolean, night = ink ? [38, 46, 80] : [26, 33, 58]): string {
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const g = c.getContext("2d")!, out = g.createImageData(px, px), { width: W, height: H, data } = src;
  const lx = Math.sin(phase * D2R), lz = -Math.cos(phase * D2R);
  for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
    let x = ((i + 0.5) / px) * 2 - 1, y = 1 - ((j + 0.5) / px) * 2;
    const q = x * x + y * y, o = (j * px + i) * 4;
    if (q > 1) continue;
    if (south) [x, y] = [-x, -y];
    const z = Math.sqrt(1 - q), lon = Math.atan2(x, z), lat = Math.asin(y);
    const s = (Math.min(H - 1, Math.floor((0.5 - lat / Math.PI) * H)) * W + (((Math.floor((lon / (2 * Math.PI) + 0.5) * W) % W) + W) % W)) * 4;
    // the edge between day and night is a little soft, as in a small telescope
    const day = Math.max(0, Math.min(1, (x * lx + z * lz) / 0.16 + 0.25)), v = Math.min(1, ((data[s] + data[s + 1] + data[s + 2]) / 765) * 1.75 + 0.12);
    const light = ink ? [244, 240, 228] : [250, 246, 234];
    for (let k = 0; k < 3; k++) out.data[o + k] = night[k] + (light[k] * v - night[k]) * day;
    out.data[o + 3] = 255 * Math.min(1, (1 - Math.sqrt(q)) * px * 0.5 + 0.15);
  }
  g.putImageData(out, 0, 0);
  return c.toDataURL("image/png");
}

type Projected = (ra: number, dec: number) => [number, number, number];
export type Bright = { x: number; y: number; size: number; color: string; mag: number };
/** The stars in mm around the zenith: the bright ones apart, with their colours; the rest as one path per size, none smaller than `least`. */
export function plotStars(sky: SkyData, at: Projected, R: number, look: { star: string; night: boolean }, scale = 1, least = 0) {
  const steps = new Map<number, string>(), bright: Bright[] = [];
  for (const [ra, dec, mag, bv] of sky.stars) {
    const [x, y, u] = at(ra, dec);
    if (u < 0) continue;
    const size = Math.round(Math.max(least, Math.max(0.16, 0.2 + Math.max(0, 5.6 - mag) ** 1.45 * 0.1) * scale) * 20) / 20;
    if (mag < 3.1) {
      const [red, green, blue] = bvToRgb(bv).map((v) => Math.round((v * 0.72 + 0.28) * 255));
      bright.push({ x: x * R, y: y * R, size, mag, color: look.night ? `rgb(${red} ${green} ${blue})` : look.star });
    } else {
      const s = n2(size), d = n2(size * 2);
      steps.set(size, `${steps.get(size) ?? ""}M${n2(x * R - size)} ${n2(y * R)}a${s} ${s} 0 1 0 ${d} 0a${s} ${s} 0 1 0 -${d} 0`);
    }
  }
  return { steps: [...steps], bright: bright.sort((a, b) => a.mag - b.mag) };
}
/** The constellations as one path that stops short of the stars. */
export function plotLines(sky: SkyData, at: Projected, R: number, gap = 1.7) {
  let d = "";
  for (const l of sky.lines) for (let k = 0; k + 3 < l.length; k += 2) {
    const a = at(l[k], l[k + 1]), b = at(l[k + 2], l[k + 3]);
    if (a[2] < -0.25 || b[2] < -0.25 || (a[2] < 0 && b[2] < 0)) continue;
    const dx = b[0] - a[0], dy = b[1] - a[1], cut = Math.min(0.3, gap / (Math.hypot(dx, dy) * R));
    d += `M${n2((a[0] + dx * cut) * R)} ${n2((a[1] + dy * cut) * R)}L${n2((b[0] - dx * cut) * R)} ${n2((b[1] - dy * cut) * R)}`;
  }
  return d;
}
/** The soft light around a bright star, as a gradient to define once. */
export const Halo = ({ id }: { id: string }) => <radialGradient id={id}><stop offset="0" stopColor="#fff" stopOpacity={0.5} /><stop offset="0.35" stopColor="#cfdcff" stopOpacity={0.16} /><stop offset="1" stopColor="#cfdcff" stopOpacity={0} /></radialGradient>;
export const BrightStars = ({ list, night, halo }: { list: Bright[]; night: boolean; halo: string }) => list.map((s) => (
  <g key={`${s.x}${s.y}`}>
    {night && s.mag < 2.2 && <circle cx={s.x} cy={s.y} r={s.size * 4.6} fill={`url(#${halo})`} />}
    {s.mag < 1.7 && <path d={spark(s.size * 3.5, s.x, s.y)} fill={s.color} />}
    <circle cx={s.x} cy={s.y} r={s.size * (s.mag < 1.7 ? 0.86 : 1)} fill={s.color} />
  </g>
));

export type Box = [number, number, number, number];
/** Does a box touch any of these? */
export const hits = (a: Box, list: Box[]) => list.some((b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]);

/** Everything on the map, placed in mm around the zenith; names take only free places. `look` is the colour of the disc. A design that cuts the disc or writes over it says so in `room`: no name goes under its `words` or out of `inside`, and each keeps `air` around it. */
export function useSkyMap(p: Poster, sky: SkyData | null, R: number, look: StyleKey, room: { words: Box[]; inside: Box; air: number } | null = null) {
  const { t, lat, lon } = p, c = LOOK[look], night = look === "night";
  return useMemo(() => {
    if (!sky) return null;
    const r = frame({ t, lat, lon }), at = (ra: number, dec: number) => project(r, ra, dec);
    // a curve on the sky, cut where it goes under the horizon
    const curve = (points: [number, number][]) => {
      let d = "", pen = false;
      for (const [ra, dec] of points) {
        const [x, y, u] = at(ra, dec);
        if (u < -0.06) pen = false;
        else {
          d += `${pen ? "L" : "M"}${n2(x * R)} ${n2(y * R)}`;
          pen = true;
        }
      }
      return d;
    };
    let grid = "";
    for (let dec = -60; dec <= 60; dec += 30) grid += curve(Array.from({ length: 121 }, (_, i) => [i * 3, dec]));
    for (let ra = 0; ra < 360; ra += 30) grid += curve(Array.from({ length: 57 }, (_, i) => [ra, -84 + i * 3]));

    // the ecliptic from its rising to its setting point, so that its label reads from left to right
    const ecl = Array.from({ length: 241 }, (_, i) => {
      const l = -i * 1.5 * D2R, e = 23.4393 * D2R;
      return at(Math.atan2(Math.sin(l) * Math.cos(e), Math.cos(l)) / D2R, Math.asin(Math.sin(l) * Math.sin(e)) / D2R);
    });
    const rise = ecl.findIndex((v, i) => v[2] >= 0 && ecl[(i + 239) % 240][2] < 0);
    let sun = "";
    const sunPoints: [number, number][] = [];
    for (let i = 0; i < 240 && rise >= 0; i++) {
      const v = ecl[(rise + i) % 240];
      if (v[2] < 0) break;
      sun += `${i ? "L" : "M"}${n2(v[0] * R)} ${n2(v[1] * R)}`;
      sunPoints.push([v[0] * R, v[1] * R]);
    }

    const { steps, bright } = plotStars(sky, at, R, { star: c.star, night }), lines = plotLines(sky, at, R);
    const air = room?.air ?? 0, within = (b: Box) => !room || (b[0] > room.inside[0] && b[1] > room.inside[1] && b[2] < room.inside[2] && b[3] < room.inside[3]);
    const taken: Box[] = [...(room?.words ?? []), ...bright.map((b): Box => [b.x - b.size - 0.4, b.y - b.size - 0.4, b.x + b.size + 0.4, b.y + b.size + 0.4])];

    const obs = new Observer(lat, lon, 0);
    const up = (body: Body) => {
      const h = altAz(obs, t, { body });
      return h.alt < 1 ? null : flat(h.alt, h.az).map((v) => v * R);
    };
    const dots = PLANETS.flatMap((body) => {
      const v = up(body);
      return v ? [{ body, x: v[0], y: v[1] }] : [];
    });
    const moonAt = up(Body.Moon);
    taken.push(...dots.map((d) => [d.x - 1.8, d.y - 1.8, d.x + 1.8, d.y + 1.8] as Box));
    if (moonAt) taken.push([moonAt[0] - 4.2, moonAt[1] - 4.2, moonAt[0] + 4.2, moonAt[1] + 4.2]);
    // what no other name may cover, even where the sky is crowded: the Moon, the planets and their names
    const solid = [...(room?.words ?? []), ...taken.slice(-(dots.length + (moonAt ? 1 : 0)) || taken.length)];

    // names take the first free place around their star, or stay away
    type Label = { name: string; x: number; y: number; anchor: "start" | "middle" | "end" };
    const place = (name: string, w: number, h: number, spots: [number, number, Label["anchor"]][]): Label[] => {
      for (const [x, y, anchor] of spots) {
        const x0 = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2, b: Box = [x0 - 0.5 - air, y - h * 0.78 - air, x0 + w + 0.5 + air, y + h * 0.24 + air];
        if (Math.max(...[[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map(([q, s]) => Math.hypot(q, s))) > R * 0.975 || !within(b) || hits(b, taken)) continue;
        taken.push(b);
        return [{ name, x, y, anchor }];
      }
      return [];
    };
    // a planet or the Moon keeps its name even among the stars, unless a design cuts it off or covers it
    const beside = (name: string, x: number, y: number, gap: number, w: number): Label[] => {
      if (!within([x, y, x, y])) return [];
      const out = gap * 0.75, spots: [number, number, Label["anchor"]][] = [[x + gap, y + 1.5, "start"], [x - gap, y + 1.5, "end"], [x, y - gap - 0.8, "middle"], [x, y + gap + 3.8, "middle"], [x + out, y - out - 0.6, "start"], [x - out, y - out - 0.6, "end"], [x + out, y + out + 3.4, "start"], [x - out, y + out + 3.4, "end"]];
      const free = place(name, w, 4.8, spots);
      if (free.length) {
        solid.push(taken.at(-1)!);
        return free;
      }
      // over small stars then: above it, or wherever nothing important is covered
      const above: [number, number, Label["anchor"]] = [x, y - gap - 0.8, "middle"], far = gap + 7;
      for (const [q, s, anchor] of [above, ...spots, [x + far, y + 1.5, "start"], [x - far, y + 1.5, "end"], [x, y - far, "middle"], [x, y + far + 3, "middle"]] as typeof spots) {
        const x0 = anchor === "start" ? q : anchor === "end" ? q - w : q - w / 2, b: Box = [x0, s - 4.2, x0 + w, s + 0.8];
        if (!within(b) || hits(b, solid)) continue;
        taken.push(b);
        solid.push(b);
        return [{ name, x: q, y: s, anchor }];
      }
      return [];
    };
    const planetNames = dots.flatMap((d) => beside(d.body, d.x, d.y, 2.6, d.body.length * 2.25));
    const moonName = moonAt ? beside("Moon", moonAt[0], moonAt[1], 5, 9.5) : [];
    // the name of the Sun's path goes where the path is free of planets, then keeps other names away
    const along: number[] = [];
    sunPoints.forEach((v, i) => along.push(i ? along[i - 1] + Math.hypot(v[0] - sunPoints[i - 1][0], v[1] - sunPoints[i - 1][1]) : 0));
    const whole = along.at(-1) ?? 0, under = (q: number) => sunPoints.filter((_, i) => along[i] > whole * q - 3 && along[i] < whole * q + 52).map(([x, y]) => [x - 2.6, y - 4, x + 2.6, y + 2] as Box);
    const sunAt = [0.09, 0.18, 0.27, 0.36, 0.45, 0.54, 0.63, 0.7].filter((q) => whole * q + 54 < whole).map((q) => ({ q, n: under(q).filter((b) => hits(b, taken)).length, cut: under(q).some((b) => !within(b)) })).filter((o) => !o.cut).sort((a, b) => a.n - b.n)[0]?.q ?? null;
    if (sunAt != null) taken.push(...under(sunAt));

    const starNames = STAR_NAMES.flatMap(([name, ra, dec]) => {
      const [x, y, u] = at(ra, dec), X = x * R, Y = y * R;
      return u < 0.05 ? [] : place(name, name.length * 1.95, 4.2, [[X + 3.4 + air, Y + 1.3, "start"], [X - 3.4 - air, Y + 1.3, "end"], [X, Y - 3.6, "middle"], [X, Y + 6, "middle"]]);
    });
    const names = !p.names ? [] : sky.labels.filter((l) => l[3] < 3).sort((a, b) => a[3] - b[3]).flatMap(([ra, dec, name]) => {
      const [x, y, u] = at(ra, dec), X = x * R, Y = y * R;
      return u < 0.08 ? [] : place(name, name.length * 3.25, 4.2, [0, 5, -5, 9, -9].flatMap((dy) => [0, 7, -7].map((dx) => [X + dx, Y + dy + 1.4, "middle"] as [number, number, "middle"])));
    });

    // what was straight above, and the light of the brightest near star that was up
    const over = Constellation((((Math.atan2(r[1][2], r[0][2]) / D2R + 360) % 360) / 15), Math.asin(r[2][2]) / D2R).name.replace("Bootes", "Boötes");
    const lit = STAR_NAMES.find(([name, ra, dec]) => LIGHT[name] && at(ra, dec)[2] > 0.2) ?? STAR_NAMES.find(([name, ra, dec]) => LIGHT[name] && at(ra, dec)[2] > 0);
    const left = lit && Math.floor(new Date(t).getUTCFullYear() + new Date(t).getUTCMonth() / 12 - LIGHT[lit[0]]);
    return { grid, sun, lines, steps, bright, dots, sunAt, moonAt, solar: planetNames, moonName, starNames, names, over, light: lit ? { star: lit[0], year: left! } : null };
  }, [sky, t, lat, lon, R, p.names, night, c.star, room]);
}

/** What useSkyMap() placed, to draw inside the clipped disc. `halo` is the id of a <Halo>, `face` the picture of the Moon. `bare` leaves out the thin lines of the grid and of the Sun's path, too fine for a card. */
export function SkyMap({ map, look, id, halo, face, bare }: { map: NonNullable<ReturnType<typeof useSkyMap>>; look: StyleKey; id: string; halo: string; face: string | null; bare?: boolean }) {
  const c = LOOK[look], night = look === "night";
  return (
    <>
      {!bare && <path d={map.grid} fill="none" stroke={c.line} strokeOpacity={night ? 0.3 : 0.28} strokeWidth={0.13} />}
      {!bare && <path id={`${id}e`} d={map.sun} fill="none" stroke={c.planet} strokeOpacity={0.85} strokeWidth={0.28} strokeDasharray="1.7 1.3" />}
      <path d={map.lines} fill="none" stroke={c.line} strokeOpacity={c.lineOpacity + 0.12} strokeWidth={0.3} strokeLinecap="round" />
      {map.steps.map(([size, d]) => <path key={size} d={d} fill={c.star} fillOpacity={size < 0.4 ? 0.75 : 1} />)}
      <BrightStars list={map.bright} night={night} halo={halo} />
      {!bare && map.sunAt != null && (
        <text fill={c.planet} stroke={c.disc} strokeWidth={0.9} strokeLinejoin="round" paintOrder="stroke" fontFamily={SERIF} fontWeight={600} fontSize={3.9} letterSpacing={0.9} dy={-1.3}>
          <textPath href={`#${id}e`} startOffset={`${map.sunAt * 100}%`}>PATH OF THE SUN</textPath>
        </text>
      )}
      <g stroke={c.disc} strokeWidth={0.8} strokeLinejoin="round" paintOrder="stroke">
        {map.names.map((l) => <text key={l.name} x={l.x} y={l.y} fill={c.names} fillOpacity={0.9} fontFamily={SERIF} fontWeight={500} fontSize={4.2} letterSpacing={0.75} textAnchor="middle">{l.name.toUpperCase()}</text>)}
        {map.starNames.map((l) => <text key={l.name} x={l.x} y={l.y} fill={c.text} fontFamily={SERIF} fontStyle="italic" fontWeight={600} fontSize={4.4} textAnchor={l.anchor}>{l.name}</text>)}
        {map.solar.map((l) => <text key={l.name} x={l.x} y={l.y} fill={c.planet} fontFamily={SERIF} fontStyle="italic" fontWeight={700} fontSize={5} textAnchor={l.anchor}>{l.name}</text>)}
        {map.moonName.map((l) => <text key={l.name} x={l.x} y={l.y} fill={c.text} fontFamily={SERIF} fontStyle="italic" fontWeight={700} fontSize={5} textAnchor={l.anchor}>{l.name}</text>)}
      </g>
      {map.moonAt && face && <image href={face} x={map.moonAt[0] - 3.8} y={map.moonAt[1] - 3.8} width={7.6} height={7.6} />}
      {map.dots.map((b) => <circle key={b.body} cx={b.x} cy={b.y} r={1.35} fill={c.planet} stroke={c.disc} strokeWidth={0.4} />)}
    </>
  );
}

export function Atlas({ p, sky, band, moon, id, print }: { p: Poster; sky: SkyData | null; band: string | null; moon: ImageData | null; id: string; print: boolean }) {
  const { t, lat, style, tz } = p;
  const { w: W, h: H } = areaOf(p), { R, cx, cy } = discOf(p);
  const c = LOOK[style], night = style === "night";

  const map = useSkyMap(p, sky, R, style);

  const moons = useMemo(() => {
    const day = new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric" });
    return [-3, -2, -1, 0, 1, 2, 3].map((k) => {
      const at = t + k * 86_400_000, phase = MoonPhase(new Date(at));
      return { k, day: day.format(at), phase, url: moon && paintMoon(moon, phase, lat < 0, print ? (k ? 260 : 420) : k ? 64 : 96, !night) };
    });
  }, [t, tz, lat, moon, night, print]);

  const now = moons[3], full = Math.round(Illumination(Body.Moon, new Date(t)).phase_fraction * 100), phaseName = moonName(now.phase);
  const facts = [
    ["Straight above", map?.over ?? ""],
    ["The Moon", /New|Full/.test(phaseName) ? phaseName : `${phaseName}, ${full}%`],
    ...(map?.light ? [[`The light of ${map.light.star}`, `left it in ${map.light.year < 1 ? `${1 - map.light.year} BC` : map.light.year}`]] : []),
  ];

  // from the bottom up, then from the ring down; the Moons take what is left between
  const fit = (s: string, max: number, room = 0.76) => Math.min(max, (W * room) / Math.max(1, ems(s) * 0.82));
  const webb = p.webb && `That day, the Webb telescope looked at ${p.webb}`;
  const base = webb ? H - 32.5 : H - 22, place = base - 46;
  const ring = cy + R + 12.8, title = ring + 28, start = p.note ? title + (p.title ? 21 : 4) : p.title ? title + 8 : ring + 4;
  const room = place - 13 - start, k = Math.max(0, Math.min(1.12, room / 25)), mid = start + room / 2 - 2 * k;

  const ticks = useMemo(() => {
    let fine = "", bold = "";
    for (let a = 0; a < 360; a += 2) {
      const x = -Math.sin(a * D2R), y = -Math.cos(a * D2R), to = R + (a % 30 ? (a % 10 ? 2.6 : 3.7) : 5), d = `M${n2(x * (R + 1.5))} ${n2(y * (R + 1.5))}L${n2(x * to)} ${n2(y * to)}`;
      if (a % 10) fine += d;
      else bold += d;
    }
    return { fine, bold };
  }, [R]);
  /** Around the ring, always readable: words below the middle turn the other way up. */
  const round = (a: number, r: number, size: number) => (a > 90 && a < 270 ? `rotate(${180 - a}) translate(0 ${n2(r + size * 0.34)})` : `rotate(${-a}) translate(0 ${n2(-r + size * 0.34)})`);
  const notch = (i: number, q: number) => `M${i + q} ${i}H${W - i - q}A${q} ${q} 0 0 0 ${W - i} ${i + q}V${H - i - q}A${q} ${q} 0 0 0 ${W - i - q} ${H - i}H${i + q}A${q} ${q} 0 0 0 ${i} ${H - i - q}V${i + q}A${q} ${q} 0 0 0 ${i + q} ${i}Z`;

  return (
    <g className={serif.variable}>
      <rect width={W} height={H} fill={c.page} />
      <g fill="none" stroke={c.ring}>
        <path d={notch(10, 8)} strokeWidth={0.45} />
        <path d={notch(12, 8.6)} strokeWidth={0.16} strokeOpacity={0.8} />
      </g>
      <path d={[[13, 13], [W - 13, 13], [13, H - 13], [W - 13, H - 13]].map(([x, y]) => spark(3, x, y)).join("")} fill={c.ring} />

      <g transform={`translate(${cx} ${cy})`}>
        <defs>
          <clipPath id={id}><circle r={R} /></clipPath>
          <Halo id={`${id}g`} />
        </defs>
        <circle r={R} fill={c.disc} />
        <g clipPath={`url(#${id})`}>
          {band && <image href={band} x={-R} y={-R} width={2 * R} height={2 * R} />}
          {map && <SkyMap map={map} look={style} id={id} halo={`${id}g`} face={now.url} />}
        </g>
        <g fill="none" stroke={c.ring}>
          <circle r={R} strokeWidth={0.6} />
          <circle r={R + 5.4} strokeWidth={0.16} />
          <circle r={R + 11.6} strokeWidth={0.16} />
          <circle r={R + 12.8} strokeWidth={0.5} />
          <path d={ticks.fine} strokeWidth={0.16} strokeOpacity={0.8} />
          <path d={ticks.bold} strokeWidth={0.3} />
        </g>
        <g fill={c.ring} textAnchor="middle">
          {Array.from({ length: 36 }, (_, i) => i * 10).filter((a) => a % 90).map((a) => <text key={a} transform={round(a, R + 8.5, 3.9)} fontFamily={SERIF} fontWeight={600} fontSize={3.9}>{a}</text>)}
          {([[0, "NORTH"], [90, "EAST"], [180, "SOUTH"], [270, "WEST"]] as const).map(([a, s]) => <text key={s} transform={round(a, R + 8.5, 5.2)} fontFamily={SERIF} fontWeight={600} fontSize={5.2} letterSpacing={1.3}>{s}</text>)}
          {[45, 135, 225, 315].map((a) => <path key={a} d={spark(1.7)} transform={`rotate(${-a}) translate(0 ${-(R + 8.5)})`} />)}
        </g>
      </g>

      <g textAnchor="middle" fontFamily={SERIF}>
        {p.title && <text x={cx} y={title} fill={c.text} fontSize={fit(p.title, 30)} fontWeight={500}>{p.title}</text>}
        {p.note && <text x={cx} y={p.title ? title + 17 : title - 6} fill={c.text} fontSize={fit(p.note, 12)} fontStyle="italic" fontWeight={500}>{p.note}</text>}

        {k > 0.45 && moons.map((m) => {
          const q = (m.k ? 5.9 - Math.abs(m.k) * 0.5 : 8.6) * k, x = cx + (m.k * 19 + Math.sign(m.k) * 3.5) * Math.max(0.8, k);
          return (
            <g key={m.k}>
              {m.url ? <image href={m.url} x={x - q} y={mid - q} width={2 * q} height={2 * q} opacity={m.k ? 0.85 : 1} /> : <circle cx={x} cy={mid} r={q} fill={c.soft} fillOpacity={0.2} />}
              <circle cx={x} cy={mid} r={m.k ? q : q + 1.5} fill="none" stroke={m.k ? c.soft : c.ring} strokeWidth={m.k ? 0.12 : 0.24} />
              {k > 0.8 && <text x={x} y={mid + 15 * k} fill={m.k ? c.soft : c.ring} fontSize={m.k ? 5 : 6} fontWeight={600}>{m.day}</text>}
            </g>
          );
        })}

        <text x={cx} y={place} fill={c.text} fontSize={fit(p.place, 17)} fontWeight={500}>{p.place}</text>
        <text x={cx} y={place + 11.5} fill={c.text} fontSize={9.6} fontWeight={500}>{posterDate(p)}</text>
        <text x={cx} y={place + 19.5} fill={c.soft} fontSize={6.8} fontWeight={500}>{coords(p)}</text>

        <path d={`M${W * 0.11} ${base - 18}H${cx - 5}M${cx + 5} ${base - 18}H${W * 0.89}`} stroke={c.ring} strokeWidth={0.18} />
        <path d={spark(2.4, cx, base - 18)} fill={c.ring} />
        {facts.map(([label, value], i) => {
          const x = facts.length === 3 ? W * [0.215, 0.5, 0.785][i] : W * [0.32, 0.68][i];
          return (
            <g key={label}>
              <text x={x} y={base - 8.6} fill={c.soft} fontSize={Math.min(5.4, (W * 0.26) / (ems(label) * 0.82))} fontStyle="italic" fontWeight={500}>{label}</text>
              <text x={x} y={base} fill={c.text} fontSize={Math.min(8.2, (W * 0.26) / (ems(value) * 0.82))} fontWeight={600}>{value}</text>
            </g>
          );
        })}
        {webb && <text x={cx} y={H - 20.5} fill={c.planet} fontSize={fit(webb, 6.4, 0.78)} fontStyle="italic" fontWeight={500}>{webb}</text>}
      </g>
    </g>
  );
}
