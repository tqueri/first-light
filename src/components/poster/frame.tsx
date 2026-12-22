/**
 * A poster as an object: bare or in its frame, with the shadow it throws. Everything is in real millimetres times --mm
 * (pixels per millimetre), so frames and shadows keep their proportions at any size. The light comes from the upper left.
 */
import { useId, type ReactNode } from "react";
import { SIZES, type FrameKey, type SizeKey } from "@/lib/poster";

/** Width of the frame's moulding: 3/4 in, the usual one for ready-made frames, so a 12 x 18 in poster measures 13.5 x 19.5 in outside. */
export const MOULD = 19;
export const mm = (n: number) => `calc(var(--mm) * ${n})`;
export const outer = (size: SizeKey, frame: FrameKey) => {
  const f = frame === "none" ? 0 : MOULD;
  return { w: SIZES[size].w + 2 * f, h: SIZES[size].h + 2 * f, f };
};

/** Both sides from edge to edge, frame included, in inches and centimetres. */
export function outside(size: SizeKey, frame: FrameKey) {
  const o = outer(size, frame), inch = (n: number) => +(n / 25.4).toFixed(1), cm = (n: number) => +(n / 10).toFixed(1);
  return { in: [inch(o.w), inch(o.h)], cm: [cm(o.w), cm(o.h)] };
}

/** Colour of the four sides (top, left, right, bottom) and of the edges that catch the light or lose it. */
const WOOD: Record<Exclude<FrameKey, "none">, { sides: [string, string, string, string]; hi: string; lo: string; grain: number }> = {
  black: { sides: ["#26282c", "#202226", "#17181b", "#121315"], hi: "#5b5f66", lo: "#050506", grain: 0.12 },
  oak: { sides: ["#d3ac7a", "#caa270", "#b98f5e", "#ad8455"], hi: "#ecd0a6", lo: "#7a5833", grain: 0.5 },
  white: { sides: ["#f7f5f0", "#f1eee8", "#e2ded6", "#d8d3ca"], hi: "#ffffff", lo: "#a9a397", grain: 0.05 },
};

/** A frame drawn as four mitred lengths of moulding. `crop` shows only the upper left corner. */
export function FrameArt({ w, h, frame, crop }: { w: number; h: number; frame: Exclude<FrameKey, "none">; crop?: number }) {
  const id = useId().replace(/[^\w]/g, "");
  const c = WOOD[frame], F = MOULD;
  const sides: [string, string, [number, number, number, number], boolean][] = [
    [`M0 0H${w}L${w - F} ${F}H${F}Z`, c.sides[0], [0, 0, 0, 1], true],
    [`M0 0L${F} ${F}V${h - F}L0 ${h}Z`, c.sides[1], [0, 0, 1, 0], false],
    [`M${w} 0V${h}L${w - F} ${h - F}V${F}Z`, c.sides[2], [1, 0, 0, 0], false],
    [`M0 ${h}L${F} ${h - F}H${w - F}L${w} ${h}Z`, c.sides[3], [0, 1, 0, 0], true],
  ];
  return (
    <svg viewBox={crop ? `0 0 ${crop} ${crop}` : `0 0 ${w} ${h}`} className="absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        {[["0.008 0.55", "h"], ["0.55 0.008", "v"]].map(([freq, k]) => (
          <filter key={k} id={`${id}${k}`} x="0" y="0" width="1" height="1">
            <feTurbulence type="fractalNoise" baseFrequency={freq} numOctaves="3" seed="7" />
            <feColorMatrix values={`0 0 0 0 .2  0 0 0 0 .11  0 0 0 0 .04  ${c.grain * 2.4} 0 0 0 ${-c.grain * 0.85}`} />
            <feComposite in2="SourceAlpha" operator="in" result="g" />
            <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="g" /></feMerge>
          </filter>
        ))}
        {sides.map(([, , [x1, y1, x2, y2]], i) => (
          <linearGradient key={i} id={`${id}s${i}`} x1={x1} y1={y1} x2={x2} y2={y2}>
            {/* outer edge, flat face, inner edge falling to the poster */}
            <stop offset="0" stopColor={i < 2 ? c.hi : c.lo} stopOpacity={0.9} />
            <stop offset="0.07" stopColor={i < 2 ? c.hi : c.lo} stopOpacity={0.25} />
            <stop offset="0.14" stopColor={c.hi} stopOpacity={0} />
            <stop offset="0.8" stopColor={c.lo} stopOpacity={0} />
            <stop offset="0.86" stopColor={i < 2 ? c.lo : c.hi} stopOpacity={0.4} />
            <stop offset="1" stopColor={i < 2 ? c.lo : c.hi} stopOpacity={i < 2 ? 0.85 : 0.45} />
          </linearGradient>
        ))}
      </defs>
      {sides.map(([d, fill, , across], i) => (
        <g key={i}>
          <path d={d} fill={fill} filter={`url(#${id}${across ? "h" : "v"})`} />
          <path d={d} fill={`url(#${id}s${i})`} />
        </g>
      ))}
      <path d={`M0 0L${F} ${F}M${w} 0L${w - F} ${F}M0 ${h}L${F} ${h - F}M${w} ${h}L${w - F} ${h - F}`} stroke={c.lo} strokeOpacity={0.55} strokeWidth={0.35} />
    </svg>
  );
}

/** Whatever is inside, framed or as a bare sheet, with the shadow it throws on the wall. */
export function Framed({ size, frame, sweep, children }: { size: SizeKey; frame: FrameKey; /** a glint runs over the glass when it appears */ sweep?: boolean; children: ReactNode }) {
  const { w, h, f } = outer(size, frame);
  // the shadow slides the other way when the frame turns (alive.tsx)
  const by = (n: number, v: "--tx" | "--ty", k: number) => `calc(var(--mm) * (${n} - var(${v}, 0) * ${k}))`;
  const shadow = frame === "none"
    ? `${mm(0.6)} ${mm(1)} ${mm(2)} rgb(0 0 0 / .32), ${mm(3)} ${mm(5)} ${mm(12)} rgb(0 0 0 / .2)`
    : `${mm(1.5)} ${mm(2)} ${mm(3)} rgb(0 0 0 / .45), ${by(7, "--tx", 9)} ${by(11, "--ty", 7)} ${mm(18)} rgb(0 0 0 / .32), ${by(18, "--tx", 24)} ${by(28, "--ty", 18)} ${mm(52)} rgb(0 0 0 / .28)`;
  return (
    <div className="relative shrink-0" style={{ width: mm(w), height: mm(h), boxShadow: shadow }}>
      {frame !== "none" && <FrameArt w={w} h={h} frame={frame} />}
      <div className="absolute overflow-hidden" style={{ inset: mm(f) }} data-sheet>
        {children}
        {frame !== "none" && (
          <>
            {/* the window reflected in the glass, then the moulding's shadow on the poster */}
            <div className="pointer-events-none absolute -inset-[45%]" style={{ background: "linear-gradient(118deg, transparent 31%, rgb(255 255 255 / .1) 31.3% 41%, transparent 41.3% 43.5%, rgb(255 255 255 / .06) 43.8% 47%, transparent 47.3%)", transform: "translateX(calc(var(--tx, 0) * 26% - 6%))" }} />
            {sweep && <div key={frame} className="glass-sweep pointer-events-none absolute -inset-[45%]" />}
            <div className="pointer-events-none absolute inset-0" style={{ boxShadow: `inset ${mm(3)} ${mm(4)} ${mm(7)} rgb(0 0 0 / .42), inset 0 0 ${mm(1.5)} rgb(0 0 0 / .5)` }} />
          </>
        )}
      </div>
    </div>
  );
}
