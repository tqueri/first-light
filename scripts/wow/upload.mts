/**
 * Step 3 of the offline sky-tile pipeline: publish what scripts/wow/wow.py built.
 *
 * Uploads each new picture (256/1024/2048 px WebP) to Vercel Blob under sky/v<version>/<g>/ and records it in
 * built_images; rejected pictures (only noise, no data) and engineering pointings are recorded too, so the sky
 * map hides them. Idempotent: only rows that changed are written. `--watch` keeps going while the build runs.
 *
 *   pnpm wow:upload [--watch]
 *
 * Needs BLOB_READ_WRITE_TOKEN and POSTGRES_URL (.env.local).
 */
import fs from "node:fs";
import path from "node:path";
import { put } from "@vercel/blob";
import pg from "pg";
import type { WowHidden } from "./jobs.mts";

process.loadEnvFile?.(".env.local");
const ROOT = path.resolve(".cache/wow");
const OUT = path.join(ROOT, "out");
const SIZES = [256, 1024, 2048, 4096, "c256", "c1024", "c2048", "c4096"] as const;
const watch = process.argv.includes("--watch");

type Result = {
  g: string;
  status: "ok" | "rejected" | "error";
  reason?: string | null;
  v?: number;
  w?: number;
  h?: number;
  filters?: string[];
  score?: Record<string, unknown>;
  crop?: number[];
};

const db = new pg.Pool({ connectionString: process.env.POSTGRES_URL, max: 3 });

/** What the database already has: g → "status:version". */
async function known(): Promise<Map<string, string>> {
  const rows = (await db.query<{ g: string; status: string; version: number }>(`select g, status, version from built_images`)).rows;
  return new Map(rows.map((r) => [r.g, `${r.status}:${r.version}`]));
}

async function upsert(r: { g: string; status: string; reason?: string | null; version?: number; url?: string | null; w?: number; h?: number; filters?: string[]; score?: unknown; crop?: number[] }) {
  await db.query(
    `insert into built_images (g, status, reason, version, url, width, height, filters, score, crop, built_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
     on conflict (g) do update set status = excluded.status, reason = excluded.reason, version = excluded.version,
       url = coalesce(excluded.url, built_images.url), width = excluded.width, height = excluded.height,
       filters = excluded.filters, score = excluded.score, crop = excluded.crop, built_at = now()`,
    [r.g, r.status, r.reason ?? null, r.version ?? 1, r.url ?? null, r.w ?? null, r.h ?? null, r.filters ?? [], r.score ? JSON.stringify(r.score) : null, r.crop ?? []],
  );
}

async function uploadOne(r: Result): Promise<string> {
  let url = "";
  for (const size of SIZES) {
    const file = path.join(OUT, r.g, `${size}.webp`);
    if (!fs.existsSync(file)) continue; // pictures built before cropping existed
    const blob = await put(`sky/v${r.v}/${r.g}/${size}.webp`, fs.readFileSync(file), {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "image/webp",
      cacheControlMaxAge: 31_536_000, // paths are versioned
    });
    url = blob.url.replace(/\/c?\d+\.webp$/, "");
  }
  return url;
}

async function pass(): Promise<number> {
  const have = await known();
  let wrote = 0;
  // engineering pointings, and observations ESA/Webb already published as official pictures
  const jobsFile = path.join(ROOT, "jobs.json");
  const hiddenSet = new Set<string>();
  if (fs.existsSync(jobsFile)) {
    const { hidden } = JSON.parse(fs.readFileSync(jobsFile, "utf8")) as { hidden: WowHidden[] };
    for (const h of hidden) {
      hiddenSet.add(h.g);
      if (have.get(h.g) === "hidden:1") continue;
      await upsert({ g: h.g, status: "hidden", reason: h.reason });
      wrote++;
    }
  }
  // build results (last line per observation wins)
  const resFile = path.join(OUT, "results.jsonl");
  if (!fs.existsSync(resFile)) return wrote;
  const latest = new Map<string, Result>();
  for (const line of fs.readFileSync(resFile, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as Result;
      latest.set(r.g, r);
    } catch {
      /* a line still being written */
    }
  }
  const todo = [...latest.values()].filter((r) => r.status !== "error" && !hiddenSet.has(r.g) && have.get(r.g) !== `${r.status}:${r.v}`);
  const queue = [...todo];
  let failed = 0;
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let r = queue.shift(); r; r = queue.shift()) {
        try {
          const url = r.status === "ok" ? await uploadOne(r) : null;
          await upsert({ g: r.g, status: r.status, reason: r.reason, version: r.v, url, w: r.w, h: r.h, filters: r.filters, score: r.score, crop: r.crop });
          wrote++;
          if (wrote % 100 === 0) console.log(`  ${wrote} written`);
        } catch (e) {
          failed++;
          console.error(`  ${r.g}: ${(e as Error).message}`);
        }
      }
    }),
  );
  console.log(`${new Date().toISOString().slice(11, 19)} ${wrote} written, ${failed} failed, ${latest.size} built so far`);
  return wrote;
}

/** Is the build (scripts/wow/wow.py, pid in .cache/wow/run.pid) still running? */
function building(): boolean {
  try {
    process.kill(Number(fs.readFileSync(path.join(ROOT, "run.pid"), "utf8").trim()), 0);
    return true;
  } catch {
    return false;
  }
}

for (;;) {
  const running = building();
  await pass();
  if (!watch || !running) break; // one last pass after the build has finished
  await new Promise((r) => setTimeout(r, 120_000));
}
await db.end();
