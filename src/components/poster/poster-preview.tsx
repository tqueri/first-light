"use client";

/**
 * What shoppers see: a small picture of the drawing with a watermark burnt in. The sharp drawing never enters the page;
 * it is rendered off the page, turned into pixels here, and only the signed print link of a paid order shows it whole.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { areaOf, discOf, discStyle, posterDate, type Poster } from "@/lib/poster";
import { serif, signs } from "./fonts";
import { spread } from "./poster-round";
import { PosterSvg } from "./poster-svg";

/**
 * The poster's typefaces as @font-face rules with the files inside: a picture made from an SVG cannot reach the page's
 * fonts. They are named PosterFont, PosterSerif and PosterSigns there. A typeface comes in several files, one for each
 * family of letters; only those that `text` needs are loaded, besides the basic Latin ones.
 */
type Face = { name: string; style: string; url: string; range: [number, number][] };
const known: Face[] = [];
const files = new Map<string, Promise<string>>();
function findFaces(): Face[] {
  if (known.length) return known;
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
      known.push({ name, style: r.style.getPropertyValue("font-style") || "normal", url: new URL(url, sheet.href ?? location.href).href, range });
    }
  }
  return known;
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
async function loadFaces(text: string): Promise<string> {
  const codes = [...new Set(`A${text}`)].map((c) => c.codePointAt(0)!);
  const needed = findFaces().filter((f) => f.range.some(([a, b]) => codes.some((c) => c >= a && c <= b)));
  return (await Promise.all(needed.map((f) => loadFace(f).catch(() => "")))).join("");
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
  const all = new Path2D(), part = new Path2D(), poster = p.on === "poster";
  if (poster) {
    const { R, cx, cy } = discOf(p);
    part.arc(cx * k, cy * k, R * k, 0, 2 * Math.PI);
  } else part.rect(0, spread(p).ground * k, W, H);
  all.rect(0, 0, W, H);
  all.addPath(part);
  return [[all, p.style === "night"], [part, poster ? discStyle(p) === "night" : true]];
}

/**
 * Draws `poster` off the page, `px` pixels wide, and hands every new version to `show` with the marks on it. What this
 * returns has to be rendered somewhere. `plain` leaves the marks out: for the shop's own pictures only.
 */
export function useDrawing(poster: Poster, px: number, show: (art: HTMLCanvasElement) => void, plain = false): ReactNode {
  const [off] = useState(() => document.createElement("div"));
  useEffect(() => {
    const { w, h } = areaOf(poster), H = Math.round((px * h) / w), over = px < 1200 ? 2 : 1;
    let live = true, timer = 0;
    const paint = async () => {
      const svg = off.querySelector("svg");
      if (!svg) return;
      const face = await loadFaces(svg.textContent ?? "");
      let s = new XMLSerializer().serializeToString(svg).replaceAll("var(--font-geist)", "PosterFont").replaceAll("var(--font-poster)", "PosterSerif").replaceAll("var(--font-signs)", "PosterSigns");
      s = s.replace(/<svg /, `<svg width="${px * over}" height="${H * over}" `);
      if (face) s = s.replace(/(<svg[^>]*>)/, (tag) => `${tag}<style>${face}</style>`);
      const url = URL.createObjectURL(new Blob([s], { type: "image/svg+xml" }));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        if (!live) return;
        const c = document.createElement("canvas");
        c.width = px;
        c.height = H;
        const g = c.getContext("2d")!;
        g.imageSmoothingQuality = "high";
        g.drawImage(img, 0, 0, px, H);
        for (const [area, dark] of plain ? [] : grounds(poster, px / w, px, H)) {
          g.save();
          g.clip(area, "evenodd");
          // the shine of a mug makes them stand out more
          watermark(g, px, H, dark, poster.on === "poster" ? 1 : 0.7);
          g.restore();
        }
        show(c);
      } catch {
        // a newer version is on its way, or the browser refused this one: the last picture stays
      } finally {
        URL.revokeObjectURL(url);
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
  }, [off, poster, px, show, plain]);
  return createPortal(<PosterSvg poster={poster} />, off);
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
