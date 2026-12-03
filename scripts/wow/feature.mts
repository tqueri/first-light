/**
 * Step 4 of the offline sky-tile pipeline: choose the pictures shown on the home page and in the gallery.
 *
 * Automatic choice among the published pictures (several filters, plenty of structure, a real target name, one
 * per target), plus the hand-made lists in scripts/wow/curation.json: `include` always featured (when built),
 * `exclude` never. Rewrites built_images.featured; prints the list.
 *
 *   pnpm wow:feature [--max 48] [--dry]
 */
import fs from "node:fs";
import pg from "pg";
import { OBS_GROUP_SQL, TILE_REF_ORDER } from "../../src/lib/frames/tiles";

process.loadEnvFile?.(".env.local");
const arg = (k: string) => process.argv[process.argv.indexOf(k) + 1];
const MAX = process.argv.includes("--max") ? Number(arg("--max")) : 48;
const DRY = process.argv.includes("--dry");
const curation = JSON.parse(fs.readFileSync(new URL("./curation.json", import.meta.url), "utf8")) as { include: string[]; exclude: string[] };

/** Field labels, calibration and parallel pointings: not a "thing" to show off. */
const GENERIC = /^(unknown|none|field|sky|background|bkg|off|parallel|pointing|pos|cal|dark|flat)\b|(^|[-_ ])(off|bkg|background|sky|parallel|pointing\w*|field|offset|pos\d*)([-_ ]|$)|^\d+$|^[A-Z]{1,3}\d+$/i;

const db = new pg.Client({ connectionString: process.env.POSTGRES_URL });
await db.connect();
const rows = (
  await db.query<{ g: string; filters: string[]; score: { sources: number; fill: number; valid: number }; target: string | null; cls: string | null }>(
    `with ref as (
       select distinct on (${OBS_GROUP_SQL("p.obs_id")}) ${OBS_GROUP_SQL("p.obs_id")} as g, p.target_name, p.target_class
       from products p join image_wcs w on w.obs_id = p.obs_id and w.status = 'ok'
       where p.product_type = 'image'
       order by ${OBS_GROUP_SQL("p.obs_id")}, ${TILE_REF_ORDER}
     )
     select b.g, b.filters, b.score, r.target_name as target, r.target_class as cls
     from built_images b join ref r on r.g = b.g
     where b.status = 'ok'`,
  )
).rows;

const score = (r: (typeof rows)[number]) =>
  r.filters.length + 3 * Math.min(r.score.fill, 0.5) + 0.5 * Math.log10(Math.max(1, r.score.sources)) + (r.cls ? 0.5 : 0) + (r.g.endsWith("_nircam") ? 1.5 : 0);
const auto = rows
  .filter(
    (r) =>
      !curation.exclude.includes(r.g) &&
      r.filters.length >= 2 &&
      r.score.fill >= 0.05 &&
      r.score.sources >= 150 &&
      r.score.valid >= 0.5 &&
      ((r.score as { crop?: number }).crop ?? 1) >= 0.35 && // the clean gallery crop keeps most of the picture
      r.target &&
      !GENERIC.test(r.target.replace(/_/g, " ")),
  )
  .sort((a, b) => score(b) - score(a));
const chosen = new Map<string, (typeof rows)[number]>();
const targets = new Set<string>();
for (const g of curation.include) {
  const r = rows.find((x) => x.g === g);
  if (r) {
    chosen.set(g, r);
    targets.add((r.target ?? g).toLowerCase());
  }
}
for (const r of auto) {
  if (chosen.size >= MAX) break;
  const t = (r.target ?? r.g).toLowerCase().replace(/[-_ ]?(\d+|[a-z])$/, "");
  if (targets.has(t)) continue;
  if (r.g.endsWith("_miri") && [...chosen.keys()].filter((g) => g.endsWith("_miri")).length >= MAX / 3) continue;
  // variety: at most two pictures from one programme
  if ([...chosen.keys()].filter((g) => g.slice(0, 7) === r.g.slice(0, 7)).length >= 2) continue;
  targets.add(t);
  chosen.set(r.g, r);
}
for (const r of chosen.values()) console.log(`${r.g.padEnd(34)} ${(r.target ?? "").padEnd(28)} ${r.filters.join(",").padEnd(30)} fill=${r.score.fill} src=${r.score.sources}`);
console.log(`${chosen.size} featured (${rows.length} published, ${auto.length} eligible)`);
if (!DRY) {
  await db.query(`update built_images set featured = (g = any($1))`, [[...chosen.keys()]]);
  console.log("saved");
}
await db.end();
