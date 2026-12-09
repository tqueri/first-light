import { cacheLife, cacheTag } from "next/cache";
import { db, sql } from "./db";

export { INSTRUMENTS, instrumentOf } from "./instruments";
import { wcsCentre, type Wcs } from "./ingest/avm";
import { kindOf } from "./kinds";
import { OBS_GROUP_SQL, TILE_REF_ORDER } from "./frames/tiles";
import { fixedCorners } from "./frames/tile-fixes";
import { displayTarget, tileBin } from "./sky-math";

export type Stats = {
  products: number;
  images: number;
  spectra: number;
  cubes: number;
  timeseries: number;
  programs: number;
  targets: number;
  pis: number;
  cells: number;
  moving: number;
  firstMjd: number | null;
  lastObsMjd: number | null;
  lastReleaseMjd: number | null;
  ingestedAt: string | null;
};

export async function getStats(): Promise<Stats> {
  "use cache";
  cacheLife("hours");
  cacheTag("mast");
  const [row] = await sql<Stats & { ingestedat: Date | null }>(`
    select
      count(*)::int as products,
      count(*) filter (where product_type = 'image')::int as images,
      count(*) filter (where product_type = 'spectrum')::int as spectra,
      count(*) filter (where product_type = 'cube')::int as cubes,
      count(*) filter (where product_type = 'timeseries')::int as timeseries,
      count(distinct proposal_id)::int as programs,
      count(distinct proposal_pi)::int as pis,
      count(*) filter (where moving)::int as moving,
      min(t_min) as "firstMjd",
      max(t_min) filter (where t_min < extract(epoch from now()) / 86400 + 40587) as "lastObsMjd",
      max(release_mjd) filter (where release_mjd < extract(epoch from now()) / 86400 + 40587) as "lastReleaseMjd",
      max(ingested_at) as ingestedat
    from products
  `);
  const [t] = await sql<{ targets: number; cells: number }>(`
    select
      (select count(*)::int from (select distinct proposal_id, lower(regexp_replace(target_name, '[^A-Za-z0-9]', '', 'g'))
        from products where product_type in ('image', 'cube', 'timeseries')) s) as targets,
      (select count(*)::int from sky_cells) as cells
  `);
  return {
    ...row,
    targets: t.targets,
    cells: t.cells,
    ingestedAt: row.ingestedat ? new Date(row.ingestedat).toISOString() : null,
  };
}

export type ArchiveImage = {
  obsid: string;
  obs_id: string;
  target_name: string | null;
  instrument: string | null;
  filters: string | null;
  t_min: number | null;
  release_mjd: number | null;
  proposal_id: number | null;
  proposal_pi: string | null;
  title: string | null;
  jpeg_url: string | null;
  ra: number | null;
  dec: number | null;
};

export type LatestImage = ArchiveImage & {
  /** plain object type (src/lib/kinds.ts) */
  kind: string | null;
  /** AI-written description of the programme, if one exists */
  caption: string | null;
  /** the picture built here from this observation (src/lib/built.ts), when there is one: folder URL of its files */
  built: string | null;
  /** that picture has a cropped gallery version (c<size>.webp) */
  built_cropped: boolean;
};

/** Most recently released image products, one per target. */
export async function getLatestImages(limit = 12): Promise<LatestImage[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("mast", "built");
  const rows = await sql<ArchiveImage & { target_class: string | null; caption: string | null; built: string | null; built_cropped: boolean }>(
    `select s.*, n.caption, b.url as built, coalesce(array_length(b.crop, 1), 0) = 4 as built_cropped from (
       select distinct on (proposal_id, lower(target_name))
         obsid::text, obs_id, target_name, target_class, instrument, filters, t_min, release_mjd, proposal_id,
         proposal_pi, title, jpeg_url, ra, dec
       from products
       where product_type = 'image' and jpeg_url is not null
         and release_mjd < extract(epoch from now()) / 86400 + 40587
         and release_mjd > extract(epoch from now()) / 86400 + 40587 - 120
         -- calibration pointings (sky background, detector checks) are not much to look at
         and coalesce(proposal_type, '') <> 'CAL' and coalesce(target_class, '') not ilike 'calibrat%'
       order by proposal_id, lower(target_name), em_max desc nulls last
     ) s
     left join program_notes n on n.proposal_id = s.proposal_id
     left join built_images b on b.g = ${OBS_GROUP_SQL("s.obs_id")} and b.status = 'ok' and b.url is not null
     order by s.release_mjd desc, s.t_min desc
     limit $1`,
    [limit],
  );
  return rows.map(({ target_class, ...r }) => ({ ...r, kind: kindOf(target_class) }));
}

export type InstrumentShare = { instrument: string; n: number };
export async function getInstrumentShare(): Promise<InstrumentShare[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("mast");
  return sql<InstrumentShare>(
    `select split_part(instrument, '/', 1) as instrument, count(*)::int as n
     from products group by 1 order by 2 desc`,
  );
}

export type MonthCount = { month: string; image: number; spectrum: number; cube: number; timeseries: number };
export async function getMonthlyActivity(): Promise<MonthCount[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("mast");
  return sql<MonthCount>(
    `select to_char(to_timestamp((t_min - 40587) * 86400), 'YYYY-MM') as month,
       count(*) filter (where product_type = 'image')::int as image,
       count(*) filter (where product_type = 'spectrum')::int as spectrum,
       count(*) filter (where product_type = 'cube')::int as cube,
       count(*) filter (where product_type = 'timeseries')::int as timeseries
     from products where t_min is not null and t_min > 59580
     group by 1 order by 1`,
  );
}

/* ───────────────────────── gallery ───────────────────────── */

export type GalleryFilter = { color: string; band: string; label: string | null; wavelength: string; instrument: string };
export type GalleryImage = {
  id: string;
  rank: number;
  title: string;
  description: string[];
  credit: string | null;
  release_date: string | null;
  width: number | null;
  height: number | null;
  object_names: string[];
  distance: string | null;
  constellation: string | null;
  categories: string[];
  ra_hms: string | null;
  dec_dms: string | null;
  ra_deg: number | null;
  dec_deg: number | null;
  fov: string | null;
  orientation: string | null;
  filters: GalleryFilter[];
};

const GALLERY_WHERE = `not ('Illustrations' = any(categories)) and jsonb_array_length(filters) > 0`;

export async function getGallery(): Promise<GalleryImage[]> {
  "use cache";
  cacheLife("days");
  cacheTag("gallery");
  const rows = await sql<GalleryImage & { release_date: Date | null }>(
    `select * from gallery_images where ${GALLERY_WHERE} order by rank`,
  );
  return rows.map((r) => ({ ...r, release_date: r.release_date ? new Date(r.release_date).toISOString() : null }));
}

export async function getGalleryImage(id: string): Promise<GalleryImage | null> {
  "use cache";
  cacheLife("days");
  cacheTag("gallery");
  const r = await db().galleryImage.findUnique({ where: { id } });
  if (!r) return null;
  return {
    ...r,
    filters: r.filters as GalleryImage["filters"],
    release_date: r.release_date ? r.release_date.toISOString() : null,
  } as GalleryImage;
}

/** Raw MAST image products near a sky position (for "the raw data behind this image"). */
export async function getProductsNear(ra: number, dec: number, radiusDeg = 0.08, limit = 24): Promise<ArchiveImage[]> {
  "use cache";
  cacheLife("days");
  cacheTag("mast");
  return sql<ArchiveImage>(
    `select obsid::text, obs_id, target_name, instrument, filters, t_min, release_mjd, proposal_id, proposal_pi, title,
            jpeg_url, ra, dec
     from products
     where product_type = 'image' and jpeg_url is not null
       and dec between $2::float8 - $3::float8 and $2::float8 + $3::float8
       and degrees(acos(least(1, sin(radians(dec)) * sin(radians($2::float8)) +
             cos(radians(dec)) * cos(radians($2::float8)) * cos(radians(ra - $1::float8))))) < $3::float8
     order by em_min nulls last
     limit $4::int`,
    [ra, dec, radiusDeg, limit],
  );
}

/* ───────────────────────── sky ───────────────────────── */

/** One batch of products that newly reached the site: same programme + target, same UTC day. */
export type SkyNew = {
  pid: number | null;
  target: string;
  moving: boolean;
  /** ms since epoch: when the batch reached this database (products.first_seen, or the release date before it existed) */
  seen: number;
  /** MJD the data became public */
  released: number | null;
  /** MJD of the latest exposure in the batch */
  observed: number | null;
  n: number;
  nImg: number;
  nSpec: number;
  nCube: number;
  nTs: number;
  mask: number;
  /** sky cell holding most of the batch, and every cell it touches (ids of the `cells` in the same payload) */
  cell: number | null;
  cells: number[];
  ra: number | null;
  dec: number | null;
  jpeg: string | null;
  title: string | null;
  pi: string | null;
  /** plain object type from MAST (src/lib/kinds.ts) */
  kind: string | null;
  /** AI-written one-sentence description of the programme, when there is one (src/lib/captions.ts) */
  caption: string | null;
};

/** An ESA/Webb colour picture placed on the sky at its true position, size and orientation. */
export type SkyPicture = {
  id: string;
  title: string;
  credit: string | null;
  ra: number;
  dec: number;
  /** angular width and height, degrees */
  w: number;
  h: number;
  /** degrees north is rotated counter-clockwise ("left") from the image's vertical */
  rot: number;
};

export type SkyPayload = {
  /** [id, ra, dec, nProducts, nImage, nSpectrum, nCube, nTimeseries, instMask, firstMjd, lastMjd, nPrograms] */
  cells: number[][];
  targets: string[];
  /** What reached the site in the last 30 days, newest first. In the same payload as `cells` because the
   *  cron rebuilds sky_cells and renumbers the ids every run. */
  news: SkyNew[];
  pictures: SkyPicture[];
  /** pictures released by the Roman Space Telescope team, drawn under Webb's (src/lib/ingest/roman.ts) */
  roman: RomanSky[];
  generatedAt: string;
};

/** A Roman Space Telescope picture on the sky: a pyramid of tiles on Blob at `${url}/<level>/<col>_<row>.webp`. */
export type RomanSky = {
  id: string;
  title: string;
  credit: string | null;
  page: string;
  /** sky geometry of the whole picture (AVM): reference point and its place in the picture, size, rotation */
  wcs: Wcs;
  /** centre, degrees */
  ra: number;
  dec: number;
  /** larger side, degrees */
  size: number;
  url: string;
  /** pixels at level `l1` (the finest); each level below halves them */
  width: number;
  height: number;
  tile: number;
  /** coarsest level stored (the whole picture in one tile) and finest */
  l0: number;
  l1: number;
};

/** Roman pictures that are built, largest first (a missing table means none yet). */
export async function getRomanPictures(): Promise<RomanSky[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("roman");
  try {
    const rows = await sql<{
      id: string; title: string; credit: string | null; page_url: string; wcs: Wcs; ra: number; dec: number; size: number;
      url: string; width: number; height: number; tile: number; min_level: number; max_level: number;
    }>(
      `select id, title, credit, page_url, wcs, ra, dec, size, url, width, height, tile, min_level, max_level
       from roman_pictures where status = 'ok' and url is not null order by size desc`,
    );
    return rows.map((r) => ({
      id: r.id, title: r.title, credit: r.credit, page: r.page_url, wcs: r.wcs, ra: r.ra, dec: r.dec, size: r.size,
      url: r.url, width: r.width, height: r.height, tile: r.tile, l0: r.min_level, l1: r.max_level,
    }));
  } catch {
    return [];
  }
}

/** Gallery images that can be placed on the sky: Webb pictures (not Hubble-only), no annotated versions. */
export async function getSkyPictures(): Promise<SkyPicture[]> {
  const rows = await sql<{
    id: string; title: string; credit: string | null; ra_deg: number; dec_deg: number; fov: string; orientation: string;
    width: number | null; height: number | null; wcs: Partial<Wcs> | null;
  }>(
    `select id, title, credit, ra_deg, dec_deg, fov, orientation, width, height, wcs from gallery_images
     where ${GALLERY_WHERE} and ra_deg is not null and dec_deg is not null and fov is not null and orientation is not null
     order by rank`,
  );
  const out: SkyPicture[] = [];
  for (const r of rows) {
    if (/hubble/i.test(r.title) && !/webb/i.test(r.title)) continue;
    if (/annotated|compass|label|comparison|crop/i.test(r.title)) continue;
    const wcs = r.wcs && typeof r.wcs.ra === "number" ? (r.wcs as Wcs) : null;
    if (wcs?.flip) continue; // mirrored images: orientation handling not verified, leave them out
    if (wcs) {
      // exact geometry from the image file
      const [ra, dec] = wcsCentre(wcs);
      out.push({ id: r.id, title: r.title, credit: r.credit, ra, dec, w: wcs.w, h: wcs.h, rot: wcs.rot });
      continue;
    }
    // fallback: the page's position, assumed to be the centre (it is the reference point, often a few ″ off)
    const f = /([\d.]+)\s*x\s*([\d.]+)\s*(arcmin|arcsec|deg)/i.exec(r.fov);
    const o = /north is\s*([\d.]+)\s*°?\s*(left|right)/i.exec(r.orientation);
    if (!f || !o) continue;
    const unit = /arcmin/i.test(f[3]) ? 1 / 60 : /arcsec/i.test(f[3]) ? 1 / 3600 : 1;
    let w = Number(f[1]) * unit;
    let h = Number(f[2]) * unit;
    // "w x h" should follow the pixel aspect; swap if ESA listed it the other way round
    if (r.width && r.height && (w > h) !== (r.width > r.height) && Math.abs(r.width / r.height - 1) > 0.1) [w, h] = [h, w];
    if (!(w > 0 && h > 0 && w < 5 && h < 5)) continue;
    out.push({ id: r.id, title: r.title, credit: r.credit, ra: r.ra_deg, dec: r.dec_deg, w, h, rot: (o[2].toLowerCase() === "left" ? 1 : -1) * Number(o[1]) });
  }
  return out;
}

const NEW_DAYS = 30;

/** "Saturn-NorthPole", "Saturn-SouthPole"… → "Saturn"; unrelated names → the first one "+N". */
function groupLabel(names: string[]): string {
  const pretty = (s: string) => s.replace(/_/g, " ");
  if (names.length <= 1) return names[0] ? pretty(names[0]) : "Unnamed target";
  let prefix = names[0];
  for (const n of names) while (!n.startsWith(prefix)) prefix = prefix.slice(0, -1);
  prefix = prefix.replace(/[-_\s]+$/, "");
  return prefix.length >= 3 ? pretty(prefix) : `${pretty(names[0])} +${names.length - 1}`;
}

async function getSkyNews(): Promise<SkyNew[]> {
  const rows = await sql<{
    pid: number | null; names: string[]; moving: boolean; seen: number; released: number | null; observed: number | null; n: number;
    n_img: number; n_spec: number; n_cube: number; n_ts: number; mask: number; cell: number | null; cells: number[] | null;
    ra: number | null; dec: number | null; jpeg: string | null; title: string | null; pi: string | null;
    tclass: string | null; caption: string | null;
  }>(`
    with p as (
      select *, coalesce(first_seen, to_timestamp((release_mjd - 40587) * 86400)) as seen,
             case when not moving and ra is not null and dec is not null then floor((dec + 90) / 0.2)::int end as dec_bin
      from products
      where release_mjd <= extract(epoch from now()) / 86400 + 40587
        and coalesce(first_seen, to_timestamp((release_mjd - 40587) * 86400)) > now() - make_interval(days => $1)
    ), b as (
      -- same binning as rebuildSkyCells()
      select p.*, s.id as cell, n.caption
      from p left join program_notes n on n.proposal_id = p.proposal_id
      left join sky_cells s
        on s.dec_bin = p.dec_bin
       and s.ra_bin = floor(p.ra * greatest(cos(radians(-90 + (p.dec_bin + 0.5) * 0.2)), 0.01) / 0.2)::int
    )
    select proposal_id as pid,
      (array_agg(distinct target_name) filter (where target_name is not null))[1:8] as names,
      moving,
      (extract(epoch from max(seen)) * 1000)::float8 as seen,
      max(release_mjd) as released,
      count(*)::int as n,
      count(*) filter (where product_type = 'image')::int as n_img,
      count(*) filter (where product_type = 'spectrum')::int as n_spec,
      count(*) filter (where product_type = 'cube')::int as n_cube,
      count(*) filter (where product_type = 'timeseries')::int as n_ts,
      bit_or(case when instrument ilike 'NIRCAM%' then 1 when instrument ilike 'NIRSPEC%' then 2
                  when instrument ilike 'MIRI%' then 4 when instrument ilike 'NIRISS%' then 8
                  when instrument ilike 'FGS%' then 16 else 0 end) as mask,
      mode() within group (order by cell) as cell,
      array_agg(distinct cell) filter (where cell is not null) as cells,
      -- for Solar System targets: where Webb was pointing at the time (they move on)
      mod((degrees(atan2(avg(sin(radians(ra))), avg(cos(radians(ra))))) + 360)::numeric, 360)::float8 as ra,
      avg(dec) as dec,
      max(t_min) as observed,
      (array_agg(jpeg_url order by product_type = 'image' desc, em_max desc nulls last)
        filter (where jpeg_url is not null))[1] as jpeg,
      max(title) as title,
      max(proposal_pi) as pi,
      mode() within group (order by target_class) as tclass,
      max(caption) as caption
    from b
    group by proposal_id, moving, case when moving then '' else lower(target_name) end, date_trunc('day', seen)
    order by max(seen) desc, count(*) desc
  `, [NEW_DAYS]);
  return rows.map((r) => ({
    pid: r.pid,
    target: r.moving || r.ra == null ? groupLabel(r.names ?? []) : displayTarget(r.ra, r.dec!, r.names?.[0]),
    moving: r.moving,
    seen: Math.round(r.seen),
    released: r.released,
    observed: r.observed,
    n: r.n,
    nImg: r.n_img,
    nSpec: r.n_spec,
    nCube: r.n_cube,
    nTs: r.n_ts,
    mask: r.mask,
    cell: r.cell,
    cells: r.cells ?? [],
    ra: r.ra == null ? null : Math.round(r.ra * 1000) / 1000,
    dec: r.dec == null ? null : Math.round(r.dec * 1000) / 1000,
    jpeg: r.jpeg,
    title: r.title,
    pi: r.pi,
    kind: kindOf(r.tclass),
    caption: r.caption,
  }));
}

export async function getSkyPayload(): Promise<SkyPayload> {
  "use cache";
  cacheLife("hours");
  cacheTag("mast", "gallery", "roman");
  const [rows, news, pictures, roman] = await Promise.all([
    sql<{
      id: number; ra: number; dec: number; n_products: number; n_image: number; n_spectrum: number; n_cube: number;
      n_timeseries: number; inst_mask: number; first_mjd: number | null; last_mjd: number | null; n_programs: number;
      target: string | null;
    }>(`select * from sky_cells order by first_mjd nulls last`),
    getSkyNews(),
    getSkyPictures(),
    getRomanPictures(),
  ]);
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const r1 = (n: number | null) => (n == null ? 0 : Math.round(n * 10) / 10);
  return {
    cells: rows.map((c) => [c.id, r3(c.ra), r3(c.dec), c.n_products, c.n_image, c.n_spectrum, c.n_cube, c.n_timeseries,
      c.inst_mask, r1(c.first_mjd), r1(c.last_mjd), c.n_programs]),
    targets: rows.map((c) => displayTarget(c.ra, c.dec, c.target)),
    news,
    pictures,
    roman,
    generatedAt: new Date().toISOString(),
  };
}

/** A placed observation for the sky map: its colour image (/api/frame?obs=g&tile=1) covers these corners. */
export type SkyTile = {
  /** observation key (jw05324-o030_t031_nircam) */
  g: string;
  t: string | null;
  /** [ra, dec] × 4: bottom-left, bottom-right, top-right, top-left of the image */
  c: number[];
  /** square degrees */
  a: number;
  /** products (filters) in the observation */
  n: number;
  /** built on deepframe from the science data (src/lib/built.ts): Blob folder of <256|1024|2048>.webp */
  u?: string;
  /** … which also has a 4096.webp (Webb's pixels are that fine there) */
  x?: 1;
};

/** Placed observations whose reference image is centred in one bin of the fixed tile grid (sky-math tileBin). */
export async function getTiles(decBin: number, raBin: number): Promise<SkyTile[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("mast", "built");
  const lo = decBin - 90;
  const rows = await sql<{ g: string; t: string | null; corners: number[]; ra: number; dec: number; area: number; n: number; u: string | null; big: boolean | null }>(
    `with t as (
       select ${OBS_GROUP_SQL("p.obs_id")} as g, p.target_name, w.corners, w.ra, w.dec, w.area,
              row_number() over (partition by ${OBS_GROUP_SQL("p.obs_id")} order by ${TILE_REF_ORDER}) as rk,
              count(*) over (partition by ${OBS_GROUP_SQL("p.obs_id")})::int as n
       from products p join image_wcs w on w.obs_id = p.obs_id and w.status = 'ok'
       where p.product_type = 'image' and p.jpeg_url is not null and w.dec >= $1 - 1 and w.dec < $1 + 2
     )
     -- built pictures replace the live render; empty frames (only noise) and engineering pointings are left out
     select t.g, t.target_name as t, t.corners, t.ra, t.dec, t.area, t.n, b.url as u, greatest(b.width, b.height) > 2048 as big
     from t left join built_images b on b.g = t.g
     where t.rk = 1 and t.dec >= $1 and t.dec < $1 + 1 and coalesce(b.status, 'ok') = 'ok'`,
    [lo],
  );
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  return rows
    .filter((r) => tileBin(r.ra, r.dec)[1] === raBin)
    .map((r) => ({ g: r.g, t: r.t, c: fixedCorners(r.g, r.corners).map(r6), a: r.area, n: r.n, ...(r.u ? { u: r.u } : {}), ...(r.u && r.big ? { x: 1 as const } : {}) }));
}

export type CellDetail = {
  id: number;
  ra: number;
  dec: number;
  targets: { name: string; n: number; instruments: string[] }[];
  programs: { id: number; title: string | null; pi: string | null; type: string | null; n: number; caption: string | null }[];
  images: ArchiveImage[];
  byType: { type: string; n: number }[];
  byInstrument: { instrument: string; n: number }[];
  first: number | null;
  last: number | null;
};

export async function getCellDetail(id: number): Promise<CellDetail | null> {
  "use cache";
  cacheLife("hours");
  cacheTag("mast");
  const [cell] = await sql<{ id: number; ra: number; dec: number; dec_bin: number; ra_bin: number; first_mjd: number; last_mjd: number }>(
    `select id, ra, dec, dec_bin, ra_bin, first_mjd, last_mjd from sky_cells where id = $1`,
    [id],
  );
  if (!cell) return null;
  // Same binning as rebuildSkyCells().
  const inCell = `not moving and floor((dec + 90) / 0.2)::int = $1
    and floor(ra * greatest(cos(radians(-90 + ($1 + 0.5) * 0.2)), 0.01) / 0.2)::int = $2
    and dec between -90 + $1 * 0.2 - 0.001 and -90 + ($1 + 1) * 0.2 + 0.001`;
  const args = [cell.dec_bin, cell.ra_bin];
  const [targets, programs, images, byType, byInstrument] = await Promise.all([
    sql<{ name: string; n: number; instruments: string[] }>(
      `select coalesce(target_name, 'Unnamed') as name, count(*)::int as n,
              array_agg(distinct split_part(instrument, '/', 1)) as instruments
       from products where ${inCell} group by 1 order by 2 desc limit 8`, args),
    sql<{ id: number; title: string | null; pi: string | null; type: string | null; n: number; caption: string | null }>(
      `select g.*, n.caption from (
         select proposal_id as id, max(title) as title, max(proposal_pi) as pi, max(proposal_type) as type, count(*)::int as n
         from products where ${inCell} group by proposal_id order by 5 desc limit 6
       ) g left join program_notes n on n.proposal_id = g.id order by g.n desc`, args),
    sql<ArchiveImage>(
      `select * from (select distinct on (filters, split_part(instrument, '/', 1))
          obsid::text, obs_id, target_name, instrument, filters, t_min, release_mjd, proposal_id, proposal_pi, title, jpeg_url, ra, dec
        from products where ${inCell} and product_type = 'image' and jpeg_url is not null
        order by filters, split_part(instrument, '/', 1), t_min desc) s order by t_min desc limit 8`, args),
    sql<{ type: string; n: number }>(
      `select product_type as type, count(*)::int as n from products where ${inCell} group by 1 order by 2 desc`, args),
    sql<{ instrument: string; n: number }>(
      `select instrument, count(*)::int as n from products where ${inCell} group by 1 order by 2 desc`, args),
  ]);
  return { id: cell.id, ra: cell.ra, dec: cell.dec, targets, programs, images, byType, byInstrument, first: cell.first_mjd, last: cell.last_mjd };
}

export type TopCell = { id: number; ra: number; dec: number; n_products: number; n_programs: number; target: string | null; first_mjd: number };
export async function getTopCells(limit = 10): Promise<TopCell[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("mast");
  const rows = await sql<TopCell>(
    `select id, ra, dec, n_products, n_programs, target, first_mjd from sky_cells order by n_products desc limit $1`,
    [limit],
  );
  return rows.map((r) => ({ ...r, target: displayTarget(r.ra, r.dec, r.target) }));
}

export type GalleryRef = { id: string; title: string; credit: string | null; width: number | null; height: number | null };
export async function getGalleryRefs(ids: string[]): Promise<Record<string, GalleryRef>> {
  "use cache";
  cacheLife("days");
  cacheTag("gallery");
  const rows: GalleryRef[] = await db().galleryImage.findMany({
    where: { id: { in: ids } },
    select: { id: true, title: true, credit: true, width: true, height: true },
  });
  return Object.fromEntries(rows.map((r) => [r.id, r]));
}

/* ───────────────────────── archive search ───────────────────────── */

export type ArchiveQuery = { q: string; type: string; inst: string; sort: "observed" | "released"; page: number };
export type ArchiveRow = ArchiveImage & { product_type: string; exptime: number | null; proposal_type: string | null };
export type ArchiveResult = {
  rows: ArchiveRow[];
  total: number;
  programs: { id: number; title: string | null; pi: string | null; n: number }[];
};

export const ARCHIVE_PAGE_SIZE = 40;

export async function searchArchive(query: ArchiveQuery): Promise<ArchiveResult> {
  "use cache";
  cacheLife("hours");
  cacheTag("mast");
  const where: string[] = [];
  const args: unknown[] = [];
  const q = query.q.trim().slice(0, 120);
  if (q) {
    if (/^\d{3,5}$/.test(q)) {
      args.push(Number(q));
      where.push(`proposal_id = $${args.length}`);
    } else {
      const escaped = q.replace(/[\\%_]/g, (c) => "\\" + c);
      args.push(`%${escaped}%`);
      const i = args.length;
      where.push(`(target_name ilike $${i} or title ilike $${i} or proposal_pi ilike $${i} or obs_id ilike $${i})`);
    }
  }
  if (["image", "spectrum", "cube", "timeseries"].includes(query.type)) {
    args.push(query.type);
    where.push(`product_type = $${args.length}`);
  }
  if (["NIRCAM", "NIRSPEC", "MIRI", "NIRISS", "FGS"].includes(query.inst)) {
    args.push(query.inst + "%");
    where.push(`instrument ilike $${args.length}`);
  }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  // obsid breaks ties: products from one exposure (MIRI IFU channels, NIRSpec MOS sources…) share t_min,
  // and without a total order LIMIT/OFFSET pages can repeat or skip rows.
  const order =
    query.sort === "released" ? "release_mjd desc nulls last, t_min desc, obsid desc" : "t_min desc nulls last, obsid desc";
  const page = Number.isFinite(query.page) ? Math.min(Math.max(1, Math.floor(query.page)), 5000) : 1;
  const offset = (page - 1) * ARCHIVE_PAGE_SIZE;
  const [rows, [{ total }], programs] = await Promise.all([
    sql<ArchiveRow>(
      `select obsid::text, obs_id, target_name, instrument, filters, t_min, release_mjd, proposal_id, proposal_pi, title,
              jpeg_url, ra, dec, product_type, exptime, proposal_type
       from products ${w} order by ${order} limit ${ARCHIVE_PAGE_SIZE} offset ${offset}`,
      args,
    ),
    sql<{ total: number }>(`select count(*)::int as total from products ${w}`, args),
    sql<{ id: number; title: string | null; pi: string | null; n: number }>(
      `select proposal_id as id, max(title) as title, max(proposal_pi) as pi, count(*)::int as n
       from products ${w} group by proposal_id order by n desc limit 8`,
      args,
    ),
  ]);
  return { rows, total, programs };
}
