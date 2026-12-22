"use client";

/**
 * What shoppers see: a small picture of the poster with a watermark burnt in. The sharp drawing never enters the page;
 * it is rendered off the page, turned into pixels here, and only the signed print link of a paid order shows it whole.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { discOf, discStyle, posterDate, SIZES, type Poster } from "@/lib/poster";
import { serif } from "./fonts";
import { PosterSvg } from "./poster-svg";

/**
 * The poster's typefaces as @font-face rules with the files inside: a picture made from an SVG cannot reach the page's
 * fonts. Only the files with the basic Latin letters; they are named PosterFont and PosterSerif there.
 */
let faces: Promise<string> | null = null;
function loadFaces(): Promise<string> {
  const first = (list: string) => list.split(",")[0].replace(/["']/g, "").trim();
  faces ??= (async () => {
    const wanted = new Map([[first(getComputedStyle(document.documentElement).getPropertyValue("--font-geist")), "PosterFont"], [first(serif.style.fontFamily), "PosterSerif"]]);
    const jobs: Promise<string>[] = [];
    for (const sheet of document.styleSheets) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue; // another site's stylesheet
      }
      for (const r of rules) {
        const name = r instanceof CSSFontFaceRule && wanted.get(first(r.style.getPropertyValue("font-family")));
        if (!name || !/U\+0+(-|0*,|$)|U\+0-/i.test(r.style.getPropertyValue("unicode-range") || "U+0-")) continue;
        const url = /url\(["']?([^"')]+)/.exec(r.style.getPropertyValue("src"))?.[1];
        if (!url) continue;
        jobs.push((async () => {
          const blob = await (await fetch(new URL(url, sheet.href ?? location.href))).blob();
          const file = await new Promise<string>((ok, no) => {
            const f = new FileReader();
            f.onload = () => ok(String(f.result));
            f.onerror = () => no(f.error);
            f.readAsDataURL(blob);
          });
          return `@font-face{font-family:${name};src:url(${file});font-weight:100 900;font-style:${r.style.getPropertyValue("font-style") || "normal"}}`;
        })());
      }
    }
    return (await Promise.all(jobs)).join("");
  })().catch(() => "");
  return faces;
}

function watermark(g: CanvasRenderingContext2D, W: number, H: number, dark: boolean) {
  g.save();
  g.translate(W / 2, H / 2);
  g.rotate(-Math.PI / 6);
  const size = W / 26;
  g.font = `500 ${size}px sans-serif`;
  g.textAlign = "center";
  g.fillStyle = dark ? "rgb(255 255 255 / .065)" : "rgb(24 32 64 / .075)";
  const reach = Math.hypot(W, H) / 2, dx = size * 9.6, dy = size * 3.4;
  for (let j = 0, y = -reach; y < reach; y += dy, j++)
    for (let x = -reach + (j % 2) * (dx / 2); x < reach + dx; x += dx) g.fillText("deepframe preview", x, y);
  g.restore();
}

export function PosterPreview({ poster, px = 640, className }: { poster: Poster; px?: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [off] = useState(() => document.createElement("div"));
  const { w, h } = SIZES[poster.size];
  const H = Math.round((px * h) / w), dark = poster.style === "night", { R, cx, cy } = discOf(poster), darkSky = discStyle(poster) === "night";

  useEffect(() => {
    let live = true, timer = 0;
    const paint = async () => {
      const svg = off.querySelector("svg");
      const c = canvas.current;
      if (!svg || !c) return;
      const face = await loadFaces();
      let s = new XMLSerializer().serializeToString(svg).replaceAll("var(--font-geist)", "PosterFont").replaceAll("var(--font-poster)", "PosterSerif");
      s = s.replace(/<svg /, `<svg width="${px * 2}" height="${H * 2}" `);
      if (face) s = s.replace(/(<svg[^>]*>)/, (tag) => `${tag}<style>${face}</style>`);
      const url = URL.createObjectURL(new Blob([s], { type: "image/svg+xml" }));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        if (!live) return;
        const g = c.getContext("2d")!;
        g.imageSmoothingQuality = "high";
        g.drawImage(img, 0, 0, px, H);
        // the marks have to show on the sheet and on the sky, which may be a dark one on light paper or the reverse
        const sky = new Path2D(), sheet = new Path2D(), k = px / w;
        sky.arc(cx * k, cy * k, R * k, 0, 2 * Math.PI);
        sheet.rect(0, 0, px, H);
        sheet.addPath(sky);
        for (const [area, light] of [[sheet, dark], [sky, darkSky]] as const) {
          g.save();
          g.clip(area, "evenodd");
          watermark(g, px, H, light);
          g.restore();
        }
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
  }, [off, px, w, H, dark, darkSky, R, cx, cy]);

  return (
    <>
      <canvas
        ref={canvas}
        width={px}
        height={H}
        role="img"
        aria-label={`Preview: ${poster.title ? `${poster.title}. ` : ""}The sky over ${poster.place} on ${posterDate(poster)}`}
        className={className}
        style={{ background: dark ? "#070a14" : "#fbf8f1" }}
      />
      {createPortal(<PosterSvg poster={poster} />, off)}
    </>
  );
}
