/**
 * "The sky on your date" posters: what one poster holds, what it costs, and the short code it travels as (in the cart,
 * in the Stripe order and in the print link). Shared by the browser and the server, which checks everything again.
 */

/** Who sells and prints the posters: also the name on the Stripe page and the card statement. */
export const SELLER = "Studio Garden";
export const CURRENCY = "cad";

/** Prices in cents. The server reads them from here; what the browser sends is never trusted. */
export const SIZES = {
  "12x18": { label: "12 × 18 in", w: 304.8, h: 457.2, price: 4500 },
  a3: { label: "A3 (29.7 × 42 cm)", w: 297, h: 420, price: 4200 },
} as const;
export const SHIPPING = { label: "Shipping, rolled in a tube", price: 1500, countries: ["CA", "US"] as const, where: "Canada and the United States" };
export const MAX_LINES = 8;
export const MAX_QTY = 10;

export type SizeKey = keyof typeof SIZES;
export type StyleKey = "night" | "paper";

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
  /** constellation names on the map */
  names: boolean;
  /** what Webb was looking at that day, or "" */
  webb: string;
};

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
  try {
    new Intl.DateTimeFormat("en", { timeZone: p.tz });
  } catch {
    return null;
  }
  return {
    t: Math.round((p.t as number) / 60_000) * 60_000, tz: p.tz, lat: p.lat as number, lon: p.lon as number,
    place: text(p.place, LIMITS.place), title: text(p.title, LIMITS.title), note: text(p.note, LIMITS.note),
    style: p.style, size: p.size as SizeKey, names: p.names === true, webb: text(p.webb, LIMITS.webb),
  };
}

/** One poster as URL-safe text. Stripe keeps at most 500 characters per field, so this has to stay short. */
export function encodePoster(p: Poster): string {
  const row = [p.t / 60_000, p.tz, +p.lat.toFixed(2), +p.lon.toFixed(2), p.place, p.title, p.note, p.style === "night" ? 1 : 0, p.size, p.names ? 1 : 0, p.webb];
  const bytes = new TextEncoder().encode(JSON.stringify(row));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodePoster(code: string): Poster | null {
  try {
    const s = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    const r = JSON.parse(new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0)))) as unknown[];
    return checkPoster({ t: (r[0] as number) * 60_000, tz: r[1], lat: r[2], lon: r[3], place: r[4], title: r[5], note: r[6], style: r[7] === 1 ? "night" : "paper", size: r[8], names: r[9] === 1, webb: r[10] });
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
