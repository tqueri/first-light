/**
 * GET /api/frame?obs=<observation>&w=<width>   every filter of one observation, aligned, in automatic colour
 * GET /api/frame?id=<obs_id>&w=<width>          one product, cleaned up and tinted by wavelength
 *
 * Only ids that exist in the database and the widths in FRAME_WIDTHS are accepted (no URLs: this is not a
 * proxy). The MAST previews are downloaded, processed with sharp (src/lib/frames/render.ts) and the JPEG is
 * cached by the CDN for a long time. Any failure falls back to the plain MAST preview.
 */
import type { NextRequest } from "next/server";
import { sql } from "@/lib/db";
import { filterOf, pivotOf, renderFrame } from "@/lib/frames/render";
import { TILE_REF_ORDER } from "@/lib/frames/tiles";
import { FRAME_WIDTHS, type FrameWidth, mastFile } from "@/lib/images";

export const maxDuration = 60;

const OBS = /^jw\d{5}-[a-z]\d{3,5}_[a-z0-9]{2,12}_[a-z]{3,8}$/i; // jw05324-o030_t031_nircam
const ID = /^jw\d{5}-[a-z0-9_.+-]{4,100}$/i;
const MAX_LAYERS = 6;
const MAX_BYTES = 60e6;

type Row = { obs_id: string; jpeg_url: string; instrument: string | null };

async function download(uri: string): Promise<Buffer | null> {
  try {
    const res = await fetch(mastFile(uri), { cache: "no-store", signal: AbortSignal.timeout(25_000) });
    if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}

const thumbOf = (uri: string) => uri.replace(/\.jpg$/, "_thumb.jpg");

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const w = Number(sp.get("w")) as FrameWidth;
  if (!FRAME_WIDTHS.includes(w)) return Response.json({ error: "bad width" }, { status: 400 });
  const obs = sp.get("obs");
  const id = sp.get("id");
  // ?tile=1: a sky tile. The image must cover exactly the reference product's whole array (the one the tile
  // index placed), so no cropping, and the reference is chosen by the shared rule.
  const tile = sp.get("tile") === "1";
  if (tile && !obs) return Response.json({ error: "tiles need obs" }, { status: 400 });

  let rows: Row[];
  if (tile && obs && OBS.test(obs)) {
    rows = await sql<Row>(
      `select p.obs_id, p.jpeg_url, p.instrument from products p
       join image_wcs w on w.obs_id = p.obs_id and w.status = 'ok'
       where p.product_type = 'image' and p.jpeg_url is not null and starts_with(p.obs_id, $1)
       order by ${TILE_REF_ORDER}`,
      [obs + "_"],
    );
  } else if (obs && OBS.test(obs)) {
    rows = await sql<Row>(
      `select obs_id, jpeg_url, instrument from products
       where product_type = 'image' and jpeg_url is not null and starts_with(obs_id, $1)
       order by em_min nulls last`,
      [obs + "_"],
    );
  } else if (id && ID.test(id)) {
    rows = await sql<Row>(
      `select obs_id, jpeg_url, instrument from products
       where obs_id = $1 and product_type = 'image' and jpeg_url is not null limit 1`,
      [id],
    );
  } else {
    return Response.json({ error: "bad id" }, { status: 400 });
  }
  if (!rows.length) return Response.json({ error: "not found" }, { status: 404 });

  // One product per filter, spread across the wavelength range.
  const byFilter = new Map<string, Row>();
  for (const r of rows) {
    const f = filterOf(r.obs_id);
    if (f && !byFilter.has(f)) byFilter.set(f, r);
  }
  // Spread across the wavelength range. Sky tiles use 3 filters (shortest, middle, longest): each one is a
  // multi-MB download from MAST, and three already give the colour.
  let picked = [...byFilter.entries()].sort(([a], [b]) => pivotOf(a) - pivotOf(b));
  const maxLayers = tile ? 3 : MAX_LAYERS;
  if (picked.length > maxLayers) picked = Array.from({ length: maxLayers }, (_, i) => picked[Math.round((i * (picked.length - 1)) / (maxLayers - 1))]);
  // A tile's reference (rows[0]) must be among the layers: swap it in for the closest wavelength if needed.
  const refRow = tile ? rows[0] : undefined;
  if (refRow && !picked.some(([, r]) => r === refRow)) {
    const rf = filterOf(refRow.obs_id) ?? "";
    let k = 0;
    picked.forEach(([f], i) => { if (Math.abs(pivotOf(f) - pivotOf(rf)) < Math.abs(pivotOf(picked[k][0]) - pivotOf(rf))) k = i; });
    picked[k] = [rf, refRow];
  }
  // Small sizes come from MAST's 128 px thumbnails: one filter (the longest wavelength reads best; for a tile,
  // its reference, so the geometry matches), no alignment. Tiles use it as an instant preview.
  const small = w <= 192;
  if (small) picked = refRow ? [[filterOf(refRow.obs_id) ?? "", refRow]] : picked.slice(-1);
  // a tile falls back to its reference's plain preview, which covers the same array
  const fallback = refRow ?? picked.at(-1)?.[1] ?? rows[0];

  try {
    if (!picked.length) throw new Error("no filter in obs_id");
    const layers = (
      await Promise.all(
        picked.map(async ([filter, r]) => {
          const data = await download(small ? thumbOf(r.jpeg_url) : r.jpeg_url);
          return data ? { data, filter, instrument: r.instrument, row: r } : null;
        }),
      )
    ).filter((l) => l !== null);
    if (!layers.length) throw new Error("MAST download failed");
    const refIndex = refRow ? layers.findIndex((l) => l.row === refRow) : -1;
    if (refRow && refIndex < 0) throw new Error("reference preview download failed");
    const out = await renderFrame(layers, w, undefined, tile ? { ref: refIndex, crop: false } : {});
    return new Response(new Uint8Array(out.body), {
      headers: {
        "content-type": "image/jpeg",
        "cache-control": "public, max-age=86400, s-maxage=31536000, stale-while-revalidate=604800",
        "x-frame-mode": out.mode,
        "x-frame-filters": out.filters.join(","),
      },
    });
  } catch (e) {
    console.error(`[frame] ${obs ?? id} w=${w}: ${(e as Error).message}`);
    return new Response(null, {
      status: 302,
      headers: { location: mastFile(small ? thumbOf(fallback.jpeg_url) : fallback.jpeg_url), "cache-control": "public, s-maxage=600" },
    });
  }
}
