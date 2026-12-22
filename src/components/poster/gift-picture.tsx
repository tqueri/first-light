"use client";

/**
 * A gift with the drawing on it: a photograph of the empty mug, bottle or card, and on a canvas the drawing bent around it
 * or laid on it, with the shade and the shine of the photograph. All the numbers are pixels of that photograph.
 */
import clsx from "clsx";
import { MoveHorizontal } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { facesOf, GIFTS, TRIM, type GiftKey, type Poster, type Side, type StyleKey } from "@/lib/poster";
import { previewText, useDrawing } from "./poster-preview";

/** One edge of the printed band: the middle of the mug there and half its width, how low the edge is at the sides, and how much lower in the middle, as the camera looks a little down. */
type Edge = { x: number; r: number; y: number; dip: number };
type Band = { top: Edge; foot: Edge };
type Point = [number, number];
type Photo = {
  src: string; w: number; h: number;
  /** where the drawing goes: around a mug, or on a flat page, given by its corners from the top left one clockwise */
  on: Band | [Point, Point, Point, Point];
  /** what should stay in sight when the picture is cut to another shape: left, top, right, bottom; and the same from closer */
  keep: [number, number, number, number];
  near?: [number, number, number, number];
  /** light on the glaze or the ink: place across the drawing, from 0 to 1, and strength */
  shine?: [number, number][];
  /** the drawing is light on something black, and this is how much of it the room leaves in the dark */
  dark?: [number, number][];
};
/** The bands are as high as the printer's own pictures show them: a little of the mug is bare above and below, and the bottle above, up to its neck. */
const PRODUCTS: Record<GiftKey, Photo | Record<StyleKey, Photo>> = {
  mug: {
    src: "/images/products/mug.webp", w: 895, h: 1120, on: { top: { x: 424, r: 207, y: 384, dip: 19 }, foot: { x: 423.6, r: 201.8, y: 813, dip: 45.5 } },
    keep: [190, 290, 850, 930], shine: [[0, 0.05], [0.035, 0.26], [0.09, 0.1], [0.3, 0.05], [0.55, 0.01], [0.72, 0.02], [0.755, 0.07], [0.79, 0.02], [1, 0]],
  },
  bottle: {
    night: {
      src: "/images/products/bottle-black.webp", w: 895, h: 1120, on: { top: { x: 446.8, r: 121, y: 495, dip: 11.5 }, foot: { x: 447.5, r: 121, y: 925, dip: 28.3 } },
      keep: [290, 85, 605, 1060], near: [230, 440, 665, 1010], dark: [[0, 0.86], [0.05, 0.6], [0.16, 0.26], [0.34, 0.1], [0.56, 0.14], [0.78, 0.3], [0.92, 0.5], [1, 0.8]],
    },
    paper: {
      src: "/images/products/bottle-white.webp", w: 895, h: 1120, on: { top: { x: 447, r: 121.5, y: 483, dip: 10 }, foot: { x: 447, r: 122.4, y: 918.5, dip: 25.3 } },
      keep: [290, 85, 605, 1050], near: [230, 430, 665, 1000],
    },
  },
  card: {
    src: "/images/products/card.webp", w: 1095, h: 1120, on: [[339, 235], [796, 236], [789, 878], [347, 876]],
    keep: [270, 180, 865, 905], shine: [[0, 0.07], [0.4, 0.035], [1, 0.015]],
  },
};

const photoOf = (on: GiftKey, style: StyleKey): Photo => {
  const all = PRODUCTS[on];
  return "src" in all ? all : all[style];
};

/** A drawing, and the colours it was made in: a black bottle takes the place of a white one when its own drawing is there. */
export type Art = { image: HTMLCanvasElement; style: StyleKey };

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

/** The drawing as it looks around the mug or the bottle: thin upright strips, narrower towards the sides. */
function wrap(g: CanvasRenderingContext2D, art: HTMLCanvasElement, { top, foot }: Band, middle: number, turn: number, scale: number) {
  const n = Math.ceil(top.r * 2 * scale), rad = (turn * Math.PI) / 180, round = 360 / turn;
  const at = (e: Edge, s: number): [number, number] => [(e.x + e.r * s) * scale, (e.y + e.dip * Math.sqrt(1 - s * s)) * scale];
  for (let i = 0; i < n; i++) {
    const s = -1 + (2 * i) / n, s2 = Math.min(1, -1 + (2 * (i + 1)) / n);
    const from = middle + Math.asin(s) / rad, u = ((from % round) + round) % round, u2 = u + Math.asin(s2) / rad - Math.asin(s) / rad;
    // the drawing does not go all the way round: near its handle the mug is bare, and a strip at the back of the bottle
    if (u2 > 1) continue;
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

/** `turned` is how far the bottle is turned, in degrees to its right. */
function compose(c: HTMLCanvasElement, photo: HTMLImageElement, art: HTMLCanvasElement | null, on: GiftKey, p: Photo, side: "front" | "back", turned: number) {
  const scale = c.width / p.w, g = c.getContext("2d")!, mirror = side === "back";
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
  if (band) wrap(l, art, { top: flip(band.top), foot: flip(band.foot) }, (side === "front" ? front : back) + turned / turn, turn, scale);
  if (flat) lay(l, art, flat, scale);
  g.setTransform(1, 0, 0, 1, 0, 0);
  /** Goes over the drawing only: a light or a shade that changes from its left to its right. */
  const cast = (how: "source-in" | "source-atop", colour: string, list: [number, number][]) => {
    const light = band ? l.createLinearGradient(band.top.x - band.top.r, 0, band.top.x + band.top.r, 0) : l.createLinearGradient(flat![0][0], 0, flat![1][0], 0);
    for (const [at, strength] of list) light.addColorStop(at, `rgb(${colour} / ${strength})`);
    l.globalCompositeOperation = how;
    if (mirror) l.setTransform(-scale, 0, 0, scale, c.width, 0);
    else l.setTransform(scale, 0, 0, scale, 0, 0);
    l.fillStyle = light;
    l.fillRect(0, 0, p.w, p.h);
  };
  if (p.dark) {
    cast("source-atop", "0 0 0", p.dark);
    g.globalCompositeOperation = "screen";
    g.drawImage(layer, 0, 0);
    return;
  }
  g.globalCompositeOperation = "multiply";
  g.drawImage(layer, 0, 0);
  if (!p.shine) return;
  // the light of the window: the photograph has its own on the bare parts
  cast("source-in", "255 250 242", p.shine);
  g.globalCompositeOperation = "screen";
  g.drawImage(layer, 0, 0);
}

/** Every new version of the drawing, `px` wide, and what to render for it. */
export function useArt(poster: Poster, px: number, plain = false, side: Side = "front"): [Art | null, ReactNode] {
  const [art, setArt] = useState<Art | null>(null), { style } = poster;
  const show = useCallback((image: HTMLCanvasElement) => setArt({ image, style }), [style]);
  return [art, useDrawing(poster, px, show, plain, side)];
}

/** Fills its parent (which needs a size) with the photograph, as close to the gift as its shape allows, or closer still with `near`. `fine` is in pixels of the canvas per pixel of the photograph. */
export function GiftPicture({ art, on, style, side = "front", turned = 0, near = false, fine = 1, label, className }: { art: Art | null; on: GiftKey; style: StyleKey; side?: "front" | "back"; turned?: number; near?: boolean; fine?: number; label: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), photo = photoOf(on, art?.style ?? style), { w, h } = photo, keep = (near && photo.near) || photo.keep;
  useEffect(() => {
    let live = true;
    loadPhoto(photo.src).then((img) => live && canvas.current && compose(canvas.current, img, art?.image ?? null, on, photo, side, turned), () => {});
    return () => {
      live = false;
    };
  }, [photo, art, on, side, turned]);
  const x = (keep[0] + keep[2]) / 2, y = (keep[1] + keep[3]) / 2, cover = `max(100cqw / ${w}, 100cqh / ${h})`;
  const world: CSSProperties & Record<"--k", string> = {
    "--k": `max(${cover}, min(${cover} * ${near ? 2 : 1.3}, 100cqw / ${keep[2] - keep[0]}, 100cqh / ${keep[3] - keep[1]}))`,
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

/** A drawing by itself: the one of a mug or a bottle before it goes around it, or a page of a card after the cut. `open` shows the two inner pages of a card, with the drawing on the right one. */
function Flat({ art, on, open = false, label, className }: { art: Art | null; on: GiftKey; open?: boolean; label: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), { w, h } = GIFTS[on];
  const page = on === "card" ? { w: w - 2 * TRIM.x, h: h - 2 * TRIM.y } : { w, h }, ratio = ((open ? 2 : 1) * page.w) / page.h;
  useEffect(() => {
    const c = canvas.current, size = art?.image ?? { width: 900, height: Math.round((900 * h) / w) };
    if (!c || (!art && !open)) return;
    const part = on === "card" ? cut(size) : { x: 0, y: 0, w: size.width, h: size.height }, pw = Math.round(part.w), ph = Math.round(part.h);
    c.width = open ? 2 * pw : pw;
    c.height = ph;
    const g = c.getContext("2d")!, black = on === "bottle" && art?.style === "night";
    g.fillStyle = black ? "#101114" : "#fffefc";
    g.fillRect(0, 0, c.width, ph);
    g.globalCompositeOperation = black ? "lighten" : "multiply";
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

/** The pictures of a gift: on a photograph, from its other sides, whole, flat, and a card also open. */
export type GiftView = "front" | "back" | "left" | "right" | "whole" | "flat" | "inside";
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
        : <GiftPicture art={art} on="mug" style={poster.style} side={v === "back" ? "back" : "front"} fine={fine} label={`${text}, on a mug`} className={className} />)} />
      {drawing}
    </>
  );
}

/** How far the bottle is turned to its right in each of its pictures, in degrees: together they show all of it. */
const SIDES: Partial<Record<GiftView, number>> = { left: -112, right: 112 };

/** The bottle under one's hand: a finger, the mouse or the arrow keys turn it. `by` is how far, in degrees. */
function Turning({ by, onTurn, className, children }: { by: number; onTurn: (by: number) => void; className: string; children: ReactNode }) {
  const held = useRef<{ x: number; by: number; per: number } | null>(null);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    const c = e.currentTarget.querySelector("canvas"), { on, w } = photoOf("bottle", "night");
    if (!c || Array.isArray(on) || e.button) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // what is under the finger stays under it
    held.current = { x: e.clientX, by, per: 180 / Math.PI / ((on.top.r * c.clientWidth) / w) };
  };
  const move = (e: PointerEvent) => held.current && onTurn(held.current.by - (e.clientX - held.current.x) * held.current.per);
  const up = () => {
    held.current = null;
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -15, ArrowRight: 15 }[e.key];
    if (!step) return;
    e.preventDefault();
    onTurn(by + step);
  };
  const angle = Math.round((((by % 360) + 540) % 360) - 180);
  return (
    <div role="slider" tabIndex={0} aria-label="Turn the bottle" aria-valuemin={-180} aria-valuemax={180} aria-valuenow={angle} aria-valuetext={angle ? `${Math.abs(angle)}° to the ${angle < 0 ? "left" : "right"}` : "As it is"} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} className={clsx("cursor-grab touch-pan-y select-none active:cursor-grabbing", className)}>
      {children}
      {!by && <span className="pointer-events-none absolute bottom-4 left-1/2 inline-flex h-10 -translate-x-1/2 items-center gap-2.5 whitespace-nowrap rounded-full bg-ink/80 px-4 text-sm text-fg"><MoveHorizontal className="h-4 w-4" aria-hidden /> Turn it</span>}
    </div>
  );
}

function BottleGallery({ poster, view, onView }: Shown) {
  const [px] = useState(() => (window.innerWidth < 700 ? 1500 : 2100)), [art, drawing] = useArt(poster, px), text = previewText(poster);
  // choosing a picture or typing a title turns it back: the words are in front
  const [spin, setSpin] = useState<{ title: string; by: number } | null>(null), by = spin?.title === poster.title ? spin.by : 0, all = { art, on: "bottle", style: poster.style } as const;
  const picture = (v: GiftView, fine: number, className: string) => {
    if (v === "flat") return <Flat art={art} on="bottle" label={`${text}, all around the horizon`} className={className} />;
    const large = fine > 1, turned = SIDES[v] ?? 0, label = `${text}, on a ${poster.style === "night" ? "black" : "white"} steel bottle${turned ? `, its ${v} side` : ""}`;
    // a tall thing in a wide place: there it stands three times, and shows itself from all sides
    if (v === "whole" && large) return <div className={clsx("grid gap-1 overflow-hidden md:grid-cols-3", className)}>{[SIDES.left!, 0, SIDES.right!].map((d) => <GiftPicture key={d} {...all} turned={d} fine={fine} label={label} className={clsx("relative", d !== 0 && "max-md:hidden")} />)}</div>;
    if (!large || v === "whole") return <GiftPicture {...all} turned={turned} near={v !== "whole"} fine={fine} label={label} className={className} />;
    return <Turning by={by} onTurn={(n) => setSpin({ title: poster.title, by: n })} className={className}><GiftPicture {...all} turned={turned + by} near fine={fine} label={label} className="absolute inset-0 md:rounded-md" /></Turning>;
  };
  return (
    <>
      <Views view={view} onView={(v) => { setSpin(null); onView(v); }} list={[["front", "Front"], ["left", "Left side"], ["right", "Right side"], ["whole", "Whole bottle"], ["flat", "All around"]]} note="Preview only: the faint “deepframe preview” marks are not printed. The photograph is an example, your bottle may differ a little in shape and shine." picture={picture} />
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
        ? <GiftPicture art={front} on="card" style={poster.style} fine={fine} label={`${text}, on a folded card`} className={className} />
        : <Flat art={v === "flat" ? front : v === "back" ? back : blank ? null : inside} on="card" open={v === "inside"} label={v === "flat" ? `${text}, the front of the card` : v === "back" ? "The back of the card" : blank ? "The open card, blank" : `The open card: ${poster.note}`} className={className} />)} />
      {one}
      {two}
      {three}
    </>
  );
}

/** The pictures of the gift being made. */
export const GiftGallery = (p: Shown) => (p.poster.on === "card" ? <CardGallery {...p} /> : p.poster.on === "mug" ? <MugGallery {...p} /> : p.poster.on === "bottle" ? <BottleGallery {...p} /> : null);
