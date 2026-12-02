/**
 * Sky placement of level-3 Webb images, from the WCS in their FITS headers. The FITS files are hundreds of
 * MB, but the header of the science extension sits in the first ~60 KB, so one HTTP range request is enough.
 *
 * The MAST preview JPEG shows the whole array with its top row at the top of the FITS array (y = NAXIS2);
 * checked by projecting six stars from ESA's Southern Ring picture into NIRCam and MIRI previews: they land
 * on stars with this convention and on empty sky with the other.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { mastFile } from "../images";
import { sql } from "../db";

const R = Math.PI / 180;

type Header = Record<string, string>;

/** Cards of the SCI extension header (from its XTENSION card to END), or null if not in the buffer. */
export function sciHeader(buf: Buffer): Header | null {
  const cards = buf.toString("latin1").match(/.{80}/g) ?? [];
  const sci = cards.findIndex((c) => c.startsWith("EXTNAME = 'SCI"));
  if (sci < 0) return null;
  let start = sci;
  while (start > 0 && !cards[start].startsWith("XTENSION=")) start--;
  const h: Header = {};
  for (const c of cards.slice(start)) {
    if (c.startsWith("END ")) return h;
    const m = /^([A-Z0-9_-]{1,8})\s*=\s*('[^']*'|[^/]+)/.exec(c);
    if (m && !(m[1] in h)) h[m[1]] = m[2].trim().replace(/^'|'$/g, "").trim();
  }
  return null; // header continues past the bytes we read
}

type Wcs = { crval: [number, number]; crpix: [number, number]; m: [number, number, number, number]; n: [number, number] };

function wcsOf(h: Header): Wcs | null {
  const num = (k: string, d?: number) => (h[k] != null && h[k] !== "" ? Number(h[k]) : d);
  if (!/TAN/.test(h.CTYPE1 ?? "") || !/TAN/.test(h.CTYPE2 ?? "")) return null;
  const [n1, n2, a0, d0, p1, p2] = ["NAXIS1", "NAXIS2", "CRVAL1", "CRVAL2", "CRPIX1", "CRPIX2"].map((k) => num(k));
  let m: [number, number, number, number];
  if (h.CD1_1 != null) m = [num("CD1_1")!, num("CD1_2", 0)!, num("CD2_1", 0)!, num("CD2_2")!];
  else {
    const c1 = num("CDELT1", 1)!, c2 = num("CDELT2", 1)!;
    m = [c1 * num("PC1_1", 1)!, c1 * num("PC1_2", 0)!, c2 * num("PC2_1", 0)!, c2 * num("PC2_2", 1)!];
  }
  const vals = [n1, n2, a0, d0, p1, p2, ...m];
  if (vals.some((v) => v == null || !Number.isFinite(v)) || !n1 || !n2) return null;
  return { crval: [a0!, d0!], crpix: [p1!, p2!], m, n: [n1, n2] };
}

/** FITS pixel (1-based) → [ra, dec] in degrees (gnomonic). */
function pixToSky(w: Wcs, p1: number, p2: number): [number, number] {
  const dx = p1 - w.crpix[0], dy = p2 - w.crpix[1];
  const xi = (w.m[0] * dx + w.m[1] * dy) * R;
  const eta = (w.m[2] * dx + w.m[3] * dy) * R;
  const a0 = w.crval[0] * R, d0 = w.crval[1] * R;
  const den = Math.cos(d0) - eta * Math.sin(d0);
  const a = a0 + Math.atan2(xi, den);
  const d = Math.atan((Math.sin(d0) + eta * Math.cos(d0)) * Math.cos(a - a0) / den);
  return [(((a / R) % 360) + 360) % 360, d / R];
}

export type ImagePlacement = { naxis1: number; naxis2: number; corners: number[]; ra: number; dec: number; area: number };

export function placement(h: Header): ImagePlacement | null {
  const w = wcsOf(h);
  if (!w) return null;
  const [n1, n2] = w.n;
  // bottom-left, bottom-right, top-right, top-left of the displayed image = FITS array edges
  const pts = [
    pixToSky(w, 0.5, 0.5),
    pixToSky(w, n1 + 0.5, 0.5),
    pixToSky(w, n1 + 0.5, n2 + 0.5),
    pixToSky(w, 0.5, n2 + 0.5),
  ];
  const [ra, dec] = pixToSky(w, (n1 + 1) / 2, (n2 + 1) / 2);
  const area = Math.abs(w.m[0] * w.m[3] - w.m[1] * w.m[2]) * n1 * n2;
  if (!(area > 0 && area < 4)) return null;
  return { naxis1: n1, naxis2: n2, corners: pts.flat(), ra, dec, area };
}

export class MastBusy extends Error {}

/** Read the science header of a product's _i2d.fits. null = no usable header (missing file, no TAN WCS…). */
export async function fetchPlacement(obsId: string): Promise<ImagePlacement | null> {
  for (const end of [86_399, 345_599]) {
    const res = await fetch(mastFile(`mast:JWST/product/${obsId}_i2d.fits`), {
      headers: { range: `bytes=0-${end}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 404) return null;
    if (res.status === 429 || res.status >= 500) throw new MastBusy(`MAST HTTP ${res.status}`);
    if (!res.ok) return null;
    const h = sciHeader(Buffer.from(await res.arrayBuffer()));
    if (h) return placement(h);
  }
  return null;
}

/**
 * Place the image products that have no row in image_wcs yet (newest first). Skips moving targets and
 * calibration pointings. Stops at `deadline` (ms timestamp) or when MAST pushes back.
 */
export async function backfillPlacements(
  db: PrismaClient,
  { max = 300, concurrency = 6, deadline = Infinity, log = () => {} }: { max?: number; concurrency?: number; deadline?: number; log?: (s: string) => void } = {},
) {
  const todo = await sql<{ obs_id: string }>(
    `select p.obs_id from products p
     where p.product_type = 'image' and p.jpeg_url like '%\\_i2d.jpg' and not p.moving
       and coalesce(p.proposal_type, '') <> 'CAL' and coalesce(p.target_class, '') not ilike 'calibrat%'
       and not exists (select 1 from image_wcs w where w.obs_id = p.obs_id)
     order by p.release_mjd desc nulls last
     limit $1`,
    [max],
  );
  let ok = 0, none = 0, failed = 0, stop = false;
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (!stop && queue.length && Date.now() < deadline) {
        const { obs_id } = queue.shift()!;
        try {
          const p = await fetchPlacement(obs_id);
          await db.imageWcs.upsert({
            where: { obs_id },
            create: p ? { obs_id, status: "ok", ...p } : { obs_id, status: "none" },
            update: p ? { status: "ok", ...p, checked_at: new Date() } : { status: "none", checked_at: new Date() },
          });
          if (p) ok++;
          else none++;
        } catch (e) {
          failed++;
          if (e instanceof MastBusy) {
            stop = true;
            log(`placements: ${e.message}, stopping for now`);
          } else log(`placement ${obs_id}: ${(e as Error).message}`);
        }
      }
    }),
  );
  return { checked: ok + none, ok, none, failed, remaining: todo.length - ok - none };
}
