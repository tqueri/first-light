/**
 * What Webb's archive holds for the entries of the Atlas (src/lib/atlas.ts). No cache tags on purpose: the daily cron
 * would expire some fifty pages at once and the next reader of each would wait. They refresh behind the scenes instead.
 */
import { cacheLife } from "next/cache";
import { ATLAS_ENTRIES } from "./atlas";
import { sql } from "./db";
import { OBS_GROUP_SQL } from "./frames/tiles";

/** Public Webb observations per entry (only entries with a `match`). */
export async function getAtlasCounts(): Promise<Record<string, number>> {
  "use cache";
  cacheLife("days");
  const entries = ATLAS_ENTRIES.filter((e) => e.match);
  const [row] = await sql<Record<string, number>>(
    `with o as (
       select distinct split_part(obs_id, '_', 1) as k, target_class as c from products
       where obs_id ~ '^jw[0-9]+-o' and target_class is not null and target_class not ilike 'calibration%'
     )
     select ${entries.map((_, i) => `count(distinct k) filter (where c ~* $${i + 1})::int as n${i}`).join(", ")} from o`,
    entries.map((e) => e.match!),
  );
  return Object.fromEntries(entries.map((e, i) => [e.slug, row[`n${i}`]]));
}

export type AtlasPicture = { g: string; url: string; target: string | null };

/** Pictures built here of this kind of object: hand-picked ones first, then those made from the most filters. */
export async function getAtlasPictures(match: string, limit = 4): Promise<AtlasPicture[]> {
  "use cache";
  cacheLife("days");
  return sql<AtlasPicture>(
    `with p as (
       select ${OBS_GROUP_SQL("obs_id")} as g, min(target_name) as target, min(proposal_id) as pid from products
       where product_type = 'image' and target_class ~* $1 and target_class not ilike 'calibration%' group by 1
     ), one as (
       -- one per target, so that a row is not four views of the same thing
       select distinct on (p.pid, lower(p.target)) b.g, b.url, p.target, b.featured, cardinality(b.filters) as nf, (b.score->>'fill')::float as fill
       from built_images b join p using (g)
       where b.status = 'ok' and b.url is not null and array_length(b.crop, 1) = 4 and (b.featured or cardinality(b.filters) >= 3)
       order by p.pid, lower(p.target), b.featured desc, cardinality(b.filters) desc
     )
     select g, url, target from one order by featured desc, nf desc, fill desc nulls last, g limit $2`,
    [match, limit],
  );
}
