/**
 * GET /api/cron/roman — daily (vercel.ts): copies a newly released Roman Space Telescope picture to Blob and places
 * it on the sky map (src/lib/ingest/roman.ts). One picture per run: a picture is a download of up to ~150 MB
 * cut into a few hundred tiles. Protected by CRON_SECRET, like /api/cron/refresh.
 */
import { revalidateTag } from "next/cache";
import { after, type NextRequest } from "next/server";
import { db as getDb } from "@/lib/db";
import { ingestRoman } from "@/lib/ingest/roman";

export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const t0 = Date.now();
  const log: string[] = [];
  let report: Record<string, unknown>;
  try {
    if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error("BLOB_READ_WRITE_TOKEN is not set");
    const r = await ingestRoman(getDb(), { max: 1, deadline: t0 + 60_000, log: (m) => log.push(m) });
    report = r;
    if (r.results.some((x) => x.status === "ok")) {
      revalidateTag("roman", { expire: 0 });
      const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
      const origin = host ? `https://${host}` : req.nextUrl.origin;
      after(async () => {
        await new Promise((res) => setTimeout(res, 5_000));
        for (const p of ["/sky", "/api/sky"]) await fetch(origin + p, { cache: "no-store" }).then((x) => x.arrayBuffer()).catch(() => {});
      });
    }
  } catch (e) {
    report = { error: (e as Error).message };
  }
  console.log(`[cron roman] ${JSON.stringify(report)} ${log.join(" | ")}`);
  return Response.json({ ok: !("error" in report), seconds: Math.round((Date.now() - t0) / 1000), report, log });
}
