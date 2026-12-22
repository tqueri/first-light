/**
 * Photographs of empty walls to hang a poster on. `mm` is the real width of wall in the picture, judged from the
 * furniture, so that the poster shows at its true size. `cut` is the strip of ceiling at the top of the picture: it is
 * never shown, because above a wall and behind the menu it looks like a stray line. Fills its parent; the poster's
 * centre lands at --ax, --ay of it (fractions) as far as the picture reaches, and --zoom goes closer.
 */
import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import { Alive } from "./alive";

export const ROOMS = {
  bedroom: { w: 895, h: 1120, mm: 1150, x: 0.52, y: 0.462, cut: 0, dim: 0.96, tint: "#fff3df", wall: "#cbc1b2" },
  living: { w: 895, h: 1120, mm: 1280, x: 0.57, y: 0.47, cut: 0.035, dim: 0.8, tint: "#eef0e4", wall: "#545c53" },
  nursery: { w: 895, h: 1120, mm: 1100, x: 0.52, y: 0.455, cut: 0, dim: 0.97, tint: "#fff5e2", wall: "#d3cabb" },
  evening: { w: 1344, h: 756, mm: 2800, x: 0.7, y: 0.4, cut: 0.045, dim: 0.84, tint: "#ffe9cd", wall: "#3f4c55" },
} as const;
export type RoomKey = keyof typeof ROOMS;

export function Room({ room, sizes, quality = 90, priority, still, className, children }: { room: RoomKey; sizes: string; quality?: number; /** holds the poster flat, see alive.tsx */ still?: boolean; priority?: boolean; className?: string; children: ReactNode }) {
  const r = ROOMS[room], tall = (r.mm * r.h) / r.w;
  const cover = `max(100cqw / ${r.mm}, 100cqh / ${(tall * (1 - r.cut)).toFixed(1)}) * var(--zoom, 1)`;
  const world: CSSProperties & Record<"--mm", string> = {
    "--mm": `calc(${cover})`,
    width: `calc(var(--mm) * ${r.mm})`,
    height: `calc(var(--mm) * ${tall.toFixed(1)})`,
    left: `clamp(100cqw - var(--mm) * ${r.mm}, var(--ax, 0.5) * 100cqw - var(--mm) * ${(r.x * r.mm).toFixed(1)}, 0px)`,
    top: `clamp(100cqh - var(--mm) * ${tall.toFixed(1)}, var(--ay, 0.45) * 100cqh - var(--mm) * ${(r.y * tall).toFixed(1)}, var(--mm) * ${(-r.cut * tall).toFixed(1)})`,
  };
  return (
    <div className={className} style={{ containerType: "size", overflow: "hidden", isolation: "isolate", background: r.wall }}>
      <div className="absolute" style={world}>
        <Image src={`/images/rooms/${room}.jpg`} alt="" fill sizes={sizes} quality={quality} preload={priority} className="object-cover" />
        <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, filter: `brightness(${r.dim})` }}>
          <Alive still={still}>
            {children}
            {/* the colour of the room's light on the poster */}
            <div className="pointer-events-none absolute inset-0" style={{ background: `linear-gradient(115deg, ${r.tint}, rgb(120 116 110))`, mixBlendMode: "multiply", opacity: 0.32 }} />
          </Alive>
        </div>
      </div>
    </div>
  );
}
