/**
 * Step 1 of the offline sky-tile pipeline: list what to build.
 *
 * One job per observation placed on the sky map (same reference product as the tile index, see
 * src/lib/frames/tiles.ts): the reference array defines the picture's grid, and up to 6 filters spread
 * across the wavelength range give the colour. Engineering pointings (commissioning programmes other than
 * the Early Release Observations, guider frames) are listed as hidden instead.
 *
 *   pnpm wow:jobs              → .cache/wow/jobs.json
 *
 * Then scripts/wow/wow.py builds the pictures and scripts/wow/upload.mts publishes them.
 */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { getSkyPictures, type SkyPicture } from "../../src/lib/data";
import { filterOf, pivotOf } from "../../src/lib/frames/render";
import { OBS_GROUP_SQL, TILE_REF_ORDER } from "../../src/lib/frames/tiles";

const OUT = path.resolve(".cache/wow/jobs.json");
const MAX_FILTERS = 6;

export type WowFilter = { obs_id: string; filter: string; um: number; n1: number; n2: number };
export type WowJob = { g: string; ref: { obs_id: string; n1: number; n2: number }; filters: WowFilter[]; target: string | null; bytes: number };
export type WowHidden = { g: string; reason: string };
/** An observation ESA/Webb already published as an official picture: not shown as ours, used to calibrate the look. */
export type WowReference = WowJob & {
  esa: string;
  /** the official picture's placement on the sky (same geometry as the sky map) */
  pic: { ra: number; dec: number; w: number; h: number; rot: number };
  /** our picture's corners [ra, dec] × 4: bottom-left, bottom-right, top-right, top-left (image_wcs) */
  corners: number[];
  ra: number;
  dec: number;
  size: number;
};

type Row = { g: string; obs_id: string; inst: string; n1: number; n2: number; ra: number; dec: number; area: number; corners: number[]; target_name: string | null; proposal_type: string | null; proposal_id: number | null };

process.loadEnvFile?.(".env.local");
const db = new pg.Client({ connectionString: process.env.POSTGRES_URL });
await db.connect();
const rows = (
  await db.query<Row>(
    `select ${OBS_GROUP_SQL("p.obs_id")} as g, p.obs_id, split_part(p.instrument, '/', 1) as inst, w.naxis1 as n1, w.naxis2 as n2,
            w.ra, w.dec, w.area, w.corners,
            p.target_name, p.proposal_type, p.proposal_id
     from products p join image_wcs w on w.obs_id = p.obs_id and w.status = 'ok'
     where p.product_type = 'image' and p.jpeg_url is not null
     order by 1, ${TILE_REF_ORDER}`,
  )
).rows;
await db.end();
const pictures = await getSkyPictures();

const R = Math.PI / 180;
const sep = (ra1: number, d1: number, ra2: number, d2: number) =>
  Math.acos(Math.min(1, Math.sin(d1 * R) * Math.sin(d2 * R) + Math.cos(d1 * R) * Math.cos(d2 * R) * Math.cos((ra1 - ra2) * R))) / R;
/** The official picture this observation is part of: its centre inside the picture, or the picture's inside it. */
const officialOf = (r: Row): SkyPicture | undefined =>
  pictures
    .map((p) => ({ p, s: sep(r.ra, r.dec, p.ra, p.dec) }))
    .filter(({ p, s }) => s < 0.5 * Math.max(p.w, p.h) || s < 0.5 * Math.sqrt(r.area))
    .sort((a, b) => a.s - b.s)[0]?.p;

const groups = new Map<string, Row[]>();
for (const r of rows) (groups.get(r.g) ?? groups.set(r.g, []).get(r.g)!).push(r);

/** Commissioning programmes are telescope set-up (alignment, focus, astrometric fields), except the 27xx Early Release Observations. */
const engineering = (r: Row) =>
  r.inst === "FGS" || (r.proposal_type === "COM" && !(r.proposal_id && r.proposal_id >= 2700 && r.proposal_id < 2800));

const jobs: WowJob[] = [];
const hidden: WowHidden[] = [];
const references: WowReference[] = [];
for (const [g, list] of groups) {
  const ref = list[0];
  if (engineering(ref)) {
    hidden.push({ g, reason: "engineering" });
    continue;
  }
  const byFilter = new Map<string, WowFilter>();
  for (const r of list) {
    const f = filterOf(r.obs_id);
    if (f && !byFilter.has(f) && r.n1 && r.n2) byFilter.set(f, { obs_id: r.obs_id, filter: f, um: pivotOf(f), n1: r.n1, n2: r.n2 });
  }
  const all = [...byFilter.values()].sort((a, b) => a.um - b.um);
  if (!all.length) {
    hidden.push({ g, reason: "no filter" });
    continue;
  }
  // Every kind of filter: narrow and medium ones carry the colour of nebulae (glowing hydrogen at 1.87 μm,
  // the dust molecules at 3.35 μm that make the Cosmic Cliffs golden), as in the official pictures.
  const picked = all.length > MAX_FILTERS ? Array.from({ length: MAX_FILTERS }, (_, i) => all[Math.round((i * (all.length - 1)) / (MAX_FILTERS - 1))]) : all;
  const job: WowJob = {
    g,
    ref: { obs_id: ref.obs_id, n1: ref.n1, n2: ref.n2 },
    filters: picked,
    target: ref.target_name,
    bytes: picked.reduce((s, f) => s + f.n1 * f.n2 * 4, 0),
  };
  // already an official picture: no point building ours (and calling it "built here"); it calibrates the look
  const esa = officialOf(ref);
  if (esa) {
    hidden.push({ g, reason: `official picture ${esa.id}` });
    references.push({
      ...job,
      esa: esa.id,
      pic: { ra: esa.ra, dec: esa.dec, w: esa.w, h: esa.h, rot: esa.rot },
      corners: ref.corners,
      ra: ref.ra,
      dec: ref.dec,
      size: Math.sqrt(ref.area),
    });
    continue;
  }
  jobs.push(job);
}
// Colour pictures first, cheapest first, so the map improves quickly while the big mosaics download.
jobs.sort((a, b) => Number(b.filters.length > 1) - Number(a.filters.length > 1) || a.bytes - b.bytes);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ created: new Date().toISOString(), jobs, hidden, references }));
const gb = jobs.reduce((s, j) => s + j.bytes, 0) / 1e9;
const nf = jobs.reduce<Record<number, number>>((m, j) => ((m[j.filters.length] = (m[j.filters.length] ?? 0) + 1), m), {});
console.log(`${references.length} covered by an official picture (calibration set)`);
console.log(`${jobs.length} jobs (${Object.entries(nf).map(([k, v]) => `${v}×${k} filters`).join(", ")}), ${gb.toFixed(0)} GB of science data; ${hidden.length} hidden → ${OUT}`);
process.exit(0);
