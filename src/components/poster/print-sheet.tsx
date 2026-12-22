"use client";

import { useCallback, useState } from "react";
import { areaOf, posterDate, posterSpec, printPixels, SIZES, STEEL, type Poster, type Side } from "@/lib/poster";
import { CardPage } from "./card-pages";
import { PosterSvg } from "./poster-svg";

/** One face of what was ordered, alone on the page when printed. `links` are the pages of its other faces. */
export function PrintSheet({ poster, side = "front", links = [] }: { poster: Poster; side?: Side; links?: { side: Side; href: string }[] }) {
  const [ready, setReady] = useState(false);
  const { w, h } = areaOf(poster), label = poster.on === "poster" ? SIZES[poster.size].label : poster.on === "card" ? "4 × 6 in" : `${w} × ${h} mm`;
  const { w: pw, h: ph } = printPixels(poster).css;
  // no colour at all behind a drawing for something white, like the inside and the back of a card
  const page = side !== "front" ? "#ffffff" : poster.on === "bottle" ? STEEL[poster.style] : poster.style === "night" ? "#070a14" : poster.on === "mug" ? "#ffffff" : "#fbf8f1";
  const done = useCallback(() => {
    document.fonts.ready.then(() => setReady(true));
  }, []);
  return (
    <div className="px-5 pb-20 pt-24 md:px-8 print:p-0">
      {/* The page takes the size of the paper, and everything but the poster goes away. The poster is fixed so that it can
          fill the sheet to the last hair: in the normal flow, rounding would push out a second, empty page. */}
      <style>{`
        @page { size: ${pw}px ${ph}px; margin: 0; }
        @media print {
          html, body { background: ${page} !important; margin: 0 !important; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
          body > header, body > footer, .screen-only { display: none !important; }
          .grain::after { display: none !important; }
          .sheet { position: fixed; left: 0; top: 0; width: ${pw}px !important; height: ${ph}px !important; max-width: none !important; margin: 0 !important; background: ${page}; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
          .sheet svg { width: ${pw}px !important; height: ${ph}px !important; }
        }`}</style>
      <div className="screen-only mx-auto mb-8 max-w-[720px]">
        <h1 className="text-2xl font-light">Print file: {poster.title || poster.place}</h1>
        <p className="mt-2 text-sm leading-relaxed text-fg-2">
          {posterSpec(poster)}. {poster.place}, {posterDate(poster)}. In the print window choose paper size {label},
          scale 100% and no margins, or save it as a PDF first.
        </p>
        {links.length > 1 && <p className="mt-3 flex gap-5 text-sm">{links.map((l) => (l.side === side ? <span key={l.side} className="text-fg">This is the {l.side}</span> : <a key={l.side} href={l.href} className="text-fg-2 underline underline-offset-4 hover:text-gold">See the {l.side}</a>))}</p>}
        <button type="button" disabled={!ready} onClick={() => window.print()} className="mt-5 h-12 rounded-full bg-fg px-7 text-sm font-medium text-ink transition hover:bg-gold disabled:opacity-50">
          {ready ? "Print or save as PDF" : "Preparing the file…"}
        </button>
      </div>
      <div className="sheet mx-auto max-w-[720px]" data-ready={ready}>
        {side === "front" ? <PosterSvg poster={poster} print className="h-auto w-full" onReady={done} /> : <CardPage poster={poster} side={side} print className="h-auto w-full" onReady={done} />}
      </div>
    </div>
  );
}
