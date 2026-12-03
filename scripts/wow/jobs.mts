/**
 * Step 1 of the offline sky-tile pipeline: list what to build.
 *
 * One job per observation placed on the sky map (same reference product as the tile index, see
 * src/lib/frames/tiles.ts): the reference array defines the picture's grid, and up to 4 filters spread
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
import { filterOf, pivotOf } from "../../src/lib/frames/render";
import { OBS_GROUP_SQL, TILE_REF_ORDER } from "../../src/lib/frames/tiles";

const OUT = path.resolve(".cache/wow/jobs.json");
const MAX_FILTERS = 4;

export type WowFilter = { obs_id: string; filter: string; um: number; n1: number; n2: number };
export type WowJob = { g: string; ref: { obs_id: string; n1: number; n2: number }; filters: WowFilter[]; target: string | null; bytes: number };
export type WowHidden = { g: string; reason: string };

type Row = { g: string; obs_id: string; inst: string; n1: number; n2: number; target_name: string | null; proposal_type: string | null; proposal_id: number | null };

process.loadEnvFile?.(".env.local");
const db = new pg.Client({ connectionString: process.env.POSTGRES_URL });
await db.connect();
const rows = (
  await db.query<Row>(
    `select ${OBS_GROUP_SQL("p.obs_id")} as g, p.obs_id, split_part(p.instrument, '/', 1) as inst, w.naxis1 as n1, w.naxis2 as n2,
            p.target_name, p.proposal_type, p.proposal_id
     from products p join image_wcs w on w.obs_id = p.obs_id and w.status = 'ok'
     where p.product_type = 'image' and p.jpeg_url is not null
     order by 1, ${TILE_REF_ORDER}`,
  )
).rows;
await db.end();

const groups = new Map<string, Row[]>();
for (const r of rows) (groups.get(r.g) ?? groups.set(r.g, []).get(r.g)!).push(r);

/** Commissioning programmes are telescope set-up (alignment, focus, astrometric fields), except the 27xx Early Release Observations. */
const engineering = (r: Row) =>
  r.inst === "FGS" || (r.proposal_type === "COM" && !(r.proposal_id && r.proposal_id >= 2700 && r.proposal_id < 2800));

const jobs: WowJob[] = [];
const hidden: WowHidden[] = [];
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
  let all = [...byFilter.values()].sort((a, b) => a.um - b.um);
  if (!all.length) {
    hidden.push({ g, reason: "no filter" });
    continue;
  }
  // Wide filters collect far more light; narrow/medium ones only when there aren't three wide ones.
  const wide = all.filter((f) => f.filter.endsWith("W"));
  if (wide.length >= 3) all = wide;
  const picked = all.length > MAX_FILTERS ? Array.from({ length: MAX_FILTERS }, (_, i) => all[Math.round((i * (all.length - 1)) / (MAX_FILTERS - 1))]) : all;
  jobs.push({
    g,
    ref: { obs_id: ref.obs_id, n1: ref.n1, n2: ref.n2 },
    filters: picked,
    target: ref.target_name,
    bytes: picked.reduce((s, f) => s + f.n1 * f.n2 * 4, 0),
  });
}
// Colour pictures first, cheapest first, so the map improves quickly while the big mosaics download.
jobs.sort((a, b) => Number(b.filters.length > 1) - Number(a.filters.length > 1) || a.bytes - b.bytes);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ created: new Date().toISOString(), jobs, hidden }));
const gb = jobs.reduce((s, j) => s + j.bytes, 0) / 1e9;
const nf = jobs.reduce<Record<number, number>>((m, j) => ((m[j.filters.length] = (m[j.filters.length] ?? 0) + 1), m), {});
console.log(`${jobs.length} jobs (${Object.entries(nf).map(([k, v]) => `${v}×${k} filters`).join(", ")}), ${gb.toFixed(0)} GB of science data; ${hidden.length} hidden → ${OUT}`);
