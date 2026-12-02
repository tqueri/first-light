/**
 * Read the sky placement (FITS WCS) of every level-3 image that has none yet. Resumable: rerun to continue.
 *   pnpm ingest:placements        (the daily cron also places the newest few hundred)
 */
import { db } from "../src/lib/db.ts";
import { backfillPlacements } from "../src/lib/ingest/fits-wcs.ts";

const prisma = db();
let total = 0;
const t0 = Date.now();
for (;;) {
  const r = await backfillPlacements(prisma, { max: 400, concurrency: 8, log: console.warn });
  total += r.ok;
  console.log(`+${r.ok} placed, ${r.none} without header, ${r.failed} failed  (total ${total}, ${Math.round((Date.now() - t0) / 1000)} s)`);
  if (r.checked === 0) break;
  if (r.failed > r.checked) await new Promise((res) => setTimeout(res, 30_000)); // MAST pushing back: wait
}
await prisma.$disconnect();
