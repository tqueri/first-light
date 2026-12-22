/**
 * "The sky on your date": what one poster or gift holds, what it costs, and the short code it travels as (in the cart,
 * in the Stripe order and in the print link). Shared by the browser and the server, which checks everything again.
 */

/** Who sells and prints the posters: also the name on the Stripe page and the card statement. */
export const SELLER = "Studio Garden";
/** Where customers write. */
export const CONTACT = "david@studiogarden.ca";
/** The shop's two promises, said the same way everywhere. */
export const PROMISE = {
  time: "Printed and shipped within 5 business days",
  replace: "If something arrives damaged, or we made a mistake, we send you a new one for free",
} as const;
export const CURRENCY = "cad";

/** Prices in cents. The server reads them from here; what the browser sends is never trusted. `drawn` is how much larger a design is drawn than printed. */
export const SIZES = {
  "12x18": { label: "12 × 18 in", w: 304.8, h: 457.2, drawn: 1, price: 5900, framed: true },
  // the printer has no frame of this size
  a3: { label: "A3 (29.7 × 42 cm)", w: 297, h: 420, drawn: 1, price: 5900, framed: false },
} as const;
/**
 * What else the same sky goes on. The size is that of the printed part in mm, as the printer gives it.
 *
 * The drawings of the mug and the bottle go `around` them. These numbers are read from the printer's own pictures of a
 * numbered drawing: it covers `turn` degrees, and its places `front` and `back` (from 0 to 1) are what one sees with the
 * handle on the right and on the left. The bottle has a bare strip of 4 mm where the two ends of its drawing meet, at the
 * back. The horizon is at `ground`, from the top of the drawing to its foot.
 *
 * The card is drawn at twice its size, or the words of the designs would be too small to read. Its sheet is 1.7 mm larger
 * than the card on every side, which the printer cuts off.
 */
export const GIFTS = {
  mug: { label: "Mug", name: "Star map mug", spec: "Ceramic mug, 11 oz (325 ml), black inside", w: 228.6, h: 88.9, drawn: 1, price: 3900, around: { front: 0.789, back: 0.211, turn: 311, ground: 0.745 } },
  bottle: { label: "Bottle", name: "Star map bottle", spec: "Stainless steel water bottle, 17 oz (500 ml)", w: 216.5, h: 133.95, drawn: 1, price: 6900, around: { front: 0.5, back: 0, turn: 354, ground: 0.6 } },
  card: { label: "Card", name: "Star map card", spec: "Folded card, 4 × 6 in, with its envelope", w: 210, h: 311.9, drawn: 2, price: 1400, around: null },
} as const;
/** The bottles are black or white, and so is what their drawings are made on: this colour is not printed. */
export const STEEL: Record<StyleKey, string> = { night: "#000000", paper: "#ffffff" };
/** What is cut off the sheet of a card on each side, in the same doubled mm. */
export const TRIM = { x: 3.4, y: 3.55 } as const;
/**
 * Ways to draw the same sky: a title so large that it crosses the edge of the sky, a plate from an old star atlas, a sky
 * that hangs from the top of the sheet, stars from edge to edge without a word, or only the essentials.
 */
export const DESIGNS = { bold: { label: "Bold" }, atlas: { label: "Atlas" }, dome: { label: "Dome" }, full: { label: "Full sky" }, simple: { label: "Simple" } } as const;
/** The designs to choose from. A card has no room for the small print of the others, and a line near its edge would show how it was cut. */
export const designsOf = (on: ProductKey): readonly DesignKey[] => (on === "poster" ? (Object.keys(DESIGNS) as DesignKey[]) : on === "card" ? ["bold", "dome", "full"] : []);
/** What a frame adds to the price. The poster is the same with or without one. */
export const FRAMES = {
  none: { label: "No frame", price: 0 },
  black: { label: "Black", price: 9000 },
  oak: { label: "Oak", price: 9000 },
  white: { label: "White", price: 9000 },
} as const;
/** Every framed poster of an order after the first costs a quarter less. */
export const SECOND = { off: 0.25, label: "25% off every framed poster after the first" } as const;
/** One price per order, whatever is in it. Free from a certain amount, so always free with a frame. */
export const SHIPPING = {
  price: 1000,
  freeFrom: 9500,
  countries: ["CA", "US"] as const,
  where: "Canada and the United States",
};
/**
 * What reaches Canada from another country, by the printer's own rates, and what customs may then ask for at the door.
 * Each one goes on after "For an address in Canada, ". Bottles and cards leave from Latvia one day and from the United States
 * the next. Everything else leaves from Canada, and whatever goes to the United States leaves from there.
 */
export const ABROAD = {
  frame: "oak and white frames come from the United States, so customs may ask for taxes at the door.",
  bottle: "the bottle comes from Europe or the United States: order about three weeks ahead. Customs often ask for taxes and a fee at the door, about $20.",
  card: "cards come from Europe or the United States: order about two weeks ahead. Customs may ask for taxes at the door on more than one.",
} as const;
/** What the printer (Printful) calls each product. */
const VARIANTS: Record<SizeKey, Partial<Record<FrameKey, number>>> = {
  "12x18": { none: 3876, black: 4398, oak: 15026, white: 10752 },
  a3: { none: 48504 },
};
const GIFT_VARIANTS: Record<GiftKey, Record<StyleKey, number>> = { mug: { night: 11051, paper: 11051 }, bottle: { night: 16030, paper: 10798 }, card: { night: 14457, paper: 14457 } };
export const MAX_LINES = 8;
export const MAX_QTY = 10;

export type SizeKey = keyof typeof SIZES;
export type StyleKey = "night" | "paper";
export type FrameKey = keyof typeof FRAMES;
export type DesignKey = keyof typeof DESIGNS;
export type GiftKey = keyof typeof GIFTS;
export type ProductKey = "poster" | GiftKey;

export type Poster = {
  /** moment shown, ms since 1970 (whole minutes) */
  t: number;
  tz: string;
  lat: number;
  lon: number;
  place: string;
  title: string;
  /** under the title of a poster; inside a card, where it may have several lines */
  note: string;
  style: StyleKey;
  size: SizeKey;
  /** constellation names on the map; on the wordless "full" design, their lines */
  names: boolean;
  /** what Webb was looking at that day, or "" */
  webb: string;
  frame: FrameKey;
  design: DesignKey;
  /** what it is printed on; size, frame and design only mean something for a poster */
  on: ProductKey;
};

type Thing = Pick<Poster, "size" | "on">;
const thing = (p: Thing) => (p.on === "poster" ? SIZES[p.size] : GIFTS[p.on]);
export const isGift = (on: unknown): on is GiftKey => typeof on === "string" && Object.hasOwn(GIFTS, on);
/** The surface a design is laid out on, in mm: the paper, or the printed part of a gift. */
export const areaOf = (p: Thing) => ({ w: thing(p).w, h: thing(p).h });
/** Where a drawing that goes all around faces the holder, and what is seen from the other side. */
export const facesOf = (p: Pick<Poster, "on">) => (p.on === "poster" ? null : GIFTS[p.on].around) ?? { front: 0.5, back: 0, turn: 360, ground: 0.745 };
/** Does the drawing go all around, with the horizon along the bottom? */
export const goesAround = (on: ProductKey) => on !== "poster" && GIFTS[on].around !== null;

/** The faces that are printed, and what the printer calls each. What is not listed stays white. */
export type Side = "front" | "inside" | "back";
export function sidesOf(p: Pick<Poster, "on" | "note">): { side: Side; place: string }[] {
  if (p.on !== "card") return [{ side: "front", place: "default" }];
  // "inside2" is on the right when the card opens
  return [{ side: "front", place: "front" }, ...(p.note ? [{ side: "inside" as const, place: "inside2" }] : []), { side: "back", place: "back" }];
}
/** What is drawn on the front: the message of a card is inside it. */
export const frontOf = (p: Poster): Poster => (p.on === "card" && p.note ? { ...p, note: "" } : p);

/** Rough width of a text in ems, on the generous side, to keep long ones inside the poster. */
export const ems = (s: string) => [...s].reduce((n, ch) => n + (/[ .,'’:;!|iljtfrI()-]/.test(ch) ? 0.34 : /[mwMW@%—]/.test(ch) ? 0.92 : /[A-Z0-9]/.test(ch) || ch > "\u2e80" ? 0.7 : 0.57), 0);
/** Measured widths of the posters' serif at its boldest, in hundredths of an em, from the space to "~". */
const SERIF = [24, 26, 30, 53, 42, 58, 71, 15, 31, 31, 45, 40, 23, 33, 21, 35, 48, 34, 41, 40, 46, 41, 47, 43, 49, 47, 21, 23, 41, 47, 41, 34, 73, 72, 59, 69, 70, 55, 52, 73, 77, 34, 34, 66, 55, 85, 74, 77, 55, 77, 69, 51, 64, 71, 67, 92, 65, 62, 61, 28, 35, 28, 40, 40, 22, 42, 52, 42, 52, 42, 31, 45, 51, 27, 27, 50, 27, 78, 53, 49, 52, 50, 38, 34, 34, 51, 44, 68, 44, 43, 41, 29, 17, 29, 45];
/** Width of a text in that serif, in ems; letters it does not know count as wide ones. */
export const serifEms = (s: string) => Math.max(1, [...s.normalize("NFD").replace(/[\u0300-\u036f]/g, "")].reduce((n, ch) => n + (SERIF[ch.charCodeAt(0) - 32] ?? (ch > "\u2e80" ? 105 : 93)) / 100, 0));

/** A title on up to `most` lines `lead` ems apart, broken where the letters can be largest, without a "&" left on its own. `even` also looks for lines of about the same length. */
export function breakTitle(title: string, most: number, W: number, H: number, max: number, lead: number, even = false) {
  const words = title.split(" ");
  let best = { lines: [title], size: 0 }, top = 0;
  const go = (i: number, lines: string[]) => {
    if (i === words.length) {
      const size = Math.min(max, W / Math.max(...lines.map(serifEms)), H / (lines.length * lead));
      const long = lines.map(serifEms), same = even ? 0.88 + (0.12 * Math.min(...long)) / Math.max(...long) : 1;
      const score = size * (1.06 - 0.06 * lines.length) * (lines.length > 1 && lines.some((l) => l.length < 3) ? 0.85 : 1) * same;
      if (score > top) [best, top] = [{ lines, size }, score];
      return;
    }
    if (lines.length < most) go(i + 1, [...lines, words[i]]);
    if (lines.length) go(i + 1, [...lines.slice(0, -1), `${lines.at(-1)} ${words[i]}`]);
  };
  go(0, []);
  return best;
}
/** Letters and old-style figures that reach under the line. */
const DROPS = /[gjpqyçşţJQ,;34579]/;
export const dropOf = (line: string, size: number) => size * (DROPS.test(line) ? 0.25 : 0.09);

type Words = Partial<Pick<Poster, "title" | "note" | "place">>;
/**
 * The "Bold" design: where its title and its sky are, in mm. The sky always reaches into the first line. The sheet cuts
 * it on the right, but only what stood lower than 9 degrees in the west: the evening's planets and young Moon stay.
 */
export function boldLayout(p: Thing & Words) {
  const { w: W, h: H } = areaOf(p), m = 20, foot = H - 21, lead = 0.84;
  const { lines, size } = breakTitle(p.title || p.place || "The night we met", 3, W - 2 * m, H * 0.5, W * 0.4, lead);
  const last = foot - (p.note ? 34 : 19) - dropOf(lines.at(-1)!, size), base = lines.map((_, i) => last - (lines.length - 1 - i) * size * lead);
  const end = base[0] - size * 0.2, R = Math.min(W * 0.5, Math.max(W * 0.47, (end - m) / 2));
  return { W, H, m, foot, lines, size, base, R, cx: W - R * 0.85, cy: Math.max(R + m, end - R) };
}

/** The colours of the sky itself: "Bold" sets a pale sky on a dark sheet and the other way round, "Dome" is always night. */
export const discStyle = (p: Pick<Poster, "design" | "style">): StyleKey => (p.design === "dome" || (p.design === "bold" && p.style === "paper") ? "night" : p.design === "bold" ? "paper" : p.style);

/** The circle of the sky on the paper, in mm. */
export function discOf(p: Thing & Pick<Poster, "design"> & Words) {
  const { w, h } = areaOf(p);
  if (p.design === "bold") return boldLayout(p);
  // wider than the sheet; the zenith is on it, and the southern horizon is its lower edge
  if (p.design === "dome") return { R: w * 0.72, cx: w / 2, cy: h * 0.655 - w * 0.72 };
  // the zenith in the middle of the sheet, and the horizon just at its corners
  if (p.design === "full") return { R: Math.hypot(w, h) / 2, cx: w / 2, cy: h / 2 };
  return p.design === "atlas" ? { R: w * 0.375, cx: w / 2, cy: w * 0.375 + 37 } : { R: w * 0.4, cx: w / 2, cy: w / 2 + 8 };
}

/** The print file at 300 dots per inch, and the size of the sheet on the print page in CSS pixels (print-sheet.tsx). */
export function printPixels(p: Thing) {
  const { w, h, drawn } = thing(p);
  // whole pixels, rounded up: A3 is then 0.2 mm larger than the paper, and no white hair shows at its edge
  const css = (mm: number) => Math.ceil((mm / 25.4) * 96 - 0.01), dots = (mm: number) => Math.round((mm / drawn / 25.4) * 300);
  return { w: dots(w), h: dots(h), css: { w: css(w), h: css(h) } };
}

export const posterPrice = (p: Thing & Pick<Poster, "frame">) => thing(p).price + FRAMES[p.frame].price;
export function variantOf(p: Pick<Poster, "size" | "frame" | "on" | "style">): number {
  if (p.on !== "poster") return GIFT_VARIANTS[p.on][p.style];
  const id = VARIANTS[p.size][p.frame];
  if (!id) throw new Error(`the printer has no ${p.size} with frame ${p.frame}`);
  return id;
}
export type Priced = { qty: number; unit: number; /** how many of them cost less, and what each of those costs */ less: number; lessUnit: number; amount: number };
/**
 * What a whole cart costs, the same sum for the cart page and for Stripe: each line, what the reduction takes off, and
 * delivery. `missing` is what still has to be added for delivery to be free.
 */
export function totalOf(lines: { poster: Thing & Pick<Poster, "frame">; qty: number }[]) {
  let first = true, list = 0;
  const rows = lines.map(({ poster, qty }): Priced => {
    const unit = posterPrice(poster), lessUnit = Math.round(unit * (1 - SECOND.off)), less = poster.frame === "none" ? 0 : first ? qty - 1 : qty;
    if (poster.frame !== "none") first = false;
    list += qty * unit;
    return { qty, unit, less, lessUnit, amount: (qty - less) * unit + less * lessUnit };
  });
  const goods = rows.reduce((n, r) => n + r.amount, 0), missing = Math.max(0, SHIPPING.freeFrom - goods);
  return { rows, list, goods, saved: list - goods, missing, delivery: missing ? { label: "Delivery", price: SHIPPING.price } : { label: "Free delivery", price: 0 } };
}
/** "Star map mug: The night we met" */
export const productName = (p: Pick<Poster, "on" | "title">) => `${p.on === "poster" ? "Star map poster" : GIFTS[p.on].name}${p.title ? `: ${p.title}` : ""}`;
/** "12 × 18 in, atlas design, night colours, oak frame" */
export function posterSpec(p: Pick<Poster, "size" | "style" | "frame" | "design" | "on" | "note">): string {
  if (p.on === "mug") return `${GIFTS.mug.spec}, ${p.style === "night" ? "night sky" : "white sky"}`;
  if (p.on === "bottle") return `${GIFTS.bottle.spec}, ${p.style === "night" ? "black" : "white"}`;
  const look = `${DESIGNS[p.design].label.toLowerCase()} design, ${p.style} colours`;
  if (p.on === "card") return `${GIFTS.card.spec}, ${look}, ${p.note ? "your message inside" : "blank inside"}`;
  return `${SIZES[p.size].label}, ${look}, ${p.frame === "none" ? "no frame" : `${FRAMES[p.frame].label.toLowerCase()} frame`}`;
}

/** What the serif of the drawings can print, as hexadecimal code points: Latin, Vietnamese and Cyrillic. */
const LETTERS = "20-7e a0-ac ae-b4 b6-17f 18f 192 197 1a0-1a1 1af-1b0 1cd-1dc 1e2-1e3 1e6-1eb 1f8-21b 232-233 237 244 251 259 261 268 289 2bb-2bc 2be-2bf 2c6-2c7 2ca-2cb 2da 2dc-2dd 400-45f 462-463 46a-46b 472-475 48a-4a5 4a8-4ff 510-513 51a-51d 524-529 52e-52f 1e0c-1e0f 1e20-1e21 1e24-1e25 1e2a-1e2b 1e30-1e31 1e36-1e3b 1e3e-1e4b 1e5a-1e63 1e6c-1e6f 1e80-1e85 1e8e-1e8f 1e92-1e93 1e97 1e9e 1ea0-1ef9 2010-2014 2018-201a 201c-201e 2020-2022 2026-2027 2030 2032-2033 2039-203a 2042-2044 20ab-20ac 2116 2122 2191 2193 2212";
/** The signs we drew ourselves (components/poster/signs.woff2), each with what people type for it. */
const SIGNS = [["♥", "2661 2763-2764 1f493-1f49f 1f5a4 1f90d-1f90e 1f9e1 1fa75-1fa77"], ["★", "2606 2b50 1f31f"], ["✦", "2727-2728"], ["☾", "263d 1f319 1f31b-1f31c"], ["∞", "267e"]] as const;
const anyOf = (codes: string, not = "") => new RegExp(`[${not}${codes.split(" ").map((r) => r.split("-").map((h) => `\\u{${h}}`).join("-")).join("")}]`, "gu");
const ALIKE = SIGNS.map(([sign, codes]) => [sign, anyOf(codes)] as const), STRANGE = anyOf(`${LETTERS} 2665 2605 2726 263e 221e`, "^");
/** A text as it can be printed: every heart is our heart, and what no font here can draw is left out. The preview then shows what the printer gets. */
export const printable = (s: string) => ALIKE.reduce((t, [sign, like]) => t.replace(like, sign), s.normalize("NFC")).replace(STRANGE, "");
/** What printable() leaves out, to tell whoever typed it: "🎂 😍". */
export function unprintable(s: string): string {
  const parts = typeof Intl.Segmenter === "function" ? Array.from(new Intl.Segmenter().segment(s), (x) => x.segment) : [...s];
  return [...new Set(parts.filter((x) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(x) && !printable(x).trim()))].join(" ");
}

export const LIMITS = { title: 32, note: 70, place: 36, webb: 40, inside: 200 } as const;
const FIRST = Date.UTC(1900, 0, 1), LAST = Date.UTC(2100, 0, 1);

/** Returns a clean poster, or null if anything is off. Accepts anything: it runs on what strangers send. */
export function checkPoster(x: unknown): Poster | null {
  if (!x || typeof x !== "object") return null;
  const p = x as Record<string, unknown>;
  const num = (v: unknown, a: number, b: number) => typeof v === "number" && Number.isFinite(v) && v >= a && v <= b;
  // control characters out, spaces collapsed
  const text = (v: unknown, max: number) => (typeof v === "string" ? printable(v.replace(/[\u0000-\u001f\u007f\s]/g, " ")).replace(/ +/g, " ").trim().slice(0, max).trim() : "");
  // the message inside a card keeps its lines, eight at most
  const lines = (v: unknown, max: number) => {
    const rows = typeof v === "string" ? v.slice(0, 1000).split(/\r\n?|\n/).map((l) => text(l, max)).join("\n").replace(/\n{3,}/g, "\n\n").trim().split("\n") : [];
    return [...rows.slice(0, 7), ...(rows.length > 7 ? [rows.slice(7).filter(Boolean).join(" ")] : [])].join("\n").slice(0, max).trim();
  };
  if (!num(p.t, FIRST, LAST) || !num(p.lat, -90, 90) || !num(p.lon, -180, 180)) return null;
  if (typeof p.size !== "string" || !Object.hasOwn(SIZES, p.size) || (p.style !== "night" && p.style !== "paper")) return null;
  if (typeof p.tz !== "string" || p.tz.length > 40) return null;
  // codes made before frames and designs existed have neither
  let frame = p.frame ?? "none";
  const design = p.design ?? "simple";
  if (typeof frame !== "string" || !Object.hasOwn(FRAMES, frame) || typeof design !== "string" || !Object.hasOwn(DESIGNS, design)) return null;
  // codes of posters do not say so
  const on = p.on ?? "poster";
  if (on !== "poster" && !isGift(on)) return null;
  const gift = on !== "poster", choice = designsOf(on);
  // carts from before may hold a frame that is not made in that size
  if (gift || !SIZES[p.size as SizeKey].framed) frame = "none";
  try {
    new Intl.DateTimeFormat("en", { timeZone: p.tz });
  } catch {
    return null;
  }
  return {
    t: Math.round((p.t as number) / 60_000) * 60_000, tz: p.tz, lat: p.lat as number, lon: p.lon as number,
    place: text(p.place, LIMITS.place), title: text(p.title, LIMITS.title), note: on === "card" ? lines(p.note, LIMITS.inside) : gift ? "" : text(p.note, LIMITS.note),
    style: p.style, size: gift ? "12x18" : (p.size as SizeKey), names: p.names === true, webb: gift ? "" : text(p.webb, LIMITS.webb), frame: frame as FrameKey, design: choice.includes(design as DesignKey) ? (design as DesignKey) : (choice[0] ?? "simple"), on,
  };
}

/** One poster as URL-safe text. Stripe keeps at most 500 characters per field, so this has to stay short. */
export function encodePoster(p: Poster): string {
  const row = [p.t / 60_000, p.tz, +p.lat.toFixed(2), +p.lon.toFixed(2), p.place, p.title, p.note, p.style === "night" ? 1 : 0, p.size, p.names ? 1 : 0, p.webb, ...(p.on !== "poster" ? [p.frame, p.design, p.on] : p.design === "simple" ? (p.frame === "none" ? [] : [p.frame]) : [p.frame, p.design])];
  const bytes = new TextEncoder().encode(JSON.stringify(row));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodePoster(code: string): Poster | null {
  try {
    const s = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    const r = JSON.parse(new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0)))) as unknown[];
    return checkPoster({ t: (r[0] as number) * 60_000, tz: r[1], lat: r[2], lon: r[3], place: r[4], title: r[5], note: r[6], style: r[7] === 1 ? "night" : "paper", size: r[8], names: r[9] === 1, webb: r[10], frame: r[11], design: r[12], on: r[13] });
  } catch {
    return null;
  }
}
/** Longest code that still fits a Stripe field after the number of copies (order-line.ts). */
export const MAX_CODE = 480;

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
