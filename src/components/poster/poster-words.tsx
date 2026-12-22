"use client";

/** The designs where the words are part of the picture: across the edge of the sky, or on the ground under it. In millimetres, like poster-svg.tsx. */
import { Illumination, Body, MoonPhase } from "astronomy-engine";
import { useMemo, type ReactNode } from "react";
import { areaOf, boldLayout, breakTitle, coords, discOf, discStyle, dropOf, posterDate, serifEms, type Poster } from "@/lib/poster";
import { moonName } from "@/lib/tonight";
import { SERIF, serif } from "./fonts";
import { Halo, paintMoon, SkyMap, useSkyMap, type Box } from "./poster-atlas";
import { LOOK, type SkyData } from "./poster-svg";

const NONE: Box[] = [];
type Drawing = { p: Poster; sky: SkyData | null; band: string | null; moon: ImageData | null; id: string; print: boolean };

const useMoon = ({ p, moon, print }: Drawing, ink: boolean) => useMemo(() => moon && paintMoon(moon, MoonPhase(new Date(p.t)), p.lat < 0, print ? 420 : 96, ink), [moon, p.t, p.lat, print, ink]);

/** The sky in its circle; no name goes under the `words` or over the edge of the sheet. `children` are drawn over it, in the sheet's own coordinates, and end at its edge. */
function Disc({ d, ring, words = NONE, glow = 1, children }: { d: Drawing; ring?: string; words?: Box[]; glow?: number; children?: ReactNode }) {
  const { p, id } = d, { R, cx, cy } = discOf(p), { w, h } = areaOf(p), look = discStyle(p), small = p.on === "card";
  const room = useMemo(() => {
    const move = ([a, b, c, e]: Box): Box => [a - cx, b - cy, c - cx, e - cy];
    const edge = small ? 14 : 9;
    return { words: words.map(move), inside: move([edge, edge, w - edge, h - edge]), air: 0.8 };
  }, [words, cx, cy, w, h, small]);
  const map = useSkyMap(p, d.sky, R, look, room), face = useMoon(d, look === "paper");
  return (
    <g transform={`translate(${cx} ${cy})`}>
      <defs>
        <clipPath id={id}><circle r={R} /></clipPath>
        <Halo id={`${id}g`} />
      </defs>
      <circle r={R} fill={LOOK[look].disc} />
      <g clipPath={`url(#${id})`}>
        {d.band && <image href={d.band} x={-R} y={-R} width={2 * R} height={2 * R} opacity={glow} />}
        {map && <SkyMap map={map} look={look} id={id} halo={`${id}g`} face={face} bare={small} />}
        <g transform={`translate(${-cx} ${-cy})`}>{children}</g>
      </g>
      {ring && <circle r={R} fill="none" stroke={ring} strokeWidth={0.6} />}
    </g>
  );
}

/** The large title in one colour. Also laid over the turning sky (sky-view.tsx), which would hide it. */
export function BoldTitle({ p, fill }: { p: Poster; fill: string }) {
  const { lines, base, size, m } = boldLayout(p);
  return (
    <g className={serif.variable} fontFamily={SERIF} fill={fill} fontWeight={600} fontSize={size} letterSpacing={-size * 0.018}>
      {lines.map((l, i) => <text key={i} x={m - size * 0.03} y={base[i]}>{l}</text>)}
    </g>
  );
}

/** A title so large that it crosses the edge of the sky, and changes colour there. */
export function Bold(d: Drawing) {
  const { p, id } = d, { W, H, m, foot, size, base, cx, cy, R } = boldLayout(p), c = LOOK[p.style], sky = LOOK[discStyle(p)];
  const words = useMemo(() => {
    const at = boldLayout(p);
    return at.lines.map((l, i): Box => [at.m, at.base[i] - at.size * 0.7, at.m + serifEms(l) * at.size, at.base[i] + at.size * 0.1]);
  }, [p]);
  const face = useMoon(d, p.style === "paper"), when = new Date(p.t), phase = moonName(MoonPhase(when));
  const from = base[0] - size * 1.05, to = base[0] - size * 0.35;
  // the sky of a card comes closer to the corner where the Moon is
  const k = p.on === "card" ? 0.82 : 1;
  return (
    <g className={serif.variable} fontFamily={SERIF}>
      <defs>
        <linearGradient id={`${id}s`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={from} y2={to}><stop offset="0" stopColor={sky.disc} stopOpacity={0} /><stop offset="1" stopColor={sky.disc} stopOpacity={0.66} /></linearGradient>
      </defs>
      <rect width={W} height={H} fill={c.page} />
      {face && <image href={face} x={m} y={m} width={17 * k} height={17 * k} />}
      <text x={m + 21 * k} y={m + 7.6 * k} fill={c.text} fontSize={6.6 * k} fontWeight={600}>{phase}</text>
      <text x={m + 21 * k} y={m + 14.6 * k} fill={c.soft} fontSize={6.6 * k} fontWeight={500} fontStyle="italic">{/New|Full/.test(phase) ? "Moon that night" : `Moon, ${Math.round(Illumination(Body.Moon, when).phase_fraction * 100)}% lit`}</text>
      <BoldTitle p={p} fill={c.text} />
      <Disc d={d} words={words}>
        {/* the sky calms down under the letters */}
        <rect x={cx - R} y={from} width={2 * R} height={Math.max(0, cy + R - from)} fill={`url(#${id}s)`} />
        <BoldTitle p={p} fill={sky.text} />
      </Disc>
      <g fill={c.text} fontWeight={500}>
        {p.note && <text x={m} y={foot - 20} fontSize={Math.min(13, (W - 2 * m) / serifEms(p.note))} fontStyle="italic">{p.note}</text>}
        <path d={`M${m} ${foot - 12}H${W - m}`} stroke={c.text} strokeWidth={0.3} />
        {/* a card has no room for three of them side by side: the coordinates are on its back */}
        <text x={m} y={foot} fontSize={Math.min(9.4, (W * (p.on === "card" ? 0.4 : 0.3)) / serifEms(p.place))}>{p.place}</text>
        {p.on !== "card" && <text x={W * 0.49} y={foot} fontSize={9.4} textAnchor="middle">{coords(p)}</text>}
        <text x={W - m} y={foot} fontSize={9.4} textAnchor="end">{posterDate(p)}</text>
      </g>
    </g>
  );
}

/** A sky wider than the sheet, hanging from its top like the real one, with the words on the ground below. */
export function Dome(d: Drawing) {
  const { p, id } = d, { w: W, h: H } = areaOf(p), c = LOOK[p.style], { R, cx, cy } = discOf(p), r = R + 12, lead = 0.86, main = p.title || p.place;
  const { lines, size } = breakTitle(main, 2, W - 40, H * 0.2, W * 0.21, lead), drop = dropOf(lines.at(-1)!, size), line = `${p.place}  ·  ${posterDate(p)}  ·  ${coords(p)}`;
  // the words stand in the middle of the ground
  const tall = size * 0.66 + (lines.length - 1) * size * lead + drop + (p.note ? 14 : 0), first = (cy + r + 5 + H - 17) / 2 - tall / 2 + size * 0.66;
  return (
    <g className={serif.variable} fontFamily={SERIF}>
      <rect width={W} height={H} fill={c.page} />
      <Disc d={d} ring={c.ring} glow={0.82} />
      <path id={`${id}t`} d={`M${cx - r} ${cy}A${r} ${r} 0 0 0 ${cx + r} ${cy}`} fill="none" />
      <text fill={c.text} fontSize={Math.min(8.4, (W * 0.86) / (serifEms(line) + line.length * 0.07))} fontWeight={600} letterSpacing={0.6} textAnchor="middle"><textPath href={`#${id}t`} startOffset="50%">{line}</textPath></text>
      <g fill={c.text} fontWeight={500} textAnchor="middle">
        {lines.map((l, i) => <text key={i} x={cx} y={first + i * size * lead} fontSize={size}>{l}</text>)}
        {p.note && <text x={cx} y={first + (lines.length - 1) * size * lead + drop + 12} fontSize={Math.min(13, (W * 0.84) / serifEms(p.note))} fontStyle="italic">{p.note}</text>}
      </g>
    </g>
  );
}
