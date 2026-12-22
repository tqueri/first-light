/**
 * "The sky on your date" posters: what one poster holds, what it costs, and the short code it travels as (in the cart,
 * in the Stripe order and in the print link). Shared by the browser and the server, which checks everything again.
 */

/** Who sells and prints the posters: also the name on the Stripe page and the card statement. */
export const SELLER = "Studio Garden";
/** Where customers write. */
export const CONTACT = "david@studiogarden.ca";
/** The shop's two promises, said the same way everywhere. */
export const PROMISE = {
  time: "Printed and shipped within 5 business days",
  replace: "If your poster arrives damaged, or we made a mistake, we send you a new one for free",
} as const;
export const CURRENCY = "cad";

/** Prices in cents. The server reads them from here; what the browser sends is never trusted. */
export const SIZES = {
  "12x18": { label: "12 × 18 in", w: 304.8, h: 457.2, price: 4500, framed: true },
  // the printer has no frame of this size
  a3: { label: "A3 (29.7 × 42 cm)", w: 297, h: 420, price: 4500, framed: false },
} as const;
/** Three ways to draw the same sky: a plate from an old star atlas, stars from edge to edge without a word, or only the essentials. */
export const DESIGNS = { atlas: { label: "Atlas" }, full: { label: "Full sky" }, simple: { label: "Simple" } } as const;
/** What a frame adds to the price. The poster is the same with or without one. */
export const FRAMES = {
  none: { label: "No frame", price: 0 },
  black: { label: "Black", price: 5500 },
  oak: { label: "Oak", price: 5500 },
  white: { label: "White", price: 5500 },
} as const;
/** One price per order, whatever is in it: that of the bulkiest thing. Free from a certain amount. */
export const SHIPPING = {
  rolled: 1000,
  framed: 1500,
  freeFrom: 7500,
  countries: ["CA", "US"] as const,
  where: "Canada and the United States",
};
/** What the printer (Printful) calls each product. Only their black 12 × 18 frame is made in Canada; oak and white come from the United States. */
const VARIANTS: Record<SizeKey, Partial<Record<FrameKey, number>>> = {
  "12x18": { none: 3876, black: 4398, oak: 15026, white: 10752 },
  a3: { none: 48504 },
};
export const MAX_LINES = 8;
export const MAX_QTY = 10;

export type SizeKey = keyof typeof SIZES;
export type StyleKey = "night" | "paper";
export type FrameKey = keyof typeof FRAMES;
export type DesignKey = keyof typeof DESIGNS;

export type Poster = {
  /** moment shown, ms since 1970 (whole minutes) */
  t: number;
  tz: string;
  lat: number;
  lon: number;
  place: string;
  title: string;
  note: string;
  style: StyleKey;
  size: SizeKey;
  /** constellation names on the map; on the wordless "full" design, their lines */
  names: boolean;
  /** what Webb was looking at that day, or "" */
  webb: string;
  frame: FrameKey;
  design: DesignKey;
};

/** The circle of the sky on the paper, in mm. */
export function discOf(p: Pick<Poster, "size" | "design">) {
  const { w, h } = SIZES[p.size];
  // the zenith in the middle of the sheet, and the horizon just at its corners
  if (p.design === "full") return { R: Math.hypot(w, h) / 2, cx: w / 2, cy: h / 2 };
  return p.design === "atlas" ? { R: w * 0.375, cx: w / 2, cy: w * 0.375 + 37 } : { R: w * 0.4, cx: w / 2, cy: w / 2 + 8 };
}

/** The print file at 300 dots per inch, and the size of the sheet on the print page in CSS pixels (print-sheet.tsx). */
export function printPixels(p: Pick<Poster, "size">) {
  const { w, h } = SIZES[p.size];
  // whole pixels, rounded up: A3 is then 0.2 mm larger than the paper, and no white hair shows at its edge
  const css = (mm: number) => Math.ceil((mm / 25.4) * 96 - 0.01), dots = (mm: number) => Math.round((mm / 25.4) * 300);
  return { w: dots(w), h: dots(h), css: { w: css(w), h: css(h) } };
}

export const posterPrice = (p: Pick<Poster, "size" | "frame">) => SIZES[p.size].price + FRAMES[p.frame].price;
export function variantOf(p: Pick<Poster, "size" | "frame">): number {
  const id = VARIANTS[p.size][p.frame];
  if (!id) throw new Error(`the printer has no ${p.size} with frame ${p.frame}`);
  return id;
}
/** Delivery of a whole cart; `missing` is what still has to be added for it to be free. */
export function shippingFor(lines: { poster: Pick<Poster, "size" | "frame">; qty: number }[]) {
  const total = lines.reduce((n, l) => n + l.qty * posterPrice(l.poster), 0), missing = Math.max(0, SHIPPING.freeFrom - total);
  if (!missing) return { label: "Free delivery", price: 0, missing };
  return { label: "Delivery", price: lines.some((l) => l.poster.frame !== "none") ? SHIPPING.framed : SHIPPING.rolled, missing };
}
/** "12 × 18 in, atlas design, night colours, oak frame" */
export const posterSpec = (p: Pick<Poster, "size" | "style" | "frame" | "design">) => `${SIZES[p.size].label}, ${DESIGNS[p.design].label.toLowerCase()} design, ${p.style} colours, ${p.frame === "none" ? "no frame" : `${FRAMES[p.frame].label.toLowerCase()} frame`}`;

export const LIMITS = { title: 32, note: 70, place: 36, webb: 40 } as const;
const FIRST = Date.UTC(1900, 0, 1), LAST = Date.UTC(2100, 0, 1);

/** Returns a clean poster, or null if anything is off. Accepts anything: it runs on what strangers send. */
export function checkPoster(x: unknown): Poster | null {
  if (!x || typeof x !== "object") return null;
  const p = x as Record<string, unknown>;
  const num = (v: unknown, a: number, b: number) => typeof v === "number" && Number.isFinite(v) && v >= a && v <= b;
  // control characters out, spaces collapsed
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
  if (!num(p.t, FIRST, LAST) || !num(p.lat, -90, 90) || !num(p.lon, -180, 180)) return null;
  if (typeof p.size !== "string" || !Object.hasOwn(SIZES, p.size) || (p.style !== "night" && p.style !== "paper")) return null;
  if (typeof p.tz !== "string" || p.tz.length > 40) return null;
  // codes made before frames and designs existed have neither
  let frame = p.frame ?? "none";
  const design = p.design ?? "simple";
  if (typeof frame !== "string" || !Object.hasOwn(FRAMES, frame) || typeof design !== "string" || !Object.hasOwn(DESIGNS, design)) return null;
  // carts from before may hold a frame that is not made in that size
  if (!SIZES[p.size as SizeKey].framed) frame = "none";
  try {
    new Intl.DateTimeFormat("en", { timeZone: p.tz });
  } catch {
    return null;
  }
  return {
    t: Math.round((p.t as number) / 60_000) * 60_000, tz: p.tz, lat: p.lat as number, lon: p.lon as number,
    place: text(p.place, LIMITS.place), title: text(p.title, LIMITS.title), note: text(p.note, LIMITS.note),
    style: p.style, size: p.size as SizeKey, names: p.names === true, webb: text(p.webb, LIMITS.webb), frame: frame as FrameKey, design: design as DesignKey,
  };
}

/** One poster as URL-safe text. Stripe keeps at most 500 characters per field, so this has to stay short. */
export function encodePoster(p: Poster): string {
  const row = [p.t / 60_000, p.tz, +p.lat.toFixed(2), +p.lon.toFixed(2), p.place, p.title, p.note, p.style === "night" ? 1 : 0, p.size, p.names ? 1 : 0, p.webb, ...(p.design === "simple" ? (p.frame === "none" ? [] : [p.frame]) : [p.frame, p.design])];
  const bytes = new TextEncoder().encode(JSON.stringify(row));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodePoster(code: string): Poster | null {
  try {
    const s = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    const r = JSON.parse(new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0)))) as unknown[];
    return checkPoster({ t: (r[0] as number) * 60_000, tz: r[1], lat: r[2], lon: r[3], place: r[4], title: r[5], note: r[6], style: r[7] === 1 ? "night" : "paper", size: r[8], names: r[9] === 1, webb: r[10], frame: r[11], design: r[12] });
  } catch {
    return null;
  }
}
/** Longest code that still fits a Stripe field together with the rest of the print link. */
export const MAX_CODE = 390;

export const money = (cents: number) => new Intl.NumberFormat("en-CA", { style: "currency", currency: CURRENCY.toUpperCase(), currencyDisplay: "code" }).format(cents / 100);

/** A clock time in a time zone as a moment, summer time included. */
export function zonedTime(date: string, time: string, tz: string): number {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
  const shown = (t: number) => {
    const o = Object.fromEntries(parts.formatToParts(t).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second);
  };
  let t = wall;
  for (let i = 0; i < 2; i++) t += wall - shown(t);
  return Math.round(t / 60_000) * 60_000;
}

export const posterDate = (p: Pick<Poster, "t" | "tz">) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: p.tz, day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(p.t).replace(" at ", ", ");
export const coords = (p: Pick<Poster, "lat" | "lon">) =>
  `${Math.abs(p.lat).toFixed(1)}° ${p.lat >= 0 ? "N" : "S"}, ${Math.abs(p.lon).toFixed(1)}° ${p.lon >= 0 ? "E" : "W"}`;
