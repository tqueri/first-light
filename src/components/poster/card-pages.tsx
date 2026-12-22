"use client";

/**
 * The other faces of a card: the message inside, on the right when it opens, and the back, which says what the front is.
 * Drawn at twice their size, in millimetres, like the front (poster-svg.tsx).
 */
import { useEffect } from "react";
import { areaOf, coords, posterDate, SELLER, serifEms, type Poster, type Side } from "@/lib/poster";
import { serif, SERIF } from "./fonts";
import { spark } from "./poster-atlas";
import { LOOK } from "./poster-svg";

/** One paragraph on lines of at most `room` ems; a word longer than that is cut. */
function wrap(row: string, room: number): string[] {
  const out: string[] = [];
  let line = "";
  for (let word of row.split(" ")) {
    if (line && serifEms(`${line} ${word}`) > room) {
      out.push(line);
      line = "";
    }
    while (serifEms(word) > room) {
      let n = word.length - 1;
      while (n > 1 && serifEms(word.slice(0, n)) > room) n--;
      out.push(word.slice(0, n));
      word = word.slice(n);
    }
    line = line ? `${line} ${word}` : word;
  }
  return [...out, line];
}
/** The same number of lines, but all about as long: a last word on its own would look like a mistake. */
function even(row: string, room: number): string[] {
  const { length } = wrap(row, room);
  while (length > 1 && room > 4 && wrap(row, room - 0.25).length === length) room -= 0.25;
  return wrap(row, room);
}
/** A message in letters as large as the page allows. */
export function layMessage(text: string, W: number, H: number) {
  const rows = text.split("\n"), lay = (size: number) => rows.flatMap((r) => wrap(r, W / size));
  let size = 13;
  while (size > 7.5 && lay(size).length * size * 1.34 > H) size -= 0.5;
  return { size, lines: rows.flatMap((r) => even(r, W / size)), lead: size * 1.34 };
}

function Inside({ p, W, H }: { p: Poster; W: number; H: number }) {
  const { size, lines, lead } = layMessage(p.note, W - 58, H * 0.6), c = LOOK.paper;
  const top = H * 0.48 - ((lines.length - 1) * lead) / 2 + size * 0.25;
  return (
    <>
      <path d={spark(4.6, W / 2, top - size * 0.7 - 17)} fill={c.planet} />
      <g fill={c.text} fontSize={size} fontWeight={500} textAnchor="middle">
        {lines.map((l, i) => l && <text key={i} x={W / 2} y={top + i * lead}>{l}</text>)}
      </g>
    </>
  );
}

/**
 * The printer puts a square code in the corner of every back, for its own use, and there is no way to refuse it. On white
 * it looks like the code of any card from a shop. The preview shows it (its squares mean nothing), so that nobody is
 * surprised.
 */
const CODE = (() => {
  let d = "";
  for (let y = 0; y < 21; y++)
    for (let x = 0; x < 21; x++) {
      const eye = Math.min(...[[x, y], [20 - x, y], [x, 20 - y]].map(([a, b]) => Math.max(Math.abs(a - 3), Math.abs(b - 3))));
      if (eye > 4 ? (Math.abs(Math.sin(x * 12.9898 + y * 78.233)) * 43758.5453) % 1 < 0.5 : eye < 2 || eye === 3) d += `M${x} ${y}h1v1h-1z`;
    }
  return d;
})();

function Back({ p, W, H, print }: { p: Poster; W: number; H: number; print: boolean }) {
  const c = LOOK.paper, over = `The sky over ${p.place}`, fit = (s: string, max: number) => Math.min(max, (W - 56) / serifEms(s));
  return (
    <>
      {!print && <path d={CODE} fill="#26272b" transform={`translate(9 ${H - 30.6}) scale(${20.6 / 21})`} />}
      <g textAnchor="middle" fill={c.text} fontWeight={500}>
        <path d={spark(4.2, W / 2, H - 98)} fill={c.planet} />
        <text x={W / 2} y={H - 77} fontSize={fit(over, 11.5)}>{over}</text>
        <text x={W / 2} y={H - 64.5} fontSize={9}>{posterDate(p)}</text>
        <text x={W / 2} y={H - 53.5} fill={c.soft} fontSize={8}>{coords(p)}</text>
        <text x={W / 2} y={H - 40} fill={c.soft} fontSize={7.4} fontStyle="italic">Every star is where it was at that minute.</text>
        <text x={W / 2} y={H - 19} fill={c.soft} fontSize={5.2} fontWeight={600} letterSpacing={1.5}>{SELLER.toUpperCase()}</text>
      </g>
    </>
  );
}

/** Nothing here has to be loaded but the typeface, so it is ready as soon as that is. */
export function CardPage({ poster: p, side, print = false, className, onReady }: { poster: Poster; side: Exclude<Side, "front">; print?: boolean; className?: string; onReady?: () => void }) {
  const { w: W, h: H } = areaOf(p), Page = side === "inside" ? Inside : Back;
  useEffect(() => {
    let live = true;
    const face = serif.style.fontFamily, words = `${p.note} ${p.place}`;
    Promise.all([document.fonts.load(`500 20px ${face}`, words), document.fonts.load(`italic 500 20px ${face}`)]).then(() => live && onReady?.(), () => live && onReady?.());
    return () => {
      live = false;
    };
  }, [onReady, p.note, p.place]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio={print ? "xMidYMid slice" : undefined} role="img" aria-label={side === "inside" ? `Inside the card: ${p.note || "blank"}` : `Back of the card. The sky over ${p.place} on ${posterDate(p)}`} className={className} style={{ display: "block" }}>
      <g className={serif.variable} style={{ fontFamily: SERIF }}><Page p={p} W={W} H={H} print={print} /></g>
    </svg>
  );
}
