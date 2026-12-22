"use client";

/** The "Full sky" design: not a word, only what was above, from edge to edge. The zenith is the middle of the sheet. */
import { Body, MoonPhase, Observer } from "astronomy-engine";
import { useMemo } from "react";
import { discOf, SIZES, type Poster } from "@/lib/poster";
import { altAz } from "@/lib/tonight";
import { BrightStars, Halo, paintMoon, plotLines, plotStars, spark } from "./poster-atlas";
import { flat, frame, LOOK, PLANETS, project, type SkyData } from "./poster-svg";

/** The map is more than twice as large as on the other designs, so the stars grow too. */
const SCALE = 1.7;

export function FullSky({ p, sky, band, moon, id, print }: { p: Poster; sky: SkyData | null; band: string | null; moon: ImageData | null; id: string; print: boolean }) {
  const { t, lat, lon, style } = p, { w: W, h: H } = SIZES[p.size], { R, cx, cy } = discOf(p);
  const c = LOOK[style], night = style === "night";
  const map = useMemo(() => {
    if (!sky) return null;
    const r = frame({ t, lat, lon }), at = (ra: number, dec: number) => project(r, ra, dec), obs = new Observer(lat, lon, 0);
    const spot = (body: Body) => {
      const h = altAz(obs, t, { body });
      return h.alt < 1 ? null : flat(h.alt, h.az).map((v) => v * R);
    };
    return { ...plotStars(sky, at, R, { star: c.star, night }, SCALE), lines: plotLines(sky, at, R, 2.6), planets: PLANETS.map(spot).filter((x) => x !== null), moon: spot(Body.Moon) };
  }, [sky, t, lat, lon, R, c.star, night]);
  const face = useMemo(() => moon && paintMoon(moon, MoonPhase(new Date(t)), lat < 0, print ? 520 : 72, !night), [moon, t, lat, print, night]);

  return (
    <>
      <defs>
        <Halo id={`${id}g`} />
        <radialGradient id={`${id}a`} gradientUnits="userSpaceOnUse" cx={cx} cy={cy} r={R}>
          <stop offset="0" stopColor={night ? "#070b18" : c.page} />
          <stop offset="0.55" stopColor={night ? "#0a1124" : c.page} />
          <stop offset="1" stopColor={night ? "#1a2748" : "#efe8d8"} />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${id}a)`} />
      <g transform={`translate(${cx} ${cy})`}>
        {band && <image href={band} x={-R} y={-R} width={2 * R} height={2 * R} />}
        {map && (
          <>
            {p.names && <path d={map.lines} fill="none" stroke={c.line} strokeOpacity={c.lineOpacity} strokeWidth={0.36} strokeLinecap="round" />}
            {map.steps.map(([size, d]) => <path key={size} d={d} fill={c.star} fillOpacity={size < 0.6 ? 0.75 : 1} />)}
            <BrightStars list={map.bright} night={night} halo={`${id}g`} />
            {map.planets.map(([x, y]) => <path key={x} d={`${spark(5, x, y)}M${x - 1.5} ${y}a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0`} fill={c.planet} />)}
            {map.moon && face && <image href={face} x={map.moon[0] - 6.5} y={map.moon[1] - 6.5} width={13} height={13} />}
          </>
        )}
      </g>
    </>
  );
}
