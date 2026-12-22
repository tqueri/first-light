"use client";

/** The framed poster on a lit wall: the pictures of the shop's gallery. Sizes are in millimetres, see frame.tsx. */
import { useId, type CSSProperties, type ReactNode } from "react";
import { areaOf, discOf, discStyle, type DesignKey, type FrameKey, type Poster, type SizeKey, type StyleKey } from "@/lib/poster";
import { Alive } from "./alive";
import { Framed, mm, outer, outside } from "./frame";
import { PosterPreview } from "./poster-preview";
import { Room, type RoomKey } from "./room";

/** A poster reduced to its idea, for thumbnails and swatches. */
export function PosterIdea({ style, design, size = "12x18" }: { style: StyleKey; design: DesignKey; size?: SizeKey }) {
  const { w, h } = areaOf({ size, on: "poster" }), dark = style === "night";
  const ink = dark ? "#e9e6dd" : "#182040", ring = dark ? "#d9b36a" : ink, { R, cx, cy } = discOf({ design, size, on: "poster" }), rich = design === "atlas", clip = useId();
  if (design === "full")
    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="block h-full w-full" preserveAspectRatio="none" aria-hidden>
        <rect width={w} height={h} fill={dark ? "#0b1226" : "#fbf8f1"} />
        <path d={`M${w * 0.1} ${-h * 0.05}Q${w * 0.35} ${h * 0.5} ${w * 0.95} ${h * 1.05}`} stroke={dark ? "#8f9cc9" : "#8c93ad"} strokeOpacity={0.5} strokeWidth={70} fill="none" />
        {Array.from({ length: 34 }, (_, i) => <circle key={i} cx={((i * 0.618) % 1) * w} cy={((i * 0.381 + 0.07) % 1) * h} r={i % 7 ? 3 : 6.5} fill={ink} />)}
      </svg>
    );
  if (design === "bold" || design === "dome") {
    const night = discStyle({ design, style }) === "night", page = dark ? "#070a14" : "#fbf8f1", on = night ? "#e9e6dd" : "#182040", bold = design === "bold";
    // the words as bars: they change colour at the edge of the sky
    const bars = (bold ? [[0.07, 0.5, 0.72], [0.07, 0.65, 0.42], [0.07, 0.8, 0.56]] : [[0.2, 0.79, 0.6], [0.3, 0.88, 0.4]]).map(([x, y, l]) => <rect key={y} x={x * w} y={y * h} width={l * w} height={bold ? 46 : 20} rx={bold ? 6 : 10} />);
    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="block h-full w-full" preserveAspectRatio="none" aria-hidden>
        <rect width={w} height={h} fill={page} />
        <g fill={ink}>{bars}</g>
        <clipPath id={clip}><circle cx={cx} cy={cy} r={R} /></clipPath>
        <g clipPath={`url(#${clip})`}>
          <rect width={w} height={h} fill={night ? "#131a33" : "#f1ede2"} />
          <path d={`M${w * 0.98} ${h * 0.05}Q${w * 0.6} ${h * 0.24} ${w * 0.42} ${h * 0.66}`} stroke={night ? "#8f9cc9" : "#8c93ad"} strokeOpacity={0.5} strokeWidth={34} fill="none" />
          <g fill={on}>
            {[[0.42, 0.2], [0.55, 0.11], [0.62, 0.3], [0.78, 0.2], [0.86, 0.36], [0.36, 0.36], [0.7, 0.42]].map(([x, y]) => <circle key={x} cx={x * w} cy={y * h} r={5} />)}
            {bold && bars}
          </g>
        </g>
        {!bold && dark && <circle cx={cx} cy={cy} r={R} fill="none" stroke={ring} strokeWidth={2.5} />}
      </svg>
    );
  }
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="block h-full w-full" preserveAspectRatio="none" aria-hidden>
      <rect width={w} height={h} fill={dark ? "#070a14" : "#fbf8f1"} />
      {rich && <rect x={11} y={11} width={w - 22} height={h - 22} rx={5} fill="none" stroke={ring} strokeWidth={2} />}
      {rich && <circle cx={cx} cy={cy} r={R + 12} fill="none" stroke={ring} strokeWidth={2} />}
      {rich && <circle cx={cx} cy={cy} r={R + 5} fill="none" stroke={ring} strokeWidth={5} strokeDasharray="1.5 6" />}
      <circle cx={cx} cy={cy} r={R} fill={dark ? "#131a33" : "#eceadf"} stroke={ring} strokeWidth={2} />
      {rich && [-2, -1, 0, 1, 2].map((k) => <circle key={k} cx={cx + k * 24} cy={h - 118} r={k ? 6 : 10} fill={ink} opacity={k ? 0.6 : 1} />)}
      <path d={`M${w * 0.36} ${w * 0.2}Q${w * 0.42} ${w * 0.55} ${w * 0.62} ${w * 0.86}`} stroke={dark ? "#8f9cc9" : "#8c93ad"} strokeOpacity={0.55} strokeWidth={26} strokeLinecap="round" fill="none" />
      {[[0.3, 0.42], [0.45, 0.3], [0.62, 0.36], [0.7, 0.55], [0.5, 0.62], [0.36, 0.7], [0.58, 0.75]].map(([x, y]) => <circle key={x} cx={x * w} cy={y * w} r={4} fill={ink} />)}
      <rect x={w * 0.24} y={rich ? w + 1 : w + 14} width={w * 0.52} height={13} rx={6} fill={ink} />
      <rect x={w * 0.36} y={h - 58} width={w * 0.28} height={8} rx={4} fill={ink} opacity={0.6} />
      <rect x={w * 0.31} y={h - 40} width={w * 0.38} height={6} rx={3} fill={ink} opacity={0.4} />
    </svg>
  );
}

const PLASTER = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="420" height="420"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".035 .05" numOctaves="5" seed="3" stitchTiles="stitch"/><feDiffuseLighting surfaceScale="1.1" lighting-color="#fff"><feDistantLight azimuth="215" elevation="58"/></feDiffuseLighting></filter><rect width="420" height="420" filter="url(#n)"/></svg>')}")`;

/** A plain plastered wall, for the close-up and the picture with the measurements. `w` and `h` of wall (mm) fit in view. */
function Plain({ w, h, className, children }: { w: number; h: number; className?: string; children: ReactNode }) {
  return (
    <div className={className} style={{ containerType: "size", overflow: "hidden", isolation: "isolate" }}>
      <div className="absolute inset-0" style={{ background: "linear-gradient(105deg, #e9e2d6 0%, #d6cdbe 50%, #b7ad9c 100%)" }} />
      <div className="absolute inset-0" style={{ backgroundImage: PLASTER, mixBlendMode: "multiply", opacity: 0.5 }} />
      <div className="absolute inset-0 flex items-center justify-center" style={{ "--mm": `min(100cqh / ${h}, 100cqw / ${w})` } as CSSProperties}>{children}</div>
    </div>
  );
}

/** The two sides in inches and centimetres, drawn beside the poster: of the frame when there is one. */
function Measures({ size, frame }: { size: SizeKey; frame: FrameKey }) {
  const o = outside(size, frame), text = (i: number) => `${o.cm[i]} cm / ${o.in[i]} in`;
  const line = "absolute text-[clamp(11px,1.9cqw,14px)] tabular-nums text-[#2b2720]";
  return (
    <>
      <div className={`${line} left-0 right-0 flex flex-col items-center`} style={{ top: `calc(100% + ${mm(26)})` }}>
        <span className="block h-2 w-full border-x border-t border-current" />
        <span className="mt-1.5 whitespace-nowrap">{frame !== "none" && "With frame: "}{text(0)}</span>
      </div>
      <div className={`${line} bottom-0 top-0 flex items-center`} style={{ left: `calc(100% + ${mm(26)})` }}>
        <span className="block h-full w-2 border-y border-r border-current" />
        <span className="ml-2 whitespace-nowrap leading-snug">{o.cm[1]} cm<br />{o.in[1]} in</span>
      </div>
    </>
  );
}

export type View = { id: string; label: string; room: RoomKey | null };
export const VIEWS: View[] = [
  { id: "bedroom", label: "Bedroom", room: "bedroom" },
  { id: "living", label: "Living room", room: "living" },
  { id: "nursery", label: "Baby’s room", room: "nursery" },
  { id: "close", label: "Close-up", room: null },
  { id: "size", label: "Size", room: null },
];

/** One picture of the gallery; `idea` draws the cheap version for a thumbnail. */
export function Hung({ poster, view, idea, still, over, className }: { poster: Poster; view: View; idea?: boolean; still?: boolean; /** drawn on the paper, under the glass */ over?: ReactNode; className?: string }) {
  const o = outer(poster.size, poster.frame);
  const framed = (
    <Framed size={poster.size} frame={poster.frame} sweep={!idea}>
      {idea ? <PosterIdea style={poster.style} design={poster.design} size={poster.size} /> : <PosterPreview poster={poster} className="block h-full w-full" />}
      {over}
    </Framed>
  );
  const box = `relative ${className ?? ""}`;
  if (!view.room) {
    const size = view.id === "size";
    return (
      <Plain w={size ? 760 : o.w + 76} h={size ? 860 : o.h + 84} className={box}>
        <div className="relative"><Alive still={still || size || idea}>{framed}</Alive>{size && !idea && <Measures size={poster.size} frame={poster.frame} />}</div>
      </Plain>
    );
  }
  return (
    <Room room={view.room} still={still || idea} sizes={idea ? "96px" : "(min-width: 1024px) 70vw, 100vw"} className={box}>
      {framed}
    </Room>
  );
}
