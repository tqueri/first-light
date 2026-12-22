"use client";

/**
 * The sky all around, for what a drawing is wrapped around. The horizon runs along the bottom and the night stands on
 * it, almost up to the zenith (Mercator's projection, which keeps the shapes of the constellations): turning the mug in
 * one's hands is turning on the spot under that sky. In millimetres, like poster-svg.tsx, which loads the data.
 */
import { Body, MoonPhase, Observer } from "astronomy-engine";
import { useMemo } from "react";
import { areaOf, breakTitle, coords, dropOf, facesOf, posterDate, serifEms, type Poster } from "@/lib/poster";
import { altAz, STAR_NAMES } from "@/lib/tonight";
import { SERIF, serif } from "./fonts";
import { landscape } from "./land";
import { BrightStars, Halo, hits, n2, paintMoon, plotStars, type Box } from "./poster-atlas";
import { frame, local, LOOK, PLANETS, type SkyData } from "./poster-svg";

const D2R = Math.PI / 180;
/** Colours on a white mug: the pale version has no background, so that no edge of a printed rectangle shows. */
const WEAR = {
  night: { sky: ["#060a16", "#0a1022", "#141d3a", "#2c3b68"], land: "#04060b", words: "#f3efe6", quiet: "#b9bdcb", marks: "#d9b36a" },
  paper: { sky: ["#ffffff", "#ffffff", "#ffffff", "#ffffff"], land: "#182040", words: "#ffffff", quiet: "#c9cde0", marks: "#e0b96f" },
} as const;

type Around = Pick<Poster, "on" | "lat" | "size">;
/** How the sky is spread over the drawing: `x` of a direction, `y` of a height. The south faces the holder, the north below the equator. */
export function spread(p: Around) {
  const { w: W, h: H } = areaOf(p), { front, ground: low } = facesOf(p), k = W / (2 * Math.PI), ground = H * low, face = p.lat < 0 ? 0 : 180;
  const turn = (az: number) => ((((az - face) / 360 + front) % 1) + 1) % 1;
  return { W, H, k, ground, face, front, x: (az: number) => W * turn(az), y: (alt: number) => ground - k * Math.asinh(Math.tan(Math.min(alt, 89.5) * D2R)) };
}
/** Which way (north, west, up) a point of the drawing looks, both sides from 0 to 1: for the picture of the Milky Way. */
export function lookAround(p: Around) {
  const { H, k, ground, face, front } = spread(p);
  return (x: number, y: number): [number, number, number] => {
    const az = ((x - front) * 360 + face) * D2R, alt = Math.atan(Math.sinh((ground - y * H) / k)), c = Math.cos(alt);
    return [c * Math.cos(az), -c * Math.sin(az), Math.sin(alt)];
  };
}

type Label = { name: string; x: number; y: number; anchor: "start" | "middle" | "end"; kind: "planet" | "moon" | "star" | "figure" };
/** How large things are drawn: the stars against those of a poster and the smallest of them, the letters of each kind of name, the Moon, how far a name stands from its star. */
export type Hand = {
  star: number; least: number; size: Record<Label["kind"], number>; moon: number; gap: number;
  /** how far from the ground the lowest names stay, and how low a planet may be in degrees */
  clear: number; low: number;
  /** nothing is cut by the edges of the drawing: what would be is left out */
  whole: boolean;
  /** the air takes the faint stars near the horizon, as it does */
  air: boolean;
};
/** By how many magnitudes a clear night dims what is at a height, given as its sine (the air mass of Kasten and Young). */
const dimmed = (u: number) => 0.24 * (1 / (u + 0.50572 * (Math.asin(u) / D2R + 6.07995) ** -1.6364) - 1);
const MUG: Hand = { star: 0.86, least: 0, size: { planet: 3.5, moon: 3.5, star: 3.1, figure: 2.5 }, moon: 2.7, gap: 1, clear: 6, low: 2, whole: false, air: false };

export function useAround(p: Poster, sky: SkyData | null, hand: Hand = MUG) {
  const { t, lat, lon, style } = p, night = style === "night", star = LOOK[style].star;
  return useMemo(() => {
    if (!sky) return null;
    const s = spread(p), { W, ground } = s, r = frame({ t, lat, lon });
    const spot = ([n, w, u]: [number, number, number]): [number, number] => [s.x(Math.atan2(-w, n) / D2R), s.y(Math.asin(Math.max(-1, Math.min(1, u))) / D2R)];
    const at = (ra: number, dec: number): [number, number, number] => {
      const v = local(r, ra, dec), [x, y] = spot(v);
      return [x, y, y < (hand.whole ? 1.5 : -3) ? -1 : v[2]];
    };
    /** A line through these points; where it leaves on one side it comes back on the other. */
    const thread = (points: [number, number][]) => {
      const run: [number, number][] = [];
      for (const [x, y] of points) run.push([run.length ? x + W * Math.round((run.at(-1)![0] - x) / W) : x, y]);
      const xs = run.map((v) => v[0]), lo = Math.min(...xs), hi = Math.max(...xs);
      return [0, W, -W].filter((o) => hi + o > 0 && lo + o < W).map((o) => run.map(([x, y], i) => `${i ? "L" : "M"}${n2(x + o)} ${n2(y)}`).join("")).join("");
    };

    const seen = hand.air ? { ...sky, stars: sky.stars.filter(([ra, dec, mag]) => {
      const u = local(r, ra, dec)[2];
      return u > 0 && mag + dimmed(u) < 6;
    }) } : sky;
    const { steps, bright: all } = plotStars(seen, at, 1, { star, night }, hand.star, hand.least);
    // where the drawing ends, a bright star moves in by a hair rather than being cut in two
    const bright = all.map((b) => {
      const reach = b.size * (b.mag < 1.7 ? 3.5 : 1) + 0.4;
      return { ...b, x: Math.max(reach, Math.min(W - reach, b.x)) };
    });
    let lines = "";
    for (const l of sky.lines) for (let i = 0; i + 3 < l.length; i += 2) {
      const a = local(r, l[i], l[i + 1]), b = local(r, l[i + 2], l[i + 3]);
      if (a[2] < 0 && b[2] < 0) continue;
      // along the sky rather than straight on the paper, and stopping short of the stars
      const long = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))), high = Math.max(a[2], b[2]);
      const cut = Math.min(0.3, 1.25 / ((s.k * long) / Math.max(0.12, Math.sqrt(1 - high * high))));
      const points = Array.from({ length: 9 }, (_, j) => {
        const q = cut + ((1 - 2 * cut) * j) / 8, v = [0, 1, 2].map((c) => a[c] * (1 - q) + b[c] * q), m = Math.hypot(v[0], v[1], v[2]);
        return spot([v[0] / m, v[1] / m, v[2] / m]);
      });
      if (hand.whole ? points.every(([x, y], j) => y > 2 && x > 1.5 && x < W - 1.5 && (!j || Math.abs(x - points[j - 1][0]) < W / 2)) : points.some((v) => v[1] > -4)) lines += thread(points);
    }

    // the path of the Sun among the stars, from where it rises to where it sets
    const sun = Array.from({ length: 241 }, (_, i) => {
      const q = -i * 1.5 * D2R, e = 23.4393 * D2R;
      return local(r, Math.atan2(Math.sin(q) * Math.cos(e), Math.cos(q)) / D2R, Math.asin(Math.sin(q) * Math.sin(e)) / D2R);
    });
    const rise = sun.findIndex((v, i) => v[2] >= 0 && sun[(i + 239) % 240][2] < 0), arc: [number, number][] = [];
    for (let i = 0; i < 240 && rise >= 0 && sun[(rise + i) % 240][2] >= 0; i++) arc.push(spot(sun[(rise + i) % 240]));

    const obs = new Observer(lat, lon, 0);
    const up = (body: Body, r: number) => {
      const h = altAz(obs, t, { body });
      return h.alt < hand.low ? null : ([Math.max(r, Math.min(W - r, s.x(h.az))), s.y(h.alt)] as [number, number]);
    };
    const planets = PLANETS.flatMap((body) => {
      const v = up(body, 1.6);
      return v && v[1] > 2 ? [{ body: String(body), x: v[0], y: v[1] }] : [];
    });
    const MOON = hand.moon, high = up(Body.Moon, MOON + 0.4), moon = high && high[1] > 3 ? high : null;

    // names take the first free place around their star, or stay away
    const taken: Box[] = [...bright.filter((b) => b.mag < 2.8).map((b): Box => [b.x - b.size - 0.5, b.y - b.size - 0.5, b.x + b.size + 0.5, b.y + b.size + 0.5]), ...planets.map((d): Box => [d.x - 1.6, d.y - 1.6, d.x + 1.6, d.y + 1.6])];
    if (moon) taken.push([moon[0] - MOON - 0.5, moon[1] - MOON - 0.5, moon[0] + MOON + 0.5, moon[1] + MOON + 0.5]);
    /** The Moon, the planets and the names already there: a planet's name may cross anything else, but is always there. */
    const solid = taken.slice(taken.length - planets.length - (moon ? 1 : 0));
    const labels: Label[] = [];
    const put = (kind: Label["kind"], name: string, x: number, y: number, gap: number) => {
      const size = hand.size[kind], w = serifEms(kind === "figure" ? name.toUpperCase() : name) * size * (kind === "figure" ? 1.24 : 1), low = size * 0.32;
      const around: [number, number, Label["anchor"]][] = kind === "figure"
        ? [0, 4, -4, 7, -7].flatMap((dy) => [0, 6, -6].map((dx): [number, number, "middle"] => [x + dx, y + dy + low, "middle"]))
        : [[x + gap, y + low, "start"], [x - gap, y + low, "end"], [x, y - gap - 0.3, "middle"], [x, y + gap + size * 0.75, "middle"],
          ...[1, 2.2, 3.6].flatMap((far): [number, number, "start" | "end"][] => [[x + gap * 0.6, y - gap * far, "start"], [x - gap * 0.6, y - gap * far, "end"], [x + gap * 0.6, y + gap * far + low, "start"], [x - gap * 0.6, y + gap * far + low, "end"]])];
      const main = kind === "planet" || kind === "moon";
      for (const busy of main ? [taken, solid] : [taken]) for (const [q, v, anchor] of kind === "star" ? around.slice(0, 8) : around) {
        const x0 = anchor === "start" ? q : anchor === "end" ? q - w : q - w / 2, b: Box = [x0 - 0.7, v - size * 0.8, x0 + w + 0.7, v + size * 0.3];
        if (b[0] < 3 || b[2] > W - 3 || b[1] < 3 || b[3] > ground - (main ? 1 : hand.clear) || hits(b, busy)) continue;
        taken.push(b);
        solid.push(b);
        labels.push({ name, x: q, y: v, anchor, kind });
        return;
      }
    };
    if (moon) put("moon", "Moon", moon[0], moon[1], MOON + 1.2);
    for (const d of planets) put("planet", d.body, d.x, d.y, 2.2 * hand.gap);
    for (const [name, ra, dec] of STAR_NAMES) {
      const [x, y, u] = at(ra, dec);
      if (u > 0) put("star", name, x, y, 2.6 * hand.gap);
    }
    if (p.names) for (const [ra, dec, name] of sky.labels.filter((l) => l[3] < 3).sort((a, b) => a[3] - b[3])) {
      const [x, y, u] = at(ra, dec);
      if (u > 0) put("figure", name, x, y, 0);
    }
    return { steps, bright, lines, sun: arc.length > 1 ? thread(arc) : "", planets, moon, labels };
  }, [sky, p, t, lat, lon, star, night, hand]);
}

export function Round({ p, sky, band, moon, id, print }: { p: Poster; sky: SkyData | null; band: string | null; moon: ImageData | null; id: string; print: boolean }) {
  const s = spread(p), { W, H, ground, front, face } = s, { back } = facesOf(p), c = LOOK[p.style], wear = WEAR[p.style], night = p.style === "night";
  const map = useAround(p, sky), { moon: MOON, size: SIZE } = MUG, land = useMemo(() => landscape(W, H, ground), [W, H, ground]);
  const disc = useMemo(() => moon && paintMoon(moon, MoonPhase(new Date(p.t)), p.lat < 0, print ? 300 : 90, !night), [moon, p.t, p.lat, print, night]);

  // the title stands on the ground in front of the holder; the place and the minute are on the other side
  const main = p.title || p.place, seen = W * 0.29, top = ground + 6.4, bottom = H - 3.2, lead = 0.86;
  const { lines, size } = breakTitle(main, 2, seen, bottom - top, 11.5, lead);
  const tall = size * 0.66 + (lines.length - 1) * size * lead + dropOf(lines.at(-1)!, size), first = (top + bottom) / 2 - tall / 2 + size * 0.66;
  const here = W * front, there = W * back, fit = (text: string, max: number) => Math.min(max, seen / serifEms(text));
  const edge = c.disc, halo = night ? "#0a1022" : "#ffffff";

  return (
    <g className={serif.variable} fontFamily={SERIF}>
      <defs>
        <Halo id={`${id}g`} />
        <linearGradient id={`${id}n`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={0} y2={ground}>
          {wear.sky.map((v, i) => <stop key={i} offset={[0, 0.45, 0.8, 1][i]} stopColor={v} />)}
        </linearGradient>
        <clipPath id={id}><rect width={W} height={H} /></clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect width={W} height={H} fill={`url(#${id}n)`} />
        {band && <image href={band} x={0} y={0} width={W} height={H} preserveAspectRatio="none" opacity={night ? 0.95 : 0.8} />}
        {map && (
          <>
            <path d={map.sun} fill="none" stroke={c.planet} strokeOpacity={0.8} strokeWidth={0.24} strokeDasharray="1.5 1.2" />
            <path d={map.lines} fill="none" stroke={c.line} strokeOpacity={c.lineOpacity + 0.1} strokeWidth={0.24} strokeLinecap="round" />
            {map.steps.map(([q, d]) => <path key={q} d={d} fill={c.star} fillOpacity={q < 0.35 ? 0.75 : 1} />)}
            <BrightStars list={map.bright} night={night} halo={`${id}g`} />
            {map.moon && disc && <image href={disc} x={map.moon[0] - MOON} y={map.moon[1] - MOON} width={2 * MOON} height={2 * MOON} />}
            {/* the Moon is drawn larger than it is: a planet beside it stays in sight */}
            {map.planets.map((d) => <circle key={d.body} cx={d.x} cy={d.y} r={1.1} fill={c.planet} stroke={edge} strokeWidth={0.3} />)}
            <g stroke={halo} strokeWidth={0.7} strokeLinejoin="round" paintOrder="stroke">
              {map.labels.map((l) => (
                <text key={l.kind + l.name} x={l.x} y={l.y} textAnchor={l.anchor} fontSize={SIZE[l.kind]} fontWeight={l.kind === "figure" ? 600 : 700} fontStyle={l.kind === "figure" ? undefined : "italic"} letterSpacing={l.kind === "figure" ? 0.45 : undefined} fill={l.kind === "planet" ? c.planet : l.kind === "figure" ? c.names : c.text}>{l.kind === "figure" ? l.name.toUpperCase() : l.name}</text>
              ))}
            </g>
          </>
        )}
        <path d={land} fill={wear.land} />
        <g textAnchor="middle" fontWeight={600}>
          {([[0, "N"], [90, "E"], [180, "S"], [270, "W"]] as const).map(([a, name]) => <text key={name} x={s.x(a)} y={ground + 3.4} fontSize={3} fill={wear.marks}>{name}</text>)}
          <g fill={wear.words}>
            {lines.map((l, i) => <text key={i} x={here} y={first + i * size * lead} fontSize={size}>{l}</text>)}
            {p.title && <text x={there} y={ground + 11.4} fontSize={fit(p.place, 6.4)}>{p.place}</text>}
            <text x={there} y={ground + (p.title ? 16 : 13.4)} fontSize={p.title ? 3.7 : 5}>{posterDate(p)}</text>
          </g>
          <text x={there} y={ground + (p.title ? 19.6 : 18)} fontSize={2.9} fill={wear.quiet}>{coords(p)}</text>
        </g>
        {!sky && <text x={s.x(face)} y={H * 0.4} fill={c.soft} fontSize={5} textAnchor="middle">Placing the stars…</text>}
      </g>
    </g>
  );
}
