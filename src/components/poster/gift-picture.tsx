"use client";

/**
 * A gift with the drawing on it: a photograph of the empty mug, and the drawing bent around it on a canvas, with the
 * shade and the shine of the photograph. All the numbers are pixels of that photograph.
 */
import clsx from "clsx";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { GIFTS, isGift, type GiftKey, type Poster } from "@/lib/poster";
import { previewText, useDrawing } from "./poster-preview";

/** One edge of the printed band: the middle of the mug there and half its width, how low the edge is at the sides, and how much lower in the middle, as the camera looks a little down. */
type Edge = { x: number; r: number; y: number; dip: number };
type Photo = {
  src: string; w: number; h: number; top: Edge; foot: Edge;
  /** what should stay in sight when the picture is cut to another shape: left, top, right, bottom */
  keep: [number, number, number, number];
  /** light on the glaze: place across the mug, from 0 to 1, and strength */
  shine: [number, number][];
};
/** The band is as high as the printer's own pictures show it, with a little white above and below. */
const PHOTOS: Record<GiftKey, Photo> = {
  mug: {
    src: "/images/products/mug.webp", w: 895, h: 1120, top: { x: 424, r: 207, y: 384, dip: 19 }, foot: { x: 423.6, r: 201.8, y: 813, dip: 45.5 },
    keep: [190, 290, 850, 930], shine: [[0, 0.05], [0.035, 0.26], [0.09, 0.1], [0.3, 0.05], [0.55, 0.01], [0.72, 0.02], [0.755, 0.07], [0.79, 0.02], [1, 0]],
  },
};

export type Art = { image: HTMLCanvasElement };
export type Side = "front" | "back";

const photos = new Map<string, Promise<HTMLImageElement>>();
function loadPhoto(src: string) {
  const known = photos.get(src);
  if (known) return known;
  const img = new Image();
  img.src = src;
  const made = img.decode().then(() => img);
  photos.set(src, made);
  made.catch(() => photos.delete(src));
  return made;
}

/** The drawing as it looks around the mug: thin upright strips, narrower towards the sides. */
function wrap(g: CanvasRenderingContext2D, art: HTMLCanvasElement, { top, foot }: Pick<Photo, "top" | "foot">, middle: number, turn: number, scale: number) {
  const n = Math.ceil(top.r * 2 * scale), rad = (turn * Math.PI) / 180;
  const at = (e: Edge, s: number): [number, number] => [(e.x + e.r * s) * scale, (e.y + e.dip * Math.sqrt(1 - s * s)) * scale];
  for (let i = 0; i < n; i++) {
    const s = -1 + (2 * i) / n, s2 = Math.min(1, -1 + (2 * (i + 1)) / n);
    const u = middle + Math.asin(s) / rad, u2 = middle + Math.asin(s2) / rad;
    // the drawing does not go all the way round: near the handle the mug is bare
    if (u < 0 || u2 > 1) continue;
    const a = at(top, s), b = at(top, s2), c = at(foot, s);
    g.setTransform(b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1], a[0], a[1]);
    // each strip runs well under the next one, or their soft edges would let hairlines through
    const over = Math.min(2.6, (1 - u) / (u2 - u));
    g.drawImage(art, u * art.width, 0, over * (u2 - u) * art.width, art.height, 0, 0, over, 1);
  }
}

function compose(c: HTMLCanvasElement, photo: HTMLImageElement, art: HTMLCanvasElement | null, on: GiftKey, side: Side) {
  const p = PHOTOS[on], scale = c.width / p.w, g = c.getContext("2d")!, mirror = side === "back";
  const flip = (e: Edge): Edge => (mirror ? { ...e, x: p.w - e.x } : e);
  const face = () => (mirror ? g.setTransform(-scale, 0, 0, scale, c.width, 0) : g.setTransform(scale, 0, 0, scale, 0, 0));
  g.imageSmoothingQuality = "high";
  g.globalCompositeOperation = "source-over";
  // seen from the other side the handle is on the left: the same photograph in a mirror
  face();
  g.drawImage(photo, 0, 0, p.w, p.h);
  if (!art) return;
  const layer = document.createElement("canvas");
  layer.width = c.width;
  layer.height = c.height;
  const l = layer.getContext("2d")!, { turn, front, back } = GIFTS[on];
  l.imageSmoothingQuality = "high";
  wrap(l, art, { top: flip(p.top), foot: flip(p.foot) }, side === "front" ? front : back, turn, scale);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "multiply";
  g.drawImage(layer, 0, 0);
  // the window in the glaze: on the drawing only, the photograph has its own on the bare parts
  const light = l.createLinearGradient(p.top.x - p.top.r, 0, p.top.x + p.top.r, 0);
  for (const [at, strength] of p.shine) light.addColorStop(at, `rgb(255 250 242 / ${strength})`);
  l.globalCompositeOperation = "source-in";
  if (mirror) l.setTransform(-scale, 0, 0, scale, c.width, 0);
  else l.setTransform(scale, 0, 0, scale, 0, 0);
  l.fillStyle = light;
  l.fillRect(0, 0, p.w, p.h);
  g.globalCompositeOperation = "screen";
  g.drawImage(layer, 0, 0);
}

/** Every new version of the drawing, `px` wide, and what to render for it. */
export function useArt(poster: Poster, px: number, plain = false): [Art | null, ReactNode] {
  const [art, setArt] = useState<Art | null>(null);
  const show = useCallback((image: HTMLCanvasElement) => setArt({ image }), []);
  return [art, useDrawing(poster, px, show, plain)];
}

/** Fills its parent (which needs a size) with the photograph, as close to the mug as its shape allows. `fine` is in pixels of the canvas per pixel of the photograph. */
export function GiftPicture({ art, on, side = "front", fine = 1, label, className }: { art: Art | null; on: GiftKey; side?: Side; fine?: number; label: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), { src, w, h, keep } = PHOTOS[on];
  useEffect(() => {
    let live = true;
    loadPhoto(src).then((photo) => live && canvas.current && compose(canvas.current, photo, art?.image ?? null, on, side), () => {});
    return () => {
      live = false;
    };
  }, [src, art, on, side]);
  const x = (keep[0] + keep[2]) / 2, y = (keep[1] + keep[3]) / 2, cover = `max(100cqw / ${w}, 100cqh / ${h})`;
  const world: CSSProperties & Record<"--k", string> = {
    "--k": `max(${cover}, min(${cover} * 1.3, 100cqw / ${keep[2] - keep[0]}, 100cqh / ${keep[3] - keep[1]}))`,
    width: `calc(var(--k) * ${w})`,
    left: `clamp(100cqw - var(--k) * ${w}, 50cqw - var(--k) * ${side === "back" ? w - x : x}, 0px)`,
    top: `clamp(100cqh - var(--k) * ${h}, 50cqh - var(--k) * ${y}, 0px)`,
  };
  return (
    <span className={clsx("block", className)} style={{ containerType: "size", overflow: "hidden", isolation: "isolate", background: "#c3b7a6" }}>
      <canvas ref={canvas} width={Math.round(w * fine)} height={Math.round(h * fine)} role="img" aria-label={label} className="absolute max-w-none" style={world} />
    </span>
  );
}

/** The whole drawing, before it goes around the mug. */
function Flat({ art, label, className }: { art: Art | null; label: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), ratio = art ? art.image.width / art.image.height : 2.57;
  useEffect(() => {
    const c = canvas.current;
    if (!c || !art) return;
    c.width = art.image.width;
    c.height = art.image.height;
    c.getContext("2d")!.drawImage(art.image, 0, 0);
  }, [art]);
  return (
    <span className={clsx("block", className)} style={{ containerType: "size", overflow: "hidden", background: "linear-gradient(105deg, #e9e2d6 0%, #d6cdbe 50%, #b7ad9c 100%)" }}>
      <canvas ref={canvas} role="img" aria-label={label} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white shadow-[0_1.5cqw_4cqw_rgb(0_0_0/.28)]" style={{ width: `min(94cqw, 94cqh * ${ratio})` }} />
    </span>
  );
}

const SIDES = [["front", "Front"], ["back", "Other side"], ["flat", "All around"]] as const;

/** The pictures of the gift being made, one large and the choice of the others below it. */
export function GiftGallery({ poster }: { poster: Poster }) {
  const [seen, setSeen] = useState<(typeof SIDES)[number][0]>("front");
  const [small] = useState(() => window.innerWidth < 700);
  const [art, drawing] = useArt(poster, small ? 1500 : 2100);
  if (!isGift(poster.on)) return null;
  const picture = (side: typeof seen, fine: number, className: string) =>
    side === "flat" ? <Flat art={art} label={`${previewText(poster)}, all around the horizon`} className={className} /> : <GiftPicture art={art} on={poster.on as GiftKey} side={side} fine={fine} label={`${previewText(poster)}, on a ${GIFTS[poster.on as GiftKey].label.toLowerCase()}`} className={className} />;
  return (
    <>
      <div className="relative -mx-5 md:mx-0">{picture(seen, small ? 1.5 : 2, "relative aspect-[4/5] w-full md:aspect-auto md:h-[76svh] md:rounded-md lg:h-[calc(100svh-220px)] lg:min-h-[420px]")}</div>
      <div className="mt-4 flex flex-wrap items-start gap-x-2.5 gap-y-4 sm:gap-x-3">
        {SIDES.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={seen === id} onClick={() => setSeen(id)} className="group text-xs">
            {picture(id, 0.35, clsx("relative h-[58px] w-[58px] rounded-md outline-offset-2 transition sm:h-[72px] sm:w-[72px]", seen === id ? "outline-2 outline-gold" : "outline-1 outline-line-2 group-hover:outline-fg/60"))}
            <span className={clsx("mt-2 block w-[58px] text-center leading-tight sm:w-[72px]", seen === id ? "text-fg" : "text-muted")}>{label}</span>
          </button>
        ))}
        <p className="text-xs leading-relaxed text-muted xl:ml-auto xl:max-w-[34ch] xl:text-right">Preview only: the faint “deepframe preview” marks are not printed. The drawing is where it will be on your mug.</p>
      </div>
      {drawing}
    </>
  );
}
