/**
 * Pictures built on deepframe: colour images assembled here from Webb's calibrated science data (the public
 * level-3 FITS files on MAST) by the offline pipeline in scripts/wow. They are not ESA/NASA pictures: the data
 * is NASA/ESA/CSA/STScI's, the processing (alignment, colours, stretch, noise reduction) is deepframe's, and
 * where ESA/Webb has published an official picture of the same place the page says so and links to it.
 */
import { cacheLife, cacheTag } from "next/cache";
import { sql } from "./db";
import { getSkyPictures, type SkyPicture } from "./data";
import { OBS_GROUP_SQL, TILE_REF_ORDER } from "./frames/tiles";
import { kindOf } from "./kinds";

export * from "./built-shared";
import type { BuiltImage } from "./built-shared";

type Row = {
  g: string; url: string; width: number; height: number; crop: number[]; filters: string[]; caption: string | null; built_at: Date;
  target_name: string | null; target_class: string | null; instrument: string | null; proposal_id: number | null;
  title: string | null; proposal_pi: string | null; note: string | null; t_min: number | null; release_mjd: number | null;
  ra: number; dec: number; area: number; fine: number | null; cw: number | null; ch: number | null;
};

/** One row per built picture with its reference product (the array the picture covers). */
const BUILT_SQL = (where: string) => `
  with ref as (
    select distinct on (${OBS_GROUP_SQL("p.obs_id")}) ${OBS_GROUP_SQL("p.obs_id")} as g, p.target_name, p.target_class,
           split_part(p.instrument, '/', 1) as instrument, p.proposal_id, p.title, p.proposal_pi, p.t_min, p.release_mjd,
           w.ra, w.dec, w.area
    from products p join image_wcs w on w.obs_id = p.obs_id and w.status = 'ok'
    where p.product_type = 'image' and ${OBS_GROUP_SQL("p.obs_id")} in (select g from built_images b where ${where})
    order by ${OBS_GROUP_SQL("p.obs_id")}, ${TILE_REF_ORDER}
  )
  select b.g, b.url, b.width, b.height, coalesce(b.crop, '{}') as crop, (b.score->>'fine')::float as fine, (b.score->>'cw')::int as cw, (b.score->>'ch')::int as ch, b.filters, b.caption, b.built_at, r.target_name, r.target_class, r.instrument,
         r.proposal_id, r.title, r.proposal_pi, n.caption as note, r.t_min, r.release_mjd, r.ra, r.dec, r.area
  from built_images b join ref r on r.g = b.g
  left join program_notes n on n.proposal_id = r.proposal_id
  where ${where}`;

function toImage(r: Row): BuiltImage {
  return {
    g: r.g,
    url: r.url,
    width: r.width,
    height: r.height,
    crop: r.crop,
    fine: r.fine ?? 1,
    shown: r.cw && r.ch ? { width: r.cw, height: r.ch } : null,
    filters: r.filters,
    caption: r.caption,
    builtAt: r.built_at.toISOString(),
    target: r.target_name,
    kind: kindOf(r.target_class),
    instrument: ({ NIRCAM: "NIRCam", NIRISS: "NIRISS", MIRI: "MIRI" } as Record<string, string>)[r.instrument ?? ""] ?? r.instrument ?? "",
    programme: { id: r.proposal_id, title: r.title, pi: r.proposal_pi, note: r.note },
    observed: r.t_min,
    released: r.release_mjd,
    ra: r.ra,
    dec: r.dec,
    size: Math.sqrt(r.area),
  };
}

/** Featured pictures (home page carousel, gallery), best first. */
export async function getBuiltFeatured(): Promise<BuiltImage[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("built");
  const rows = await sql<Row>(
    `${BUILT_SQL("b.status = 'ok' and b.featured")}
     order by cardinality(b.filters) desc, (b.score->>'fill')::float desc nulls last, b.g`,
  );
  return rows.map(toImage);
}

export async function getBuiltImage(g: string): Promise<BuiltImage | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("built");
  const [row] = await sql<Row>(BUILT_SQL("b.status = 'ok' and b.g = $1"), [g]);
  return row ? toImage(row) : null;
}

/** Featured pictures still without an explanation (the daily cron writes a few per run, src/lib/captions.ts). */
export async function getBuiltNeedingCaption(limit: number): Promise<BuiltImage[]> {
  const rows = await sql<Row>(`${BUILT_SQL("b.status = 'ok' and b.featured and b.caption is null")} limit $1`, [limit]);
  return rows.map(toImage);
}

/** ESA/Webb's official pictures that cover the same place: credited and linked, never mixed up with ours. */
export async function getOfficialPicturesNear(ra: number, dec: number, size: number): Promise<SkyPicture[]> {
  "use cache";
  cacheLife("days");
  cacheTag("gallery");
  const R = Math.PI / 180;
  const sep = (p: SkyPicture) =>
    Math.acos(Math.min(1, Math.sin(dec * R) * Math.sin(p.dec * R) + Math.cos(dec * R) * Math.cos(p.dec * R) * Math.cos((ra - p.ra) * R))) / R;
  return (await getSkyPictures())
    .filter((p) => sep(p) < Math.max(p.w, p.h) / 2 + size / 3)
    .sort((a, b) => sep(a) - sep(b))
    .slice(0, 3);
}

