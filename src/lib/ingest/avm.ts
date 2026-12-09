/**
 * Sky geometry of an ESA/Webb image from the AVM (Astronomy Visualization Metadata) block ESA embeds near
 * the start of its image files. The position listed on the image's web page is the AVM *reference point*,
 * which sits at a reference pixel that is often not the centre of the picture (by up to ~10″ for the
 * Southern Ring MIRI image), so placing the picture's centre there makes overlapping pictures disagree.
 *
 * Conventions (checked on three Southern Ring pictures with different rotations, which then agree to 0.1″):
 * ReferencePixel is 1-based with y counted from the bottom (FITS); Rotation is the same angle as the page's
 * "North is N° left (+) / right (−) of vertical"; a positive x scale means a mirrored image.
 */
import { Prisma, type PrismaClient } from "@/generated/prisma/client";

const UA = "deepframe-WebbExplorer/1.0 (educational, non-commercial)";

/** ra/dec: reference point; fx, fy: its position as a fraction of the width (from the left) and height (from
 *  the bottom); w, h: angular size in degrees; rot: degrees; flip: mirrored parity. */
export type Wcs = { ra: number; dec: number; fx: number; fy: number; w: number; h: number; rot: number; flip: boolean };

function avmTags(xmp: string): Record<string, number[]> {
  const tags: Record<string, number[]> = {};
  for (const m of xmp.matchAll(/avm:(Spatial\.[A-Za-z]+)(?:="([^"]*)"|>([\s\S]*?)<\/avm:\1>)/g)) {
    const nums = (m[2] ?? m[3]).replace(/<[^>]+>/g, " ").trim().split(/[\s,;]+/).map(Number).filter(Number.isFinite);
    if (nums.length) tags[m[1]] = nums;
  }
  return tags;
}

/** Parse the AVM spatial tags; null if any needed value is missing or implausible. */
export function parseAvm(xmp: string): Wcs | null {
  const t = avmTags(xmp);
  const ref = t["Spatial.ReferenceValue"], px = t["Spatial.ReferencePixel"], dim = t["Spatial.ReferenceDimension"];
  const scale = t["Spatial.Scale"], rot = t["Spatial.Rotation"];
  if (ref?.length !== 2 || px?.length !== 2 || dim?.length !== 2 || scale?.length !== 2 || rot?.length !== 1) return null;
  const [sx, sy] = scale;
  const w = dim[0] * Math.abs(sx), h = dim[1] * Math.abs(sy);
  if (!(w > 0 && h > 0 && w < 10 && h < 10) || Math.abs(ref[1]) > 90) return null;
  return {
    ra: ((ref[0] % 360) + 360) % 360,
    dec: ref[1],
    fx: (px[0] - 0.5) / dim[0],
    fy: (px[1] - 0.5) / dim[1],
    w,
    h,
    rot: rot[0],
    flip: sx * sy > 0,
  };
}

/**
 * Sky position of a picture's centre from its embedded geometry: the reference point is at (fx, fy) of the
 * image, so step from it to (0.5, 0.5) along the image's right/up axes (same conventions as the sky map).
 */
export function wcsCentre(w: Wcs): [number, number] {
  const R = Math.PI / 180;
  const a = w.ra * R, d = w.dec * R, t = w.rot * R;
  const E = [-Math.sin(a), 0, -Math.cos(a)];
  const N = [-Math.sin(d) * Math.cos(a), Math.cos(d), Math.sin(d) * Math.sin(a)];
  const C = [Math.cos(d) * Math.cos(a), Math.sin(d), -Math.cos(d) * Math.sin(a)];
  const du = Math.tan((0.5 - w.fx) * w.w * R), dv = Math.tan((0.5 - w.fy) * w.h * R);
  const v = C.map((c, i) => c + (-E[i] * Math.cos(t) - N[i] * Math.sin(t)) * du + (N[i] * Math.cos(t) - E[i] * Math.sin(t)) * dv);
  return [((Math.atan2(-v[2], v[0]) / R) % 360 + 360) % 360, Math.asin(v[1] / Math.hypot(v[0], v[1], v[2])) / R];
}

/** Read the AVM block from the first 256 KB of the image file. {} when the file has none. */
export async function fetchWcs(id: string): Promise<Wcs | Record<string, never>> {
  for (const size of ["large", "publicationjpg"]) {
    const res = await fetch(`https://cdn.esawebb.org/archives/images/${size}/${id}.jpg`, {
      headers: { "user-agent": UA, range: "bytes=0-262143" },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`${id} (${size}): HTTP ${res.status}`);
    const wcs = parseAvm(Buffer.from(await res.arrayBuffer()).toString("latin1"));
    if (wcs) return wcs;
  }
  return {};
}

/** Fill in `wcs` for gallery images that have a position but no geometry yet. */
export async function backfillWcs(db: PrismaClient, max = 25, log: (s: string) => void = () => {}) {
  const todo = await db.galleryImage.findMany({
    where: { wcs: { equals: Prisma.DbNull }, ra_deg: { not: null } },
    select: { id: true },
    orderBy: { rank: "asc" },
    take: max,
  });
  let done = 0, none = 0, failed = 0;
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (queue.length) {
        const { id } = queue.shift()!;
        try {
          const wcs = await fetchWcs(id);
          await db.galleryImage.update({ where: { id }, data: { wcs } });
          if ("ra" in wcs) done++;
          else none++;
        } catch (e) {
          failed++;
          log(`wcs ${id}: ${(e as Error).message}`);
        }
      }
    }),
  );
  return { checked: todo.length, done, none, failed };
}
