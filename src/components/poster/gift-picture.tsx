"use client";

/**
 * A gift with the drawing on it: a photograph of the empty mug or card, and on a canvas the drawing bent around it or
 * laid on it, with the shade and the shine of the photograph. All the numbers are pixels of that photograph.
 */
import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { facesOf, GIFTS, TRIM, type GiftKey, type Poster, type Side } from "@/lib/poster";
import { previewText, useDrawing } from "./poster-preview";

/** One edge of the printed band: the middle of the mug there and half its width, how low the edge is at the sides, and how much lower in the middle, as the camera looks a little down. */
type Edge = { x: number; r: number; y: number; dip: number };
type Band = { top: Edge; foot: Edge };
type Point = [number, number];
type Photo = {
  src: string; w: number; h: number;
  /** where the drawing goes: around a mug, or on a flat page, given by its corners from the top left one clockwise */
  on: Band | [Point, Point, Point, Point];
  /** what should stay in sight when the picture is cut to another shape: left, top, right, bottom */
  keep: [number, number, number, number];
  /** light on the glaze or the ink: place across the drawing, from 0 to 1, and strength */
  shine: [number, number][];
};
/** The band of the mug is as high as the printer's own pictures show it, with a little white above and below. */
const PHOTOS: Record<GiftKey, Photo> = {
  mug: {
    src: "/images/products/mug.webp", w: 895, h: 1120, on: { top: { x: 424, r: 207, y: 384, dip: 19 }, foot: { x: 423.6, r: 201.8, y: 813, dip: 45.5 } },
    keep: [190, 290, 850, 930], shine: [[0, 0.05], [0.035, 0.26], [0.09, 0.1], [0.3, 0.05], [0.55, 0.01], [0.72, 0.02], [0.755, 0.07], [0.79, 0.02], [1, 0]],
  },
  card: {
    src: "/images/products/card.webp", w: 1095, h: 1120, on: [[339, 235], [796, 236], [789, 878], [347, 876]],
    keep: [270, 180, 865, 905], shine: [[0, 0.07], [0.4, 0.035], [1, 0.015]],
  },
};

export type Art = { image: HTMLCanvasElement };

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
function wrap(g: CanvasRenderingContext2D, art: HTMLCanvasElement, { top, foot }: Band, middle: number, turn: number, scale: number) {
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

/** The part of a card's drawing that is left after the cut, in pixels of a picture of it. */
function cut(art: { width: number; height: number }) {
  const { w, h } = GIFTS.card, x = (TRIM.x / w) * art.width, y = (TRIM.y / h) * art.height;
  return { x, y, w: art.width - 2 * x, h: art.height - 2 * y };
}
/** The front of a card that stands on a table: row by row, as the far end of a page looks smaller. */
function lay(g: CanvasRenderingContext2D, art: HTMLCanvasElement, [tl, tr, br, bl]: [Point, Point, Point, Point], scale: number) {
  const from = cut(art), n = Math.ceil((bl[1] - tl[1]) * scale), near = tr[0] - tl[0], far = br[0] - bl[0];
  const mix = (a: Point, b: Point, f: number): Point => [(a[0] + (b[0] - a[0]) * f) * scale, (a[1] + (b[1] - a[1]) * f) * scale];
  const row = (f: number) => (f * far) / ((1 - f) * near + f * far);
  for (let i = 0; i < n; i++) {
    const a = mix(tl, bl, i / n), b = mix(tr, br, i / n), c = mix(tl, bl, (i + 1) / n), v = row(i / n), v2 = row((i + 1) / n);
    g.setTransform(b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1], a[0], a[1]);
    // each row runs under the next one, like the strips of the mug
    const over = Math.min(2.6, n - i);
    g.drawImage(art, from.x, from.y + v * from.h, from.w, Math.min(over * (v2 - v), 1 - v) * from.h, 0, 0, 1, over);
  }
}

function compose(c: HTMLCanvasElement, photo: HTMLImageElement, art: HTMLCanvasElement | null, on: GiftKey, side: "front" | "back") {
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
  const l = layer.getContext("2d")!, { turn, front, back } = facesOf({ on }), flat = Array.isArray(p.on) ? p.on : null, band = Array.isArray(p.on) ? null : p.on;
  l.imageSmoothingQuality = "high";
  if (band) wrap(l, art, { top: flip(band.top), foot: flip(band.foot) }, side === "front" ? front : back, turn, scale);
  if (flat) lay(l, art, flat, scale);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "multiply";
  g.drawImage(layer, 0, 0);
  // the light of the window: on the drawing only, the photograph has its own on the bare parts
  const light = band ? l.createLinearGradient(band.top.x - band.top.r, 0, band.top.x + band.top.r, 0) : l.createLinearGradient(flat![0][0], 0, flat![1][0], 0);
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
export function useArt(poster: Poster, px: number, plain = false, side: Side = "front"): [Art | null, ReactNode] {
  const [art, setArt] = useState<Art | null>(null);
  const show = useCallback((image: HTMLCanvasElement) => setArt({ image }), []);
  return [art, useDrawing(poster, px, show, plain, side)];
}

/** Fills its parent (which needs a size) with the photograph, as close to the gift as its shape allows. `fine` is in pixels of the canvas per pixel of the photograph. */
export function GiftPicture({ art, on, side = "front", fine = 1, label, className }: { art: Art | null; on: GiftKey; side?: "front" | "back"; fine?: number; label: string; className?: string }) {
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

/** A drawing by itself: the one of a mug before it goes around it, or a page of a card after the cut. `open` shows the two inner pages of a card, with the drawing on the right one. */
function Flat({ art, on, open = false, label, className }: { art: Art | null; on: GiftKey; open?: boolean; label: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), { w, h } = GIFTS[on];
  const page = on === "card" ? { w: w - 2 * TRIM.x, h: h - 2 * TRIM.y } : { w, h }, ratio = ((open ? 2 : 1) * page.w) / page.h;
  useEffect(() => {
    const c = canvas.current, size = art?.image ?? { width: 900, height: Math.round((900 * h) / w) };
    if (!c || (!art && !open)) return;
    const part = on === "card" ? cut(size) : { x: 0, y: 0, w: size.width, h: size.height }, pw = Math.round(part.w), ph = Math.round(part.h);
    c.width = open ? 2 * pw : pw;
    c.height = ph;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fffefc";
    g.fillRect(0, 0, c.width, ph);
    g.globalCompositeOperation = "multiply";
    if (art) g.drawImage(art.image, part.x, part.y, part.w, part.h, open ? pw : 0, 0, pw, ph);
    if (!open) return;
    // both pages rise a little from the fold
    const shade = g.createLinearGradient(pw * 0.86, 0, pw * 1.18, 0);
    for (const [at, dark] of [[0, 0], [0.4375, 0.13], [0.439, 0.24], [1, 0]]) shade.addColorStop(at, `rgb(92 74 54 / ${dark})`);
    g.fillStyle = shade;
    g.fillRect(0, 0, c.width, ph);
  }, [art, on, open, w, h]);
  return (
    <span className={clsx("block", className)} style={{ containerType: "size", overflow: "hidden", background: "linear-gradient(105deg, #e9e2d6 0%, #d6cdbe 50%, #b7ad9c 100%)" }}>
      <canvas ref={canvas} role="img" aria-label={label} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white shadow-[0_1.5cqw_4cqw_rgb(0_0_0/.28)]" style={{ width: `min(${on === "card" ? "90cqw, 86cqh" : "94cqw, 94cqh"} * ${ratio})`, aspectRatio: ratio }} />
    </span>
  );
}

/** The pictures of a gift: on a photograph, from its other side, flat, and a card also open. */
export type GiftView = "front" | "back" | "flat" | "inside";
type Shown = { poster: Poster; view: GiftView; onView: (v: GiftView) => void };

/** One picture large, and the choice of the others below it. */
function Views({ list, view, onView, picture, note }: { list: [GiftView, string][]; view: GiftView; onView: (v: GiftView) => void; picture: (v: GiftView, fine: number, className: string) => ReactNode; note: string }) {
  const [small] = useState(() => window.innerWidth < 700), seen = list.some(([id]) => id === view) ? view : "front";
  return (
    <>
      <div className="relative -mx-5 md:mx-0">{picture(seen, small ? 1.5 : 2, "relative aspect-[4/5] w-full md:aspect-auto md:h-[76svh] md:rounded-md lg:h-[calc(100svh-220px)] lg:min-h-[420px]")}</div>
      <div className="mt-4 flex flex-wrap items-start gap-x-2.5 gap-y-4 sm:gap-x-3">
        {list.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={seen === id} onClick={() => onView(id)} className="group text-xs">
            {picture(id, 0.35, clsx("relative h-[58px] w-[58px] rounded-md outline-offset-2 transition sm:h-[72px] sm:w-[72px]", seen === id ? "outline-2 outline-gold" : "outline-1 outline-line-2 group-hover:outline-fg/60"))}
            <span className={clsx("mt-2 block w-[58px] text-center leading-tight sm:w-[72px]", seen === id ? "text-fg" : "text-muted")}>{label}</span>
          </button>
        ))}
        <p className="text-xs leading-relaxed text-muted xl:ml-auto xl:max-w-[34ch] xl:text-right">{note}</p>
      </div>
    </>
  );
}

function MugGallery({ poster, ...rest }: Shown) {
  const [px] = useState(() => (window.innerWidth < 700 ? 1500 : 2100)), [art, drawing] = useArt(poster, px), text = previewText(poster);
  return (
    <>
      <Views {...rest} list={[["front", "Front"], ["back", "Other side"], ["flat", "All around"]]} note="Preview only: the faint “deepframe preview” marks are not printed. The drawing is where it will be on your mug." picture={(v, fine, className) => (v === "flat"
        ? <Flat art={art} on="mug" label={`${text}, all around the horizon`} className={className} />
        : <GiftPicture art={art} on="mug" side={v === "back" ? "back" : "front"} fine={fine} label={`${text}, on a mug`} className={className} />)} />
      {drawing}
    </>
  );
}

/** The same object as long as nothing in it changes: a page is not drawn again for what is on another one. */
function useSame(p: Poster): Poster {
  const key = JSON.stringify(p);
  return useMemo(() => JSON.parse(key) as Poster, [key]);
}
function CardGallery({ poster, ...rest }: Shown) {
  const [px] = useState(() => (window.innerWidth < 700 ? 1000 : 1400)), blank = !poster.note, text = previewText(poster);
  const [front, one] = useArt(useSame({ ...poster, note: "" }), px);
  const [inside, two] = useArt(useSame({ ...poster, title: "", design: "bold", style: "paper" }), 1000, true, "inside");
  const [back, three] = useArt(useSame({ ...poster, title: "", note: "", design: "bold" }), 1000, true, "back");
  return (
    <>
      <Views {...rest} list={[["front", "Card"], ["flat", "Front"], ["inside", "Inside"], ["back", "Back"]]} note={rest.view === "inside" ? (blank ? "Blank inside, for your own handwriting. Type a message and we print it here." : "Your message, printed on the right when the card opens.") : rest.view === "back" ? "The small square code is the printer’s own, and is on every card they make." : "Preview only: the faint “deepframe preview” marks are not printed. An envelope comes with the card."} picture={(v, fine, className) => (v === "front"
        ? <GiftPicture art={front} on="card" fine={fine} label={`${text}, on a folded card`} className={className} />
        : <Flat art={v === "flat" ? front : v === "back" ? back : blank ? null : inside} on="card" open={v === "inside"} label={v === "flat" ? `${text}, the front of the card` : v === "back" ? "The back of the card" : blank ? "The open card, blank" : `The open card: ${poster.note}`} className={className} />)} />
      {one}
      {two}
      {three}
    </>
  );
}

/** The pictures of the gift being made. */
export const GiftGallery = (p: Shown) => (p.poster.on === "card" ? <CardGallery {...p} /> : p.poster.on === "mug" ? <MugGallery {...p} /> : null);
