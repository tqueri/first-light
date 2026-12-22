/**
 * Soft light for a printer that only knows ink or no ink. Dots stand on a honeycomb; where there is more light they grow
 * until they touch, and where there is less they stay as small as can be printed and become rare. In millimetres.
 */
import { dice } from "./land";

const n2 = (n: number) => n.toFixed(2);
/** Dots of one size, `d` across: each is a line without length, to be drawn with round ends. */
export type Dots = { d: number; path: string }[];

/**
 * Fills a rectangle: `light` says how much of the ground is covered around a point, from 0 to 1 (a little more closes the
 * last gaps). `pitch` is the distance between two dots and `least` the smallest size of one.
 */
export function stipple([x0, y0, x1, y1]: [number, number, number, number], pitch: number, least: number, light: (x: number, y: number) => number): Dots {
  const roll = dice(18930302), sizes = new Map<number, string>(), step = pitch * 0.866;
  for (let j = 0, y = y0 + step / 2; y < y1; j++, y += step) for (let i = 0, x = x0 + (j % 2 ? pitch : pitch / 2); x < x1; i++, x += pitch) {
    const a = roll() - 0.5, b = roll() - 0.5, q = light(x, y);
    if (q <= 0) continue;
    let d = 2 * Math.sqrt((q * pitch * step) / Math.PI);
    if (d < least) {
      // evenly spread, so that no lumps form
      if ((i * 0.7548776662 + j * 0.569840291) % 1 > (d / least) ** 2) continue;
      d = least;
    }
    // out of line where they are far apart, in order where they touch
    const shake = pitch * Math.max(0, 0.72 - q), size = Math.round(d * 25) / 25;
    sizes.set(size, `${sizes.get(size) ?? ""}M${n2(x + a * shake)} ${n2(y + b * shake)}h.01`);
  }
  return [...sizes].map(([d, path]) => ({ d, path }));
}
