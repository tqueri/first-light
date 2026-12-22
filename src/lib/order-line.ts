import { decodePoster, type Poster } from "@/lib/poster";

/** One line of an order as Stripe keeps it, in the metadata field line_1, line_2, …: "2|<poster code>". */
export const packLine = (qty: number, code: string) => `${qty}|${code}`;

export function unpackLines(metadata: Record<string, string> | null): { n: number; qty: number; code: string; poster: Poster }[] {
  return Object.entries(metadata ?? {}).flatMap(([k, v]) => {
    const n = /^line_(\d+)$/.exec(k)?.[1];
    if (!n) return [];
    const cut = v.indexOf("|"), qty = Number(v.slice(0, cut)), code = v.slice(cut + 1), poster = decodePoster(code);
    if (!poster || !Number.isInteger(qty) || qty < 1) throw new Error(`line ${n} of the order could not be read`);
    return [{ n: Number(n), qty, code, poster }];
  }).sort((a, b) => a.n - b.n);
}
