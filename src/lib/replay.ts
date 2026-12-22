/** Every public Webb observation in the order it was taken, for the mission replay (/replay). */
import { cacheLife, cacheTag } from "next/cache";
import { sql } from "./db";
import { kindOf } from "./kinds";
import type { ReplayPayload } from "./replay-shared";

type Row = {
  k: string; t: number; ra: number; dec: number; inst: string; cls: string | null; target: string | null; pid: number;
  title: string | null; pi: string | null; moving: boolean; n: number; g: string | null; url: string | null; featured: boolean | null;
};

export async function getReplay(): Promise<ReplayPayload> {
  "use cache";
  cacheLife("hours");
  cacheTag("mast", "built");
  // Single observations only ("-o003"): the "-c1001" products combine several of them and have no moment of their own.
  const rows = await sql<Row>(`
    with o as (
      select split_part(obs_id, '_', 1) as k, min(t_min) as t,
        degrees(atan2(avg(sin(radians(ra))), avg(cos(radians(ra))))) as ra, avg(dec) as dec,
        mode() within group (order by split_part(instrument, '/', 1)) as inst,
        mode() within group (order by target_class) as cls,
        mode() within group (order by target_name) as target,
        min(proposal_id) as pid, min(title) as title, min(proposal_pi) as pi, bool_or(moving) as moving, count(*)::int as n
      from products
      where obs_id ~ '^jw[0-9]+-o' and t_min is not null and ra is not null and dec is not null and proposal_id is not null
      group by 1
    ), b as (
      select distinct on (split_part(g, '_', 1)) split_part(g, '_', 1) as k, g, url, featured
      from built_images where status = 'ok' and url is not null and array_length(crop, 1) = 4
      order by split_part(g, '_', 1), featured desc, cardinality(filters) desc, g
    )
    select o.*, b.g, b.url, b.featured from o left join b using (k) order by o.t, o.k`);

  const index = <T,>() => {
    const list: T[] = [];
    const at = new Map<string, number>();
    return { list, of: (key: string, v: T) => at.get(key) ?? (at.set(key, list.push(v) - 1), list.length - 1) };
  };
  const instruments = index<string>(), kinds = index<string>(), targets = index<string>();
  const programmes = index<[number, string, string]>();
  const first = rows.find((r) => r.g && r.url);
  const picBase = first ? first.url!.slice(0, first.url!.length - first.g!.length) : "";
  const obs: number[][] = [], nums: string[] = [], pics: string[] = [];
  const round = (v: number, k: number) => Math.round(v * k) / k;
  for (const r of rows) {
    const kind = kindOf(r.cls) ?? "";
    const target = (r.target ?? "Unnamed field").replace(/_/g, " ");
    obs.push([
      round(r.t, 1000), round((r.ra + 360) % 360, 1000), round(r.dec, 1000),
      instruments.of(r.inst, r.inst), kinds.of(kind, kind), targets.of(target, target),
      programmes.of(String(r.pid), [r.pid, r.title ?? "", r.pi ?? ""]), r.moving ? 1 : 0, r.n,
    ]);
    nums.push(r.k.split("-")[1]);
    // a picture stored anywhere else than the common folder (a rebuild under way) is left out rather than broken
    const known = r.g && r.url === picBase + r.g;
    pics.push(known ? (r.featured ? "*" : "") + r.g!.slice(r.k.length + 1) : "");
  }
  return { obs, nums, pics, instruments: instruments.list, kinds: kinds.list, targets: targets.list, programmes: programmes.list, picBase };
}
