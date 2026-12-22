"use client";

/**
 * What shoppers see: a small picture of the drawing with a watermark burnt in. The sharp drawing never enters the page;
 * it is rendered off the page, turned into pixels here, and only the signed print link of a paid order shows it whole.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { areaOf, discOf, discStyle, frontOf, goesAround, posterDate, type Poster, type Side } from "@/lib/poster";
import { CardPage } from "./card-pages";
import { serif, signs } from "./fonts";
import { spread } from "./poster-round";
import { PosterSvg } from "./poster-svg";

/**
 * The poster's typefaces as @font-face rules with the files inside: a picture made from an SVG cannot reach the page's
 * fonts. They are named PosterFont, PosterSerif and PosterSigns there. A typeface comes in several files, one for each
 * family of letters; only those that `text` needs are loaded, besides the basic Latin ones.
 */
type Face = { name: string; style: string; url: string; range: [number, number][] };
let known: Face[] = [];
const files = new Map<string, Promise<string>>();
function findFaces(): Face[] {
  if (known.length) return known;
  const found: Face[] = [];
  const first = (list: string) => list.split(",")[0].replace(/["']/g, "").trim();
  const wanted = new Map([[first(getComputedStyle(document.documentElement).getPropertyValue("--font-geist")), "PosterFont"], [first(serif.style.fontFamily), "PosterSerif"], [first(signs.style.fontFamily), "PosterSigns"]]);
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // another site's stylesheet
    }
    for (const r of rules) {
      const name = r instanceof CSSFontFaceRule && wanted.get(first(r.style.getPropertyValue("font-family")));
      const url = name && /url\(["']?([^"')]+)/.exec(r.style.getPropertyValue("src"))?.[1];
      if (!name || !url) continue;
      const range = Array.from((r.style.getPropertyValue("unicode-range") || "U+0-10FFFF").matchAll(/U\+([0-9a-f]+)(?:-([0-9a-f]+))?/gi), ([, a, b]): [number, number] => [parseInt(a, 16), parseInt(b ?? a, 16)]);
      found.push({ name, style: r.style.getPropertyValue("font-style") || "normal", url: new URL(url, sheet.href ?? location.href).href, range });
    }
  }
  // a stylesheet may still be on its way: then look again next time
  if (new Set(found.map((f) => f.name)).size === wanted.size) known = found;
  return found;
}
function loadFace({ name, style, url }: Face): Promise<string> {
  const done = files.get(url);
  if (done) return done;
  const job = (async () => {
    const blob = await (await fetch(url)).blob();
    const file = await new Promise<string>((ok, no) => {
      const f = new FileReader();
      f.onload = () => ok(String(f.result));
      f.onerror = () => no(f.error);
      f.readAsDataURL(blob);
    });
    return `@font-face{font-family:${name};src:url(${file});font-weight:100 900;font-style:${style}}`;
  })();
  files.set(url, job);
  job.catch(() => files.delete(url));
  return job;
}
/** The rules, and one letter in each of the typefaces they bring. */
async function loadFaces(text: string): Promise<{ rules: string; letters: string[] }> {
  const all = [...new Set(`A${text}`)].filter((c) => /[\p{L}\p{N}\p{S}]/u.test(c));
  const needed = findFaces().flatMap((f) => {
    const letter = all.find((c) => f.range.some(([a, b]) => c.codePointAt(0)! >= a && c.codePointAt(0)! <= b));
    return letter ? [{ f, letter }] : [];
  });
  const made = await Promise.all(needed.map(({ f }) => loadFace(f).catch(() => "")));
  return { rules: made.join(""), letters: needed.flatMap(({ f, letter }, i) => (made[i] ? [`font-family="${f.name}" font-style="${f.style}">${letter.replace(/[<>&]/, "A")}`] : [])) };
}

/**
 * A drawing as a picture, `px` pixels wide. A browser may call it ready before the typefaces inside it are, and then draws
 * it without a single word. So one letter in each of them stands in a strip under the drawing, and it is drawn again until
 * all of them are there.
 */
const CELL = 24;
async function picture(svg: SVGSVGElement, px: number, H: number): Promise<HTMLCanvasElement> {
  // small pictures are drawn larger first, or the thin lines would vanish
  const over = px < 1200 ? 2 : 1, W2 = px * over, H2 = H * over, cell = CELL / over, { rules, letters } = await loadFaces(svg.textContent ?? "");
  let s = new XMLSerializer().serializeToString(svg).replaceAll("var(--font-geist)", "PosterFont").replaceAll("var(--font-poster)", "PosterSerif").replaceAll("var(--font-signs)", "PosterSigns");
  s = s.replace(/<svg /, `<svg width="${W2}" height="${H2}" `);
  s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W2}" height="${H2 + CELL}"><style>${rules}</style>${s}${letters.map((l, i) => `<text x="${i * CELL + 2}" y="${H2 + 18}" font-size="18" font-weight="500" ${l}</text>`).join("")}</svg>`;
  const url = URL.createObjectURL(new Blob([s], { type: "image/svg+xml" })), c = document.createElement("canvas"), g = c.getContext("2d")!;
  c.width = px;
  c.height = H + cell;
  g.imageSmoothingQuality = "high";
  const written = () => {
    try {
      return letters.every((_, i) => g.getImageData(i * cell, H, cell, cell).data.some((v, k) => k % 4 === 3 && v > 60));
    } catch {
      return true; // this browser does not let us look
    }
  };
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    for (let i = 0; i < 40; i++) {
      g.clearRect(0, 0, px, c.height);
      g.drawImage(img, 0, 0, px, c.height);
      if (written()) break;
      await new Promise((r) => setTimeout(r, 40 + 10 * i));
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  const out = document.createElement("canvas");
  out.width = px;
  out.height = H;
  out.getContext("2d")!.drawImage(c, 0, 0);
  return out;
}

function watermark(g: CanvasRenderingContext2D, W: number, H: number, dark: boolean, faint: number) {
  g.save();
  g.translate(W / 2, H / 2);
  g.rotate(-Math.PI / 6);
  const size = Math.min(W, H) / 26;
  g.font = `500 ${size}px sans-serif`;
  g.textAlign = "center";
  g.fillStyle = dark ? `rgb(255 255 255 / ${0.065 * faint})` : `rgb(24 32 64 / ${0.075 * faint})`;
  const reach = Math.hypot(W, H) / 2, dx = size * 9.6, dy = size * 3.4;
  for (let j = 0, y = -reach; y < reach; y += dy, j++)
    for (let x = -reach + (j % 2) * (dx / 2); x < reach + dx; x += dx) g.fillText("deepframe preview", x, y);
  g.restore();
}
/** The two grounds of a drawing, at `k` pixels per mm, and whether each is dark: the marks have to show on both, and the sky may be a dark one on light paper or the reverse. */
function grounds(p: Poster, k: number, W: number, H: number): [Path2D, boolean][] {
  const all = new Path2D(), part = new Path2D(), disc = !goesAround(p.on);
  if (p.on === "bottle") {
    all.rect(0, 0, W, H);
    return [[all, p.style === "night"]];
  }
  if (disc) {
    const { R, cx, cy } = discOf(p);
    part.arc(cx * k, cy * k, R * k, 0, 2 * Math.PI);
  } else part.rect(0, spread(p).ground * k, W, H);
  all.rect(0, 0, W, H);
  all.addPath(part);
  return [[all, p.style === "night"], [part, disc ? discStyle(p) === "night" : true]];
}

/**
 * Draws `poster` off the page, `px` pixels wide, and hands every new version to `show` with the marks on it. What this
 * returns has to be rendered somewhere. `plain` leaves the marks out: for the shop's own pictures, and for the `side`s of
 * a card that only hold words.
 */
export function useDrawing(poster: Poster, px: number, show: (art: HTMLCanvasElement) => void, plain = false, side: Side = "front"): ReactNode {
  const [off] = useState(() => document.createElement("div"));
  useEffect(() => {
    const { w, h } = areaOf(poster), H = Math.round((px * h) / w);
    let live = true, timer = 0;
    const paint = async () => {
      const svg = off.querySelector("svg");
      if (!svg) return;
      try {
        const c = await picture(svg, px, H), g = c.getContext("2d")!;
        if (!live) return;
        for (const [area, dark] of plain || side !== "front" ? [] : grounds(frontOf(poster), px / w, px, H)) {
          g.save();
          g.clip(area, "evenodd");
          // the shine of a mug makes them stand out more, and so does black steel
          watermark(g, px, H, dark, goesAround(poster.on) ? 0.7 : 1);
          g.restore();
        }
        show(c);
      } catch {
        // a newer version is on its way, or the browser refused this one: the last picture stays
      }
    };
    const soon = () => {
      clearTimeout(timer);
      timer = window.setTimeout(paint, 70);
    };
    const watch = new MutationObserver(soon);
    watch.observe(off, { childList: true, subtree: true, attributes: true, characterData: true });
    soon();
    return () => {
      live = false;
      clearTimeout(timer);
      watch.disconnect();
    };
  }, [off, poster, px, show, plain, side]);
  return createPortal(side === "front" ? <PosterSvg poster={poster} /> : <CardPage poster={poster} side={side} />, off);
}

export const previewText = (p: Poster) => `Preview: ${p.title ? `${p.title}. ` : ""}The sky over ${p.place} on ${posterDate(p)}`;

export function PosterPreview({ poster, px = 640, className }: { poster: Poster; px?: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { w, h } = areaOf(poster);
  const show = useCallback((art: HTMLCanvasElement) => canvas.current?.getContext("2d")?.drawImage(art, 0, 0), []);
  const drawing = useDrawing(poster, px, show);
  return (
    <>
      <canvas ref={canvas} width={px} height={Math.round((px * h) / w)} role="img" aria-label={previewText(poster)} className={className} style={{ background: poster.style === "night" ? "#070a14" : "#fbf8f1" }} />
      {drawing}
    </>
  );
}
