"use client";

/**
 * What shoppers see: a small picture of the poster with a watermark burnt in. The sharp drawing never enters the page;
 * it is rendered off the page, turned into pixels here, and only the signed print link of a paid order shows it whole.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { posterDate, SIZES, type Poster } from "@/lib/poster";
import { PosterSvg } from "./poster-svg";

/** The site's font as a data URL: a picture made from an SVG cannot reach the page's fonts. */
let font: Promise<string> | null = null;
function loadFont(): Promise<string> {
  font ??= (async () => {
    const family = getComputedStyle(document.documentElement).getPropertyValue("--font-geist").split(",")[0].replace(/["']/g, "").trim();
    for (const sheet of document.styleSheets) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue; // another site's stylesheet
      }
      for (const r of rules) {
        if (!(r instanceof CSSFontFaceRule) || r.style.getPropertyValue("font-family").replace(/["']/g, "") !== family) continue;
        // the file with the basic Latin letters
        if (!/U\+0+(-|0*,|$)|U\+0-/i.test(r.style.getPropertyValue("unicode-range") || "U+0-")) continue;
        const url = /url\(["']?([^"')]+)/.exec(r.style.getPropertyValue("src"))?.[1];
        if (!url) continue;
        const blob = await (await fetch(new URL(url, sheet.href ?? location.href))).blob();
        return await new Promise<string>((ok, no) => {
          const f = new FileReader();
          f.onload = () => ok(String(f.result));
          f.onerror = () => no(f.error);
          f.readAsDataURL(blob);
        });
      }
    }
    return "";
  })().catch(() => "");
  return font;
}

function watermark(g: CanvasRenderingContext2D, W: number, H: number, dark: boolean) {
  g.save();
  g.translate(W / 2, H / 2);
  g.rotate(-Math.PI / 6);
  const size = W / 17;
  g.font = `500 ${size}px sans-serif`;
  g.textAlign = "center";
  g.fillStyle = dark ? "rgb(255 255 255 / .17)" : "rgb(24 32 64 / .15)";
  const reach = Math.hypot(W, H) / 2, dx = size * 9.4, dy = size * 3.6;
  for (let j = 0, y = -reach; y < reach; y += dy, j++)
    for (let x = -reach + (j % 2) * (dx / 2); x < reach + dx; x += dx) g.fillText("deepframe preview", x, y);
  g.restore();
}

export function PosterPreview({ poster, px = 640, className }: { poster: Poster; px?: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [off] = useState(() => document.createElement("div"));
  const { w, h } = SIZES[poster.size];
  const H = Math.round((px * h) / w), dark = poster.style === "night";

  useEffect(() => {
    let live = true, timer = 0;
    const paint = async () => {
      const svg = off.querySelector("svg");
      const c = canvas.current;
      if (!svg || !c) return;
      const face = await loadFont();
      let s = new XMLSerializer().serializeToString(svg).replaceAll("var(--font-geist)", "PosterFont");
      s = s.replace(/<svg /, `<svg width="${px * 2}" height="${H * 2}" `);
      if (face) s = s.replace(/(<svg[^>]*>)/, `$1<style>@font-face{font-family:PosterFont;src:url(${face});font-weight:100 900}</style>`);
      const url = URL.createObjectURL(new Blob([s], { type: "image/svg+xml" }));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        if (!live) return;
        const g = c.getContext("2d")!;
        g.imageSmoothingQuality = "high";
        g.drawImage(img, 0, 0, px, H);
        watermark(g, px, H, dark);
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
  }, [off, px, H, dark]);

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
