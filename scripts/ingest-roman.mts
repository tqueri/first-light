/**
 * Copy the pictures released by the Roman Space Telescope team to Vercel Blob and place them on the sky map
 * (src/lib/ingest/roman.ts). Builds every picture not done yet; the daily cron (/api/cron/roman) then picks up
 * new releases one per day.
 *   pnpm ingest:roman            (needs POSTGRES_URL and BLOB_READ_WRITE_TOKEN in .env.local)
 *   pnpm ingest:roman orion-nebula   (rebuild one picture)
 */
import { db } from "../src/lib/db.ts";
import { buildRomanPicture, ingestRoman } from "../src/lib/ingest/roman.ts";

process.loadEnvFile?.(".env.local");
const prisma = db();
const only = process.argv.slice(2);
const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);
if (only.length) {
  for (const id of only) log(JSON.stringify(await buildRomanPicture(prisma, id, log)));
} else {
  const r = await ingestRoman(prisma, { max: 50, log });
  log(`${r.listed} listed: ${r.results.map((x) => `${x.id} ${x.status}`).join(", ") || "nothing new"}`);
}
await prisma.$disconnect();
