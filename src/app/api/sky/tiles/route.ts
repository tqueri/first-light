import type { NextRequest } from "next/server";
import { getTiles } from "@/lib/data";
import { TILE_BANDS, tileRaBins } from "@/lib/sky-math";

/** GET /api/sky/tiles?d=<dec band>&r=<ra bin>: placed observations in one bin of the fixed tile grid. */
export async function GET(req: NextRequest) {
  const d = Number(req.nextUrl.searchParams.get("d"));
  const r = Number(req.nextUrl.searchParams.get("r"));
  if (!Number.isInteger(d) || d < 0 || d >= TILE_BANDS || !Number.isInteger(r) || r < 0 || r >= tileRaBins(d)) {
    return Response.json({ error: "bad bin" }, { status: 400 });
  }
  return Response.json(await getTiles(d, r), {
    headers: {
      "cache-control": "public, max-age=600",
      "cdn-cache-control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
