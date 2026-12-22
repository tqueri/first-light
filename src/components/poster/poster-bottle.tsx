"use client";

/**
 * The sky all around a steel bottle, the same as around the mug (poster-round.tsx) but made for steel. Nothing is printed
 * behind it: the stars, the forest and the words stand on the bottle itself, so that no edge of a printed rectangle shows
 * under its neck or at its back, where a narrow strip stays bare. The printer has no half-transparent ink: what glows is
 * made of solid dots. Whatever has the colour of the bottle here is not printed at all (lib/print-file.ts), so painting
 * with it is how things are rubbed out.
 */
import { MoonPhase } from "astronomy-engine";
import { useMemo } from "react";
import { breakTitle, coords, dropOf, posterDate, serifEms, STEEL, type Poster } from "@/lib/poster";
import { SERIF, serif } from "./fonts";
import { woods } from "./land";
import { BrightStars, paintMoon } from "./poster-atlas";
import { lookAround, spread, useAround, type Hand } from "./poster-round";
import { frame, glowAt, LOOK, type SkyData } from "./poster-svg";
import { stipple, type Dots } from "./stipple";

const INK = {
  night: { milky: "#8c9cd2", glow: ["#4860b2", "#7f99e6", "#b7c8f8"], line: "#7288c2", names: "#b9c7ec", words: "#f6f2e9", quiet: "#c3c7d4", marks: "#e6bd6e", planet: "#f2c46d" },
  paper: { milky: "#9aa7cf", glow: ["#182040", "#182040", "#182040"], line: "#8893b7", names: "#3d4a78", words: "#182040", quiet: "#555b70", marks: "#a8691a", planet: "#a8691a" },
} as const;
/** Larger than on the mug: fine marks are the first to go on steel. */
const HAND: Hand = { star: 0.92, least: 0.2, size: { planet: 4.1, moon: 4.1, star: 3.6, figure: 2.9 }, moon: 3.3, gap: 1.2, clear: 9, low: 4, whole: true, air: true };
/** How much larger the forest is than on the mug, and how far from the seam it starts to get lower. */
const BIG = 1.6, ENDS = 26;
/** From 0 to 1, starting and ending gently. */
const ease = (n: number) => { const q = Math.max(0, Math.min(1, n)); return q * q * (3 - 2 * q); };

const Dotted = ({ list }: { list: Dots }) => list.map(({ d, path }) => <path key={d} d={path} strokeWidth={d} />);

export function Bottle({ p, sky, milky, moon, id, print }: { p: Poster; sky: SkyData | null; milky: ImageData | null; moon: ImageData | null; id: string; print: boolean }) {
  const { t, lat, lon, on, size: paper, style } = p, night = style === "night", ink = INK[style], steel = STEEL[style], c = LOOK[style];
  const s = spread(p), { W, H, ground, front, face } = s;
  const map = useAround(p, sky, HAND), forest = useMemo(() => woods(W, ground, BIG, ENDS), [W, ground]);
  const disc = useMemo(() => moon && paintMoon(moon, MoonPhase(new Date(t)), lat < 0, print ? 340 : 100, !night, night ? [0, 0, 0] : undefined), [moon, t, lat, print, night]);

  const band = useMemo(() => {
    if (!milky) return [];
    const at = glowAt(milky, frame({ t, lat, lon })), look = lookAround({ on, lat, size: paper });
    return stipple([1, 1.5, W - 1, ground], 0.78, 0.34, (x, y) => {
      // it ends before the drawing does, at the top and on both sides of the seam
      return Math.min(0.46, Math.max(0, (at(look(x / W, y / H)) - 0.07) * 0.95) ** 1.15) * ease(y / 18) * ease((Math.min(x, W - x) - 1) / 13);
    });
  }, [milky, t, lat, lon, on, paper, W, H, ground]);
  // on the black bottle the light behind the trees; on the white one the ground they stand on, which wears away downwards
  const glow = useMemo(() => {
    const deep = night ? 20 : 5.4, solid = night ? 0.3 : 0.12;
    const calm = (x: number) => ease((Math.min(x, W - x) - 2) / ENDS) * (night ? 0.5 + 0.5 * Math.cos((x / W - front) * Math.PI) ** 2 : 1);
    const box: [number, number, number, number] = night ? [1, ground - deep, W - 1, ground + 0.4] : [1, ground - 0.3, W - 1, ground + deep];
    return stipple(box, 0.56, 0.32, (x, y) => {
      const much = calm(x), far = Math.abs(y - ground) / (deep * (0.35 + 0.65 * much));
      return far >= 1 ? 0 : 1.36 * (1 - Math.max(0, far - solid) / (1 - solid)) ** 1.8 * Math.min(1, much * 1.5);
    });
  }, [night, W, ground, front]);

  // everything to read is in front, where one sees it at once: the back is where the drawing ends
  const here = W * front, seen = W * 0.255, lead = 0.98, marks = ground + (night ? 5 : 8.6), top = marks + (night ? 3.6 : 2.8), foot = H - 3.4;
  const fit = (text: string, max: number) => Math.min(max, seen / serifEms(text));
  const rows = [...(p.title ? [{ text: p.place, size: fit(p.place, 5.6), fill: ink.words }] : []), { text: posterDate(p), size: fit(posterDate(p), 4.2), fill: ink.words }, { text: coords(p), size: 3.4, fill: ink.quiet }];
  const under = 2.2 + rows.reduce((n, r) => n + r.size * 1.32, 0);
  const { lines, size } = breakTitle(p.title || p.place, 3, seen, foot - top - under, 15, lead, true);
  const tall = size * 0.68 + (lines.length - 1) * size * lead + dropOf(lines.at(-1)!, size);
  const first = top + (foot - top - under - tall) * 0.4 + size * 0.68, low = first + tall - size * 0.68 + 2.2;

  return (
    <g className={serif.variable} fontFamily={SERIF}>
      <defs>
        <linearGradient id={`${id}n`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={ground - 18} y2={ground - 1}>
          {ink.glow.map((v, i) => <stop key={i} offset={i / 2} stopColor={v} />)}
        </linearGradient>
        <clipPath id={id}><rect width={W} height={H} /></clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect width={W} height={H} fill={steel} />
        <g fill="none" stroke={ink.milky} strokeLinecap="round"><Dotted list={band} /></g>
        {/* lines and stars are cut out of the Milky Way first, with a little air around them */}
        {map && (
          <g strokeLinecap="round" stroke={steel}>
            <path d={map.sun} fill="none" strokeWidth={1.1} />
            <path d={map.lines} fill="none" strokeWidth={1} />
            {map.steps.map(([q, d]) => <path key={q} d={d} strokeWidth={0.56} />)}
            <g strokeWidth={0.6}><BrightStars list={map.bright} night={false} halo="" /></g>
          </g>
        )}
        {night && <g fill="none" stroke={`url(#${id}n)`} strokeLinecap="round"><Dotted list={glow} /></g>}
        {map && (
          <g strokeLinecap="round">
            <path d={map.sun} fill="none" stroke={ink.planet} strokeWidth={0.34} strokeDasharray="1.7 1.6" />
            <path d={map.lines} fill="none" stroke={ink.line} strokeWidth={0.32} />
            {map.steps.map(([q, d]) => <path key={q} d={d} fill={c.star} />)}
            <BrightStars list={map.bright} night={false} halo="" />
          </g>
        )}
        <rect y={ground - 0.2} width={W} height={H - ground + 0.2} fill={steel} />
        {!night && <g fill="none" stroke={ink.words} strokeLinecap="round"><Dotted list={glow} /></g>}
        <path d={forest} fill={night ? steel : ink.words} />
        {map && (
          <>
            {map.moon && <circle cx={map.moon[0]} cy={map.moon[1]} r={HAND.moon + 0.2} fill={steel} stroke={night ? "none" : ink.words} strokeWidth={0.3} />}
            {map.moon && disc && <image href={disc} x={map.moon[0] - HAND.moon} y={map.moon[1] - HAND.moon} width={2 * HAND.moon} height={2 * HAND.moon} />}
            {map.planets.map((d) => <circle key={d.body} cx={d.x} cy={d.y} r={1.35} fill={ink.planet} stroke={steel} strokeWidth={0.5} />)}
            <g stroke={steel} strokeWidth={0.9} strokeLinejoin="round" paintOrder="stroke">
              {map.labels.map((l) => (
                <text key={l.kind + l.name} x={l.x} y={l.y} textAnchor={l.anchor} fontSize={HAND.size[l.kind]} fontWeight={700} fontStyle={l.kind === "figure" ? undefined : "italic"} letterSpacing={l.kind === "figure" ? 0.5 : undefined} fill={l.kind === "planet" || l.kind === "moon" ? ink.planet : l.kind === "figure" ? ink.names : ink.words}>{l.kind === "figure" ? l.name.toUpperCase() : l.name}</text>
              ))}
            </g>
          </>
        )}
        <g textAnchor="middle" fontWeight={700}>
          {["N", "NE", "E", "SE", "S", "SW", "W", "NW"].map((name, i) => <text key={name} x={Math.max(4, Math.min(W - 4, s.x(i * 45)))} y={marks} fontSize={i % 2 ? 2.9 : 3.8} fill={ink.marks}>{name}</text>)}
          <g fill={ink.words}>{lines.map((l, i) => <text key={i} x={here} y={first + i * size * lead} fontSize={size}>{l}</text>)}</g>
          {rows.map((r, i) => <text key={i} x={here} y={low + rows.slice(0, i).reduce((n, v) => n + v.size * 1.34, 0) + r.size} fontSize={r.size} fill={r.fill}>{r.text}</text>)}
        </g>
        {!sky && <text x={s.x(face)} y={H * 0.4} fill={ink.quiet} fontSize={5} textAnchor="middle">Placing the stars…</text>}
      </g>
    </g>
  );
}
