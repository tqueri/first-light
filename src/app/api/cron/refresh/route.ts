/**
 * Daily refresh (Vercel Cron → GET /api/cron/refresh, see vercel.ts).
 *  - MAST: upserts every public product released in the last 10 days, rebuilds the sky cells.
 *  - ESA/Webb: picks up newly published images (only IDs not already stored).
 *  - Mondays: NASA Exoplanet Archive spectra (the ingest skips what it already has).
 *  - Plain-English captions for new programmes and for featured pictures built here, when ANTHROPIC_API_KEY
 *    is set (src/lib/captions.ts).
 * Protected by CRON_SECRET (Vercel sends it as a Bearer token).
 *
 * Cache: the refreshed tags are expired outright ({ expire: 0 }), not marked stale ("max"). With "max" the
 * first visitor after the cron is served the old page while the new one renders in the background, and on a
 * low-traffic site that first visitor is nearly everyone. Then the main pages are re-rendered right away
 * (warm()), so that first visit is both fresh and fast.
 */
import { revalidateTag } from "next/cache";
import { after, type NextRequest } from "next/server";
import { writeBuiltCaptions, writeCaptions } from "@/lib/captions";
import { db as getDb } from "@/lib/db";
import { backfillWcs } from "@/lib/ingest/avm";
import { backfillPlacements } from "@/lib/ingest/fits-wcs";
import { fetchImage, listTop100, saveGalleryImage } from "@/lib/ingest/esa";
import { ingestPlanets, ingestSpectra } from "@/lib/ingest/exo";
import { incremental, rebuildSkyCells } from "@/lib/ingest/mast";

export const maxDuration = 300;

/** Prerendered pages that read each tag. Dynamic ones (/archive, /api/*, gallery details) render on demand. */
const PAGES_BY_TAG: Record<string, string[]> = {
  mast: ["/", "/sky", "/api/sky", "/api/replay", "/findings"],
  gallery: ["/gallery", "/findings", "/api/sky"],
  built: ["/", "/gallery", "/api/replay"],
  exo: ["/worlds", "/findings"],
};

/** Request each page once so it re-renders now instead of on the next visit. */
async function warm(origin: string, paths: string[]) {
  // Next flushes the tag expiries in waitUntil, in parallel with after() callbacks: let them land first.
  await new Promise((r) => setTimeout(r, 5_000));
  for (const path of paths) {
    const t = Date.now();
    try {
      const res = await fetch(origin + path, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
      await res.arrayBuffer();
      console.log(`[cron] warmed ${path}: ${res.status} ${res.headers.get("x-vercel-cache") ?? res.headers.get("x-nextjs-cache") ?? ""} ${Date.now() - t}ms`);
    } catch (e) {
      console.log(`[cron] warming ${path} failed: ${(e as Error).message}`);
    }
  }
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const db = getDb();
  const log: string[] = [];
  const t0 = Date.now();
  const report: Record<string, unknown> = {};
  const refreshed: string[] = [];
  const expire = (tag: string) => {
    if (refreshed.includes(tag)) return;
    revalidateTag(tag, { expire: 0 });
    refreshed.push(tag);
  };

  try {
    const rows = await incremental(db, 10, (s) => log.push(s));
    await rebuildSkyCells(db);
    report.mast = { rows };
    expire("mast");
  } catch (e) {
    report.mastError = (e as Error).message;
  }

  try {
    const ids = await listTop100();
    const known = new Set((await db.galleryImage.findMany({ select: { id: true } })).map((r) => r.id));
    const fresh = ids.filter((id) => !known.has(id)).slice(0, 25);
    let added = 0;
    for (const id of fresh) {
      if (Date.now() - t0 > 200_000) break;
      const img = await fetchImage(id, ids.indexOf(id) + 1);
      await saveGalleryImage(db, img, { overwrite: false });
      added++;
    }
    // sky geometry (AVM) of new images, and of older ones still missing it, a few per run
    const wcs = await backfillWcs(db, 30, (m) => log.push(m));
    report.gallery = { added, wcs: wcs.done };
    if (added || wcs.done) expire("gallery");
  } catch (e) {
    report.galleryError = (e as Error).message;
  }

  if (new Date().getUTCDay() === 1 && Date.now() - t0 < 120_000) {
    try {
      const s = await ingestSpectra(db, (m) => log.push(m));
      await ingestPlanets(db, (m) => log.push(m));
      report.exo = s;
      expire("exo");
    } catch (e) {
      report.exoError = (e as Error).message;
    }
  }

  // Sky placement (FITS WCS) of new images, so they appear as colour tiles on the sky map.
  if (Date.now() - t0 < 200_000) {
    try {
      const placed = await backfillPlacements(db, { max: 400, concurrency: 6, deadline: t0 + 220_000, log: (m) => log.push(m) });
      report.placements = placed;
      if (placed.ok) expire("mast");
    } catch (e) {
      report.placementsError = (e as Error).message;
    }
  }

  // Plain-English captions for new programmes (only when ANTHROPIC_API_KEY is set; a few per run).
  if (Date.now() - t0 < 230_000) {
    try {
      const captions = await writeCaptions(db, { max: 20, log: (m) => log.push(m) });
      if (captions) {
        report.captions = captions;
        if (captions.written) expire("mast");
      }
    } catch (e) {
      report.captionsError = (e as Error).message;
    }
  }
  // Explanations of the featured pictures built here (scripts/wow), written from the picture itself.
  if (Date.now() - t0 < 250_000) {
    try {
      const built = await writeBuiltCaptions(db, { max: 12, log: (m) => log.push(m) });
      if (built) {
        report.builtCaptions = built;
        if (built.written) expire("built");
      }
    } catch (e) {
      report.builtCaptionsError = (e as Error).message;
    }
  }

  await db.ingestRun.create({
    data: {
      source: "cron",
      finished_at: new Date(),
      rows: (report.mast as { rows?: number } | undefined)?.rows ?? 0,
      note: JSON.stringify(report).slice(0, 2000),
    },
  });

  const pages = [...new Set(refreshed.flatMap((tag) => PAGES_BY_TAG[tag] ?? []))];
  if (pages.length) {
    // The public production domain (generated deployment URLs may sit behind Vercel Authentication).
    const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    after(() => warm(host ? `https://${host}` : req.nextUrl.origin, pages));
  }
  return Response.json({ ok: true, seconds: Math.round((Date.now() - t0) / 1000), report, warming: pages, log: log.slice(-40) });
}
